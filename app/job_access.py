"""Per-job access lists. Missing policies allow all authenticated users."""
import json
from contextvars import ContextVar
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field
from . import access_feature

current_user = ContextVar("job_access_user", default=None)
policy_cache = ContextVar("job_access_policy_cache", default=None)
Role = Literal["general", "network", "admin"]


class Policy(BaseModel):
    everyone: bool = True
    roles: list[Role] = Field(default_factory=list, max_length=3)
    users: list[int] = Field(default_factory=list, max_length=500)


def policy(c, jid):
    cache = policy_cache.get()
    if cache is not None and jid in cache:
        return cache[jid]
    row = c.execute("SELECT * FROM job_access WHERE job_id=?", (jid,)).fetchone()
    if not row:
        result = {"everyone": True, "roles": [], "users": [], "authority": None}
    else:
        result = {"everyone": False, "roles": json.loads(row["roles"]),
                  "users": json.loads(row["users"]), "authority": row["authority"]}
    if cache is not None:
        cache[jid] = result
    return result


def permits(p, user):
    if not user or p["everyone"]:
        return True
    # Network managers can never exclude administrators.
    if p["authority"] == "network" and user["role"] == "admin":
        return True
    return user["role"] in p["roles"] or user["id"] in p["users"]


def visible(c, jid, user=None):
    if not access_feature.enabled(c):
        return True
    user = user or current_user.get()
    if not permits(policy(c, jid), user):
        return False
    if not user:
        return True
    # Deleted jobs retain run records and their explicit policies, but their
    # resource paths no longer exist to check. Restrict orphan history to admins.
    if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
        return user["role"] == "admin"
    from . import resource_access, main
    cache = policy_cache.get()
    key = ("job-resources", jid)
    if cache is not None and key in cache:
        return cache[key]
    result = resource_access.job_allowed(c, main.MOUNTS, jid, user)
    if cache is not None:
        cache[key] = result
    return result


def require(c, jid, user=None):
    if not visible(c, jid, user):
        raise HTTPException(404, "Job not found.")


def require_run(c, rid, user=None):
    row = c.execute("SELECT job_id FROM runs WHERE id=?", (rid,)).fetchone()
    if not row:
        raise HTTPException(404, "Run not found.")
    require(c, row["job_id"], user)


def can_manage(c, jid, user):
    if not access_feature.enabled(c):
        return False
    if not user or user["role"] not in ("admin", "network"):
        return False
    if not visible(c, jid, user):
        return False
    p = policy(c, jid)
    return user["role"] == "admin" or (p["authority"] != "admin" and permits(p, user))


def save(c, jid, user, data):
    access_feature.require(c)
    if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone() or not can_manage(c, jid, user):
        raise HTTPException(404, "Job not found.")
    if data.everyone:
        # Retain admin authority when an administrator opens an existing policy.
        if user["role"] == "network" and policy(c, jid)["authority"] == "admin":
            raise HTTPException(403, "Administrator policy.")
        c.execute("DELETE FROM job_access WHERE job_id=?", (jid,))
        if policy_cache.get() is not None:
            policy_cache.get().pop(jid, None)
        return
    roles, users = set(data.roles), set(data.users)
    accounts = {r["id"]: r["role"] for r in c.execute("SELECT id,role FROM owner WHERE enabled=1")}
    if any(uid not in accounts for uid in users):
        raise HTTPException(400, "Choose enabled accounts.")
    if user["role"] == "network":
        if "admin" in roles or any(accounts[uid] == "admin" for uid in users):
            raise HTTPException(403, "Network users cannot restrict administrators.")
        users.add(user["id"])
    else:
        users.add(user["id"])
    c.execute("INSERT OR REPLACE INTO job_access VALUES(?,?,?,?)",
              (jid, json.dumps(sorted(roles)), json.dumps(sorted(users)), user["role"]))
    if policy_cache.get() is not None:
        policy_cache.get().pop(jid, None)
