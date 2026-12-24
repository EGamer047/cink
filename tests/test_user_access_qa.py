import time
import unittest
import requests
import test_foundation as foundation
from app import auth
from app.database import connect, initialize


class UserAccessQA(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_failed_password_count_survives_successful_login(self):
        with foundation.server() as admin, requests.Session() as client:
            client.trust_env = False
            client.headers["X-Cink-Request"] = "1"
            base = admin("GET", "/health").url.removesuffix("/health")
            user = admin("POST", "/api/users", json={"username": "counter-user",
                "password": "initial-password-123"}).json()
            def count():
                return next(u["failed_attempts"] for u in admin("GET", "/api/users").json()["users"]
                            if u["id"] == user["id"])
            self.assertEqual(client.post(base + "/api/auth/login", json={
                "username": "counter-user", "password": "wrong"}).status_code, 401)
            self.assertEqual(count(), 1)
            self.assertEqual(client.post(base + "/api/auth/login", json={
                "username": "counter-user", "password": "initial-password-123"}).status_code, 200)
            self.assertEqual(count(), 1)
            self.assertEqual(client.post(base + "/api/auth/login", json={
                "username": "counter-user", "password": "wrong"}).status_code, 401)
            self.assertEqual(count(), 2)
            history = admin("GET", "/api/users/login-history").json()["events"]
            self.assertEqual([e["status"] for e in history if e["user_id"] == user["id"]],
                             ["failed", "success", "failed"])

    def test_existing_failure_history_is_backfilled_once(self):
        initialize(self.db, self.cipher)
        with connect(self.db) as c:
            c.execute("INSERT INTO owner(username,password_hash,must_change) VALUES(?,?,0)",
                      ("history-user", auth.password_hash("initial-password-123")))
            uid = c.execute("SELECT id FROM owner WHERE username='history-user'").fetchone()[0]
            for status in ("failed", "success", "failed", "mfa_failed"):
                c.execute("INSERT INTO user_login_events(user_id,username,ts,status) VALUES(?,?,0,?)",
                          (uid, "history-user", status))
            c.execute("PRAGMA user_version=24")
        initialize(self.db, self.cipher)
        initialize(self.db, self.cipher)
        with connect(self.db) as c:
            self.assertEqual(c.execute("SELECT failed_attempts FROM owner WHERE id=?", (uid,)).fetchone()[0], 2)

    def test_disabled_login_counts_only_incorrect_passwords(self):
        with foundation.server() as request:
            user = request("POST", "/api/users", json={"username": "disabled-user",
                "password": "initial-password-123", "role": "general"}).json()
            request("PATCH", f"/api/users/{user['id']}", json={"enabled": False}).raise_for_status()
            def row():
                return next(u for u in request("GET", "/api/users").json()["users"] if u["id"] == user["id"])
            response = request("POST", "/api/auth/login", json={
                "username": "disabled-user", "password": "initial-password-123"})
            self.assertEqual(response.status_code, 403)
            self.assertIn("disabled", response.json()["detail"])
            self.assertEqual(row()["failed_attempts"], 0)
            response = request("POST", "/api/auth/login", json={
                "username": "disabled-user", "password": "incorrect-password"})
            self.assertEqual(response.status_code, 401)
            self.assertEqual(row()["failed_attempts"], 1)

    def test_session_revocation_and_forced_mfa(self):
        with foundation.server() as request, requests.Session() as client:
            client.trust_env = False
            client.headers["X-Cink-Request"] = "1"
            result = request("POST", "/api/users", json={"username": "worker",
                "password": "initial-password-123", "role": "general", "force_mfa": True})
            result.raise_for_status()
            uid = result.json()["id"]
            login = request("POST", "/api/auth/login", json={"username": "worker", "password": "initial-password-123"})
            login.raise_for_status()
            base = login.url.removesuffix("/api/auth/login")
            client.cookies.update(login.cookies)
            self.assertEqual(client.get(base + "/api/jobs").status_code, 403)
            request("POST", "/api/auth/password", json={"username": "worker",
                "current_password": "initial-password-123", "password": "changed-password-123"}).raise_for_status()
            self.assertEqual(client.get(base + "/api/jobs").status_code, 401)
            request("POST", "/api/auth/login", json={"username": "admin", "password": "test-password-123"}).raise_for_status()
            login = client.post(base + "/api/auth/login", json={"username": "worker", "password": "changed-password-123"})
            login.raise_for_status()
            self.assertEqual(client.get(base + "/api/jobs").status_code, 403)
            self.assertEqual(client.post(base + "/api/auth/mfa/disable", json={"password": "changed-password-123"}).status_code, 403)
            request("PATCH", f"/api/users/{uid}", json={"enabled": False}).raise_for_status()
            self.assertEqual(client.get(base + "/api/settings").status_code, 401)
            request("PATCH", f"/api/users/{uid}", json={"enabled": True}).raise_for_status()
            client.post(base + "/api/auth/login", json={"username": "worker", "password": "changed-password-123"}).raise_for_status()
            request("POST", f"/api/users/{uid}/password", json={"password": "reset-password-123"}).raise_for_status()
            self.assertEqual(client.get(base + "/api/settings").status_code, 401)
            self.assertEqual(client.post(base + "/api/auth/login", json={"username": "worker", "password": "changed-password-123"}).status_code, 401)

    def test_additional_admin_and_profile_isolation(self):
        with foundation.server() as request:
            for role in ("admin", "general"):
                request("POST", "/api/users", json={"username": "other-" + role,
                    "password": "initial-password-123", "role": role}).raise_for_status()
            for role in ("admin", "general"):
                request("POST", "/api/auth/login", json={"username": "other-" + role,
                    "password": "initial-password-123"}).raise_for_status()
                request("POST", "/api/auth/password", json={"username": "other-" + role,
                    "current_password": "initial-password-123",
                    "password": "changed-password-123"}).raise_for_status()
                request("PUT", "/api/settings/profile", json={"display_name": role, "email": ""}).raise_for_status()
                settings = request("GET", "/api/settings").json()
                self.assertEqual(settings["profile"]["display_name"], role)
                self.assertIn("timezone", settings)

    def test_temporary_password_and_avatar_listing(self):
        with foundation.server() as request:
            user = request("POST", "/api/users", json={"username": "temporary-user",
                "password": "initial-password-123", "role": "general"}).json()
            uid = user["id"]
            self.assertEqual(request("POST", f"/api/users/{uid}/password",
                json={"password": "11111"}).status_code, 400)
            request("POST", f"/api/users/{uid}/password", json={"password": "111111"}).raise_for_status()
            login = request("POST", "/api/auth/login", json={"username": "temporary-user", "password": "111111"})
            login.raise_for_status()
            self.assertTrue(login.json()["must_change"])
            self.assertEqual(request("POST", "/api/auth/password", json={"username": "temporary-user",
                "current_password": "111111", "password": "111111"}).status_code, 400)
            request("POST", "/api/auth/password", json={"username": "temporary-user",
                "current_password": "111111", "password": "personal-password-123"}).raise_for_status()
            request("PUT", "/api/settings/avatar", json={"action": "generate"}).raise_for_status()
            request("POST", "/api/auth/login", json={"username": "admin", "password": "test-password-123"}).raise_for_status()
            avatar = next(u["avatar"] for u in request("GET", "/api/users").json()["users"] if u["id"] == uid)
            self.assertIn("seed", avatar)
            request("POST", "/api/auth/login", json={"username": "admin",
                "password": "test-password-123"}).raise_for_status()
            self.assertNotEqual(request("GET", "/api/settings").json()["profile"]["display_name"], "general")

    def test_roles_and_lifecycle(self):
        with foundation.server() as request:
            users = {}
            for role in ("general", "network"):
                result = request("POST", "/api/users", json={
                    "username": role, "password": "initial-password-123", "role": role})
                self.assertEqual(result.status_code, 200, result.text)
                users[role] = result.json()["id"]
            for role in ("general", "network"):
                login = request("POST", "/api/auth/login", json={
                    "username": role, "password": "initial-password-123"})
                self.assertTrue(login.json()["must_change"])
                self.assertEqual(request("GET", "/api/jobs").status_code, 403)
                change = request("POST", "/api/auth/password", json={
                    "username": role, "current_password": "initial-password-123",
                    "password": "changed-password-123"})
                self.assertEqual(change.status_code, 200, change.text)
                for route in ("/api/dashboard", "/api/jobs", "/api/file-manager/sources", "/api/settings"):
                    self.assertEqual(request("GET", route).status_code, 200, route)
                for route in ("/api/users", "/api/users/login-history", "/api/settings/backups", "/api/settings/details", "/api/security-audit"):
                    self.assertEqual(request("GET", route).status_code, 403, route)
                for route in ("/api/directories", "/api/connections"):
                    self.assertEqual(request("GET", route).status_code, 200, route)
                    self.assertEqual(request("POST", route, json={}).status_code,
                                     403 if role == "general" else 422, route)
                    self.assertEqual(request("DELETE", route + "/missing").status_code, 403, route)
                    self.assertEqual(request("PUT", route + "/missing", json={}).status_code, 403, route)
                self.assertEqual(request("PATCH", f"/api/users/{users[role]}", json={"role": "admin"}).status_code, 403)
                self.assertEqual(request("PUT", "/api/settings/general", json={}).status_code, 403)
            request("POST", "/api/auth/login", json={"username": "admin", "password": "test-password-123"}).raise_for_status()
            uid = users["general"]
            request("PATCH", f"/api/users/{uid}", json={"enabled": False}).raise_for_status()
            self.assertEqual(request("POST", "/api/auth/login", json={
                "username": "general", "password": "changed-password-123"}).status_code, 403)
            request("POST", "/api/auth/login", json={"username": "admin", "password": "test-password-123"}).raise_for_status()
            request("PATCH", f"/api/users/{uid}", json={"enabled": True, "force_mfa": True}).raise_for_status()
            request("POST", "/api/auth/login", json={"username": "general", "password": "changed-password-123"}).raise_for_status()
            self.assertEqual(request("GET", "/api/jobs").status_code, 403)
            setup = request("POST", "/api/auth/mfa/setup", json={"password": "changed-password-123"})
            setup.raise_for_status()
            code = auth.totp(setup.json()["secret"], int(time.time() // 30))
            request("POST", "/api/auth/mfa/confirm", json={"code": code}).raise_for_status()
            self.assertEqual(request("GET", "/api/jobs").status_code, 200)
            self.assertEqual(request("POST", "/api/auth/mfa/disable", json={
                "password": "changed-password-123", "code": code}).status_code, 403)
            request("POST", "/api/auth/login", json={"username": "admin", "password": "test-password-123"}).raise_for_status()
            request("POST", f"/api/users/{uid}/mfa/reset").raise_for_status()
            request("POST", f"/api/users/{uid}/password", json={"password": "reset-password-123"}).raise_for_status()
            row = next(u for u in request("GET", "/api/users").json()["users"] if u["id"] == uid)
            self.assertFalse(row["mfa_enabled"])
            self.assertTrue(row["must_change"])
            self.assertTrue(row["force_mfa"])
            self.assertIsNotNone(row["last_login"])
            self.assertTrue(request("GET", "/api/users/login-history").json()["events"])
            self.assertEqual(request("DELETE", "/api/users/1").status_code, 400)
            request("DELETE", f"/api/users/{uid}").raise_for_status()
