"""Consistent SQLite backups and isolated, non-overwriting restores."""
import argparse
import json
import os
import sqlite3
import tempfile
import uuid
import base64
from zoneinfo import ZoneInfo
from contextlib import closing
from pathlib import Path

from cryptography.fernet import Fernet
from .database import initialize

KEY_CHECK = b"Cink database recovery key v1"
TABLE_NAMES = {"connections", "jobs", "runs", "state", "preferences", "app_events",
               "directories", "owner", "sessions", "auth_attempts", "trusted_devices", "sqlite_sequence", "failed_files", "two_way_state", "remote_sync_state", "security_audit", "user_login_events",
               "automation_tokens", "job_dependencies", "notification_deliveries", "job_notice_types", "job_revisions", "job_access", "resource_access"}


def stamp_backup(path, cipher):
    with closing(sqlite3.connect(path)) as c, c:
        c.execute("INSERT OR REPLACE INTO preferences VALUES(?,?)",
                  ("recovery_key_check", cipher.encrypt(KEY_CHECK).decode()))


def validate_recovery_key(path, cipher):
    from cryptography.fernet import InvalidToken
    with closing(sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)) as c:
        objects = c.execute("SELECT type,name,sql FROM sqlite_master").fetchall()
        if any(t in ("trigger", "view") or (sql and "CREATE VIRTUAL TABLE" in sql.upper())
               or (t == "table" and name not in TABLE_NAMES) for t, name, sql in objects):
            raise ValueError("Unsupported database structure.")
        if not {"jobs", "connections", "runs", "preferences"} <= {n for t, n, _ in objects if t == "table"}:
            raise ValueError("Not a Cink database.")
        row = c.execute("SELECT value FROM preferences WHERE key='recovery_key_check'").fetchone()
        if row:
            try:
                if cipher.decrypt(row[0].encode()) != KEY_CHECK:
                    raise ValueError("Incorrect credential key.")
            except (InvalidToken, TypeError):
                raise ValueError("Incorrect credential key.") from None
        else:
            # Older snapshots can be verified when they contain encrypted credentials.
            tokens = [r[0] for r in c.execute("SELECT password FROM connections") if r[0]]
            if "owner" in {n for t, n, _ in objects if t == "table"}:
                tokens.extend(v for row in c.execute("SELECT totp_secret,pending_secret FROM owner")
                              for v in row if v)
            notice = c.execute("SELECT value FROM preferences WHERE key='notifications'").fetchone()
            if notice:
                tokens.append(json.loads(notice[0]))
            if not tokens:
                raise ValueError("Legacy backup has no credentials to verify its key.")
            try:
                for token in tokens:
                    cipher.decrypt(token.encode())
            except (InvalidToken, AttributeError):
                raise ValueError("Incorrect credential key.") from None


def prepare_recovery(source, data_dir, key):
    """Stage a verified database/key pair without touching the active generation."""
    cipher = Fernet(key.encode("ascii"))
    validate_recovery_key(source, cipher)
    root = Path(data_dir) / "recovery"
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    name = str(uuid.uuid4())
    generation = root / name
    generation.mkdir(mode=0o700)
    try:
        key_file = generation / "credential_key"
        with key_file.open("x", encoding="ascii") as f:
            os.chmod(key_file, 0o600)
            f.write(key)
            f.flush()
            os.fsync(f.fileno())
        database = generation / "sync.sqlite3"
        restore_isolated(source, database, key_file)
        with closing(sqlite3.connect(database)) as c:
            owner = c.execute("SELECT username,password_hash FROM owner WHERE id=1").fetchone()
            if not owner or not owner[0] or len(base64.b64decode(owner[1], validate=True)) != 48:
                raise ValueError("The backup does not contain a valid owner account.")
            zone = c.execute("SELECT value FROM preferences WHERE key='timezone'").fetchone()
            if zone:
                try:
                    ZoneInfo(json.loads(zone[0]))
                except (KeyError, TypeError):
                    raise ValueError("The backup contains an invalid time zone.") from None
        stamp_backup(database, cipher)
        os.chmod(database, 0o600)
        return generation, cipher
    except BaseException:
        import shutil
        shutil.rmtree(generation)
        raise


def activate_recovery(data_dir, generation):
    pointer = Path(data_dir) / "active-recovery"
    temporary = pointer.with_name("active-recovery-" + uuid.uuid4().hex)
    try:
        with temporary.open("x", encoding="ascii") as f:
            os.chmod(temporary, 0o600)
            f.write(generation.name)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temporary, pointer)
    finally:
        temporary.unlink(missing_ok=True)


def copy_database(source, destination):
    source, destination = Path(source).resolve(), Path(destination).resolve()
    if source == destination:
        raise ValueError("Source and destination must differ.")
    # Exclusive creation protects existing files, including the active database.
    with source.open("rb"):
        pass
    with destination.open("xb"):
        pass
    try:
        with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as src:
            with closing(sqlite3.connect(destination)) as dst:
                src.backup(dst)
                if dst.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise ValueError("Database integrity check failed.")
    except BaseException:
        destination.unlink(missing_ok=True)
        raise


def restore_isolated(source, destination, key_file):
    cipher = Fernet(Path(key_file).read_text(encoding="ascii").strip().encode("ascii"))
    destination = Path(destination).resolve()
    if destination.exists():
        raise FileExistsError("Restore destination already exists.")
    with tempfile.TemporaryDirectory(prefix="cink-restore-") as directory:
        staged = Path(directory) / "restored.sqlite3"
        copy_database(source, staged)
        with closing(sqlite3.connect(staged)) as c:
            tables = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not {"jobs", "connections", "runs", "preferences"} <= tables:
                raise ValueError("Not a Cink database.")
        # Migrate and verify secrets on the isolated copy only.
        initialize(staged, cipher)
        with closing(sqlite3.connect(staged)) as c:
            with c:
                c.execute("DELETE FROM sessions")
                c.execute("DELETE FROM trusted_devices")
                c.execute("DELETE FROM auth_attempts")
                c.execute("UPDATE owner SET pending_secret=NULL,pending_until=NULL WHERE id=1")
        copy_database(staged, destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    backup = sub.add_parser("backup")
    restore = sub.add_parser("restore")
    for command in (backup, restore):
        command.add_argument("--source", required=True, type=Path)
        command.add_argument("--output", required=True, type=Path)
    restore.add_argument("--key-file", required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.action == "backup":
            copy_database(args.source, args.output)
        else:
            restore_isolated(args.source, args.output, args.key_file)
    except (OSError, ValueError, RuntimeError, sqlite3.Error) as error:
        parser.exit(1, f"Maintenance failed: {error}\n")
    print("Completed:", args.output)


if __name__ == "__main__":
    main()
