import json
import base64
import io
import zipfile
import os
import sqlite3
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from cryptography.fernet import Fernet
from app.database import connect, initialize
from app.maintenance import copy_database, restore_isolated
from app.config import load_config, credential_key
from app import main, backup_crypto
import test_foundation as foundation


class Maintenance(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_web_recovery_export_restore_and_restart(self):
        password = "test-password-123"
        archive_password = "backup-password-456"
        with foundation.server() as request:
            request("PUT", "/api/settings/backup-password", json={"password": password,
                    "new_password": archive_password}).raise_for_status()
            with main.db() as c:
                c.execute("INSERT INTO connections(id,name,password) VALUES('c','Remote',?)",
                          (main.CIPHER.encrypt(b"remote-password").decode(),))
            self.assertEqual(request("POST", "/api/settings/recovery-export",
                                     json={"password": "wrong"}).status_code, 403)
            response = request("POST", "/api/settings/recovery-export", json={"password": password})
            response.raise_for_status()
            encrypted = response.content
            backup, key = backup_crypto.unpack(encrypted, archive_password)
            self.assertEqual(key, self.key.read_text().strip())

        fresh = self.root / "fresh"
        fresh_key = self.root / "fresh-key"
        fresh_key.write_bytes(Fernet.generate_key())
        with patch.dict(os.environ, {"APP_DATA_DIR": str(fresh), "CREDENTIAL_KEY_FILE": str(fresh_key)}):
            with foundation.server() as request:
                with main.db() as c:
                    c.execute("UPDATE owner SET username='fresh-admin' WHERE id=1")
                payload = {"password": password, "archive_password": "wrong",
                           "backup": base64.b64encode(encrypted).decode()}
                self.assertEqual(request("POST", "/api/settings/restore", json=payload).status_code, 409)
                request("PUT", "/api/settings/backup-password", json={"password": password,
                        "new_password": "fresh-backup-password"}).raise_for_status()
                self.assertEqual(request("POST", "/api/settings/restore", json=payload).status_code, 400)
                self.assertFalse((fresh / "active-recovery").exists())
                payload["archive_password"] = archive_password
                response = request("POST", "/api/settings/restore", json=payload)
                response.raise_for_status()
                self.assertEqual(request("GET", "/api/jobs").status_code, 401)
                self.assertEqual(request("POST", "/api/auth/login",
                    json={"username": "fresh-admin", "password": password}).status_code, 401)
                request("POST", "/api/auth/login",
                    json={"username": "admin", "password": password}).raise_for_status()
                self.assertEqual(credential_key(), key)
                with main.db() as c:
                    token = c.execute("SELECT password FROM connections").fetchone()[0]
                    self.assertEqual(main.CIPHER.decrypt(token.encode()), b"remote-password")
            db, _, cipher = load_config()
            self.assertTrue(db.is_relative_to(fresh))
            initialize(db, cipher)
            with foundation.server() as request:
                self.assertEqual(request("POST", "/api/settings/restore", json=payload).status_code, 409)

    def test_backup_restore_requires_matching_separate_key(self):
        initialize(self.db, self.cipher)
        secret = self.cipher.encrypt(b"password").decode()
        with connect(self.db) as c:
            c.execute("INSERT INTO connections(id,password) VALUES('c',?)", (secret,))
        backup, restored = self.root / "backup.sqlite3", self.root / "restored.sqlite3"
        copy_database(self.db, backup)
        with self.assertRaises(FileExistsError):
            copy_database(self.db, backup)
        wrong = self.root / "wrong-key"
        wrong.write_bytes(Fernet.generate_key())
        with self.assertRaisesRegex(RuntimeError, "original key"):
            restore_isolated(backup, restored, wrong)
        self.assertFalse(restored.exists())
        restore_isolated(backup, restored, self.key)
        with connect(restored) as c:
            self.assertEqual(c.execute("SELECT password FROM connections").fetchone()[0], secret)
        with self.assertRaises(FileExistsError):
            restore_isolated(backup, restored, self.key)

    def test_settings_notifications_and_download(self):
        with foundation.server() as request:
            request("PUT", "/api/settings/profile", json={"display_name": "Tester"}).raise_for_status()
            self.assertEqual(request("GET", "/api/settings").json()["profile"]["display_name"], "Tester")
            self.assertEqual(request("PUT", "/api/settings/notifications/gotify",
                json={"enabled": True, "token": "secret", "url": "https://user:pass@example.com"}).status_code, 400)
            request("PUT", "/api/settings/notifications/telegram",
                    json={"enabled": True, "token": "secret", "target": "123"}).raise_for_status()
            request("PUT", "/api/settings/notifications/telegram",
                    json={"enabled": True, "target": "456"}).raise_for_status()
            self.assertNotIn("secret", json.dumps(request("GET", "/api/settings").json()))
            response = MagicMock(status_code=200)
            with patch.object(main.requests, "post", return_value=response) as post:
                request("POST", "/api/settings/notifications/telegram/test").raise_for_status()
                self.assertEqual(post.call_args.kwargs["json"]["chat_id"], "456")
            backup = request("POST", "/api/settings/backup", json={"password": "test-password-123"})
            self.assertEqual(backup.status_code, 410)

    def test_notification_types_filter_delivery(self):
        with foundation.server() as request:
            request("PUT", "/api/settings/notifications/telegram",
                    json={"enabled": True, "token": "secret", "target": "123"}).raise_for_status()
            request("PUT", "/api/settings/notification-types",
                    json={"types": ["analyzed", "cancelled"]}).raise_for_status()
            self.assertEqual(request("GET", "/api/settings").json()["notification_types"], ["analyzed", "cancelled"])
            self.assertEqual(request("PUT", "/api/settings/notification-types",
                                     json={"types": ["unknown"]}).status_code, 422)
            response = MagicMock(status_code=200)
            response.json.return_value = {"ok": True}
            with patch.object(main.requests, "post", return_value=response) as post:
                main.notify_run("missing", "success")
                post.assert_not_called()
                main.notify_run("missing", "analyzed")
                self.assertIn("Analysis completed", post.call_args.kwargs["json"]["text"])
                response.json.return_value = {"ok": False}
                with self.assertRaises(ValueError):
                    main.send_notice("telegram", {"token": "secret", "target": "123"}, "test")

    def test_update_feed_validation_and_failures(self):
        with foundation.server() as request:
            with patch.dict(os.environ, {"CINK_RELEASE_URL": ""}), \
                 patch("app.releases.public_github_release", return_value={"version": main.app.version, "image": "ghcr.io/egamer047/cink@sha256:" + "a" * 64}):
                result = request("POST", "/api/settings/check-updates")
                self.assertEqual(result.status_code, 200)
                self.assertFalse(result.json()["update_available"])
            with patch.dict(os.environ, {"CINK_RELEASE_URL": "http://example.com"}):
                self.assertEqual(request("POST", "/api/settings/check-updates").status_code, 503)
            response = MagicMock()
            response.__enter__.return_value = response
            response.status_code = 200
            response.iter_content.return_value = [b'{"version":"v9.0.0"}']
            with patch.dict(os.environ, {"CINK_RELEASE_URL": "https://example.com/releases"}), \
                 patch.object(main.requests, "get", return_value=response):
                result = request("POST", "/api/settings/check-updates")
                self.assertTrue(result.json()["update_available"])
                response.status_code = 302
                self.assertEqual(request("POST", "/api/settings/check-updates").status_code, 502)
                response.status_code = 200
                response.iter_content.return_value = [b"x" * 65537]
                self.assertEqual(request("POST", "/api/settings/check-updates").status_code, 502)
