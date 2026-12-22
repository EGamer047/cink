"""Single-owner authentication, sessions and TOTP helpers."""
import base64
import hashlib
import hmac
import json
import re
import secrets
import struct
import time

SESSION_SECONDS = 12 * 3600


def password_hash(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=16384, r=8, p=1, dklen=32)
    return base64.b64encode(salt + digest).decode()


def verify_password(password, encoded):
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) != 48 or len(password) > 1024:
            return False
        digest = hashlib.scrypt(password.encode(), salt=raw[:16], n=16384, r=8, p=1, dklen=32)
        return hmac.compare_digest(digest, raw[16:])
    except (ValueError, TypeError):
        return False


def validate_identity(username, password):
    if not re.fullmatch(r"[A-Za-z0-9_.-]{3,64}", username):
        raise ValueError("Use 3–64 letters, numbers, dots, underscores or hyphens for the username.")
    if not 12 <= len(password) <= 1024 or password.lower() == "admin":
        raise ValueError("Use a password of at least 12 characters.")


def initialize_auth(c):
    c.execute("""CREATE TABLE owner (
        id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL,
        password_hash TEXT NOT NULL, must_change INTEGER NOT NULL,
        totp_secret TEXT, totp_step INTEGER DEFAULT -1, pending_secret TEXT,
        pending_until REAL, recovery TEXT DEFAULT '[]')""")
    c.execute("""CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY, purpose TEXT NOT NULL, expires REAL NOT NULL)""")
    c.execute("""CREATE TABLE auth_attempts (
        key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires REAL NOT NULL)""")
    c.execute("INSERT INTO owner(id,username,password_hash,must_change) VALUES(1,'admin',?,1)",
              (password_hash("admin"),))


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def issue(c, purpose="session", user_id=1):
    token = secrets.token_urlsafe(32)
    now = time.time()
    c.execute("DELETE FROM sessions WHERE expires<=?", (now,))
    c.execute("INSERT INTO sessions(token_hash,purpose,expires,last_activity,user_id) VALUES(?,?,?,?,?)",
              (token_hash(token), purpose, now + (SESSION_SECONDS if purpose == "session" else 300), now, user_id))
    return token


def session(c, token):
    if not token or len(token) > 128:
        return None
    now = time.time()
    row = c.execute("SELECT purpose,last_activity,user_id FROM sessions WHERE token_hash=? AND expires>?",
                    (token_hash(token), now)).fetchone()
    if row and row["purpose"] == "session":
        minutes = idle_minutes(c)
        if minutes and (row["last_activity"] or 0) + minutes*60 <= now:
            return None
    return row


def idle_minutes(c):
    row = c.execute("SELECT value FROM preferences WHERE key='idle_minutes'").fetchone()
    return int(json.loads(row["value"])) if row else 5


def totp(secret, step):
    key = base64.b32decode(secret, casefold=True)
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[offset:offset+4])[0] & 0x7fffffff) % 1000000:06}"


def verify_totp(secret, code, last=-1, now=None):
    if not re.fullmatch(r"\d{6}", code or ""):
        return None
    step = int((time.time() if now is None else now) // 30)
    for candidate in (step, step-1, step+1):
        if candidate > last and hmac.compare_digest(totp(secret, candidate), code):
            return candidate
    return None


def new_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode()
