import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from test_foundation import server
from app import main
from app.database import initialize


class AccessFeatureTests(unittest.TestCase):
    def test_upgrade_preserves_existing_restrictions(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "test.sqlite3"
            cipher = Fernet(Fernet.generate_key())
            initialize(db, cipher)
            from app.database import connect
            with connect(db) as c:
                c.execute("DELETE FROM preferences WHERE key='resource_access_enabled'")
                c.execute("INSERT INTO resource_access VALUES('directory','folder','[]','[1]','admin')")
                c.execute("PRAGMA user_version=27")
            initialize(db, cipher)
            with connect(db) as c:
                self.assertEqual(c.execute("SELECT value FROM preferences WHERE key='resource_access_enabled'").fetchone()[0], "true")
                self.assertEqual(c.execute("SELECT resource_id FROM resource_access").fetchone()[0], "folder")

    def test_default_mount_restriction_and_confirmed_wipe(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            media = root / "media"
            (media / "folder").mkdir(parents=True)
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": str(media),
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(), "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                self.assertFalse(request("GET", "/api/settings/resource-access").json()["enabled"])
                self.assertFalse(request("GET", "/api/mounts").json()[0]["can_manage_access"])
                self.assertEqual(request("PUT", "/api/mounts/media/access", json={"everyone": False}).status_code, 404)
                source = request("POST", "/api/connections", json={"name": "Remote", "protocol": "sftp",
                                 "host": "example.invalid", "username": "user", "password": "secret"}).json()["id"]
                self.assertFalse(request("GET", "/api/connections").json()[0]["can_manage_access"])
                self.assertEqual(request("PUT", f"/api/connections/{source}/access",
                                         json={"everyone": False, "roles": ["admin"]}).status_code, 404)
                request("PUT", "/api/settings/resource-access", json={"enabled": True}).raise_for_status()
                request("POST", "/api/users", json={"username": "gen", "role": "general",
                        "password": "initial-password-123"}).raise_for_status()
                did = request("POST", "/api/directories", json={"name": "Folder", "mount": "media",
                              "path": "folder"}).json()["id"]
                with main.db() as c:
                    c.execute("INSERT INTO jobs(id,name,created) VALUES(?,?,?)", ("job", "Job", time.time()))
                for route in ("/api/mounts/media/access", f"/api/directories/{did}/access", "/api/jobs/job/access"):
                    request("PUT", route, json={"everyone": False, "roles": ["admin"]}).raise_for_status()
                    state = request("GET", route).json()
                    self.assertIn(state["current_user_id"], state["policy"]["users"])
                self.assertEqual(request("GET", "/api/settings/resource-access").json()["restricted_count"], 3)
                self.assertEqual(request("PUT", "/api/settings/resource-access",
                                         json={"enabled": False}).status_code, 409)
                request("PUT", "/api/settings/resource-access",
                        json={"enabled": False, "confirm_wipe": True}).raise_for_status()
                self.assertEqual(request("GET", "/api/settings/resource-access").json()["restricted_count"], 0)
                request("PUT", "/api/settings/resource-access", json={"enabled": True}).raise_for_status()
                self.assertTrue(request("GET", "/api/mounts/media/access").json()["policy"]["everyone"])
                request("PUT", "/api/mounts/media/access", json={"everyone": False, "roles": ["admin"]}).raise_for_status()
                request("POST", "/api/auth/logout").raise_for_status()
                request("POST", "/api/auth/login", json={"username": "gen",
                        "password": "initial-password-123"}).raise_for_status()
                request("POST", "/api/auth/password", json={"username": "gen", "current_password": "initial-password-123",
                        "password": "changed-password-123"}).raise_for_status()
                self.assertEqual(request("GET", "/api/mounts").json(), [])
                self.assertEqual(request("GET", "/api/file-manager/list?kind=local&id=media&path=folder").status_code, 404)
                self.assertEqual(request("GET", "/api/directories").json(), [])
