"""SQLite storage shared by HTTP handlers and background workers."""
import sqlite3
import time
from contextlib import contextmanager

SCHEMA_VERSION = 8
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
            raise RuntimeError("Database requires a newer Cink release.")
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
