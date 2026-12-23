import unittest
import test_foundation as foundation


class OnboardingTests(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_account_progress_and_admin_reset(self):
        with foundation.server() as request:
            user = request("POST", "/api/users", json={
                "username": "tour-user", "password": "initial-password-123", "role": "general"
            }).json()
            uid = user["id"]
            request("POST", "/api/auth/login", json={
                "username": "tour-user", "password": "initial-password-123"}).raise_for_status()
            request("POST", "/api/auth/password", json={
                "username": "tour-user", "current_password": "initial-password-123",
                "password": "changed-password-123"}).raise_for_status()
            original = request("GET", "/api/onboarding").json()
            original.update(disabled=True, seen=["dashboard"])
            request("PUT", "/api/onboarding", json=original).raise_for_status()
            self.assertTrue(request("GET", "/api/onboarding").json()["disabled"])
            self.assertEqual(request("POST", f"/api/users/{uid}/onboarding/reset").status_code, 403)
            request("POST", "/api/auth/login", json={
                "username": "admin", "password": "test-password-123"}).raise_for_status()
            request("POST", f"/api/users/{uid}/onboarding/reset").raise_for_status()
            request("POST", "/api/auth/login", json={
                "username": "tour-user", "password": "changed-password-123"}).raise_for_status()
            reset = request("GET", "/api/onboarding").json()
            self.assertFalse(reset["disabled"])
            self.assertEqual(reset["seen"], [])
            self.assertNotEqual(reset["revision"], original["revision"])
            self.assertEqual(request("PUT", "/api/onboarding", json=original).status_code, 409)
            self.assertEqual(request("GET", "/api/onboarding").json(), reset)
