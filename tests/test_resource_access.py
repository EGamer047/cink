import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from test_foundation import server
from app import main


class ResourceAccessTests(unittest.TestCase):
    def test_paths_aliases_jobs_and_hierarchy(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            media = root / "media"
            for folder in ("private/sub", "public", "destination"):
                (media / folder).mkdir(parents=True)
            (media / "private/sub/file.txt").write_text("private")
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": str(media),
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(), "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                request("PUT", "/api/settings/resource-access", json={"enabled": True, "strict": True}).raise_for_status()
                for name, role in (("net1", "network"), ("net2", "network"), ("gen", "general")):
                    request("POST", "/api/users", json={"username": name, "role": role,
                            "password": "initial-password-123"}).raise_for_status()

                def login(name, first=False):
                    request("POST", "/api/auth/logout").raise_for_status()
                    password = "initial-password-123" if first else "changed-password-123"
                    request("POST", "/api/auth/login", json={"username": name, "password": password}).raise_for_status()
                    if first:
                        request("POST", "/api/auth/password", json={"username": name, "current_password": password,
                                "password": "changed-password-123"}).raise_for_status()

                did = request("POST", "/api/directories", json={"name": "Private", "mount": "media",
                              "path": "private"}).json()["id"]
                with main.db() as c:
                    for cid, path in (("source", "/root"), ("alias", "/root/private")):
                        c.execute("INSERT INTO connections VALUES(?,?,?,?,?,?,?,?,?)",
                                  (cid, cid, "sftp", "example.invalid", 22, "user",
                                   main.CIPHER.encrypt(b"secret").decode(), path, 1))
                    c.execute("INSERT INTO jobs(id,name,created,source_type,source_mount,source_path,dest_mount,dest_path) "
                              "VALUES(?,?,?,?,?,?,?,?)", ("private-job", "Private job", time.time(), "local",
                                                        "media", "private/sub", "media", "destination"))
                    c.execute("INSERT INTO jobs(id,name,created,source_type,source_connection,source_path,dest_mount,dest_path) "
                              "VALUES(?,?,?,?,?,?,?,?)", ("remote-job", "Remote job", time.time(), "connection",
                                                        "source", "incoming", "media", "destination"))
                request("PUT", f"/api/directories/{did}/access",
                        json={"everyone": False, "roles": ["network"]}).raise_for_status()
                request("PUT", "/api/connections/source/access",
                        json={"everyone": False, "roles": ["network"]}).raise_for_status()
                request("PUT", "/api/settings/resource-access", json={"enabled": True, "strict": False}).raise_for_status()
                login("gen", True)
                job = next(j for j in request("GET", "/api/jobs").json() if j["id"] == "private-job")
                self.assertTrue(job["source_restricted"])
                self.assertIsNone(job["source_path"])
                self.assertEqual(request("POST", "/api/jobs/private-job/duplicate").status_code, 403)
                request("POST", "/api/auth/logout").raise_for_status()
                request("POST", "/api/auth/login", json={"username": "admin", "password": "test-password-123"}).raise_for_status()
                request("PUT", "/api/settings/resource-access", json={"enabled": True, "strict": True}).raise_for_status()
                login("gen")
                remote_job = next(j for j in request("GET", "/api/jobs").json() if j["id"] == "remote-job")
                self.assertFalse(remote_job["source_restricted"])
                self.assertEqual(request("GET", "/api/directories").json(), [])
                self.assertTrue(all(set(c) <= {"id", "name", "protocol", "can_manage_access"} for c in request("GET", "/api/connections").json()))
                self.assertNotIn("private-job", [j["id"] for j in request("GET", "/api/jobs").json()])
                self.assertEqual(request("GET", "/api/jobs/private-job/access").status_code, 404)
                listing = request("GET", "/api/file-manager/list?kind=local&id=media").json()["items"]
                self.assertNotIn("private", [i["name"] for i in listing])
                self.assertEqual(request("GET", "/api/file-manager/list?kind=local&id=media&path=private/sub").status_code, 404)
                self.assertEqual(request("GET", "/api/file-manager/download?kind=local&id=media&path=private/sub/file.txt").status_code, 404)
                self.assertEqual(request("GET", "/api/connections/alias/files").status_code, 403)
                with main.db() as c:
                    user = dict(c.execute("SELECT * FROM owner WHERE username='gen'").fetchone())
                    self.assertTrue(main.resource_access.allowed(c, main.MOUNTS, "remote", "alias", user=user))
                self.assertEqual(request("POST", "/api/jobs", json={"name": "Bypass", "source_type": "local",
                                 "source_mount": "media", "source_path": "", "dest_mount": "media",
                                 "dest_path": "destination"}).status_code, 404)
                self.assertEqual(request("POST", "/api/file-manager/action", json={"action": "copy",
                                 "source": {"kind": "local", "id": "media", "path": "private"},
                                 "destination": {"kind": "local", "id": "media", "path": "destination"}}).status_code, 404)
                login("net1", True)
                self.assertIn(did, [d["id"] for d in request("GET", "/api/directories").json()])
                self.assertEqual(request("PUT", f"/api/directories/{did}/access",
                                         json={"everyone": True}).status_code, 404)
                login("net2", True)
                self.assertIn("private-job", [j["id"] for j in request("GET", "/api/jobs").json()])
                request("POST", "/api/auth/logout").raise_for_status()
                request("POST", "/api/auth/login", json={"username": "admin", "password": "test-password-123"}).raise_for_status()
                request("PUT", f"/api/directories/{did}/access",
                        json={"everyone": False, "roles": ["admin"]}).raise_for_status()
                request("PUT", "/api/connections/source/access",
                        json={"everyone": False, "roles": ["admin"]}).raise_for_status()
                login("net1")
                self.assertEqual(request("GET", "/api/operations/search?q=Private").json(), [])
                with main.db() as c:
                    user = dict(c.execute("SELECT * FROM owner WHERE username='net1'").fetchone())
                    self.assertTrue(main.resource_access.allowed(c, main.MOUNTS, "remote", "alias", user=user))
                self.assertEqual(request("PUT", "/api/connections/source/access",
                                         json={"everyone": True}).status_code, 403)
                request("POST", "/api/auth/logout").raise_for_status()
                request("POST", "/api/auth/login", json={"username": "admin", "password": "test-password-123"}).raise_for_status()
                request("PUT", f"/api/directories/{did}/access", json={"everyone": True}).raise_for_status()
                login("gen")
                self.assertIn(did, [d["id"] for d in request("GET", "/api/directories").json()])
