"""Consistent SQLite backups and isolated, non-overwriting restores."""
import argparse
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

from cryptography.fernet import Fernet
from .database import initialize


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
