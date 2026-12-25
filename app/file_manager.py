"""File operations across configured local and remote storage."""
import hashlib
import posixpath
import stat
import tempfile
import threading
import time
import uuid
from collections import deque
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import quote

from fastapi import HTTPException
from pydantic import BaseModel, Field
from typing import Literal

from . import storage
from .security import component, contained, linked, validate_path


class FileLocation(BaseModel):
    kind: Literal["local", "remote"]
    id: str = Field(max_length=128)
    path: str = Field(default="", max_length=4096)


class FileOperation(BaseModel):
    action: Literal["mkdir", "rename", "delete", "copy", "move"]
    source: FileLocation
    destination: FileLocation | None = None
    name: str = Field(default="", max_length=255)
    confirm: bool = False


class TextUpdate(BaseModel):
    location: FileLocation
    content: str = Field(max_length=2_000_000)
    revision: str = Field(pattern=r"^[0-9a-f]{64}$")


class TransferRequest(BaseModel):
    action: Literal["copy", "move"]
    sources: list[FileLocation] = Field(min_length=1, max_length=1000)
    destination: FileLocation


class DeleteRequest(BaseModel):
    sources: list[FileLocation] = Field(min_length=1, max_length=1000)
    confirm: bool = False


class TransferProgress:
    def __init__(self, action, sources=(), destination=None):
        self.lock = threading.Lock()
        self.cancelled = threading.Event()
        self.samples = deque()
        self.data = dict(action=action, status="running", phase="Scanning", current="",
                         started=time.time(), finished=None, files=0, files_done=0,
                         bytes_total=0, copied_bytes=0, work_bytes=0, unknown_sizes=False, error=None,
                         source_names=[s.path for s in sources],
                         destination=destination.path if destination else "")

    def discover(self, size):
        with self.lock:
            self.data["files"] += 1
            if size is None:
                self.data["unknown_sizes"] = True
            else:
                self.data["bytes_total"] += max(0, size)

    def phase(self, phase, current):
        with self.lock:
            if self.cancelled.is_set():
                raise HTTPException(409, "Upload cancelled.")
            if phase == "Copying" and self.data["action"] == "move":
                phase = "Moving"
            self.data.update(phase=phase, current=current)

    def advance(self, size):
        with self.lock:
            if self.cancelled.is_set():
                raise HTTPException(409, "Upload cancelled.")
            self.data["work_bytes"] += size
            second = int(time.time())
            if self.samples and self.samples[-1][0] == second:
                self.samples[-1][1] += size
            else:
                self.samples.append([second, size])
            while self.samples and self.samples[0][0] < second - 59:
                self.samples.popleft()
            if self.data["phase"] in ("Copying", "Moving"):
                self.data["copied_bytes"] += size

    def cancel(self):
        with self.lock:
            if self.data["action"] != "upload" or self.data["status"] != "running" or self.data["phase"] == "Publishing file":
                return False
            self.cancelled.set()
            return True

    def file_done(self, size):
        with self.lock:
            self.data["files_done"] += 1

    def finish(self, error=None):
        with self.lock:
            self.data.update(status="error" if error else "success", error=error, finished=time.time())

    def snapshot(self):
        with self.lock:
            data = self.data.copy()
            now = int(data["finished"] or time.time())
            buckets = dict(self.samples)
            data["speed_samples"] = [buckets.get(t, 0) for t in range(now - 59, now + 1)]
        elapsed = max(0, (data["finished"] or time.time()) - data["started"])
        data["elapsed"] = elapsed
        total_work = data["bytes_total"] * (2 if data["action"] == "upload" else 4 if data["action"] == "move" else 3)
        rate = data["work_bytes"] / elapsed if elapsed else 0
        data["work_rate"] = rate
        data["percent"] = (100 if data["status"] == "success" else
                           min(99, data["work_bytes"] / total_work * 100) if total_work and not data["unknown_sizes"] else None)
        data["remaining"] = (max(0, total_work - data["work_bytes"]) / rate
                             if rate and not data["unknown_sizes"] else None)
        if data["action"] == "delete":
            data["percent"] = (100 if data["status"] == "success" else
                               min(99, data["files_done"] / data["files"] * 100) if data["files"] else None)
        return data


class LimitedBuffer:
    """Bound memory use when a remote server supplies an unexpected file size."""
    def __init__(self, limit):
        import io
        self.buffer = io.BytesIO()
        self.limit = limit

    def write(self, data):
        if self.buffer.tell() + len(data) > self.limit:
            raise HTTPException(413, "File is too large for the text editor.")
        return self.buffer.write(data)


def read_text(store, path):
    item = item_at(store, path)
    if item["is_directory"]:
        raise HTTPException(400, "Choose a file.")
    output = LimitedBuffer(2_000_000)
    store.download(path, output)
    data = output.buffer.getvalue()
    try:
        content = data.decode("utf-8")
    except UnicodeDecodeError:
        raise HTTPException(415, "Only UTF-8 text files can be edited.") from None
    if "\x00" in content:
        raise HTTPException(415, "Binary files cannot be edited.")
    return content, hashlib.sha256(data).hexdigest()


def update_text(store, path, content, revision):
    import io
    data = content.encode("utf-8")
    if len(data) > 2_000_000 or b"\x00" in data:
        raise HTTPException(413, "Text must be UTF-8 and no larger than 2 MB.")
    _, current = read_text(store, path)
    if current != revision:
        raise HTTPException(409, "The file changed. Reload it before editing.")
    parent = posixpath.dirname(path)
    staged = child(parent, ".cink-transfer-" + uuid.uuid4().hex)
    previous = child(parent, ".cink-recovery-" + uuid.uuid4().hex)
    moved = False
    published = False
    try:
        upload_file(store, parent, posixpath.basename(staged), io.BytesIO(data))
        if isinstance(store, Local):
            store.preserve_mode(path, staged)
        store.rename(path, previous)
        moved = True
        _, current = read_text(store, previous)
        if current != revision:
            raise HTTPException(409, "The file changed. Reload it before editing.")
        store.rename(staged, path)
        published = True
        try:
            store.delete(previous)
        except Exception:
            return {"status": "saved", "recovery_file": previous}
        return {"status": "saved"}
    finally:
        if moved and not published:
            try:
                store.rename(previous, path)
            except Exception:
                raise HTTPException(409, f"Original retained as {previous}. Restore it manually.") from None
        if not published:
            try:
                store.delete(staged)
            except Exception:
                pass


def relative(path):
    return "/".join(validate_path(path).parts)


def child(path, name):
    return posixpath.join(relative(path), component(name))


class Local:
    def __init__(self, root):
        self.root = root

    def list(self, path):
        folder = contained(self.root, path)
        if not folder.is_dir():
            raise HTTPException(400, "Choose a folder.")
        result = []
        for p in folder.iterdir():
            if p.name.casefold() in {".cink-partials", ".cink-trash"}:
                continue
            s = p.lstat()
            unsupported = linked(p) or not (stat.S_ISDIR(s.st_mode) or stat.S_ISREG(s.st_mode))
            result.append({"name": p.name, "is_directory": not unsupported and p.is_dir(),
                           "size": s.st_size, "modified": s.st_mtime, "unsupported": unsupported})
        return result

    def mkdir(self, path):
        p = contained(self.root, path, False)
        with storage.directory(self.root, p.parent.relative_to(self.root).as_posix()) as parent:
            (parent / p.name).mkdir(mode=0o700)

    def download(self, path, output):
        p = contained(self.root, path)
        if not p.is_file():
            raise HTTPException(400, "Choose a file.")
        with storage.directory(self.root, p.parent.relative_to(self.root).as_posix()) as parent:
            self._read(parent / p.name, output)

    @staticmethod
    def _read(path, output):
        import os
        import shutil
        flags = getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
        with open(path, "rb", opener=lambda p, f: os.open(p, f | flags)) as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                raise HTTPException(403, "Unsupported file type.")
            shutil.copyfileobj(source, output, 1024 * 1024)

    def upload(self, path, source):
        import os
        import shutil
        p = contained(self.root, path, False)
        with storage.directory(self.root, p.parent.relative_to(self.root).as_posix()) as parent:
            with (parent / p.name).open("xb") as output:
                shutil.copyfileobj(source, output, 1024 * 1024)
                output.flush()
                os.fsync(output.fileno())

    def rename(self, path, target):
        a, b = contained(self.root, path), contained(self.root, target, False)
        with storage.directory(self.root, a.parent.relative_to(self.root).as_posix()) as src:
            with storage.directory(self.root, b.parent.relative_to(self.root).as_posix()) as dst:
                storage.publish(src / a.name, dst / b.name)

    def preserve_mode(self, source, target):
        import os
        original = contained(self.root, source)
        staged = contained(self.root, target)
        with storage.directory(self.root, staged.parent.relative_to(self.root).as_posix()) as parent:
            mode = stat.S_IMODE(original.stat().st_mode)
            if os.name != "nt" and hasattr(os, "fchmod"):
                fd = os.open(parent / staged.name, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
                try:
                    os.fchmod(fd, mode)
                finally:
                    os.close(fd)
            else:
                os.chmod(parent / staged.name, mode)

    def delete(self, path):
        p = contained(self.root, path)
        if p == self.root:
            raise HTTPException(403, "Storage roots are protected.")
        from .security import validate_tree
        validate_tree(p)
        with storage.directory(self.root, p.parent.relative_to(self.root).as_posix()) as parent:
            storage.remove_entry(parent / p.name)


class RemoteFiles:
    def __init__(self, remote):
        self.remote = remote

    def full(self, path):
        return posixpath.join(self.remote.base, relative(path))

    def url(self, path):
        return self.remote.base.rstrip("/") + "/" + quote(relative(path), safe="/")

    def list(self, path):
        return [{"name": n, "is_directory": d, "size": s, "modified": m, "unsupported": False}
                for n, d, s, m in self.remote.list(relative(path))]

    def exists(self, path):
        path = relative(path)
        if not path:
            return True
        parent, name = posixpath.split(path)
        return any(i["name"] == name for i in self.list(parent))

    def mkdir(self, path):
        r, proto = self.remote, self.remote.c["protocol"]
        if proto == "sftp":
            r.ftp.mkdir(self.full(path))
        elif proto in ("ftp", "ftps"):
            r.ftp.mkd(self.full(path))
        elif proto == "smb":
            import smbclient
            smbclient.mkdir(r.smb_path(path), **r.smb_options())
        else:
            response = r.session.request("MKCOL", self.url(path), timeout=60, allow_redirects=False)
            if response.status_code != 201:
                raise HTTPException(409, "The remote folder could not be created.")

    def download(self, path, output):
        self.remote.download(relative(path), output)

    def upload(self, path, source):
        r, proto = self.remote, self.remote.c["protocol"]
        if self.exists(path):
            raise HTTPException(409, "Destination already exists.")
        if proto == "sftp":
            with r.ftp.open(self.full(path), "wx") as output:
                pipelined = hasattr(output, "set_pipelined")
                if pipelined:
                    output.set_pipelined(True)
                # Count each SFTP-sized write after it is queued. Reading a MiB
                # through ProgressReader first makes the speed graph bursty.
                reader = source.stream if isinstance(source, ProgressReader) else source
                pending = 0
                while block := reader.read(32768):
                    # A non-pipelined write drains pending acknowledgments.
                    if pending >= 4 * 1024 * 1024 and pipelined:
                        output.set_pipelined(False)
                        output.write(block)
                        output.set_pipelined(True)
                        pending = 0
                    else:
                        output.write(block)
                    if isinstance(source, ProgressReader):
                        source.callback(len(block))
                    pending += len(block)
        elif proto in ("ftp", "ftps"):
            r.ftp.storbinary("STOR " + self.full(path), source, blocksize=1024*1024)
        elif proto == "smb":
            import smbclient, shutil
            with smbclient.open_file(r.smb_path(path), mode="xb", **r.smb_options()) as output:
                shutil.copyfileobj(source, output, 1024 * 1024)
        else:
            response = r.session.put(self.url(path), data=source, headers={"If-None-Match": "*"},
                                     timeout=(30, 180), allow_redirects=False)
            if response.status_code not in (200, 201, 204):
                raise HTTPException(409, "The remote file could not be uploaded.")

    def rename(self, path, target):
        if self.exists(target):
            raise HTTPException(409, "Destination already exists.")
        r, proto = self.remote, self.remote.c["protocol"]
        if proto == "sftp":
            r.ftp.rename(self.full(path), self.full(target))
        elif proto in ("ftp", "ftps"):
            r.ftp.rename(self.full(path), self.full(target))
        elif proto == "smb":
            import smbclient
            smbclient.rename(r.smb_path(path), r.smb_path(target), **r.smb_options())
        else:
            response = r.session.request("MOVE", self.url(path), headers={
                "Destination": self.url(target), "Overwrite": "F"}, timeout=60, allow_redirects=False)
            if response.status_code not in (201, 204):
                raise HTTPException(409, "The remote item could not be moved.")

    def delete(self, path):
        path = relative(path)
        if not path:
            raise HTTPException(403, "Storage roots are protected.")
        parent, name = posixpath.split(path)
        item = next((i for i in self.list(parent) if i["name"] == name), None)
        if not item:
            raise HTTPException(404, "Item not found.")
        r, proto = self.remote, self.remote.c["protocol"]
        if item["is_directory"]:
            for entry in self.list(path):
                self.delete(child(path, entry["name"]))
        if proto == "sftp":
            (r.ftp.rmdir if item["is_directory"] else r.ftp.remove)(self.full(path))
        elif proto in ("ftp", "ftps"):
            (r.ftp.rmd if item["is_directory"] else r.ftp.delete)(self.full(path))
        elif proto == "smb":
            import smbclient
            (smbclient.rmdir if item["is_directory"] else smbclient.remove)(r.smb_path(path), **r.smb_options())
        else:
            response = r.session.request("DELETE", self.url(path), timeout=60, allow_redirects=False)
            if response.status_code not in (200, 204):
                raise HTTPException(409, "The remote item could not be deleted.")


def item_at(store, path):
    parent, name = posixpath.split(relative(path))
    if not name:
        raise HTTPException(403, "Storage roots are protected.")
    item = next((i for i in store.list(parent) if i["name"] == name), None)
    if not item or item.get("unsupported"):
        raise HTTPException(404, "Item unavailable or unsupported.")
    return item


def properties(store, path):
    item = item_at(store, path)
    result = dict(item, path=relative(path))
    details = None
    if isinstance(store, Local):
        details = contained(store.root, path).stat()
    elif isinstance(store, RemoteFiles):
        remote = store.remote
        protocol = remote.c["protocol"]
        if protocol == "sftp":
            details = remote.ftp.lstat(store.full(path))
        elif protocol == "smb":
            import smbclient
            details = smbclient.stat(remote.smb_path(path), **remote.smb_options())
    if details:
        if getattr(details, "st_mode", None) is not None:
            result["permissions"] = stat.filemode(details.st_mode)
        for key, attr in (("owner_id", "st_uid"), ("group_id", "st_gid"),
                          ("created", "st_birthtime"), ("accessed", "st_atime")):
            value = getattr(details, attr, None)
            if value is not None:
                result[key] = value
    if item["is_directory"]:
        entries = store.list(path)
        result["child_files"] = sum(not e["is_directory"] for e in entries)
        result["child_folders"] = sum(e["is_directory"] for e in entries)
    return result


def digest(stream):
    h = hashlib.sha256()
    stream.seek(0)
    while block := stream.read(1024 * 1024):
        h.update(block)
    return h.digest()


class ProgressWriter:
    def __init__(self, stream, callback):
        self.stream, self.callback = stream, callback

    def write(self, data):
        result = self.stream.write(data)
        self.callback(len(data))
        return result


class ProgressReader:
    def __init__(self, stream, callback):
        self.stream, self.callback = stream, callback

    def read(self, size=-1):
        data = self.stream.read(size)
        self.callback(len(data))
        return data

    def __getattr__(self, name):
        return getattr(self.stream, name)


def scan_transfer(store, path, item, progress):
    if item.get("unsupported"):
        raise HTTPException(403, "Links and special files cannot be copied.")
    if item["is_directory"]:
        for entry in store.list(path):
            scan_transfer(store, child(path, entry["name"]), entry, progress)
    else:
        progress.discover(item.get("size"))


def transfer_tree(src, source, dst, target, item, manifest, verify_only=False, progress=None):
    if item.get("unsupported"):
        raise HTTPException(403, "Links and special files cannot be copied.")
    if item["is_directory"]:
        if not verify_only:
            dst.mkdir(target)
        manifest[source] = None
        for entry in src.list(source):
            if entry["name"].startswith(".cink-transfer-"):
                raise HTTPException(409, "Cannot copy a folder into itself or include an active transfer.")
            transfer_tree(src, child(source, entry["name"]), dst, child(target, entry["name"]),
                          entry, manifest, verify_only, progress)
    else:
        with tempfile.TemporaryFile() as data:
            def phase(label):
                if progress:
                    progress.phase(label, source)
            def advance(size):
                if progress:
                    progress.advance(size)
            phase("Verifying source" if verify_only else "Reading source")
            src.download(source, ProgressWriter(data, advance) if progress else data)
            checksum = digest(data)
            manifest[source] = checksum
            if not verify_only:
                data.seek(0)
                phase("Copying")
                dst.upload(target, ProgressReader(data, advance) if progress else data)
                with tempfile.TemporaryFile() as check:
                    phase("Verifying destination")
                    dst.download(target, ProgressWriter(check, advance) if progress else check)
                    if digest(check) != checksum:
                        raise HTTPException(409, "Copied file verification failed.")
                if progress:
                    progress.file_done(item.get("size"))


def perform(src, source, dst, destination, operation, name="", confirm=False, same=False, progress=None):
    source, destination = relative(source), relative(destination)
    if operation == "mkdir":
        src.mkdir(child(source, name))
        return {"status": "created"}
    item = item_at(src, source)
    if operation == "delete":
        if not confirm:
            raise HTTPException(400, "Confirmation required.")
        src.delete(source)
        return {"status": "deleted"}
    if operation == "rename":
        src.rename(source, child(posixpath.dirname(source), name))
        return {"status": "renamed"}
    target = child(destination, posixpath.basename(source))
    if same and (target == source or destination == source or destination.startswith(source + "/")):
        raise HTTPException(409, "Choose a different destination.")
    if any(i["name"] == posixpath.basename(target) for i in dst.list(destination)):
        raise HTTPException(409, "Destination already exists.")
    if same and operation == "move":
        if progress:
            progress.phase("Moving", source)
        src.rename(source, target)
        return {"status": "moved"}
    staged = child(destination, ".cink-transfer-" + uuid.uuid4().hex)
    manifest = {}
    try:
        transfer_tree(src, source, dst, staged, item, manifest, progress=progress)
        dst.rename(staged, target)
    except BaseException:
        try:
            dst.delete(staged)
        except Exception:
            pass
        raise
    if operation == "move":
        current = {}
        transfer_tree(src, source, dst, staged, item_at(src, source), current, True, progress)
        if current != manifest:
            raise HTTPException(409, "Copy saved. Source changed and was retained.")
        src.delete(source)
    return {"status": "moved" if operation == "move" else "copied"}


def upload_file(store, folder, name, stream, progress=None):
    target = child(folder, name)
    if any(i["name"] == name for i in store.list(folder)):
        raise HTTPException(409, "Destination already exists.")
    staged = child(folder, ".cink-transfer-" + uuid.uuid4().hex)
    try:
        expected = digest(stream)
        stream.seek(0)
        if progress:
            progress.phase("Uploading to storage", name)
        store.upload(staged, ProgressReader(stream, progress.advance) if progress else stream)
        with tempfile.TemporaryFile() as check:
            if progress:
                progress.phase("Verifying destination", name)
            store.download(staged, ProgressWriter(check, progress.advance) if progress else check)
            if digest(check) != expected:
                raise HTTPException(409, "Uploaded file verification failed.")
        if progress:
            progress.phase("Publishing file", name)
        store.rename(staged, target)
        if progress:
            progress.file_done(0)
    except BaseException:
        try:
            store.delete(staged)
        except Exception:
            pass
        raise
