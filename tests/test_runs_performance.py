import sqlite3
import unittest
from contextlib import nullcontext
from unittest.mock import patch

from app import main


class RunsQuery(unittest.TestCase):
    def setUp(self):
        self.connection = sqlite3.connect(":memory:")
        self.connection.row_factory = sqlite3.Row
        self.addCleanup(self.connection.close)
        self.connection.execute("CREATE TABLE runs(id TEXT,job_id TEXT,start REAL,end REAL,status TEXT,summary TEXT,logs TEXT)")
        self.connection.execute("CREATE INDEX runs_job_start ON runs(job_id,start DESC)")
        self.connection.executemany(
            "INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
            ((str(i), "hidden" if i >= 200 else "allowed", i, None, "success", "{}", "")
             for i in range(350)))

    def test_limit_after_filter_and_visibility_once_per_job(self):
        def visible(_connection, jid):
            return jid == "allowed"

        with patch.object(main, "db", return_value=nullcontext(self.connection)), \
                patch.object(main.job_access, "visible", side_effect=visible) as check:
            rows = main.runs()
        self.assertEqual(len(rows), 100)
        self.assertEqual(rows[0]["id"], "199")
        self.assertTrue(all(row["job_id"] == "allowed" for row in rows))
        self.assertEqual(check.call_count, 2)

    def test_filter_requires_access_and_empty_filter_is_not_all(self):
        with patch.object(main, "db", return_value=nullcontext(self.connection)), \
                patch.object(main.job_access, "require") as require, \
                patch.object(main.job_access, "visible", return_value=True):
            rows = main.runs("allowed")
            self.assertEqual(len(rows), 100)
            self.assertTrue(all(row["job_id"] == "allowed" for row in rows))
            require.assert_called_once_with(self.connection, "allowed")
            self.assertEqual(main.runs(""), [])
