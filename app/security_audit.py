"""Bounded security event records. Request bodies and identifiers are never stored."""
import time

from .database import connect


def action(method, path):
    if method not in ('POST', 'PUT', 'DELETE', 'PATCH'):
        return None
    exact = {
        '/api/auth/login': 'login', '/api/auth/mfa': 'mfa_login',
        '/api/auth/logout': 'logout', '/api/auth/password': 'password_change',
        '/api/auth/username': 'username_change', '/api/auth/devices/revoke': 'device_revoke',
        '/api/auth/mfa/setup': 'mfa_setup', '/api/auth/mfa/confirm': 'mfa_enable',
        '/api/auth/mfa/disable': 'mfa_disable', '/api/settings/restore': 'database_restore',
        '/api/settings/backup': 'backup_export', '/api/settings/recovery-export': 'recovery_export',
        '/api/settings/backups/download': 'backup_download',
        '/api/connections': 'connection_change',
        '/api/ssh/approve': 'ssh_host_approval',
        '/api/settings/critical-verification': 'verification_settings',
        '/api/settings/backups': 'backup_settings',
        '/api/settings/backups/run': 'backup_create',
        '/api/settings/backup-password': 'backup_password_change',
    }
    if path in exact:
        return exact[path]
    if path == "/api/users" and method == "POST":
        return "user_create"
    if path.startswith("/api/users/"):
        parts = path.removeprefix("/api/users/").split("/")
        if parts[0].isdigit():
            if len(parts) == 1 and method in ("PATCH", "DELETE"):
                return "user_update" if method == "PATCH" else "user_delete"
            if parts[1:] == ["password"] and method == "POST":
                return "user_password_reset"
            if parts[1:] == ["mfa", "reset"] and method == "POST":
                return "user_mfa_reset"
    if path.startswith('/api/connections/') and path.count('/') == 3 and method in ('PUT', 'DELETE'):
        return 'connection_change'
    if path.startswith('/api/file-manager/'):
        return 'file_operation'
    return None


def record(database, event, status):
    with connect(database) as c:
        c.execute('CREATE TABLE IF NOT EXISTS security_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, action TEXT NOT NULL, status INTEGER NOT NULL)')
        c.execute('INSERT INTO security_audit(ts,action,status) VALUES(?,?,?)', (time.time(), event, status))
        c.execute('DELETE FROM security_audit WHERE id NOT IN (SELECT id FROM security_audit ORDER BY id DESC LIMIT 5000)')
