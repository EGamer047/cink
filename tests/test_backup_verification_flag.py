import os
import unittest
from unittest.mock import patch

import test_foundation as foundation
from app import auth, backup_crypto, main


class BackupVerificationFlagTests(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_password_setup_and_reset_follow_critical_policy(self):
        with foundation.server() as request:
            setup = "/api/settings/backup-password"
            payload = {"new_password": "backup-password-456"}
            self.assertEqual(request("PUT", setup, json=payload).status_code, 403)
            with main.db() as c:
                c.execute("UPDATE owner SET totp_secret=?,recovery=? WHERE id=1", (
                    main.CIPHER.encrypt(auth.new_secret().encode()).decode(),
                    '["' + auth.token_hash("one-time") + '"]'))
            self.assertEqual(request("PUT", setup, json=payload | {"password": "test-password-123"}).status_code, 403)
            request("PUT", setup, json=payload | {"password": "test-password-123", "code": "one-time"}).raise_for_status()
            main.save_preference("critical_verification", False)
            with main.db() as c:
                c.execute("DELETE FROM preferences WHERE key IN ('backup_envelope','backup_password_configured')")
            request("PUT", setup, json=payload).raise_for_status()
            change = {"new_password": "next-backup-password"}
            self.assertEqual(request("PUT", setup, json=change | {"old_password": "wrong"}).status_code, 403)
            request("PUT", setup, json=change | {"old_password": "backup-password-456"}).raise_for_status()
            self.assertEqual(request("PUT", setup, json={"new_password": "reset-backup-password", "reset": True}).status_code, 422)
            request("POST", "/api/auth/logout").raise_for_status()
            self.assertEqual(request("PUT", setup, json={"new_password": "other-backup-password", "reset": True}).status_code, 401)

    def test_dedicated_password_lifecycle(self):
        with patch.dict(os.environ, {"CINK_BACKUP_DIR": str(self.root / "backups")}), foundation.server() as request:
            setup = "/api/settings/backup-password"
            for endpoint in ("/api/settings/recovery-export", "/api/settings/backups/run",
                             "/api/settings/backups/download?name=cink-auto-20260101T000000Z-abcdef123456.zip",
                             "/api/settings/restore"):
                self.assertEqual(request("POST", endpoint, json={"password": "test-password-123"}).status_code, 409)
            self.assertEqual(request("PUT", setup, json={"password": "test-password-123", "new_password": "test-password-123"}).status_code, 400)
            request("PUT", setup, json={"password": "test-password-123", "new_password": "backup-password-456"}).raise_for_status()
            first = request("POST", "/api/settings/recovery-export", json={"password": "test-password-123"})
            first.raise_for_status()
            self.assertEqual(request("PUT", setup, json={"password": "test-password-123", "old_password": "wrong", "new_password": "next-backup-password"}).status_code, 403)
            request("PUT", setup, json={"password": "test-password-123", "old_password": "backup-password-456", "new_password": "next-backup-password"}).raise_for_status()
            second = request("POST", "/api/settings/recovery-export", json={"password": "test-password-123"})
            second.raise_for_status()
            backup_crypto.unpack(first.content, "backup-password-456")
            backup_crypto.unpack(second.content, "next-backup-password")
            with self.assertRaises(ValueError):
                backup_crypto.unpack(second.content, "backup-password-456")
            self.assertEqual(request("PUT", setup, json={"password": "test-password-123", "new_password": "reset-backup-password", "reset": True}).status_code, 422)
            request("PUT", setup, json={"password": "test-password-123", "new_password": "reset-backup-password", "old_password": "next-backup-password"}).raise_for_status()
            name = main.run_automatic_backup()
            response = request("POST", "/api/settings/backups/download?name=" + name, json={"password": "test-password-123"})
            response.raise_for_status()
            backup_crypto.unpack(response.content, "reset-backup-password")

    def test_flag_controls_backup_actions_with_mfa(self):
        with patch.dict(os.environ, {"CINK_BACKUP_DIR": str(self.root / "backups")}), foundation.server() as request:
            request("PUT", "/api/settings/backup-password", json={"password": "test-password-123",
                    "new_password": "backup-password-456"}).raise_for_status()
            with main.db() as c:
                c.execute("UPDATE owner SET totp_secret=?,recovery=? WHERE id=1", (
                    main.CIPHER.encrypt(auth.new_secret().encode()).decode(),
                    '["' + auth.token_hash("recovery-one") + '","' + auth.token_hash("recovery-two") + '"]'))
            for endpoint in ("/api/settings/backups/run", "/api/settings/recovery-export"):
                self.assertEqual(request("POST", endpoint, json={}).status_code, 403)
                self.assertEqual(request("POST", endpoint, json={"password": "test-password-123"}).status_code, 403)
            main.save_preference("critical_verification", False)
            created = request("POST", "/api/settings/backups/run", json={})
            created.raise_for_status()
            name = created.json()["name"]
            downloaded = request("POST", "/api/settings/backups/download?name=" + name, json={})
            downloaded.raise_for_status()
            self.assertTrue(backup_crypto.decrypt(downloaded.content, "backup-password-456").startswith(b"PK"))
            exported = request("POST", "/api/settings/recovery-export", json={})
            exported.raise_for_status()
            self.assertTrue(backup_crypto.decrypt(exported.content, "backup-password-456").startswith(b"PK"))
            self.assertEqual(request("POST", "/api/settings/backup", json={}).status_code, 410)
            legacy = self.root / "backups" / "cink-auto-20260101T000000Z-abcdef123456.zip"
            legacy.write_bytes(b"legacy fixture")
            converted = request("POST", "/api/settings/backups/download?name=" + legacy.name, json={})
            converted.raise_for_status()
            self.assertIn(".cink", converted.headers["Content-Disposition"])
            self.assertEqual(backup_crypto.decrypt(converted.content, "backup-password-456"), b"legacy fixture")
            self.assertEqual(legacy.read_bytes(), b"legacy fixture")
            self.assertEqual(request("POST", "/api/settings/backups/download?name=..%2Foutside.zip", json={}).status_code, 404)
            main.save_preference("critical_verification", True)
            request("POST", "/api/settings/backups/download?name=" + name,
                    json={"password": "test-password-123", "code": "recovery-one"}).raise_for_status()
            self.assertEqual(request("POST", "/api/settings/backups/run", json={
                "password": "test-password-123", "code": "recovery-one"}).status_code, 403)
            request("POST", "/api/settings/backups/run", json={
                "password": "test-password-123", "code": "recovery-two"}).raise_for_status()
