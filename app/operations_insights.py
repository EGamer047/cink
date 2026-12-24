"""Read-only operational summaries from persisted Cink metadata."""
import re
import os
from pathlib import Path
import json
import time


def failure_hint(logs):
    text = (logs or "").lower()
    reasons = {"source": "Source directory or mount was not found.", "space": "Destination space was insufficient.",
               "mirror": "Mirror safety checks blocked removal.", "permissions": "Storage access was denied.",
               "connection": "A connection or authentication check failed.",
               "verification": "File verification failed.", "transfer": "A file transfer failed."}
    rules = (
        (("source directory or mount not found",), "source", "Check that the source mount is available and the saved source directory still exists."),
        (("insufficient free space", "not enough space"), "space", "Free space at the destination or adjust the reserve."),
        (("mirror source has no eligible", "mirror removal limit"), "mirror", "Check the source mount, filters and Mirror removal limit."),
        (("permission", "access denied"), "permissions", "Check permissions on the source and destination."),
        (("connection", "authentication", "host key", "certificate"), "connection", "Test the saved source connection and check its credentials or trust settings."),
        (("verification failed", "checksum"), "verification", "Review the run details and check storage integrity before retrying."),
        (("transfer failed",), "transfer", "Review failed files and check source and destination access."),
    )
    for terms, code, message in rules:
        if any(term in text for term in terms):
            return {"code": code, "reason": reasons[code], "message": message}
    return {"code": "unknown", "reason": "The run did not complete successfully.",
            "message": "Review the run log and check paths, permissions and connection settings."}


def conflict_name(name):
    match = re.fullmatch(r"(.+)\.conflict-[0-9a-f]{32}", name)
    return match.group(1) if match else None


def preserved_conflict_paths(logs):
    """Map opaque backup names to originals only when the run log identifies both."""
    from pathlib import PurePosixPath
    result = {}
    for log in logs:
        for line in (log or "").splitlines():
            match = re.fullmatch(r"Preserved conflict: (.+) → (.+)", line)
            if not match:
                continue
            original, backup = map(PurePosixPath, match.groups())
            if (original.is_absolute() or backup.is_absolute() or ".." in original.parts
                    or ".." in backup.parts or original.parent != backup.parent
                    or not re.fullmatch(r"\.cink-conflict-[0-9a-f]{32}", backup.name)):
                continue
            result[backup.as_posix()] = original.as_posix()
    return result


def local_conflicts(root, max_entries=20000, preserved=None):
    """Scan only on request, skipping links and Cink's internal directories."""
    from .security import linked
    found, inspected = [], 0
    for folder, dirs, files in os.walk(root, followlinks=False):
        dirs[:] = [d for d in dirs if not d.startswith(".cink-") and not linked(Path(folder) / d)]
        for name in files:
            inspected += 1
            if inspected > max_entries:
                return {"items": found, "truncated": True}
            path = Path(folder) / name
            relative = path.relative_to(root).as_posix()
            original = conflict_name(name)
            mapped = (preserved or {}).get(relative)
            if mapped:
                original = Path(mapped).name
            if original and not linked(path):
                found.append({"path": relative,
                              "original": (path.parent / original).relative_to(root).as_posix()})
                if len(found) >= 200:
                    return {"items": found, "truncated": True}
    return {"items": found, "truncated": False}


def record_revision(connection, job_id, before, after):
    ignored = {"id", "created", "schedule_anchor"}
    changes = {key: {"before": before[key], "after": after[key]} for key in before.keys()
               if key not in ignored and before[key] != after[key]}
    if changes:
        connection.execute("INSERT INTO job_revisions(job_id,ts,changes) VALUES(?,?,?)",
                           (job_id, time.time(), json.dumps(changes)))
        connection.execute("DELETE FROM job_revisions WHERE job_id=? AND id NOT IN "
                           "(SELECT id FROM job_revisions WHERE job_id=? ORDER BY id DESC LIMIT 50)",
                           (job_id, job_id))


def test_filter(path, size_mib, age_minutes, rules, include, exclude):
    from . import file_rules, storage
    import fnmatch
    parts = path.split("/")
    if any(not part or part in (".", "..") for part in parts):
        return {"included": False, "reason": "Enter a relative file path."}
    for i in range(1, len(parts) + 1):
        relative = "/".join(parts[:i])
        if parts[i - 1].startswith("."):
            return {"included": False, "reason": f"Hidden path component: {parts[i - 1]}."}
        for pattern in exclude.splitlines():
            if pattern.strip() and fnmatch.fnmatch(relative, pattern.strip()):
                return {"included": False, "reason": f"Exclude pattern '{pattern.strip()}' matches {relative}."}
    if include.strip() and not storage.matches(path, include):
        return {"included": False, "reason": "No include pattern matches this file."}
    now = time.time()
    size = None if size_mib is None else size_mib * 1024 * 1024
    mtime = None if age_minutes is None else now - age_minutes * 60
    reason = file_rules.exclusion_reason(rules, path, size, mtime, now)
    if reason:
        return {"included": False, "reason": reason}
    return {"included": True, "reason": "This file matches the current filters."}


def analysis_guard(logs):
    for line in (logs or "").splitlines():
        if line.startswith(("Mirror source has no eligible files.", "Mirror removal limit exceeded")) and "No files were removed." in line:
            return line
    return None


def analysis_entries(logs, offset=0, limit=50, kind=None):
    """Present the action messages retained by the existing run log."""
    entries = []
    prefixes = (("Create folder: ", "folder"), ("Create remote folder: ", "folder"),
                ("Create: ", "create"), ("Update: ", "update"),
                ("Would remove: ", "remove"), ("Verify or copy to remote: ", "copy"))
    for line in (logs or "").splitlines():
        category, detail = "notice", line
        for prefix, candidate in prefixes:
            if line.startswith(prefix):
                category, detail = candidate, line[len(prefix):]
                break
        else:
            if line.startswith("Conflict · "):
                category, detail = "conflict", line[len("Conflict · "):]
            elif line.endswith((": source → destination", ": destination → source")):
                category = "copy"
        if not kind or category == kind:
            entries.append({"kind": category, "detail": detail})
    return {"items": entries[offset:offset + limit], "total": len(entries)}
def job_health(connection, active=()):
    result = []
    for job in connection.execute("SELECT id,name,enabled,created FROM jobs ORDER BY name"):
        recent = connection.execute(
            "SELECT id,status,start,end FROM runs WHERE job_id=? AND status NOT IN ('analyzed') "
            "ORDER BY start DESC LIMIT 10", (job["id"],)).fetchall()
        latest = recent[0] if recent else None
        success = connection.execute(
            "SELECT start,end FROM runs WHERE job_id=? AND status='success' ORDER BY start DESC LIMIT 1",
            (job["id"],)).fetchone()
        failures = 0
        for run in recent:
            if run["status"] not in ("error", "interrupted"):
                break
            failures += 1
        if job["id"] in active:
            state = "active"
        elif failures:
            state = "attention"
        elif not latest:
            state = "new"
        elif not job["enabled"]:
            state = "paused"
        else:
            state = "healthy"
        result.append({"id": job["id"], "name": job["name"], "state": state,
                       "enabled": bool(job["enabled"]), "consecutive_failures": failures,
                       "last_status": latest["status"] if latest else None,
                       "last_run_id": latest["id"] if latest else None,
                       "last_run": latest["start"] if latest else None,
                       "last_success": success["end"] or success["start"] if success else None})
    return result


def search(connection, query, role, limit=30, visible=None):
    # Escape LIKE wildcards so a search always means literal text.
    pattern = "%" + query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    kinds = [("job", "SELECT id,name AS title FROM jobs WHERE name LIKE ? ESCAPE '\\' ORDER BY name LIMIT ?")]
    if role in ("admin", "network"):
        kinds.extend([
            ("directory", "SELECT id,name AS title FROM directories WHERE name LIKE ? ESCAPE '\\' ORDER BY name LIMIT ?"),
            ("source", "SELECT id,name AS title FROM connections WHERE name LIKE ? ESCAPE '\\' ORDER BY name LIMIT ?"),
        ])
    results = []
    for kind, sql in kinds:
        rows = connection.execute(sql, (pattern, 2147483647 if visible and kind == "job" else limit))
        results.extend({"kind": kind, "id": row["id"], "title": row["title"]}
                       for row in list(r for r in rows if kind != "job" or not visible or visible(connection, r["id"]))[:limit])
    results.extend({"kind": "run", "id": row["id"], "title": row["name"],
                    "status": row["status"], "job_id": row["job_id"], "start": row["start"]}
                   for row in list(r for r in connection.execute(
                       "SELECT r.id,r.job_id,r.status,r.start,j.name FROM runs r JOIN jobs j ON j.id=r.job_id "
                       "WHERE j.name LIKE ? ESCAPE '\\' OR r.status LIKE ? ESCAPE '\\' "
                       "ORDER BY r.start DESC LIMIT ?", (pattern, pattern, 2147483647 if visible else limit))
                       if not visible or visible(connection, r["job_id"]))[:limit])
    return results


def activity(connection, offset=0, limit=50, status=None, visible=None):
    where = "WHERE r.status=?" if status else ""
    args = (status,) if status else ()
    if visible:
        rows = [r for r in connection.execute(
            "SELECT r.id,r.job_id,r.start,r.end,r.status,j.name FROM runs r "
            "LEFT JOIN jobs j ON j.id=r.job_id " + where + " ORDER BY r.start DESC", args)
            if visible(connection, r["job_id"])]
        return {"items": [dict(row) for row in rows[offset:offset+limit]], "total": len(rows)}
    total = connection.execute("SELECT COUNT(*) FROM runs r " + where, args).fetchone()[0]
    rows = connection.execute(
        "SELECT r.id,r.job_id,r.start,r.end,r.status,j.name FROM runs r "
        "LEFT JOIN jobs j ON j.id=r.job_id " + where + " ORDER BY r.start DESC LIMIT ? OFFSET ?",
        (*args, limit, offset)).fetchall()
    return {"items": [dict(row) for row in rows], "total": total}
