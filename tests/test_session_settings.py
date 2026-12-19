import time
import unittest
from base64 import b64decode

from app.database import connect
from app import metrics
import test_foundation as foundation


class SessionSettings(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_dashboard_manual_jobs_preference(self):
        with foundation.server() as request:
            self.assertFalse(request("GET", "/api/settings").json()["dashboard_show_manual"])
            for enabled in (True, False):
                request("PUT", "/api/settings/general", json={
                    "timezone": "UTC", "dashboard_show_manual": enabled
                }).raise_for_status()
                self.assertEqual(request("GET", "/api/settings").json()["dashboard_show_manual"], enabled)

    def test_clock_and_lifetime_usage(self):
        import json
        with foundation.server() as request:
            request("PUT", "/api/settings/general", json={
                "timezone": "UTC", "clock_hours": "24", "clock_date": "iso"
            }).raise_for_status()
            settings = request("GET", "/api/settings").json()
            self.assertEqual((settings["clock_hours"], settings["clock_date"]), ("24", "iso"))
            with connect(self.db) as c:
                for rid, status, size, files in (("sync", "success", 100, 2), ("analysis", "analyzed", 900, 8)):
                    summary = json.dumps({"progress": {"bytes_done": size}, "downloaded": files})
                    c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)", (rid, "job", 1, 2, status, summary, ""))
            usage = request("GET", "/api/settings/usage").json()
            self.assertEqual((usage["bytes"], usage["files"], usage["runs"]), (100, 2, 1))

    def test_idle_expiry_and_activity(self):
        with foundation.server() as request:
            self.assertEqual(request("GET", "/api/settings").json()["idle_minutes"], 5)
            request("PUT", "/api/settings/general", json={"timezone": "UTC", "idle_minutes": 1}).raise_for_status()
            request("POST", "/api/auth/activity").raise_for_status()
            with connect(self.db) as c:
                c.execute("UPDATE sessions SET last_activity=? WHERE purpose='session'", (time.time()-61,))
            self.assertEqual(request("GET", "/api/jobs").status_code, 401)
            self.assertFalse(request("GET", "/api/auth/session").json()["authenticated"])
            self.assertEqual(request("POST", "/api/auth/activity").status_code, 401)

    def test_qr_and_network_metrics(self):
        with foundation.server() as request:
            result = request("POST", "/api/auth/mfa/setup", json={"password": "test-password-123"})
            result.raise_for_status()
            data = result.json()
            self.assertTrue(data["uri"].startswith("otpauth://totp/"))
            self.assertIn(data["secret"], data["uri"])
            self.assertIn(b"<svg", b64decode(data["qr"].split(",", 1)[1]))
            request("GET", "/api/settings/resources").raise_for_status()
            usage = request("GET", "/api/settings/resources").json()
            self.assertIn(usage["network_scope"], ("host", "container"))
            self.assertIsNotNone(usage["network_received_per_second"])
            self.assertIsNotNone(usage["network_sent_per_second"])

    def test_automatic_schedule_default_and_manual(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir()
        target.mkdir()
        job = dict(name="Test", source_type="local", source_mount="media", source_path="source",
                   dest_mount="media", dest_path="target")
        with foundation.server() as request:
            request("POST", "/api/jobs", json=job | {"automatic": True}).raise_for_status()
            row = request("GET", "/api/jobs").json()[0]
            self.assertEqual(row["cron"], "0 0 1 * *")
            request("PUT", "/api/jobs/"+row["id"], json=job | {"automatic": False}).raise_for_status()
            row = request("GET", "/api/jobs").json()[0]
            self.assertFalse(row["enabled"])
            self.assertEqual(row["cron"], "")

    def test_schedule_editor_settings_survive_updates_and_duplicates(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir()
        target.mkdir()
        editor = dict(mode="monthly", every="1", time="02:30", monthday="5",
                      cron="", days=[True]*7)
        job = dict(name="Monthly", source_type="local", source_mount="media", source_path="source",
                   dest_mount="media", dest_path="target", automatic=True, cron="30 2 5 * *",
                   schedule_ui=editor)
        with foundation.server() as request:
            jid = request("POST", "/api/jobs", json=job).json()["id"]
            request("PUT", "/api/jobs/"+jid, json=job).raise_for_status()
            duplicate = request("POST", "/api/jobs/"+jid+"/duplicate").json()["id"]
            rows = {r["id"]: r for r in request("GET", "/api/jobs").json()}
            self.assertEqual(rows[jid]["schedule_ui"], editor)
            self.assertEqual(rows[duplicate]["schedule_ui"], editor)
