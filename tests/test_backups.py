import io
import os
import unittest
import zipfile
from unittest.mock import patch

import test_foundation as foundation
from app import backups, main
from app.maintenance import validate_recovery_key
from app import auth
import json


class AutomatedBackups(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_settings_archive_retention_and_schedule(self):
        directory = self.root / "archives"
        with patch.dict(os.environ, {"CINK_BACKUP_DIR": str(directory)}), foundation.server() as request:
            self.assertFalse(request("GET", "/api/settings/backups").json()["settings"]["enabled"])
            settings = dict(enabled=True, frequency="weekly", time="04:30", weekday=2,
                            month_day=1, retention=2, password="test-password-123")
            self.assertEqual(request("PUT", "/api/settings/backups",
                                     json=settings | {"password": "wrong"}).status_code, 403)
            request("PUT", "/api/settings/backups", json=settings).raise_for_status()
            self.assertIsNotNone(main.sched.get_job("automated-recovery-backup"))
            directory.mkdir(exist_ok=True)
            unrelated = directory / "keep-this.zip"
            unrelated.write_bytes(b"unrelated")
            for _ in range(3):
                main.run_automatic_backup()
            state = request("GET", "/api/settings/backups").json()
            self.assertEqual(len(state["archives"]), 2)
            self.assertTrue(unrelated.exists())
            name = state["archives"][0]["name"]
            response = request("POST", "/api/settings/backups/download?name=" + name,
                               json={"password": "test-password-123"})
            response.raise_for_status()
            with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
                self.assertEqual(set(archive.namelist()), {"cink-backup.sqlite3", "credential-key.txt"})
                snapshot = self.root / "snapshot.sqlite3"
                snapshot.write_bytes(archive.read("cink-backup.sqlite3"))
                validate_recovery_key(snapshot, self.cipher)
            settings["enabled"] = False
            request("PUT", "/api/settings/backups", json=settings).raise_for_status()
            self.assertIsNone(main.sched.get_job("automated-recovery-backup"))

    def test_backup_directory_cannot_overlap_sync_storage(self):
        with patch.dict(os.environ, {"CINK_BACKUP_DIR": str(self.mount / "backups")}):
            with self.assertRaises(ValueError):
                backups.backup_directory({"media": self.mount})

    def test_critical_verification_policy_and_protected_toggle(self):
        with foundation.server() as request:
            with main.db() as c:
                c.execute("UPDATE owner SET totp_secret=?,recovery=? WHERE id=1",
                          (main.CIPHER.encrypt(auth.new_secret().encode()).decode(),
                           json.dumps([auth.token_hash("first"), auth.token_hash("second")])))
            self.assertTrue(request("GET", "/api/settings").json()["critical_verification"])
            self.assertEqual(request("POST", "/api/settings/backups/run", json={}).status_code, 403)
            self.assertEqual(request("PUT", "/api/settings/critical-verification",
                                     json={"enabled": False, "password": "test-password-123"}).status_code, 403)
            request("PUT", "/api/settings/critical-verification",
                    json={"enabled": False, "password": "test-password-123", "code": "first"}).raise_for_status()
            request("POST", "/api/settings/backups/run", json={}).raise_for_status()
            self.assertEqual(request("PUT", "/api/settings/critical-verification",
                                     json={"enabled": True}).status_code, 403)
            request("PUT", "/api/settings/critical-verification",
                    json={"enabled": True, "password": "test-password-123", "code": "second"}).raise_for_status()
            self.assertEqual(request("POST", "/api/settings/backup", json={}).status_code, 403)
