import unittest

import test_foundation as foundation
from app.request_metrics import RequestMetrics


class RequestMetricsTests(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_capacity_expiry_and_percentiles(self):
        now = [0.0]
        metrics = RequestMetrics(capacity=3, window_seconds=10, clock=lambda: now[0])
        for duration, status in ((1, 200), (2, 500), (3, 200), (4, 200)):
            metrics.record("/api/jobs", "GET", status, duration)
        snapshot = metrics.snapshot()
        self.assertEqual(snapshot["sample_count"], 3)
        self.assertEqual(snapshot["routes"], [{"route": "/api/jobs", "method": "GET",
                         "count": 3, "errors": 1, "p50_ms": 3, "p95_ms": 4, "max_ms": 4}])
        now[0] = 10
        self.assertEqual(metrics.snapshot()["routes"], [])

    def test_http_access_and_redaction(self):
        with foundation.server(authenticated=False) as request:
            self.assertEqual(request("GET", "/api/performance").status_code, 401)
        with foundation.server() as request:
            for role in ("general", "network"):
                request("POST", "/api/users", json={"username": role, "role": role,
                        "password": "initial-password-123"}).raise_for_status()
            request("GET", "/api/operations/search?q=secret-query-marker").raise_for_status()
            request("GET", "/api/unknown-secret-path-marker")
            response = request("GET", "/api/performance")
            response.raise_for_status()
            self.assertIn("submission_p95_ms", response.json()["scheduler"])
            self.assertIn("wait_p95_ms", response.json()["filesystem_queue"])
            self.assertNotIn("secret-query-marker", response.text)
            self.assertNotIn("secret-path-marker", response.text)
            self.assertTrue(any(row["route"] == "/api/operations/search"
                                for row in response.json()["routes"]))
            for role in ("general", "network"):
                request("POST", "/api/auth/login", json={"username": role,
                        "password": "initial-password-123"}).raise_for_status()
                request("POST", "/api/auth/password", json={"username": role,
                        "current_password": "initial-password-123",
                        "password": "changed-password-123"}).raise_for_status()
                self.assertEqual(request("GET", "/api/performance").status_code, 403)
