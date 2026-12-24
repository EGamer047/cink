"""Access checks for saved sources, directories and their storage paths."""
import json
import os
import posixpath
from pathlib import Path

from fastapi import HTTPException
from . import access_feature, job_access


def policy(c, kind, rid):
    row = c.execute("SELECT * FROM resource_access WHERE kind=? AND resource_id=?", (kind, rid)).fetchone()
    return ({"everyone": False, "roles": json.loads(row["roles"]), "users": json.loads(row["users"]),
             "authority": row["authority"]} if row else
            {"everyone": True, "roles": [], "users": [], "authority": None})


def manage(c, kind, rid, user):
    return bool(access_feature.enabled(c) and user and user["role"] in ("admin", "network") and
                (user["role"] == "admin" or
                 (policy(c, kind, rid)["authority"] != "admin" and job_access.permits(policy(c, kind, rid), user))))


def save(c, kind, rid, user, data):
    access_feature.require(c)
    table = {"directory": "directories", "source": "connections", "mount": None}[kind]
    if (table and not c.execute(f"SELECT 1 FROM {table} WHERE id=?", (rid,)).fetchone()) or not manage(c, kind, rid, user):
        raise HTTPException(404, "Resource not found.")
    if data.everyone:
        c.execute("DELETE FROM resource_access WHERE kind=? AND resource_id=?", (kind, rid))
        return
    roles, users = set(data.roles), set(data.users)
    accounts = {r["id"]: r["role"] for r in c.execute("SELECT id,role FROM owner WHERE enabled=1")}
    if any(uid not in accounts for uid in users):
        raise HTTPException(400, "Choose enabled accounts.")
    if kind == "source" and ("general" in roles or any(accounts[u] == "general" for u in users)):
        raise HTTPException(400, "General users cannot be selected for sync source access controls.")
    if user["role"] == "network" and ("admin" in roles or any(accounts[u] == "admin" for u in users)):
        raise HTTPException(403, "Network users cannot restrict administrators.")
    users.add(user["id"])
    c.execute("INSERT OR REPLACE INTO resource_access VALUES(?,?,?,?,?)",
              (kind, rid, json.dumps(sorted(roles)), json.dumps(sorted(users)), user["role"]))


def local_path(mounts, mount, path):
    root = mounts.get(mount)
    if root is None:
        return None
    # Callers also validate containment and reject links before accessing storage.
    return os.path.normcase(str((Path(root) / (path or "").lstrip("/\\")).resolve()))


def under(path, root):
    try:
        return os.path.commonpath((path, root)) == root
    except ValueError:
        return False


def remote_path(connection, path):
    base = connection["path"] or "/"
    return posixpath.normpath("/" + posixpath.join(base.strip("/"), (path or "").strip("/")))


def identity(connection):
    return (connection["protocol"], (connection["host"] or "").casefold(), connection["port"], connection["username"])


def remote_settings_allowed(c, settings, path="", recursive=False, user=None):
    user = user or job_access.current_user.get()
    if not user or not access_feature.enabled(c):
        return True
    target = remote_path(settings, path)
    ident = identity(settings)
    for row in c.execute("SELECT * FROM resource_access"):
        if row["kind"] in ("mount", "source"):
            continue
        p = {"everyone": False, "roles": json.loads(row["roles"]), "users": json.loads(row["users"]),
             "authority": row["authority"]}
        if job_access.permits(p, user):
            continue
        directory = c.execute("SELECT * FROM directories WHERE id=?", (row["resource_id"],)).fetchone()
        source = (c.execute("SELECT * FROM connections WHERE id=?", (directory["connection_id"],)).fetchone()
                  if directory and directory["connection_id"] else None)
        root = remote_path(source, directory["path"]) if source else None
        if source and identity(source) == ident and (target == root or target.startswith(root.rstrip("/") + "/")
                or recursive and root.startswith(target.rstrip("/") + "/")):
            return False
    return True


def allowed(c, mounts, kind, rid, path="", recursive=False, user=None):
    user = user or job_access.current_user.get()
    if not user or not rid or not access_feature.enabled(c):
        return True
    target = local_path(mounts, rid, path) if kind == "local" else None
    connection = None
    if kind == "remote":
        connection = c.execute("SELECT * FROM connections WHERE id=?", (rid,)).fetchone()
        if not connection:
            return True
        target = remote_path(connection, path)
    if target is None:
        return True
    def overlaps(root):
        if kind == "local":
            return under(target, root) or recursive and under(root, target)
        return target == root or target.startswith(root.rstrip("/") + "/") or (
            recursive and root.startswith(target.rstrip("/") + "/"))
    for row in c.execute("SELECT * FROM resource_access"):
        p = {"everyone": False, "roles": json.loads(row["roles"]), "users": json.loads(row["users"]),
             "authority": row["authority"]}
        if job_access.permits(p, user):
            continue
        if row["kind"] == "mount":
            root = local_path(mounts, row["resource_id"], "") if kind == "local" else None
            if root and overlaps(root):
                return False
            continue
        if row["kind"] == "source":
            continue
        else:
            directory = c.execute("SELECT * FROM directories WHERE id=?", (row["resource_id"],)).fetchone()
            if not directory:
                continue
            if kind == "local" and directory["mount"]:
                root = local_path(mounts, directory["mount"], directory["path"])
                if root and overlaps(root):
                    return False
            elif kind == "remote" and directory["connection_id"]:
                source = c.execute("SELECT * FROM connections WHERE id=?", (directory["connection_id"],)).fetchone()
                if source and identity(source) == identity(connection) and overlaps(remote_path(source, directory["path"])):
                    return False
    return True


def require(c, mounts, kind, rid, path="", recursive=False):
    if not allowed(c, mounts, kind, rid, path, recursive):
        raise HTTPException(404, "Resource not found.")


def directory_allowed(c, mounts, row, user=None):
    return (job_access.permits(policy(c, "directory", row["id"]), user or job_access.current_user.get()) and
            allowed(c, mounts, "remote" if row["connection_id"] else "local",
                    row["connection_id"] or row["mount"], row["path"], user=user))


def job_allowed(c, mounts, jid, user):
    row = c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
    if not row:
        return True
    source = ("local", row["source_mount"], row["source_path"]) if row["source_type"] == "local" else (
        "remote", row["source_connection"], row["source_path"])
    dest = ("remote", row["dest_connection"], row["dest_path"]) if row["dest_connection"] else (
        "local", row["dest_mount"], row["dest_path"])
    return all(allowed(c, mounts, *location, recursive=True, user=user) for location in (source, dest))


def job_locations(c, mounts, row, user):
    source = ("local", row["source_mount"], row["source_path"]) if row["source_type"] == "local" else (
        "remote", row["source_connection"], row["source_path"])
    dest = ("remote", row["dest_connection"], row["dest_path"]) if row["dest_connection"] else (
        "local", row["dest_mount"], row["dest_path"])
    return tuple(allowed(c, mounts, *loc, recursive=True, user=user) for loc in (source, dest))


def public_job(c, mounts, row, user):
    result = dict(row)
    source, dest = job_locations(c, mounts, row, user)
    result["source_restricted"] = not source
    result["dest_restricted"] = not dest
    if not source:
        for key in ("source_mount", "source_connection", "source_directory", "source_path"):
            result[key] = None
    if not dest:
        for key in ("dest_mount", "dest_connection", "dest_directory", "dest_path"):
            result[key] = None
    return result
