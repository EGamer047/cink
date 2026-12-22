"""Scheduled recovery archives in a dedicated, non-sync storage directory."""
import os
import re
import tempfile
import time
import uuid
from pathlib import Path

from cryptography.fernet import Fernet
from pydantic import BaseModel, Field
from typing import Literal

from .maintenance import copy_database, stamp_backup
from . import backup_crypto

ARCHIVE = re.compile(r"cink-auto-\d{8}T\d{6}Z-[0-9a-f]{12}\.(?:zip|cink)")
DEFAULTS = {"enabled": False, "frequency": "daily", "time": "03:00",
            "weekday": 0, "month_day": 1, "retention": 7}


class BackupSettings(BaseModel):
    enabled: bool = False
    frequency: Literal["daily", "weekly", "monthly"] = "daily"
    time: str = Field(default="03:00", pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    weekday: int = Field(default=0, ge=0, le=6)
    month_day: int = Field(default=1, ge=1, le=28)
    retention: int = Field(default=7, ge=1, le=365)


class BackupChange(BackupSettings):
    password: str = Field(default="", max_length=1024)
    code: str = Field(default="", max_length=64)


def backup_directory(mounts):
    data = Path(os.getenv("APP_DATA_DIR", "/app/data")).resolve()
    path = Path(os.getenv("CINK_BACKUP_DIR", str(data / "backups")))
    if not path.is_absolute():
        raise ValueError("Backup directory must be an absolute path.")
    path = path.resolve()
    if data.is_relative_to(path) or any(path.is_relative_to(m) or m.is_relative_to(path)
                                        for m in mounts.values()):
        raise ValueError("Backup directory must be separate from sync mounts and application data root.")
    return path


def list_archives(directory):
    if not directory.exists():
        return []
    return sorted((p for p in directory.iterdir()
                   if ARCHIVE.fullmatch(p.name) and not p.is_symlink() and p.is_file()),
                  key=lambda p: (p.stat().st_mtime_ns, p.name), reverse=True)


def create_archive(database, cipher, key, directory, retention, bundle):
    # Check the key before exporting it, including after a recovery.
    Fernet(key.encode("ascii")).decrypt(cipher.encrypt(b"check"))
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    name = time.strftime("cink-auto-%Y%m%dT%H%M%SZ-", time.gmtime()) + uuid.uuid4().hex[:12] + ".cink"
    destination = directory / name
    with tempfile.TemporaryDirectory(prefix=".cink-backup-", dir=directory) as tmp:
        stage = Path(tmp)
        snapshot = stage / "cink-backup.sqlite3"
        copy_database(database, snapshot)
        stamp_backup(snapshot, cipher)
        encrypted = stage / "archive.cink"
        encrypted.write_bytes(backup_crypto.encrypt(backup_crypto.recovery_zip(snapshot, key), bundle))
        os.chmod(encrypted, 0o600)
        with encrypted.open("r+b") as f:
            os.fsync(f.fileno())
        os.replace(encrypted, destination)
    # Legacy ZIPs contain plaintext keys and are retained for manual recovery.
    # Never remove them as a side effect of creating an encrypted backup.
    for old in [p for p in list_archives(directory) if p.suffix == ".cink"][retention:]:
        old.unlink(missing_ok=True)
    return destination
