"""Authentication endpoints for the single Cink owner."""
import json
import base64
import io
import os
import secrets
import threading
import time
from urllib.parse import quote, urlencode

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
import qrcode
from qrcode.image.svg import SvgPathImage
from . import auth

COOKIE = "cink_session"
DEVICE_COOKIE = "cink_trusted_device"
ATTEMPT_LOCK = threading.Lock()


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
    owner = c.execute("SELECT * FROM owner WHERE id=1").fetchone()
    return owner, session["purpose"]


def public(owner, purpose="session"):
    return {"authenticated": purpose == "session", "mfa_required": purpose == "mfa",
            "username": owner["username"] if purpose == "session" else None,
            "must_change": bool(owner["must_change"]) if purpose == "session" else False,
            "mfa_enabled": bool(owner["totp_secret"]) if purpose == "session" else False}


def cookie_response(request, data, token=None, clear=False, purpose="session"):
    response = JSONResponse(data, headers={"Cache-Control": "no-store"})
    secure = request.url.scheme == "https" or os.getenv("CINK_SECURE_COOKIE", "").lower() in ("1", "true")
    if token:
        response.set_cookie(COOKIE, token, httponly=True, secure=secure, samesite="strict",
                            max_age=auth.SESSION_SECONDS if purpose == "session" else 300, path="/")
    if clear:
        response.delete_cookie(COOKIE, path="/", secure=secure, httponly=True, samesite="strict")
    return response


def trusted_device(c, request):
    token = request.cookies.get(DEVICE_COOKIE, "")
    return bool(token and len(token) <= 128 and c.execute(
        "SELECT 1 FROM trusted_devices WHERE token_hash=? AND expires>?",
        (auth.token_hash(token), time.time())).fetchone())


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
    with get_db() as c:
        c.execute("DELETE FROM auth_attempts WHERE key IN (?, ?)", key)


def check_code(c, owner, code, cipher):
    if not owner["totp_secret"]:
        return False
    secret = cipher.decrypt(owner["totp_secret"].encode()).decode()
    step = auth.verify_totp(secret, code, owner["totp_step"])
    if step is not None:
        c.execute("UPDATE owner SET totp_step=? WHERE id=1", (step,))
        return True
    hashes = json.loads(owner["recovery"])
    digest = auth.token_hash(code)
    if digest in hashes:
        hashes.remove(digest)
        c.execute("UPDATE owner SET recovery=? WHERE id=1", (json.dumps(hashes),))
        return True
    return False


def router(get_db, get_cipher):
    routes = APIRouter(prefix="/api/auth")

    @routes.get("/session")
    def session(request: Request):
        with get_db() as c:
            state = owner_state(c, request.cookies.get(COOKIE))
        data = public(*state) if state else {"authenticated": False, "mfa_required": False}
        return cookie_response(request, data)

    @routes.post("/login")
    def login(data: Login, request: Request):
        key = throttle(get_db, request)
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            owner = c.execute("SELECT * FROM owner WHERE id=1").fetchone()
            valid = auth.verify_password(data.password, owner["password_hash"])
            if not valid or data.username != owner["username"]:
                raise HTTPException(401, "Invalid username or password.")
            purpose = "mfa" if owner["totp_secret"] and not trusted_device(c, request) else "session"
            old = request.cookies.get(COOKIE)
            if old:
                c.execute("DELETE FROM sessions WHERE token_hash=?", (auth.token_hash(old),))
            token = auth.issue(c, purpose)
        clear_attempts(get_db, key)
        return cookie_response(request, public(owner, purpose), token, purpose=purpose)

    @routes.post("/mfa")
    def mfa(data: Code, request: Request):
        key = throttle(get_db, request, "mfa")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            state = owner_state(c, request.cookies.get(COOKIE))
            if not state or state[1] != "mfa" or not check_code(c, state[0], data.code, get_cipher()):
                raise HTTPException(401, "Invalid or expired verification code.")
            c.execute("DELETE FROM sessions WHERE token_hash=?",
                      (auth.token_hash(request.cookies[COOKIE]),))
            token = auth.issue(c)
            device = None
            if data.remember_device:
                device = secrets.token_urlsafe(32)
                c.execute("DELETE FROM trusted_devices WHERE expires<=?", (time.time(),))
                c.execute("INSERT INTO trusted_devices VALUES(?,?)",
                          (auth.token_hash(device), time.time()+14*86400))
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
            c.execute("UPDATE owner SET username=?,password_hash=?,must_change=0 WHERE id=1",
                      (data.username, auth.password_hash(data.password)))
            c.execute("DELETE FROM sessions")
            c.execute("DELETE FROM trusted_devices")
            token = auth.issue(c)
            owner = c.execute("SELECT * FROM owner WHERE id=1").fetchone()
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
            c.execute("UPDATE owner SET username=? WHERE id=1", (data.username,))
            c.execute("DELETE FROM sessions WHERE token_hash<>?", (auth.token_hash(request.cookies[COOKIE]),))
            owner = c.execute("SELECT * FROM owner WHERE id=1").fetchone()
        clear_attempts(get_db, key)
        return cookie_response(request, public(owner))

    @routes.post("/devices/revoke")
    def revoke_devices(request: Request):
        with get_db() as c:
            c.execute("DELETE FROM trusted_devices")
        response = cookie_response(request, {"status": "revoked"})
        response.delete_cookie(DEVICE_COOKIE, path="/", httponly=True, samesite="strict")
        return response

    @routes.post("/mfa/setup")
    def setup(data: Reauthenticate, request: Request):
        key = throttle(get_db, request, "mfa-settings")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            owner = c.execute("SELECT * FROM owner WHERE id=1").fetchone()
            if not auth.verify_password(data.password, owner["password_hash"]) or owner["totp_secret"]:
                raise HTTPException(400, "Check your password and MFA status.")
            secret = auth.new_secret()
            encrypted = get_cipher().encrypt(secret.encode()).decode()
            c.execute("UPDATE owner SET pending_secret=?,pending_until=? WHERE id=1",
                      (encrypted, time.time()+600))
        clear_attempts(get_db, key)
        uri = "otpauth://totp/" + quote("Cink:" + owner["username"], safe="") + "?" + urlencode(
            {"secret": secret, "issuer": "Cink"})
        image = qrcode.make(uri, image_factory=SvgPathImage, box_size=6, border=4)
        buffer = io.BytesIO()
        image.save(buffer)
        qr = "data:image/svg+xml;base64," + base64.b64encode(buffer.getvalue()).decode()
        return cookie_response(request, {"secret": secret, "uri": uri, "qr": qr})

    @routes.post("/mfa/confirm")
    def confirm(data: Code, request: Request):
        key = throttle(get_db, request, "mfa-settings")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            owner = c.execute("SELECT * FROM owner WHERE id=1").fetchone()
            if not owner["pending_secret"] or (owner["pending_until"] or 0) < time.time():
                raise HTTPException(400, "Start MFA setup again.")
            secret = get_cipher().decrypt(owner["pending_secret"].encode()).decode()
            step = auth.verify_totp(secret, data.code)
            if step is None:
                raise HTTPException(400, "Invalid verification code.")
            codes = [secrets.token_hex(8) for _ in range(8)]
            c.execute("""UPDATE owner SET totp_secret=pending_secret,totp_step=?,
                pending_secret=NULL,pending_until=NULL,recovery=? WHERE id=1""",
                      (step, json.dumps([auth.token_hash(code) for code in codes])))
            c.execute("DELETE FROM sessions WHERE token_hash<>?",
                      (auth.token_hash(request.cookies[COOKIE]),))
        clear_attempts(get_db, key)
        return cookie_response(request, {"status": "enabled", "recovery_codes": codes})

    @routes.post("/mfa/disable")
    def disable(data: Reauthenticate, request: Request):
        key = throttle(get_db, request, "mfa-settings")
        with get_db() as c:
            c.execute("BEGIN IMMEDIATE")
            owner = c.execute("SELECT * FROM owner WHERE id=1").fetchone()
            if not auth.verify_password(data.password, owner["password_hash"]) or not check_code(c, owner, data.code, get_cipher()):
                raise HTTPException(400, "Invalid password or verification code.")
            c.execute("UPDATE owner SET totp_secret=NULL,totp_step=-1,recovery='[]' WHERE id=1")
            c.execute("DELETE FROM trusted_devices")
            c.execute("DELETE FROM sessions WHERE token_hash<>?", (auth.token_hash(request.cookies[COOKIE]),))
        clear_attempts(get_db, key)
        return cookie_response(request, {"status": "disabled"})

    return routes
