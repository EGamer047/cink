"""Container configuration. Read secrets only during application startup."""
import os
import uuid
from pathlib import Path

from cryptography.fernet import Fernet


def recovery_directory(data):
    pointer = data / "active-recovery"
    if not pointer.exists():
        return None
    try:
        name = pointer.read_text(encoding="ascii").strip()
        if str(uuid.UUID(name)) != name:
            raise ValueError()
        return data / "recovery" / name
    except (ValueError, OSError, UnicodeError):
        raise RuntimeError("Invalid active recovery pointer.") from None


def credential_key(data=None):
    data = data or Path(os.getenv("APP_DATA_DIR", "/app/data")).resolve()
    recovery = recovery_directory(data)
    if recovery:
        return (recovery / "credential_key").read_text(encoding="ascii").strip()
    key_file = Path(os.getenv("CREDENTIAL_KEY_FILE", "/run/secrets/credential_key"))
    key = os.getenv("CREDENTIAL_KEY")
    if not key:
        try:
            key = key_file.read_text(encoding="ascii").strip()
        except (OSError, UnicodeError):
            raise RuntimeError("Provide a readable CREDENTIAL_KEY_FILE.") from None
    return key


def load_config():
    data = Path(os.getenv("APP_DATA_DIR", "/app/data")).resolve()
    key_file = Path(os.getenv("CREDENTIAL_KEY_FILE", "/run/secrets/credential_key"))
    key = credential_key(data)
    try:
        cipher = Fernet(key.encode("ascii"))
    except (ValueError, TypeError):
        raise RuntimeError("Credential key must be a valid Fernet key.") from None

    mounts = {}
    for entry in os.getenv("SYNC_MOUNTS", "/mnt/media,/mnt/downloads").split(","):
        if not entry.strip():
            continue
        path = Path(entry.strip())
        if not path.is_absolute() or path.is_symlink():
            raise RuntimeError("Use absolute, non-symlink mount paths.")
        root = path.resolve()
        if not root.name or root.name in mounts:
            raise RuntimeError("Mounts require unique, non-empty folder names.")
        if data.is_relative_to(root) or root.is_relative_to(data) or key_file.resolve().is_relative_to(root):
            raise RuntimeError("Keep application data and secrets outside sync mounts.")
        mounts[root.name] = root
    if not mounts:
        raise RuntimeError("Configure at least one sync mount.")
    recovery = recovery_directory(data)
    return (recovery or data) / "sync.sqlite3", mounts, cipher
