import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from test_foundation import server
from app import main


class JobAccessTests(unittest.TestCase):
    def test_hierarchy_and_related_views(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            media = root / "media"
            media.mkdir()
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": str(media),
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(),
                   "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                for name, role in (("net1", "network"), ("net2", "network"), ("gen", "general")):
                    request("POST", "/api/users", json={"username": name, "role": role,
                            "password": "initial-password-123"}).raise_for_status()
                with main.db() as c:
                    c.execute("INSERT OR REPLACE INTO preferences VALUES('resource_access_enabled','true')")
                    for jid in ("visible", "private"):
                        c.execute("INSERT INTO jobs(id,name,created) VALUES(?,?,?)", (jid, jid, time.time()))
                        c.execute("INSERT INTO runs(id,job_id,start,status) VALUES(?,?,?,'success')",
                                  ("run-" + jid, jid, time.time()))

                def login(name, first=False):
                    request("POST", "/api/auth/logout").raise_for_status()
                    password = "initial-password-123" if first else "changed-password-123"
                    request("POST", "/api/auth/login", json={"username": name, "password": password}).raise_for_status()
                    if first:
                        request("POST", "/api/auth/password", json={"username": name,
                                "current_password": password, "password": "changed-password-123"}).raise_for_status()

                login("net1", True)
                access = "/api/jobs/private/access"
                self.assertEqual(request("GET", access).json()["policy"]["everyone"], True)
                self.assertEqual(request("PUT", access, json={"everyone": False, "roles": ["admin"]}).status_code, 403)
                request("PUT", access, json={"everyone": False, "roles": [], "users": []}).raise_for_status()
                self.assertIn("private", [j["id"] for j in request("GET", "/api/jobs").json()])
                login("net2", True)
                self.assertNotIn("private", [j["id"] for j in request("GET", "/api/jobs").json()])
                self.assertEqual(request("GET", access).status_code, 404)
                self.assertEqual(request("POST", "/api/jobs/private/duplicate").status_code, 404)
                self.assertEqual(request("GET", "/api/runs/run-private").status_code, 404)
                self.assertNotIn("run-private", str(request("GET", "/api/runs").json()))
                self.assertEqual(request("GET", "/api/runs?job_id=private").status_code, 404)
                self.assertNotIn("private", str(request("GET", "/api/operations/search?q=private").json()))
                self.assertNotIn("private", str(request("GET", "/api/operations/health").json()))
                self.assertNotIn("private", str(request("GET", "/api/operations/activity").json()))
                self.assertNotIn("private", str(request("GET", "/api/dashboard").json()))
                login("gen", True)
                self.assertEqual(request("PUT", access, json={"everyone": True}).status_code, 404)
                self.assertNotIn("private", [j["id"] for j in request("GET", "/api/jobs").json()])
                request("POST", "/api/auth/logout").raise_for_status()
                request("POST", "/api/auth/login", json={"username": "admin",
                        "password": "test-password-123"}).raise_for_status()
                self.assertIn("private", [j["id"] for j in request("GET", "/api/jobs").json()])
                request("PUT", access, json={"everyone": False, "roles": ["admin"], "users": []}).raise_for_status()
                # A new run created after the restriction must follow the same policy.
                with main.db() as c:
                    c.execute("INSERT INTO runs(id,job_id,start,status) VALUES(?,?,?,'success')",
                              ("run-private-new", "private", time.time()))
                login("net1")
                self.assertNotIn("private", [j["id"] for j in request("GET", "/api/jobs").json()])
                self.assertEqual(request("PUT", access, json={"everyone": True}).status_code, 404)
                self.assertNotIn("run-private-new", str(request("GET", "/api/runs").json()))
                self.assertEqual(request("GET", "/api/runs/run-private-new").status_code, 404)
                request("POST", "/api/auth/logout").raise_for_status()
                request("POST", "/api/auth/login", json={"username": "admin",
                        "password": "test-password-123"}).raise_for_status()
                accounts = request("GET", access).json()["accounts"]
                gen_id = next(a["id"] for a in accounts if a["username"] == "gen")
                request("PUT", access, json={"everyone": False, "roles": ["network"], "users": [gen_id]}).raise_for_status()
                login("gen")
                self.assertIn("private", [j["id"] for j in request("GET", "/api/jobs").json()])
