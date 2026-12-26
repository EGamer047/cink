"""Browse and restore recorded two-way conflicts on writable remote endpoints."""
import posixpath
import uuid

from fastapi import HTTPException
from . import operations_insights
from .security import component, validate_path


def safe_call(function, *args):
    try:
        return function(*args)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(502, "Remote conflict storage could not be accessed. Check the connection and permissions.") from None


def checked(path):
    if not path or path.startswith("/") or "\\" in path:
        raise HTTPException(400, "Invalid conflict path.")
    validate_path(path)
    parts = path.split("/")
    if any(not p or p in (".", "..") or p.startswith(".cink-") for p in parts[:-1]) or parts[-1] in ("", ".", ".."):
        raise HTTPException(400, "Invalid conflict path.")
    return path


def listing(endpoint, mapping, limit=200):
    """Only inspect directories identified by retained conflict logs."""
    found = []
    parents = set()
    truncated = len(mapping) > 2000
    mapping = dict(list(mapping.items())[:2000])
    for path, original in mapping.items():
        checked(path)
        checked(original)
        parents.add(posixpath.dirname(path))
    truncated = truncated or len(parents) > limit
    for parent in sorted(parents)[:limit]:
        entries = endpoint.entries(parent)
        for name, entry in entries.items():
            relative = posixpath.join(parent, name)
            original = mapping.get(relative)
            if not original:
                base = operations_insights.conflict_name(name)
                original = posixpath.join(parent, base) if base else None
            if original and not entry.directory:
                checked(relative)
                checked(original)
                found.append({"path": relative, "original": original})
                if len(found) >= limit:
                    return {"items": found, "truncated": True}
    return {"items": found, "truncated": truncated}


def restore(endpoint, path, mapping):
    checked(path)
    mapping = dict(list(mapping.items())[:2000])
    parent, name = posixpath.split(path)
    original = mapping.get(path)
    if not original:
        base = operations_insights.conflict_name(name)
        if not base or parent not in {posixpath.dirname(p) for p in mapping}:
            raise HTTPException(400, "Choose a recorded conflict file.")
        original = posixpath.join(parent, base)
    checked(original)
    if posixpath.dirname(original) != parent:
        raise HTTPException(400, "Invalid conflict path.")
    component(posixpath.basename(original))
    source = endpoint.info(path)
    target = endpoint.info(original)
    if not source or source.directory or target and target.directory:
        raise HTTPException(409, "Conflict and original must be files.")
    backup = original + ".previous-version-" + uuid.uuid4().hex
    moved = False
    if target:
        endpoint.move(original, backup)
        moved = True
    try:
        endpoint.move(path, original)
    except Exception:
        if moved:
            try:
                endpoint.move(backup, original)
            except Exception:
                raise HTTPException(409, "Current version retained as " + backup + ".") from None
        raise
    return {"status": "restored", "previous_version": backup if moved else None}
