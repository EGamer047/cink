import json
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo

from app.dashboard import overview
from app.database import connect, initialize
import test_foundation as foundation


class Dashboard(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_visibility_is_cached_per_request_and_recent_remains_filtered(self):
        initialize(self.db, self.cipher)
        now = datetime(2026, 12, 17, 12, tzinfo=ZoneInfo("UTC"))
        calls = []
        def visible(connection, job_id):
            calls.append(job_id)
            return job_id == "allowed"
        with connect(self.db) as c:
            for i in range(20):
                c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                          (str(i), "allowed" if i < 10 else "hidden", now.timestamp()+i,
                           None, "success", "{}", ""))
            result = overview(c, "UTC", "today", now, visible)
        self.assertEqual(result["totals"]["success"], 10)
        self.assertEqual(len(result["recent"]), 5)
        self.assertTrue(all(r["job_id"] == "allowed" for r in result["recent"]))
        self.assertCountEqual(calls, ["allowed", "hidden"])

    def test_complete_period_and_analysis_exclusion(self):
        initialize(self.db, self.cipher)
        zone = ZoneInfo("Asia/Colombo")
        now = datetime(2026, 12, 17, 12, tzinfo=zone)
        with connect(self.db) as c:
            for i in range(125):
                summary = json.dumps({"downloaded": 2, "skipped": 1})
                c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                          (str(i), "job", now.timestamp(), now.timestamp(), "success", summary, "log"))
            c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                      ("analysis", "job", now.timestamp(), None, "analyzed",
                       json.dumps({"downloaded": 50, "skipped": 10}), ""))
            c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                      ("bad", "job", now.timestamp(), None, "error", "invalid json", ""))
            c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                      ("old", "job", now.timestamp() - 86400, None, "success", "{}", ""))
            today = overview(c, "Asia/Colombo", "today", now)
            week = overview(c, "Asia/Colombo", "week", now)
        self.assertEqual(today["totals"]["success"], 125)
        self.assertEqual(today["totals"]["analyzed"], 1)
        self.assertEqual(today["files"], 250)
        self.assertEqual(today["skipped"], 125)
        self.assertEqual(sum(b["success"] for b in today["buckets"]), 125)
        self.assertEqual(week["totals"]["success"], 126)
        self.assertEqual(len(today["recent"]), 5)

    def test_local_day_across_dst_and_api(self):
        initialize(self.db, self.cipher)
        zone = ZoneInfo("America/New_York")
        now = datetime(2026, 3, 8, 12, tzinfo=zone)
        with connect(self.db) as c:
            for name, date in [("before", datetime(2026, 3, 7, 23, 59, tzinfo=zone)),
                               ("start", datetime(2026, 3, 8, 0, 1, tzinfo=zone)),
                               ("after", datetime(2026, 3, 9, 0, 1, tzinfo=zone))]:
                c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                          (name, "job", date.timestamp(), None, "success", "{}", ""))
            result = overview(c, "America/New_York", "today", now)
        self.assertEqual(result["totals"]["success"], 1)
        with foundation.server() as request:
            self.assertEqual(request("GET", "/api/dashboard?period=week").status_code, 200)
            self.assertEqual(request("GET", "/api/dashboard?period=invalid").status_code, 422)
