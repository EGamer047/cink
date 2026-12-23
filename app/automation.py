"""Scoped automation credentials and job dependency validation."""
import hashlib
import json
import secrets
import time
import uuid

from fastapi import HTTPException

SCOPES = {"status:read", "runs:read", "jobs:trigger"}


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def issue(connection, name, scopes, jobs, days, created_by=None):
    if not name.strip() or not scopes or not set(scopes) <= SCOPES:
        raise HTTPException(400, "Choose a name and valid scopes.")
    if "jobs:trigger" in scopes and not jobs:
        raise HTTPException(400, "Select jobs this token may trigger.")
    for jid in jobs:
        if not connection.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
            raise HTTPException(400, "A selected job does not exist.")
    token = "cink_" + secrets.token_urlsafe(32)
    now = time.time()
    item = {"id": uuid.uuid4().hex, "name": name.strip(), "scopes": sorted(set(scopes)),
            "jobs": sorted(set(jobs)), "expires": now + days * 86400, "created": now}
    connection.execute("INSERT INTO automation_tokens(id,name,digest,scopes,jobs,expires,created,created_by) VALUES(?,?,?,?,?,?,?,?)",
                       (item["id"], item["name"], digest(token), json.dumps(item["scopes"]),
                        json.dumps(item["jobs"]), item["expires"], now, created_by))
    return item | {"token": token}


def authenticate(connection, header):
    if not header or not header.startswith("Bearer ") or len(header) > 200:
        return None
    row = connection.execute("SELECT scopes,jobs FROM automation_tokens WHERE digest=? AND expires>?",
                             (digest(header[7:]), time.time())).fetchone()
    return {"scopes": json.loads(row["scopes"]), "jobs": json.loads(row["jobs"])} if row else None


def set_dependency(connection, job, parent):
    if not connection.execute("SELECT 1 FROM jobs WHERE id=?", (job,)).fetchone():
        raise HTTPException(404, "Job not found.")
    current, visited = parent, {job}
    while current:
        if current in visited:
            raise HTTPException(400, "Job dependencies cannot contain a cycle.")
        visited.add(current)
        if not connection.execute("SELECT 1 FROM jobs WHERE id=?", (current,)).fetchone():
            raise HTTPException(400, "Parent job not found.")
        row = connection.execute("SELECT parent_id FROM job_dependencies WHERE job_id=?", (current,)).fetchone()
        current = row[0] if row else None
    connection.execute("DELETE FROM job_dependencies WHERE job_id=?", (job,))
    if parent:
        connection.execute("INSERT INTO job_dependencies VALUES(?,?)", (job, parent))
