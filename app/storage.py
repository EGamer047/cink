"""Local storage operations for the file manager and one-way mirroring."""
import ctypes
import errno
import fnmatch
import os
import shutil
import stat
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path

from fastapi import HTTPException

from .security import component, contained, linked, validate_path, validate_tree


def overlaps(first, second):
    # A Docker bind alias can have a different path but the same device and inode.
    for top, child in ((first, second), (second, first)):
        if any(top.samefile(p) for p in (child, *child.parents)):
            return True
    return False


@contextmanager
def directory(root, relative="", create=False, allow_colon=False):
    """Keep parents open during Linux mutations, even if another process renames them."""
    parts = validate_path(relative, allow_colon=allow_colon).parts
    if not sys.platform.startswith("linux"):
        for part in parts:
            root = contained(root, part, not create, allow_colon=allow_colon)
            if create:
                root.mkdir(exist_ok=True)
        if not root.is_dir():
            raise NotADirectoryError()
        yield root
        return
    flags = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
    fd = os.open(root, flags)
    try:
        for part in parts:
            if create:
                try:
                    os.mkdir(part, mode=0o700, dir_fd=fd)
                except FileExistsError:
                    pass
            child = os.open(part, flags, dir_fd=fd)
            os.close(fd)
            fd = child
        yield Path(f"/proc/self/fd/{fd}")
    finally:
        os.close(fd)


@contextmanager
def read_directory(root, relative=""):
    """Translate directory traversal errors into the file API's responses."""
    try:
        with directory(root, relative) as opened:
            yield opened
    except (NotADirectoryError, OSError) as exc:
        if isinstance(exc, FileNotFoundError):
            raise HTTPException(404, "Path not found") from None
        if isinstance(exc, NotADirectoryError):
            raise HTTPException(400, "Not a folder") from None
        if exc.errno in (errno.ELOOP, errno.EACCES, errno.EPERM):
            raise HTTPException(403, "Storage access denied") from None
        raise


def listing_entry(path):
    """Read the entry itself without following a concurrently replaced link."""
    info = path.lstat()
    return {"name": path.name, "is_directory": stat.S_ISDIR(info.st_mode),
            "is_symlink": stat.S_ISLNK(info.st_mode), "size": info.st_size,
            "modified": info.st_mtime}


def file_properties(root, relative, name):
    """Read Linux properties through an opened parent and a no-follow handle."""
    parts = validate_path(relative).parts
    parent = "/".join(parts[:-1])
    with read_directory(root, parent) as opened:
        if parts:
            fd = os.open(opened / parts[-1], os.O_PATH | os.O_NOFOLLOW)
        else:
            fd = os.open(opened, os.O_PATH)
        try:
            info = os.fstat(fd)
            if not (stat.S_ISREG(info.st_mode) or stat.S_ISDIR(info.st_mode)):
                raise HTTPException(403, "Links and special files are disabled")
            handle = f"/proc/self/fd/{fd}"
            return {"name": name, "type": "folder" if stat.S_ISDIR(info.st_mode) else "file",
                    "size": info.st_size, "modified": info.st_mtime,
                    "readable": os.access(handle, os.R_OK), "writable": os.access(handle, os.W_OK)}
        finally:
            os.close(fd)


def publish(source, target):
    if sys.platform.startswith("linux"):
        # RENAME_NOREPLACE prevents a late collision from overwriting another file.
        rename = ctypes.CDLL(None, use_errno=True).renameat2
        if rename(-100, os.fsencode(source), -100, os.fsencode(target), 1):
            code = ctypes.get_errno()
            raise OSError(code, os.strerror(code))
    else:
        if target.exists() or linked(target):
            raise FileExistsError()
        source.rename(target)


def signature(path):
    s = path.lstat()
    return (s.st_dev, s.st_ino, s.st_mode, s.st_size, s.st_mtime_ns, s.st_ctime_ns)


def tree_snapshot(path):
    """Include descendants because modifying a file need not change its parent."""
    result = signature(path)
    if stat.S_ISDIR(result[2]):
        with directory(path) as opened:
            return result, {p.name: tree_snapshot(p) for p in opened.iterdir()}
    return result


def copy_entry(source, target):
    before = signature(source)
    if stat.S_ISDIR(before[2]):
        target.mkdir()
        with directory(source) as opened:
            for child in opened.iterdir():
                copy_entry(child, target / component(child.name))
    elif stat.S_ISREG(before[2]):
        flags = getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
        with open(source, "rb", opener=lambda p, f: os.open(p, f | flags)) as original:
            if not stat.S_ISREG(os.fstat(original.fileno()).st_mode):
                raise HTTPException(403, "Unsupported file type")
            with target.open("xb") as output:
                shutil.copyfileobj(original, output, 1024 * 1024)
                output.flush()
                os.fsync(output.fileno())
    else:
        raise HTTPException(403, "Unsupported file type")
    if signature(source) != before:
        raise HTTPException(409, "Source changed during copy")
    shutil.copystat(source, target, follow_symlinks=False)


def remove_entry(path):
    if stat.S_ISDIR(path.lstat().st_mode):
        shutil.rmtree(path)
    else:
        path.unlink()


def perform(mounts, action, body):
    base = mounts.get(body.source_mount)
    source = contained(base, body.source_path)
    if action == "mkdir":
        root = mounts.get(body.destination_mount)
        parent = contained(root, body.destination_path or "")
        with directory(root, parent.relative_to(root).as_posix()) as opened:
            (opened / component(body.name)).mkdir()
        return {"status": "created"}
    if any(m.exists() and source.samefile(m) for m in mounts.values()):
        raise HTTPException(403, "Mounted roots are protected")
    with directory(base, source.parent.relative_to(base).as_posix()) as origin:
        item = origin / source.name
        if action == "delete":
            if not body.confirm:
                raise HTTPException(400, "Confirmation required")
            validate_tree(source)
            remove_entry(item)
            return {"status": "deleted"}
        if action == "rename":
            root, parent, name = base, source.parent, component(body.name)
        else:
            root = mounts.get(body.destination_mount)
            parent = contained(root, body.destination_path or "")
            name = source.name
        if not parent.is_dir():
            raise HTTPException(400, "Choose a destination folder")
        if source.is_dir() and any(source.samefile(p) for p in (parent, *parent.parents)):
            raise HTTPException(409, "Cannot put a folder inside itself")
        validate_tree(source)
        with directory(root, parent.relative_to(root).as_posix()) as opened:
            target = opened / name
            if target.exists() or linked(target):
                raise FileExistsError()
            if action != "copy":
                try:
                    publish(item, target)
                    return {"status": "ok"}
                except OSError as exc:
                    if exc.errno != errno.EXDEV:
                        raise
            before = tree_snapshot(item) if action == "move" else None
            with tempfile.TemporaryDirectory(dir=opened, prefix=".cink-copy-") as temp:
                staged = Path(temp) / "payload"
                copy_entry(item, staged)
                publish(staged, target)
            if action == "move":
                if tree_snapshot(item) != before:
                    raise HTTPException(409, "Copy saved. Source changed and was retained.")
                remove_entry(item)
    return {"status": "ok"}


def matches(path, patterns):
    return any(fnmatch.fnmatch(path, p.strip()) for p in patterns.splitlines() if p.strip())


def selected(job, relative, is_dir):
    if relative.split("/")[-1].startswith(".") or matches(relative, job["exclude_patterns"]):
        return False
    return is_dir or not job["include_patterns"].strip() or matches(relative, job["include_patterns"])


def candidates(root, job, seen, cancel, folder="", source=None, allow_colon=False, file_filter=None):
    for entry in contained(root, folder, allow_colon=allow_colon).iterdir():
        if cancel.is_set():
            return
        if source and not linked(entry) and entry.samefile(source):
            raise HTTPException(409, "Destination contains the source")
        if entry.name.startswith(".") or ".conflict-" in entry.name:
            continue
        rel = "/".join(filter(None, (folder, entry.name)))
        item = contained(root, rel, allow_colon=allow_colon)
        is_dir = item.is_dir()
        if not selected(job, rel, is_dir):
            continue
        if is_dir:
            yield from candidates(root, job, seen, cancel, rel, source, allow_colon, file_filter)
        elif os.path.normcase(rel) not in seen and (not file_filter or file_filter(rel, item.stat())):
            yield rel, signature(item)


def archive(root, run_id, relative, expected, allow_colon=False):
    path = Path(relative)
    with directory(root, path.parent.as_posix(), allow_colon=allow_colon) as parent:
        source = parent / path.name
        if signature(source) != expected:
            raise HTTPException(409, "Destination changed after analysis")
        recovery = (Path(".cink-trash") / run_id / path.parent).as_posix()
        with directory(root, recovery, create=True, allow_colon=allow_colon) as target:
            publish(source, target / path.name)

