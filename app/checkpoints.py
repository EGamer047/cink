"""Partial files retained after recoverable transfer interruptions."""
import hashlib
import json
import os
import tempfile
from contextlib import contextmanager

from .security import contained


def checksum(path, limit=None):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while limit is None or limit > 0:
            block = stream.read(min(1024 * 1024, limit) if limit is not None else 1024 * 1024)
            if not block:
                break
            digest.update(block)
            if limit is not None:
                limit -= len(block)
    return digest.hexdigest()


def paths(root, job_id, relative):
    folder = contained(root, ".cink-partials", False)
    folder.mkdir(exist_ok=True)
    key = hashlib.sha256((job_id + "\0" + relative).encode()).hexdigest()
    return (contained(root, f".cink-partials/{key}.part", False),
            contained(root, f".cink-partials/{key}.json", False))


def clear(part, metadata):
    part.unlink(missing_ok=True)
    metadata.unlink(missing_ok=True)


def save(metadata, identity, size, digest):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf8", dir=metadata.parent, delete=False) as stream:
        temporary = stream.name
        try:
            json.dump({"identity": identity, "size": size, "sha256": digest}, stream)
            stream.flush()
            os.fsync(stream.fileno())
        except BaseException:
            os.unlink(temporary)
            raise
    os.replace(temporary, metadata)


@contextmanager
def open_partial(part, metadata, identity):
    valid = False
    try:
        saved = json.loads(metadata.read_text(encoding="utf8"))
        valid = (part.is_file() and saved["identity"] == identity
                 and isinstance(saved["size"], int) and 0 <= saved["size"] <= part.stat().st_size
                 and checksum(part, saved["size"]) == saved["sha256"])
    except (OSError, ValueError, KeyError, TypeError):
        pass
    if not valid:
        clear(part, metadata)
    try:
        with part.open("r+b" if valid else "xb") as output:
            if valid:
                output.truncate(saved["size"])
            output.seek(0, 2)
            yield output
    except BaseException:
        if part.exists():
            save(metadata, identity, part.stat().st_size, checksum(part))
        raise
