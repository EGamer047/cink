"""Administrative account management. All mutations revoke affected sessions."""
import json
import sqlite3
from typing import Literal
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from . import auth, onboarding
from .auth_routes import COOKIE, owner_state

Role = Literal["general", "network", "admin"]


class CreateUser(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=1024)
    role: Role = "general"
    force_mfa: bool = False


class UpdateUser(BaseModel):
    role: Role | None = None
    enabled: bool | None = None
    force_mfa: bool | None = None


class ResetPassword(BaseModel):
    password: str = Field(max_length=1024)


def describe(row, avatar=None):
    return {"id": row["id"], "username": row["username"], "role": row["role"],
            "enabled": bool(row["enabled"]), "mfa_enabled": bool(row["totp_secret"]),
            "force_mfa": bool(row["force_mfa"]), "must_change": bool(row["must_change"]),
            "last_login": row["last_login"], "failed_attempts": row["failed_attempts"],
            "avatar": avatar}


def router(get_db):
    routes = APIRouter(prefix="/api/users")

    def admin(c, request):
        state = owner_state(c, request.cookies.get(COOKIE))
        if not state or state[1] != "session" or state[0]["role"] != "admin":
            raise HTTPException(403, "Administrator access required.")
        return state[0]["id"]

    def target(c, uid):
        row = c.execute("SELECT * FROM owner WHERE id=?", (uid,)).fetchone()
        if not row: raise HTTPException(404, "User not found.")
        return row

    def revoke(c, uid):
        c.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        c.execute("DELETE FROM trusted_devices WHERE user_id=?", (uid,))

    @routes.get("")
    def list_users(request: Request):
        with get_db() as c:
            admin(c, request)
            def avatar(uid):
                key = "avatar" if uid == 1 else f"avatar:{uid}"
                row = c.execute("SELECT value FROM preferences WHERE key=?", (key,)).fetchone()
                try: return json.loads(row["value"]) if row else None
                except (ValueError, TypeError): return None
            return {"users": [describe(r, avatar(r["id"])) for r in c.execute("SELECT * FROM owner ORDER BY id")]}

    @routes.get("/login-history")
    def history(request: Request):
        with get_db() as c:
            admin(c, request)
            return {"events": [dict(r) for r in c.execute(
                "SELECT user_id,username,ts,status FROM user_login_events ORDER BY id DESC LIMIT 500")]}

    @routes.post("")
    def create(data: CreateUser, request: Request):
        try: auth.validate_identity(data.username, data.password)
        except ValueError as exc: raise HTTPException(400, str(exc)) from None
        with get_db() as c:
            admin(c, request)
            try:
                cur = c.execute("""INSERT INTO owner(username,password_hash,must_change,role,force_mfa)
                    VALUES(?,?,1,?,?)""", (data.username, auth.password_hash(data.password), data.role, data.force_mfa))
            except sqlite3.IntegrityError:
                raise HTTPException(409, "Username already exists.") from None
            return describe(target(c, cur.lastrowid))

    @routes.patch("/{uid}")
    def update(uid: int, data: UpdateUser, request: Request):
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            actor = admin(c, request)
            row = target(c, uid)
            if uid == actor and (data.enabled is False or (data.role and data.role != "admin")):
                raise HTTPException(400, "You cannot disable or demote your own account.")
            if uid == 1 and (data.enabled is False or (data.role and data.role != "admin")):
                raise HTTPException(400, "The original administrator must remain enabled.")
            values = data.model_dump(exclude_none=True)
            if values:
                c.execute("UPDATE owner SET " + ",".join(k+"=?" for k in values) + " WHERE id=?",
                          (*values.values(), uid))
                if uid != actor: revoke(c, uid)
            return describe(target(c, uid))

    @routes.delete("/{uid}")
    def delete(uid: int, request: Request):
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            actor = admin(c, request)
            target(c, uid)
            if uid in (1, actor): raise HTTPException(400, "Cannot delete this administrator.")
            revoke(c, uid)
            c.execute("DELETE FROM owner WHERE id=?", (uid,))
            c.execute("DELETE FROM preferences WHERE key IN (?,?,?,?,?)", (f"profile:{uid}", f"avatar:{uid}", f"theme:{uid}", f"onboarding:{uid}", f"shortcuts:{uid}"))
        return {"status": "deleted"}

    @routes.post("/{uid}/onboarding/reset")
    def reset_onboarding(uid: int, request: Request):
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            admin(c, request)
            target(c, uid)
            onboarding.reset(c, uid)
        return {"status": "reset"}

    @routes.post("/{uid}/password")
    def password(uid: int, data: ResetPassword, request: Request):
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            admin(c, request)
            row = target(c, uid)
            if len(data.password) < 6:
                raise HTTPException(400, "Use a temporary password of at least 6 characters.")
            c.execute("UPDATE owner SET password_hash=?,must_change=1 WHERE id=?",
                      (auth.password_hash(data.password), uid))
            revoke(c, uid)
        return {"status": "reset"}

    @routes.post("/{uid}/mfa/reset")
    def reset_mfa(uid: int, request: Request):
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            admin(c, request)
            target(c, uid)
            c.execute("""UPDATE owner SET totp_secret=NULL,totp_step=-1,pending_secret=NULL,
                pending_until=NULL,recovery='[]',force_mfa=1 WHERE id=?""", (uid,))
            revoke(c, uid)
        return {"status": "reset"}

    return routes
