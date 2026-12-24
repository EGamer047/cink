import threading
import time
import unittest
from datetime import datetime, timezone

from apscheduler.triggers.cron import CronTrigger
from app import main
import test_foundation as foundation


class Scheduling(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def setUp(self):
        foundation.Foundation.setUp(self)
        (self.mount / "source").mkdir()
        (self.mount / "target").mkdir()
        self.job = dict(name="Scheduled", source_type="local", source_mount="media",
                        source_path="source", dest_mount="media", dest_path="target")

    def test_hourly_repeat_window(self):
        trigger = CronTrigger.from_crontab("30 2-23/4 * * mon", timezone="UTC")
        now = datetime(2026, 12, 21, 0, tzinfo=timezone.utc)
        fires = []
        previous = None
        for _ in range(7):
            previous = trigger.get_next_fire_time(previous, now)
            fires.append(previous)
            now = previous
        self.assertEqual([d.hour for d in fires[:6]], [2, 6, 10, 14, 18, 22])
        self.assertTrue(all(d.minute == 30 for d in fires))
        self.assertEqual(fires[6].day, 28)
        CronTrigger.from_crontab("30 9 * * *", timezone="UTC")
        with self.assertRaises(ValueError):
            CronTrigger.from_crontab("30 */59 * * *", timezone="UTC")

    def test_interval_survives_refresh_timezone_and_restart(self):
        with foundation.server() as request:
            jid = request("POST", "/api/jobs", json=self.job | {"interval": 3600}).json()["id"]
            first = request("GET", "/api/jobs").json()[0]
            self.assertAlmostEqual((first["next_run"] - first["schedule_anchor"]) / 3600, 1, places=6)
            request("PUT", "/api/settings/general", json={"timezone": "Asia/Colombo"}).raise_for_status()
            request("PUT", "/api/jobs/" + jid, json=self.job | {"interval": 3600, "name": "Renamed"}).raise_for_status()
            self.assertEqual(request("GET", "/api/jobs").json()[0]["next_run"], first["next_run"])
        with foundation.server() as request:
            row = request("GET", "/api/jobs").json()[0]
            self.assertEqual(row["schedule_anchor"], first["schedule_anchor"])
            self.assertAlmostEqual((row["next_run"] - row["schedule_anchor"]) / 3600, 1, places=6)
            request("PUT", "/api/jobs/" + jid, json=self.job | {"interval": 7200}).raise_for_status()
            changed = request("GET", "/api/jobs").json()[0]
            self.assertGreater(changed["schedule_anchor"], first["schedule_anchor"])
            request("PUT", "/api/jobs/" + jid, json=self.job | {"interval": 7200, "enabled": False}).raise_for_status()
            self.assertIsNone(request("GET", "/api/jobs").json()[0]["next_run"])

    def test_cron_uses_configured_zone_and_rejects_invalid(self):
        with foundation.server() as request:
            self.assertEqual(request("POST", "/api/jobs", json=self.job | {"cron": "bad"}).status_code, 400)
            jid = request("POST", "/api/jobs", json=self.job | {"cron": "0 9 * * *"}).json()["id"]
            before = request("GET", "/api/jobs").json()[0]["next_run"]
            request("PUT", "/api/settings/general", json={"timezone": "Asia/Colombo"}).raise_for_status()
            after = request("GET", "/api/jobs").json()[0]["next_run"]
            self.assertEqual(datetime.fromtimestamp(after, main.ZoneInfo("Asia/Colombo")).hour, 9)
            self.assertNotEqual(before, after)
            self.assertEqual(request("PUT", "/api/settings/general", json={"timezone": "Invalid/Zone"}).status_code, 400)
            self.assertIsNotNone(main.sched.get_job(jid))

    def test_cron_dst_and_overlap(self):
        trigger = CronTrigger.from_crontab("0 9 * * *", timezone="America/New_York")
        winter = trigger.get_next_fire_time(None, datetime(2026, 1, 15, 0, tzinfo=timezone.utc))
        summer = trigger.get_next_fire_time(None, datetime(2026, 7, 15, 0, tzinfo=timezone.utc))
        self.assertEqual(winter.astimezone(timezone.utc).hour, 14)
        self.assertEqual(summer.astimezone(timezone.utc).hour, 13)
        with foundation.server() as request:
            jid = request("POST", "/api/jobs", json=self.job | {"interval": 3600}).json()["id"]
            self.assertEqual(main.sched.get_job(jid).max_instances, 1)
            main.FILESYSTEM.acquire()
            worker = threading.Thread(target=main.scheduled, args=(jid,))
            try:
                worker.start()
                deadline = time.monotonic() + 5
                while jid not in main.LOCKS and time.monotonic() < deadline:
                    time.sleep(0.01)
                self.assertIn(jid, main.LOCKS)
                self.assertEqual(main.run_job(jid)["status"], "already_running")
            finally:
                main.FILESYSTEM.release()
                worker.join(5)
            self.assertFalse(worker.is_alive())
