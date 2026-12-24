import time
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock
from unittest.mock import patch

from app import auth, main
from app import admin
from app import auth_routes
from app.database import connect
from fastapi import HTTPException
import test_foundation as foundation


class AuthSecurity(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_success_does_not_clear_other_clients_global_throttle(self):
        with foundation.server():
            get_db = lambda: connect(self.db)
            with get_db() as c:
                c.execute("DELETE FROM auth_attempts")
            for client in range(11):
                request = SimpleNamespace(client=SimpleNamespace(host=f"fixture-{client}"))
                for _ in range(9):
                    auth_routes.throttle(get_db, request)
            successful = SimpleNamespace(client=SimpleNamespace(host="successful-fixture"))
            key = auth_routes.throttle(get_db, successful)
            auth_routes.clear_attempts(get_db, key)
            with get_db() as c:
                row = c.execute("SELECT count FROM auth_attempts WHERE key='global:login'").fetchone()
                self.assertEqual(row[0] if row else 0, 99)
            auth_routes.throttle(get_db, successful)
            with self.assertRaises(HTTPException) as raised:
                auth_routes.throttle(get_db, successful)
            self.assertEqual(raised.exception.status_code, 429)

    def test_host_and_browser_security_headers(self):
        with foundation.server(authenticated=False) as request:
            response = request("GET", "/health")
            response.raise_for_status()
            self.assertIn("frame-ancestors 'none'", response.headers["Content-Security-Policy"])
            self.assertEqual(request("GET", "/health", headers={"Host": "untrusted.example"}).status_code, 400)
            with patch.dict("os.environ", {"CINK_ALLOWED_HOSTS": "cink.example"}):
                self.assertEqual(request("GET", "/health", headers={"Host": "cink.example"}).status_code, 200)

    def test_first_login_password_and_session_protection(self):
        with foundation.server(authenticated=False) as request:
            self.assertEqual(request("GET", "/api/jobs").status_code, 401)
            self.assertEqual(request("POST", "/api/auth/login", headers={"X-Cink-Request": ""},
                                     json={"username": "admin", "password": "admin"}).status_code, 403)
            login = request("POST", "/api/auth/login", json={"username": "admin", "password": "admin"})
            self.assertTrue(login.json()["must_change"])
            self.assertIn("HttpOnly", login.headers["Set-Cookie"])
            self.assertIn("SameSite=strict", login.headers["Set-Cookie"])
            self.assertEqual(request("GET", "/api/jobs").status_code, 403)
            changed = request("POST", "/api/auth/password", json={"username": "owner",
                              "current_password": "admin", "password": "a-long-new-password"})
            changed.raise_for_status()
            self.assertFalse(changed.json()["must_change"])
            request("GET", "/api/jobs").raise_for_status()
            self.assertEqual(request("POST", "/api/auth/logout").status_code, 200)
            self.assertEqual(request("GET", "/api/jobs").status_code, 401)
            self.assertEqual(request("POST", "/api/auth/login",
                json={"username": "admin", "password": "admin"}).status_code, 401)

    def test_mfa_enrollment_recovery_and_replay(self):
        with foundation.server() as request:
            password = "test-password-123"
            setup = request("POST", "/api/auth/mfa/setup", json={"password": password})
            setup.raise_for_status()
            secret = setup.json()["secret"]
            code = auth.totp(secret, int(time.time() // 30))
            confirmed = request("POST", "/api/auth/mfa/confirm", json={"code": code})
            confirmed.raise_for_status()
            recovery = confirmed.json()["recovery_codes"][0]
            request("POST", "/api/auth/logout")
            login = request("POST", "/api/auth/login", json={"username": "admin", "password": password})
            self.assertTrue(login.json()["mfa_required"])
            self.assertEqual(request("GET", "/api/jobs").status_code, 401)
            self.assertEqual(request("POST", "/api/auth/mfa", json={"code": code}).status_code, 401)
            request("POST", "/api/auth/mfa", json={"code": recovery}).raise_for_status()
            request("POST", "/api/auth/logout")
            request("POST", "/api/auth/login", json={"username": "admin", "password": password})
            self.assertEqual(request("POST", "/api/auth/mfa", json={"code": recovery}).status_code, 401)
            other = confirmed.json()["recovery_codes"][1]
            request("POST", "/api/auth/mfa", json={"code": other}).raise_for_status()
            request("POST", "/api/auth/mfa/disable",
                    json={"password": password, "code": confirmed.json()["recovery_codes"][2]}).raise_for_status()
            self.assertFalse(request("GET", "/api/auth/session").json()["mfa_enabled"])

    def test_login_throttling(self):
        with foundation.server(authenticated=False) as request:
            for _ in range(10):
                self.assertEqual(request("POST", "/api/auth/login",
                    json={"username": "admin", "password": "wrong"}).status_code, 401)
            self.assertEqual(request("POST", "/api/auth/login",
                json={"username": "admin", "password": "admin"}).status_code, 429)

    def test_trusted_device_and_username_change(self):
        with foundation.server() as request:
            password = "test-password-123"
            secret = request("POST", "/api/auth/mfa/setup", json={"password": password}).json()["secret"]
            code = auth.totp(secret, int(time.time() // 30))
            codes = request("POST", "/api/auth/mfa/confirm", json={"code": code}).json()["recovery_codes"]
            request("POST", "/api/auth/logout").raise_for_status()
            self.assertTrue(request("POST", "/api/auth/login",
                json={"username": "admin", "password": password}).json()["mfa_required"])
            response = request("POST", "/api/auth/mfa", json={"code": codes[0], "remember_device": True})
            response.raise_for_status()
            self.assertIn("cink_trusted_device", response.headers["Set-Cookie"])
            request("POST", "/api/auth/logout").raise_for_status()
            self.assertEqual(request("POST", "/api/auth/login",
                json={"username": "admin", "password": "wrong"}).status_code, 401)
            self.assertTrue(request("POST", "/api/auth/login",
                json={"username": "admin", "password": password}).json()["authenticated"])
            self.assertEqual(request("POST", "/api/auth/username",
                json={"username": "owner", "password": "wrong"}).status_code, 401)
            request("POST", "/api/auth/username", json={"username": "owner", "password": password}).raise_for_status()
            request("POST", "/api/auth/devices/revoke").raise_for_status()
            request("POST", "/api/auth/logout").raise_for_status()
            self.assertTrue(request("POST", "/api/auth/login",
                json={"username": "owner", "password": password}).json()["mfa_required"])

    def test_mfa_throttle_survives_password_reauthentication(self):
        with foundation.server() as request:
            password = "test-password-123"
            secret = request("POST", "/api/auth/mfa/setup", json={"password": password}).json()["secret"]
            code = auth.totp(secret, int(time.time() // 30))
            request("POST", "/api/auth/mfa/confirm", json={"code": code}).raise_for_status()
            request("POST", "/api/auth/logout")
            for _ in range(10):
                request("POST", "/api/auth/login", json={"username": "admin", "password": password}).raise_for_status()
                self.assertEqual(request("POST", "/api/auth/mfa", json={"code": "invalid"}).status_code, 401)
            request("POST", "/api/auth/login", json={"username": "admin", "password": password}).raise_for_status()
            self.assertEqual(request("POST", "/api/auth/mfa", json={"code": "invalid"}).status_code, 429)

    def test_staged_checksum_failure_preserves_destination(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir()
        target.mkdir()
        (source / "file").write_bytes(b"new content")
        (target / "file").write_bytes(b"old")
        with foundation.server() as request:
            jid = request("POST", "/api/jobs", json=dict(name="test", source_type="local",
                source_mount="media", source_path="source", dest_mount="media", dest_path="target")).json()["id"]
            with patch.object(main, "file_digest", return_value=b"bad checksum"):
                result = main.run_job(jid)
            self.assertEqual(result["status"], "error")
            self.assertEqual((target / "file").read_bytes(), b"old")
            for temporary in target.glob(".cink-*"):
                self.assertEqual(temporary.name, ".cink-partials")
                self.assertFalse(list(temporary.iterdir()))

    def test_console_reset_revokes_sessions(self):
        with foundation.server() as request:
            with patch("sys.argv", ["admin", "reset-password", "--username", "owner", "--disable-mfa"]), \
                 patch.object(admin.getpass, "getpass", return_value="new-console-password"):
                admin.main()
            self.assertEqual(request("GET", "/api/jobs").status_code, 401)
            result = request("POST", "/api/auth/login", json={"username": "owner",
                             "password": "new-console-password"})
            self.assertTrue(result.json()["must_change"])

    def test_source_browse_uses_saved_credentials_without_returning_them(self):
        with foundation.server() as request:
            source = dict(name="FTP", protocol="ftp", host="example.com", port=21,
                          username="reader", password="secret", path="/", verify_tls=True)
            cid = request("POST", "/api/connections", json=source).json()["id"]
            source.pop("password")
            remote = MagicMock()
            remote.list.return_value = [("folder", True, 0, 0), ("file", False, 1, 0)]
            with patch.object(main, "Remote", return_value=remote) as factory:
                result = request("POST", "/api/connections/browse?connection_id="+cid+"&path=media", json=source)
                result.raise_for_status()
                self.assertEqual(result.json()["items"], [{"name": "folder", "is_directory": True}])
                self.assertEqual(factory.call_args.args[0]["password"], "secret")
                remote.list.assert_called_once_with("media")
                remote.close.assert_called_once()
            source["host"] = "other.example.com"
            self.assertEqual(request("POST", "/api/connections/browse?connection_id="+cid, json=source).status_code, 400)
