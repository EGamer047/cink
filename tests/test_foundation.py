import json
import os
import socket
import tempfile
import threading
import time
import unittest
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

import requests
import uvicorn
from cryptography.fernet import Fernet

from app.config import load_config
from app.database import connect, initialize
from app import main


@contextmanager
def server(authenticated=True):
    with socket.socket() as sock, requests.Session() as client:
        client.trust_env = False
        client.headers["X-Cink-Request"] = "1"
        sock.bind(("127.0.0.1", 0))
        url = f"http://127.0.0.1:{sock.getsockname()[1]}"
        instance = uvicorn.Server(uvicorn.Config(main.app, log_level="error", ws="none"))
        worker = threading.Thread(target=instance.run, kwargs={"sockets": [sock]}, daemon=True)
        worker.start()
        try:
            deadline = time.monotonic() + 10
            while not instance.started:
                if not worker.is_alive() or time.monotonic() > deadline:
                    raise RuntimeError("Test server failed to start")
                time.sleep(0.02)
            if authenticated:
                login = client.post(url + "/api/auth/login", json={"username": "admin", "password": "test-password-123"}, timeout=5)
                if login.status_code == 401:
                    login = client.post(url + "/api/auth/login", json={"username": "admin", "password": "admin"}, timeout=5)
                    login.raise_for_status()
                    client.post(url + "/api/auth/password", json={"current_password": "admin",
                        "username": "admin", "password": "test-password-123"}, timeout=5).raise_for_status()
                else:
                    login.raise_for_status()
            yield lambda method, path, **kw: client.request(method, url + path, timeout=5, **kw)
        finally:
            instance.should_exit = True
            worker.join(10)
            if worker.is_alive():
                raise RuntimeError("Test server did not stop")


class Foundation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.key = self.root / "credential_key"
        self.key.write_bytes(Fernet.generate_key())
        self.mount = self.root / "media"
        self.mount.mkdir()
        env = patch.dict(os.environ, {
            "CREDENTIAL_KEY": "", "CREDENTIAL_KEY_FILE": str(self.key),
            "APP_DATA_DIR": str(self.root / "data"), "SYNC_MOUNTS": str(self.mount),
            "TZ": "UTC",
        })
        env.start()
        self.addCleanup(env.stop)
        self.db, _, self.cipher = load_config()

    def test_legacy_upgrade_and_reopen(self):
        self.db.parent.mkdir()
        secret = self.cipher.encrypt(b"sample").decode()
        with connect(self.db) as c:
            from app.database import TABLES
            for statement in TABLES:
                c.execute(statement)
            c.execute("INSERT INTO jobs(id,name) VALUES ('j','Original')")
            c.execute("INSERT INTO connections(id,password) VALUES ('c',?)", (secret,))
            c.execute("INSERT INTO runs(id,status) VALUES ('r','success')")
            c.execute("INSERT INTO state VALUES ('j','file',42,100)")
            c.execute("INSERT INTO preferences VALUES ('notifications',?)", (json.dumps(secret),))
        for _ in range(2):
            initialize(self.db, self.cipher)
        with connect(self.db) as c:
            from app.database import SCHEMA_VERSION
            self.assertEqual(c.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            self.assertEqual(c.execute("SELECT delete_extras FROM jobs").fetchone()[0], 0)
            self.assertEqual(tuple(c.execute("SELECT name,source_mount FROM jobs").fetchone()), ("Original", ""))
            self.assertEqual(c.execute("SELECT password FROM connections").fetchone()[0], secret)
            self.assertEqual(c.execute("SELECT status FROM runs").fetchone()[0], "success")
            self.assertEqual(c.execute("SELECT size FROM state").fetchone()[0], 42)

    def test_conflict_policy_migration_preserves_existing_column(self):
        initialize(self.db, self.cipher)
        with connect(self.db) as c:
            c.execute("INSERT INTO jobs(id,name,conflict_policy) VALUES ('j','Original','newest')")
            c.execute("PRAGMA user_version=28")
        initialize(self.db, self.cipher)
        with connect(self.db) as c:
            from app.database import SCHEMA_VERSION
            self.assertEqual(c.execute("PRAGMA user_version").fetchone()[0], SCHEMA_VERSION)
            self.assertEqual(c.execute("SELECT conflict_policy FROM jobs WHERE id='j'").fetchone()[0], "newest")

    def test_wrong_key_rolls_back_upgrade(self):
        self.db.parent.mkdir()
        with connect(self.db) as c:
            c.execute("CREATE TABLE connections(password TEXT)")
            c.execute("INSERT INTO connections VALUES (?)", (self.cipher.encrypt(b"sample").decode(),))
        with self.assertRaisesRegex(RuntimeError, "original key"):
            initialize(self.db, Fernet(Fernet.generate_key()))
        with connect(self.db) as c:
            self.assertEqual(c.execute("PRAGMA user_version").fetchone()[0], 0)
            self.assertFalse(c.execute("PRAGMA table_info(jobs)").fetchall())

    def test_future_schema_refused(self):
        initialize(self.db, self.cipher)
        with connect(self.db) as c:
            c.execute("PRAGMA user_version=99")
        with self.assertRaisesRegex(RuntimeError, "newer"):
            initialize(self.db, self.cipher)

    def test_misconfigured_mounts(self):
        for value in ("", str(self.root), str(self.mount) + "," + str(self.root / "other/media")):
            with patch.dict(os.environ, {"SYNC_MOUNTS": value}), self.assertRaises(RuntimeError):
                load_config()

    def test_invalid_or_missing_secret(self):
        self.key.write_text("invalid")
        with self.assertRaises(RuntimeError):
            load_config()
        self.key.unlink()
        with self.assertRaises(RuntimeError):
            load_config()
        self.assertFalse(self.db.exists())

    def test_http_restart(self):
        with server() as request:
            self.assertEqual(request("GET", "/health").json(), {"status": "ok"})
            self.assertEqual(request("GET", "/").status_code, 200)
            for route in ("status", "jobs", "runs", "connections", "settings", "logs", "mounts"):
                self.assertEqual(request("GET", "/api/" + route).status_code, 200)
            data = dict(name="fixture", host="example.invalid", username="test",
                        password="private-value", protocol="sftp", port=22)
            invalid = request("POST", "/api/connections", json=dict(data, port=70000))
            self.assertEqual(invalid.status_code, 422)
            self.assertIsInstance(invalid.json()["detail"], str)
            self.assertNotIn(data["password"], invalid.text)
            cid = request("POST", "/api/connections", json=data).json()["id"]
            job = dict(name="test", source_connection=cid, dest_mount="media", interval=3600)
            jid = request("POST", "/api/jobs", json=job).json()["id"]
        self.assertFalse(main.sched.running)
        with server() as request:
            self.assertEqual(request("GET", "/api/jobs").json()[0]["id"], jid)
            self.assertEqual({job.id for job in main.sched.get_jobs()},
                             {jid, "local-folder-monitor", "trash-retention-cleanup", "history-retention"})
            self.assertNotIn(data["password"], request("GET", "/api/connections").text)
            self.assertEqual(main.connrow(cid)["password"], data["password"])
