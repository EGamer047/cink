import sqlite3
import unittest
from contextlib import contextmanager
from unittest.mock import Mock

import requests
from fastapi import HTTPException

from app import automation, notice_delivery, operations_insights as ops


class OperationsControls(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript("""
            CREATE TABLE jobs(id TEXT PRIMARY KEY);
            CREATE TABLE job_dependencies(job_id TEXT PRIMARY KEY,parent_id TEXT);
            CREATE TABLE automation_tokens(id TEXT PRIMARY KEY,name,digest,scopes,jobs,expires,created,created_by);
            CREATE TABLE notification_deliveries(id INTEGER PRIMARY KEY,ts,provider,event,job_id,status,attempts);
            CREATE TABLE job_revisions(id INTEGER PRIMARY KEY,job_id,ts,changes);
            INSERT INTO jobs VALUES('a'),('b'),('c');
        """)

    def tearDown(self):
        self.conn.close()

    def test_token_scope_and_dependency_cycle(self):
        token = automation.issue(self.conn, "reader", ["status:read"], [], 1)["token"]
        self.assertEqual(automation.authenticate(self.conn, "Bearer " + token)["scopes"], ["status:read"])
        self.assertIsNone(automation.authenticate(self.conn, "Bearer invalid"))
        with self.assertRaises(HTTPException):
            automation.issue(self.conn, "bad", ["jobs:trigger"], [], 1)
        automation.set_dependency(self.conn, "b", "a")
        automation.set_dependency(self.conn, "c", "b")
        with self.assertRaises(HTTPException):
            automation.set_dependency(self.conn, "a", "c")
        automation.set_dependency(self.conn, "b", None)

    def test_delivery_retry_and_redacted_history(self):
        @contextmanager
        def db():
            with self.conn:
                yield self.conn
        send = Mock(side_effect=[requests.ConnectionError("private"), None])
        self.assertTrue(notice_delivery.deliver("gotify", {"token": "private"}, "private message",
                                               "error", "a", send, db, sleep=lambda _: None))
        row = self.conn.execute("SELECT * FROM notification_deliveries").fetchone()
        self.assertEqual((row["status"], row["attempts"]), ("delivered", 2))
        self.assertNotIn("private", str(tuple(row)))

    def test_filters_analysis_and_revision(self):
        self.assertIn("Exclude pattern 'media/*.tmp'", ops.test_filter("media/file.tmp", 2, 10, {}, "", "media/*.tmp")["reason"])
        self.assertIn("extension", ops.test_filter("media/file.txt", 2, 10, {"extensions": "mkv"}, "", "")["reason"])
        self.assertIn("smaller", ops.test_filter("media/file.mkv", 2, 10, {"min_size_mib": 3}, "", "")["reason"])
        self.assertTrue(ops.test_filter("media/file.mkv", 2, 10, {"extensions": "mkv"}, "", "")["included"])
        self.assertFalse(ops.test_filter("media/.hidden", 2, 10, {}, "", "")["included"])
        self.assertFalse(ops.test_filter("media/file.txt", 2, 10, {"extensions": "mkv"}, "", "")["included"])
        self.assertEqual(ops.analysis_entries("Create: a\nWould remove: b", kind="remove")["items"],
                         [{"kind": "remove", "detail": "b"}])
        ops.record_revision(self.conn, "a", {"name": "old"}, {"name": "new"})
        self.assertEqual(self.conn.execute("SELECT count(*) FROM job_revisions").fetchone()[0], 1)
        self.assertEqual(ops.failure_hint("Mirror source has no eligible files")["code"], "mirror")
