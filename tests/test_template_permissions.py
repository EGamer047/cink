import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from test_foundation import server


class TemplatePermissions(unittest.TestCase):
    def test_create_and_delete_by_role(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            media = root / "media"
            media.mkdir()
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": str(media),
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(),
                   "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                for role in ("general", "network"):
                    request("POST", "/api/users", json={"username": role, "role": role,
                            "password": "initial-password-123"}).raise_for_status()
                for role in ("general", "network"):
                    request("POST", "/api/auth/login", json={"username": role,
                            "password": "initial-password-123"}).raise_for_status()
                    request("POST", "/api/auth/password", json={"username": role,
                            "current_password": "initial-password-123",
                            "password": "changed-password-123"}).raise_for_status()
                    created = request("POST", "/api/operations/templates",
                                      json={"name": role, "settings": {}})
                    created.raise_for_status()
                    tid = created.json()["id"]
                    deleted = request("DELETE", "/api/operations/templates/" + tid)
                    self.assertEqual(deleted.status_code, 403 if role == "general" else 200)
                    if role == "general":
                        self.assertTrue(any(t["id"] == tid for t in request("GET", "/api/operations/templates").json()))
                request("POST", "/api/auth/login", json={"username": "admin",
                        "password": "test-password-123"}).raise_for_status()
                created = request("POST", "/api/operations/templates", json={"name": "admin", "settings": {}})
                created.raise_for_status()
                request("DELETE", "/api/operations/templates/" + created.json()["id"]).raise_for_status()
