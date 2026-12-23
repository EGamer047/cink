"""Read-only diagnostics. No provider connections or file writes are performed."""
import shutil

from . import backups


def report(connection, mounts, scheduler_running, version):
    try:
        database_ok = connection.execute("PRAGMA quick_check").fetchone()[0] == "ok"
    except Exception:
        database_ok = False
    storage = []
    for name, path in mounts.items():
        try:
            usage = shutil.disk_usage(path) if path.is_dir() else None
            storage.append({"name": name, "available": bool(usage),
                            "free": usage.free if usage else None, "total": usage.total if usage else None})
        except OSError:
            storage.append({"name": name, "available": False, "free": None, "total": None})
    try:
        archives = backups.list_archives(backups.backup_directory(mounts))
        newest = archives[0].stat().st_mtime if archives else None
        backup_ok = True
    except (OSError, ValueError):
        newest, backup_ok = None, False
    return {"version": version, "database_ok": database_ok, "scheduler_running": bool(scheduler_running),
            "mounts": storage, "backup_directory_ok": backup_ok, "latest_backup": newest}
