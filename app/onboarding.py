"""Per-account onboarding progress with reset-safe revisions."""
import json
import uuid
from typing import Literal
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

SECTIONS = {"dashboard", "sync", "directories", "sources", "files", "settings", "users"}


class ProgressUpdate(BaseModel):
    revision: str = Field(max_length=64)
    disabled: bool = False
    seen: list[Literal["dashboard", "sync", "directories", "sources", "files", "settings", "users"]] = Field(default_factory=list, max_length=7)


def load(c, uid):
    row = c.execute("SELECT value FROM preferences WHERE key=?", (f"onboarding:{uid}",)).fetchone()
    if row:
        try:
            value = json.loads(row["value"])
            if isinstance(value, dict) and "revision" in value:
                return value
        except (ValueError, TypeError):
            pass
    return {"revision": "initial", "disabled": False, "seen": []}


def save(c, uid, value):
    c.execute("INSERT OR REPLACE INTO preferences(key,value) VALUES(?,?)",
              (f"onboarding:{uid}", json.dumps(value)))


def reset(c, uid):
    value = {"revision": uuid.uuid4().hex, "disabled": False, "seen": []}
    save(c, uid, value)
    return value


def router(get_db):
    routes = APIRouter(prefix="/api/onboarding")

    @routes.get("")
    def get_progress(request: Request):
        with get_db() as c:
            return load(c, request.state.user["id"])

    @routes.put("")
    def update(data: ProgressUpdate, request: Request):
        uid = request.state.user["id"]
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            current = load(c, uid)
            if data.revision != current["revision"]:
                raise HTTPException(409, "Tutorial progress was reset. Reload to continue.")
            value = {"revision": current["revision"], "disabled": data.disabled,
                     "seen": list(dict.fromkeys(data.seen))}
            save(c, uid, value)
            return value

    return routes
