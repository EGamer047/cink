"""Authentication endpoints for the single Cink owner."""
import json
import base64
import io
import os
import secrets
import sqlite3
import threading
import time
from urllib.parse import quote, urlencode

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
import qrcode
from qrcode.image.svg import SvgPathFillImage
from . import auth

COOKIE = "cink_session"
DEVICE_COOKIE = "cink_trusted_device"
ATTEMPT_LOCK = threading.Lock()
DUMMY_HASH = auth.password_hash(secrets.token_urlsafe(32))


class Login(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=1024)


class Code(BaseModel):
    code: str = Field(max_length=64)
    remember_device: bool = False


class UsernameChange(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=1024)


class PasswordChange(BaseModel):
    current_password: str = Field(max_length=1024)
    username: str = Field(max_length=64)
    password: str = Field(max_length=1024)


class Reauthenticate(BaseModel):
    password: str = Field(default="", max_length=1024)
    code: str = Field(default="", max_length=64)


def owner_state(c, token):
    session = auth.session(c, token)
    if not session:
        return None
    owner = c.execute("SELECT * FROM owner WHERE id=? AND enabled=1", (session["user_id"],)).fetchone()
    if not owner:
        return None
    return owner, session["purpose"]


def public(owner, purpose="session"):
    return {"authenticated": purpose == "session", "mfa_required": purpose == "mfa",
            "username": owner["username"] if purpose == "session" else None,
            "must_change": bool(owner["must_change"]) if purpose == "session" else False,
            "mfa_enabled": bool(owner["totp_secret"]) if purpose == "session" else False,
            "role": owner["role"] if purpose == "session" else None,
            "user_id": owner["id"] if purpose == "session" else None,
            "force_mfa": bool(owner["force_mfa"] and not owner["totp_secret"]) if purpose == "session" else False}


def cookie_response(request, data, token=None, clear=False, purpose="session"):
    response = JSONResponse(data, headers={"Cache-Control": "no-store"})
    secure = request.url.scheme == "https" or os.getenv("CINK_SECURE_COOKIE", "").lower() in ("1", "true")
    if token:
        response.set_cookie(COOKIE, token, httponly=True, secure=secure, samesite="strict",
                            max_age=auth.SESSION_SECONDS if purpose == "session" else 300, path="/")
    if clear:
        response.delete_cookie(COOKIE, path="/", secure=secure, httponly=True, samesite="strict")
    return response


def trusted_device(c, request, user_id):
    token = request.cookies.get(DEVICE_COOKIE, "")
    return bool(token and len(token) <= 128 and c.execute(
        "SELECT 1 FROM trusted_devices WHERE token_hash=? AND expires>? AND user_id=?",
        (auth.token_hash(token), time.time(), user_id)).fetchone())


def throttle(get_db, request, scope="login"):
    # Persist limits across restarts. Hash addresses before storing them.
    key = auth.token_hash(scope + ":" + (request.client.host if request.client else "unknown"))
    global_key = "global:" + scope
    now = time.time()
    with ATTEMPT_LOCK, get_db() as c:
        c.execute("BEGIN IMMEDIATE")
        c.execute("DELETE FROM auth_attempts WHERE expires<=?", (now,))
        for k, limit in ((key, 10), (global_key, 100)):
            row = c.execute("SELECT count,expires FROM auth_attempts WHERE key=?", (k,)).fetchone()
            if row and row["count"] >= limit:
                raise HTTPException(429, "Too many attempts. Try again in five minutes.")
            c.execute("""INSERT INTO auth_attempts VALUES(?,1,?)
                ON CONFLICT(key) DO UPDATE SET count=count+1""", (k, now+300))
    return key, global_key


def clear_attempts(get_db, key):
    local_key, global_key = key
    with ATTEMPT_LOCK, get_db() as c:
        c.execute("BEGIN IMMEDIATE")
        c.execute("DELETE FROM auth_attempts WHERE key=?", (local_key,))
        # Remove only this successful request from the global window. Other
        # clients' failed attempts must survive a valid sign-in.
        c.execute("DELETE FROM auth_attempts WHERE key=? AND count=1", (global_key,))
        c.execute("UPDATE auth_attempts SET count=count-1 WHERE key=? AND count>1", (global_key,))


def login_event(c, owner, username, status):
    c.execute("INSERT INTO user_login_events(user_id,username,ts,status) VALUES(?,?,?,?)",
              (owner["id"] if owner else None, username, time.time(), status))
    c.execute("DELETE FROM user_login_events WHERE id NOT IN (SELECT id FROM user_login_events ORDER BY id DESC LIMIT 5000)")


def check_code(c, owner, code, cipher):
    if not owner["totp_secret"]:
        return False
    secret = cipher.decrypt(owner["totp_secret"].encode()).decode()
    step = auth.verify_totp(secret, code, owner["totp_step"])
    if step is not None:
        c.execute("UPDATE owner SET totp_step=? WHERE id=?", (step, owner["id"]))
        return True
    hashes = json.loads(owner["recovery"])
    digest = auth.token_hash(code)
    if digest in hashes:
        hashes.remove(digest)
        c.execute("UPDATE owner SET recovery=? WHERE id=?", (json.dumps(hashes), owner["id"]))
        return True
    return False


def router(get_db, get_cipher, get_version=lambda: ""):
    routes = APIRouter(prefix="/api/auth")

    @routes.get("/session")
    def session(request: Request):
        with get_db() as c:
            state = owner_state(c, request.cookies.get(COOKIE))
            data = public(*state) if state else {"authenticated": False, "mfa_required": False}
            if state and state[1] == "session":
                uid = state[0]["id"]
                row = c.execute("SELECT value FROM preferences WHERE key=?", ("avatar" if uid == 1 else f"avatar:{uid}",)).fetchone()
                try: data["avatar"] = json.loads(row["value"]) if row else None
                except (ValueError, TypeError): data["avatar"] = None
                data["version"] = get_version()
        return cookie_response(request, data)

    @routes.post("/login")
    def login(data: Login, request: Request):
        key = throttle(get_db, request)
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            owner = c.execute("SELECT * FROM owner WHERE username=?", (data.username,)).fetchone()
            valid = auth.verify_password(data.password, owner["password_hash"] if owner else DUMMY_HASH)
            if not valid or not owner:
                if owner:
                    c.execute("UPDATE owner SET failed_attempts=failed_attempts+1 WHERE id=?", (owner["id"],))
                login_event(c, owner, data.username, "failed")
                c.commit()
                raise HTTPException(401, "Invalid username or password.")
            if not owner["enabled"]:
                login_event(c, owner, owner["username"], "disabled")
                c.commit()
                clear_attempts(get_db, key)
                raise HTTPException(403, "This account is disabled. Contact an administrator.")
            purpose = "mfa" if owner["totp_secret"] and not trusted_device(c, request, owner["id"]) else "session"
            old = request.cookies.get(COOKIE)
            if old:
                c.execute("DELETE FROM sessions WHERE token_hash=?", (auth.token_hash(old),))
            token = auth.issue(c, purpose, owner["id"])
            if purpose == "session":
                c.execute("UPDATE owner SET last_login=? WHERE id=?", (time.time(), owner["id"]))
                login_event(c, owner, owner["username"], "success")
        clear_attempts(get_db, key)
        return cookie_response(request, public(owner, purpose), token, purpose=purpose)

    @routes.post("/mfa")
    def mfa(data: Code, request: Request):
        key = throttle(get_db, request, "mfa")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            state = owner_state(c, request.cookies.get(COOKIE))
            if not state or state[1] != "mfa" or not check_code(c, state[0], data.code, get_cipher()):
                if state and state[1] == "mfa":
                    login_event(c, state[0], state[0]["username"], "mfa_failed")
                    c.commit()
                raise HTTPException(401, "Invalid or expired verification code.")
            c.execute("DELETE FROM sessions WHERE token_hash=?",
                      (auth.token_hash(request.cookies[COOKIE]),))
            token = auth.issue(c, user_id=state[0]["id"])
            c.execute("UPDATE owner SET last_login=? WHERE id=?", (time.time(), state[0]["id"]))
            login_event(c, state[0], state[0]["username"], "success")
            device = None
            if data.remember_device:
                device = secrets.token_urlsafe(32)
                c.execute("DELETE FROM trusted_devices WHERE expires<=?", (time.time(),))
                c.execute("INSERT INTO trusted_devices(token_hash,expires,user_id) VALUES(?,?,?)",
                          (auth.token_hash(device), time.time()+14*86400, state[0]["id"]))
        clear_attempts(get_db, key)
        response = cookie_response(request, public(state[0]), token)
        if device:
            response.set_cookie(DEVICE_COOKIE, device, max_age=14*86400, httponly=True,
                                secure=request.url.scheme == "https" or os.getenv("CINK_SECURE_COOKIE", "").lower() in ("1","true"),
                                samesite="strict", path="/")
        return response

    @routes.post("/logout")
    def logout(request: Request):
        with get_db() as c:
            c.execute("DELETE FROM sessions WHERE token_hash=?",
                      (auth.token_hash(request.cookies.get(COOKIE, "")),))
        return cookie_response(request, {"status": "signed out"}, clear=True)

    @routes.post("/activity")
    def activity(request: Request):
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            token = request.cookies.get(COOKIE)
            state = owner_state(c, token)
            if not state or state[1] != "session":
                raise HTTPException(401, "Sign in required.")
            c.execute("UPDATE sessions SET last_activity=? WHERE token_hash=?",
                      (time.time(), auth.token_hash(token)))
        return cookie_response(request, {"status": "active"})

    @routes.post("/password")
    def password(data: PasswordChange, request: Request):
        key = throttle(get_db, request, "password")
        try:
            auth.validate_identity(data.username, data.password)
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            state = owner_state(c, request.cookies.get(COOKIE))
            if not state or state[1] != "session" or not auth.verify_password(data.current_password, state[0]["password_hash"]):
                raise HTTPException(401, "Current password is incorrect.")
            if auth.verify_password(data.password, state[0]["password_hash"]):
                raise HTTPException(400, "Choose a different password.")
            uid = state[0]["id"]
            try:
                c.execute("UPDATE owner SET username=?,password_hash=?,must_change=0 WHERE id=?",
                          (data.username, auth.password_hash(data.password), uid))
            except sqlite3.IntegrityError:
                raise HTTPException(409, "Username already exists.") from None
            c.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
            c.execute("DELETE FROM trusted_devices WHERE user_id=?", (uid,))
            token = auth.issue(c, user_id=uid)
            owner = c.execute("SELECT * FROM owner WHERE id=?", (uid,)).fetchone()
        clear_attempts(get_db, key)
        return cookie_response(request, public(owner), token)

    @routes.post("/username")
    def username(data: UsernameChange, request: Request):
        import re
        key = throttle(get_db, request, "password")
        if not re.fullmatch(r"[A-Za-z0-9_.-]{3,64}", data.username):
            raise HTTPException(400, "Use 3–64 letters, numbers, dots, underscores or hyphens.")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            state = owner_state(c, request.cookies.get(COOKIE))
            if not state or state[1] != "session" or not auth.verify_password(data.password, state[0]["password_hash"]):
                raise HTTPException(401, "Current password is incorrect.")
            uid = state[0]["id"]
            try:
                c.execute("UPDATE owner SET username=? WHERE id=?", (data.username, uid))
            except sqlite3.IntegrityError:
                raise HTTPException(409, "Username already exists.") from None
            c.execute("DELETE FROM sessions WHERE user_id=? AND token_hash<>?", (uid, auth.token_hash(request.cookies[COOKIE])))
            owner = c.execute("SELECT * FROM owner WHERE id=?", (uid,)).fetchone()
        clear_attempts(get_db, key)
        return cookie_response(request, public(owner))

    @routes.post("/devices/revoke")
    def revoke_devices(request: Request):
        with get_db() as c:
            state = owner_state(c, request.cookies.get(COOKIE))
            if not state: raise HTTPException(401, "Sign in required.")
            c.execute("DELETE FROM trusted_devices WHERE user_id=?", (state[0]["id"],))
        response = cookie_response(request, {"status": "revoked"})
        response.delete_cookie(DEVICE_COOKIE, path="/", httponly=True, samesite="strict")
        return response

    @routes.post("/mfa/setup")
    def setup(data: Reauthenticate, request: Request):
        key = throttle(get_db, request, "mfa-settings")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            state = owner_state(c, request.cookies.get(COOKIE))
            if not state: raise HTTPException(401, "Sign in required.")
            owner = state[0]
            if not auth.verify_password(data.password, owner["password_hash"]) or owner["totp_secret"]:
                raise HTTPException(400, "Check your password and MFA status.")
            secret = auth.new_secret()
            encrypted = get_cipher().encrypt(secret.encode()).decode()
            c.execute("UPDATE owner SET pending_secret=?,pending_until=? WHERE id=?",
                      (encrypted, time.time()+600, owner["id"]))
        clear_attempts(get_db, key)
        uri = "otpauth://totp/" + quote("Cink:" + owner["username"], safe="") + "?" + urlencode(
            {"secret": secret, "issuer": "Cink"})
        image = qrcode.make(uri, image_factory=SvgPathFillImage, box_size=6, border=4)
        buffer = io.BytesIO()
        image.save(buffer)
        qr = "data:image/svg+xml;base64," + base64.b64encode(buffer.getvalue()).decode()
        return cookie_response(request, {"secret": secret, "uri": uri, "qr": qr})

    @routes.post("/mfa/confirm")
    def confirm(data: Code, request: Request):
        key = throttle(get_db, request, "mfa-settings")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            state = owner_state(c, request.cookies.get(COOKIE))
            if not state: raise HTTPException(401, "Sign in required.")
            owner = state[0]
            if not owner["pending_secret"] or (owner["pending_until"] or 0) < time.time():
                raise HTTPException(400, "Start MFA setup again.")
            secret = get_cipher().decrypt(owner["pending_secret"].encode()).decode()
            step = auth.verify_totp(secret, data.code)
            if step is None:
                raise HTTPException(400, "Invalid verification code.")
            codes = [secrets.token_hex(8) for _ in range(8)]
            c.execute("""UPDATE owner SET totp_secret=pending_secret,totp_step=?,
                pending_secret=NULL,pending_until=NULL,recovery=? WHERE id=?""",
                      (step, json.dumps([auth.token_hash(code) for code in codes]), owner["id"]))
            c.execute("DELETE FROM sessions WHERE user_id=? AND token_hash<>?",
                      (owner["id"], auth.token_hash(request.cookies[COOKIE])))
        clear_attempts(get_db, key)
        return cookie_response(request, {"status": "enabled", "recovery_codes": codes})

    @routes.post("/mfa/disable")
    def disable(data: Reauthenticate, request: Request):
        key = throttle(get_db, request, "mfa-settings")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            state = owner_state(c, request.cookies.get(COOKIE))
            if not state: raise HTTPException(401, "Sign in required.")
            owner = state[0]
            if owner["force_mfa"]: raise HTTPException(403, "MFA is required for this account.")
            if not auth.verify_password(data.password, owner["password_hash"]) or not check_code(c, owner, data.code, get_cipher()):
                raise HTTPException(400, "Invalid password or verification code.")
            c.execute("UPDATE owner SET totp_secret=NULL,totp_step=-1,recovery='[]' WHERE id=?", (owner["id"],))
            c.execute("DELETE FROM trusted_devices WHERE user_id=?", (owner["id"],))
            c.execute("DELETE FROM sessions WHERE user_id=? AND token_hash<>?", (owner["id"], auth.token_hash(request.cookies[COOKIE])))
        clear_attempts(get_db, key)
        return cookie_response(request, {"status": "disabled"})

    return routes
