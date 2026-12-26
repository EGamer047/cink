"""SQLite storage shared by HTTP handlers and background workers."""
import sqlite3
import time
from contextlib import contextmanager

SCHEMA_VERSION = 29
TABLES = (
    "CREATE TABLE IF NOT EXISTS connections(id TEXT PRIMARY KEY,name TEXT,protocol TEXT,host TEXT,port INTEGER,username TEXT,password TEXT,path TEXT,verify_tls INTEGER DEFAULT 1)",
    "CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,name TEXT,source_type TEXT,source_connection TEXT,source_path TEXT,dest_mount TEXT,dest_path TEXT,enabled INTEGER DEFAULT 1,interval INTEGER DEFAULT 0,cron TEXT DEFAULT '',include_patterns TEXT DEFAULT '',exclude_patterns TEXT DEFAULT '',created REAL)",
    "CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,job_id TEXT,start REAL,end REAL,status TEXT,summary TEXT,logs TEXT)",
    "CREATE TABLE IF NOT EXISTS state(job_id TEXT,path TEXT,size INTEGER,mtime REAL,PRIMARY KEY(job_id,path))",
    "CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT)",
    "CREATE TABLE IF NOT EXISTS app_events(id INTEGER PRIMARY KEY AUTOINCREMENT,ts REAL,level TEXT,message TEXT)",
)


@contextmanager
def connect(path):
    connection = sqlite3.connect(path, timeout=30)
    connection.row_factory = sqlite3.Row
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize(path, cipher):
    path.parent.mkdir(parents=True, exist_ok=True)
    with connect(path) as connection:
        connection.execute("BEGIN IMMEDIATE")
        version = connection.execute("PRAGMA user_version").fetchone()[0]
        if version > SCHEMA_VERSION:
            raise RuntimeError("Database requires a newer Cink Stor release.")
        if version == 0:
            for statement in TABLES:
                connection.execute(statement)
            columns = {row["name"] for row in connection.execute("PRAGMA table_info(jobs)")}
            if "source_mount" not in columns:
                connection.execute("ALTER TABLE jobs ADD COLUMN source_mount TEXT DEFAULT ''")
            connection.execute("PRAGMA user_version = 1")

        if version < 2:
            connection.execute("ALTER TABLE jobs ADD COLUMN delete_extras INTEGER NOT NULL DEFAULT 0 CHECK(delete_extras IN (0,1))")
            connection.execute("PRAGMA user_version = 2")

        if version < 3:
            connection.execute("""CREATE TABLE directories (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, mount TEXT,
                connection_id TEXT, path TEXT NOT NULL)""")
            connection.execute("ALTER TABLE jobs ADD COLUMN source_directory TEXT")
            connection.execute("ALTER TABLE jobs ADD COLUMN dest_directory TEXT")
            connection.execute("PRAGMA user_version = 3")

        if version < 4:
            connection.execute("ALTER TABLE jobs ADD COLUMN schedule_anchor REAL")
            connection.execute("UPDATE jobs SET schedule_anchor=coalesce(created, ?) ", (time.time(),))
            connection.execute("PRAGMA user_version = 4")

        if version < 5:
            from .auth import initialize_auth
            initialize_auth(connection)
            connection.execute("PRAGMA user_version = 5")

        if version < 6:
            connection.execute("ALTER TABLE sessions ADD COLUMN last_activity REAL")
            connection.execute("UPDATE sessions SET last_activity=?", (time.time(),))
            connection.execute("PRAGMA user_version = 6")

        if version < 7:
            connection.execute("ALTER TABLE jobs ADD COLUMN schedule_ui TEXT")
            connection.execute("CREATE TABLE trusted_devices(token_hash TEXT PRIMARY KEY, expires REAL NOT NULL)")
            connection.execute("PRAGMA user_version = 7")

        if version < 8:
            connection.execute("ALTER TABLE jobs ADD COLUMN parallel_transfers INTEGER NOT NULL DEFAULT 1 CHECK(parallel_transfers BETWEEN 1 AND 4)")
            connection.execute("PRAGMA user_version = 8")

        if version < 9:
            connection.execute("ALTER TABLE jobs ADD COLUMN retry_attempts INTEGER NOT NULL DEFAULT 3 CHECK(retry_attempts BETWEEN 1 AND 8)")
            connection.execute("ALTER TABLE jobs ADD COLUMN retry_delay INTEGER NOT NULL DEFAULT 1 CHECK(retry_delay BETWEEN 1 AND 60)")
            connection.execute("ALTER TABLE jobs ADD COLUMN reserve_mib INTEGER NOT NULL DEFAULT 0 CHECK(reserve_mib BETWEEN 0 AND 1048576)")
            connection.execute("""CREATE TABLE failed_files (
                job_id TEXT NOT NULL, path TEXT NOT NULL, reason TEXT NOT NULL,
                PRIMARY KEY(job_id,path))""")
            connection.execute("PRAGMA user_version = 9")

        if version < 10:
            connection.execute("ALTER TABLE jobs ADD COLUMN file_rules TEXT NOT NULL DEFAULT '{}'")
            connection.execute("PRAGMA user_version = 10")

        if version < 11:
            connection.execute("ALTER TABLE jobs ADD COLUMN bandwidth TEXT NOT NULL DEFAULT '{}'")
            connection.execute("PRAGMA user_version = 11")

        if version < 12:
            connection.execute("ALTER TABLE jobs ADD COLUMN priority INTEGER NOT NULL DEFAULT 1 CHECK(priority BETWEEN 0 AND 2)")
            connection.execute("PRAGMA user_version = 12")

        if version < 13:
            connection.execute("ALTER TABLE jobs ADD COLUMN watch_enabled INTEGER NOT NULL DEFAULT 0")
            connection.execute("ALTER TABLE jobs ADD COLUMN watch_delay INTEGER NOT NULL DEFAULT 60")
            connection.execute("PRAGMA user_version = 13")

        if version < 14:
            connection.execute("ALTER TABLE jobs ADD COLUMN trash_retention_days INTEGER NOT NULL DEFAULT 0")
            connection.execute("PRAGMA user_version = 14")

        if version < 15:
            connection.execute("ALTER TABLE jobs ADD COLUMN verify_contents INTEGER NOT NULL DEFAULT 0")
            connection.execute("PRAGMA user_version = 15")

        if version < 16:
            connection.execute("ALTER TABLE jobs ADD COLUMN dest_connection TEXT")
            connection.execute("PRAGMA user_version = 16")

        if version < 17:
            connection.execute("ALTER TABLE jobs ADD COLUMN sync_mode TEXT NOT NULL DEFAULT 'one_way' CHECK(sync_mode IN ('one_way','two_way'))")
            connection.execute("""CREATE TABLE two_way_state (
                job_id TEXT NOT NULL, path TEXT NOT NULL, digest TEXT NOT NULL,
                meta_a TEXT NOT NULL, meta_b TEXT NOT NULL, PRIMARY KEY(job_id,path))""")
            connection.execute("PRAGMA user_version = 17")

        if version < 18:
            connection.execute("ALTER TABLE jobs ADD COLUMN verify_transfers INTEGER NOT NULL DEFAULT 1 CHECK(verify_transfers IN (0,1))")
            connection.execute("PRAGMA user_version = 18")

        if version < 19:
            connection.execute("""CREATE TABLE remote_sync_state (
                job_id TEXT NOT NULL, path TEXT NOT NULL, source_size INTEGER,
                source_mtime REAL, dest_size INTEGER, dest_mtime REAL,
                PRIMARY KEY(job_id,path))""")
            connection.execute("PRAGMA user_version = 19")

        if version < 20:
            connection.execute("ALTER TABLE owner RENAME TO owner_legacy")
            connection.execute("""CREATE TABLE owner (
                id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL, must_change INTEGER NOT NULL,
                totp_secret TEXT, totp_step INTEGER DEFAULT -1, pending_secret TEXT,
                pending_until REAL, recovery TEXT DEFAULT '[]',
                role TEXT NOT NULL DEFAULT 'admin', enabled INTEGER NOT NULL DEFAULT 1,
                force_mfa INTEGER NOT NULL DEFAULT 0, last_login REAL,
                failed_attempts INTEGER NOT NULL DEFAULT 0)""")
            connection.execute("""INSERT INTO owner(id,username,password_hash,must_change,totp_secret,
                totp_step,pending_secret,pending_until,recovery)
                SELECT id,username,password_hash,must_change,totp_secret,totp_step,pending_secret,pending_until,recovery FROM owner_legacy""")
            connection.execute("DROP TABLE owner_legacy")
            connection.execute("ALTER TABLE sessions ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1")
            connection.execute("ALTER TABLE trusted_devices ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1")
            connection.execute("""CREATE TABLE user_login_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, username TEXT NOT NULL,
                ts REAL NOT NULL, status TEXT NOT NULL)""")
            connection.execute("PRAGMA user_version = 20")

        if version < 21:
            connection.execute("""CREATE TABLE automation_tokens (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, digest TEXT UNIQUE NOT NULL,
                scopes TEXT NOT NULL, jobs TEXT NOT NULL, expires REAL NOT NULL, created REAL NOT NULL)""")
            connection.execute("""CREATE TABLE job_dependencies (
                job_id TEXT PRIMARY KEY, parent_id TEXT NOT NULL)""")
            connection.execute("PRAGMA user_version = 21")

        if version < 22:
            connection.execute("""CREATE TABLE notification_deliveries (
                id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, provider TEXT NOT NULL,
                event TEXT NOT NULL, job_id TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL)""")
            connection.execute("CREATE TABLE job_notice_types (job_id TEXT PRIMARY KEY, types TEXT NOT NULL)")
            connection.execute("PRAGMA user_version = 22")

        if version < 23:
            connection.execute("""CREATE TABLE job_revisions (
                id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, ts REAL NOT NULL, changes TEXT NOT NULL)""")
            connection.execute("CREATE INDEX runs_job_start ON runs(job_id,start DESC)")
            connection.execute("PRAGMA user_version = 23")

        if version < 24:
            connection.execute("ALTER TABLE automation_tokens ADD COLUMN created_by TEXT")
            connection.execute("PRAGMA user_version = 24")

        if version < 25:
            # Preserve failures already recorded in the retained login history.
            # The request throttle uses auth_attempts independently of this total.
            connection.execute("""UPDATE owner SET failed_attempts=max(failed_attempts,
                (SELECT count(*) FROM user_login_events e
                 WHERE e.user_id=owner.id AND e.status='failed'))""")
            connection.execute("PRAGMA user_version = 25")

        if version < 26:
            connection.execute("""CREATE TABLE IF NOT EXISTS job_access (
                job_id TEXT PRIMARY KEY, roles TEXT NOT NULL, users TEXT NOT NULL,
                authority TEXT NOT NULL CHECK(authority IN ('network','admin')))""")
            connection.execute("PRAGMA user_version = 26")

        if version < 27:
            connection.execute("""CREATE TABLE IF NOT EXISTS resource_access (
                kind TEXT NOT NULL CHECK(kind IN ('directory','source')),
                resource_id TEXT NOT NULL, roles TEXT NOT NULL, users TEXT NOT NULL,
                authority TEXT NOT NULL CHECK(authority IN ('network','admin')),
                PRIMARY KEY(kind,resource_id))""")
            connection.execute("PRAGMA user_version = 27")

        if version < 28:
            connection.execute("ALTER TABLE resource_access RENAME TO resource_access_old")
            connection.execute("""CREATE TABLE resource_access (
                kind TEXT NOT NULL CHECK(kind IN ('directory','source','mount')),
                resource_id TEXT NOT NULL, roles TEXT NOT NULL, users TEXT NOT NULL,
                authority TEXT NOT NULL CHECK(authority IN ('network','admin')),
                PRIMARY KEY(kind,resource_id))""")
            connection.execute("INSERT INTO resource_access SELECT * FROM resource_access_old")
            connection.execute("DROP TABLE resource_access_old")
            # Preserve existing restrictions during an upgrade. New installations default off.
            connection.execute("""INSERT OR IGNORE INTO preferences(key,value)
                SELECT 'resource_access_enabled','true' WHERE
                EXISTS(SELECT 1 FROM job_access) OR EXISTS(SELECT 1 FROM resource_access)""")
            connection.execute("PRAGMA user_version = 28")

        if version < 29:
            columns = {row["name"] for row in connection.execute("PRAGMA table_info(jobs)")}
            if "conflict_policy" not in columns:
                connection.execute("""ALTER TABLE jobs ADD COLUMN conflict_policy TEXT NOT NULL DEFAULT 'location_a'
                    CHECK(conflict_policy IN ('location_a','location_b','newest'))""")
            connection.execute("PRAGMA user_version = 29")

        connection.execute("""UPDATE runs SET status='interrupted', end=?,
            logs=coalesce(logs,'') || 'Run interrupted by service restart. Verify before retrying.'
            WHERE status='running'""", (time.time(),))

        # Detect a replaced Docker secret before any scheduled work or new writes.
        encrypted = connection.execute("SELECT password FROM connections UNION ALL "
                                       "SELECT json_extract(value, '$') FROM preferences "
                                       "WHERE key='notifications' UNION ALL "
                                       "SELECT totp_secret FROM owner UNION ALL SELECT pending_secret FROM owner").fetchall()
        from cryptography.fernet import InvalidToken
        for row in encrypted:
            if row[0]:
                try:
                    cipher.decrypt(row[0].encode())
                except InvalidToken:
                    raise RuntimeError("Cannot decrypt saved credentials. Restore the original key.") from None
