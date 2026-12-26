import sqlite3
import unittest
from contextlib import contextmanager
from unittest.mock import Mock

import requests
from fastapi import HTTPException

from app import automation, notice_delivery, operations_insights as ops, file_rules, storage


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

    def test_file_selection_and_rules(self):
        job = {"include_patterns": "*.mkv", "exclude_patterns": "media/*.tmp"}
        self.assertFalse(storage.selected(job, "media/file.tmp", False))
        self.assertFalse(storage.selected(job, "media/.hidden", False))
        self.assertFalse(storage.selected(job, "media/file.txt", False))
        self.assertTrue(storage.selected(job, "media/file.mkv", False))
        self.assertTrue(storage.selected(job, "media/folder", True))
        self.assertIn("extension", file_rules.exclusion_reason({"extensions": "mkv"}, "file.txt", 2, 10, 100))
        self.assertIn("smaller", file_rules.exclusion_reason({"min_size_mib": 3}, "file.mkv", 2, 10, 100))
        self.assertIsNone(file_rules.exclusion_reason({"extensions": "mkv"}, "file.mkv", 2, 10, 100))

    def test_analysis_and_revision(self):
        self.assertEqual(ops.analysis_entries("Create: a\nWould remove: b", kind="remove")["items"],
                         [{"kind": "remove", "detail": "b"}])
        ops.record_revision(self.conn, "a", {"name": "old"}, {"name": "new"})
        self.assertEqual(self.conn.execute("SELECT count(*) FROM job_revisions").fetchone()[0], 1)
        self.assertEqual(ops.failure_hint("Mirror source has no eligible files")["code"], "mirror")
