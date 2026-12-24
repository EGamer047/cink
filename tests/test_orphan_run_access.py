import sqlite3
import unittest

from fastapi import HTTPException
from app import job_access


class OrphanRunAccess(unittest.TestCase):
    def test_deleted_job_history_is_restricted(self):
        c = sqlite3.connect(":memory:")
        self.addCleanup(c.close)
        c.row_factory = sqlite3.Row
        c.executescript("""
            CREATE TABLE jobs(id TEXT PRIMARY KEY);
            CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT);
            INSERT INTO preferences VALUES ('resource_access_enabled','true');
            CREATE TABLE runs(id TEXT PRIMARY KEY, job_id TEXT);
            CREATE TABLE job_access(job_id TEXT PRIMARY KEY, roles TEXT, users TEXT, authority TEXT);
            INSERT INTO jobs VALUES ('job');
            INSERT INTO runs VALUES ('run','job');
            INSERT INTO job_access VALUES ('job','["admin"]','[]','admin');
            DELETE FROM jobs WHERE id='job';
        """)
        for role in ("general", "network"):
            user = {"id": 2, "role": role}
            self.assertFalse(job_access.visible(c, "job", user))
            with self.assertRaises(HTTPException) as error:
                job_access.require_run(c, "run", user)
            self.assertEqual(error.exception.status_code, 404)
        job_access.require_run(c, "run", {"id": 1, "role": "admin"})

    def test_legacy_orphan_without_policy_is_restricted(self):
        c = sqlite3.connect(":memory:")
        self.addCleanup(c.close)
        c.row_factory = sqlite3.Row
        c.executescript("""
            CREATE TABLE jobs(id TEXT PRIMARY KEY);
            CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT);
            INSERT INTO preferences VALUES ('resource_access_enabled','true');
            CREATE TABLE runs(id TEXT PRIMARY KEY, job_id TEXT);
            CREATE TABLE job_access(job_id TEXT PRIMARY KEY, roles TEXT, users TEXT, authority TEXT);
            INSERT INTO runs VALUES ('run','missing');
        """)
        with self.assertRaises(HTTPException):
            job_access.require_run(c, "run", {"id": 2, "role": "general"})
        c.execute("UPDATE preferences SET value='false' WHERE key='resource_access_enabled'")
        job_access.require_run(c, "run", {"id": 2, "role": "general"})
