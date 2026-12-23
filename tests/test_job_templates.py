import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from test_foundation import server


class JobTemplates(unittest.TestCase):
    def test_saved_folder_references_and_older_templates(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            media = root / "media"
            media.mkdir()
            (media / "source").mkdir()
            (media / "destination").mkdir()
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": str(media),
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(),
                   "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                refs = []
                for folder in ("source", "destination"):
                    response = request("POST", "/api/directories",
                                       json={"name": folder, "mount": "media", "path": folder})
                    response.raise_for_status()
                    refs.append("dir:" + response.json()["id"])
                response = request("POST", "/api/operations/templates", json={
                    "name": "Folders", "settings": {"sync_mode": "two_way",
                    "source_ref": refs[0], "dest_ref": refs[1]}})
                response.raise_for_status()
                settings = response.json()["settings"]
                self.assertEqual((settings["source_ref"], settings["dest_ref"]), tuple(refs))
                listed = request("GET", "/api/operations/templates").json()
                self.assertEqual(listed[0]["settings"]["sync_mode"], "two_way")
                legacy = request("POST", "/api/operations/templates",
                                 json={"name": "Settings only", "settings": {"delete_extras": True}})
                legacy.raise_for_status()
                self.assertIsNone(legacy.json()["settings"].get("source_ref"))
                invalid = request("POST", "/api/operations/templates", json={
                    "name": "Invalid", "settings": {"source_ref": "../../private"}})
                self.assertIn(invalid.status_code, (400, 422))
