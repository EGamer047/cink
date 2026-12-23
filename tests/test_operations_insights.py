import sqlite3
import unittest
import tempfile
from pathlib import Path

from app import operations_insights as ops


class OperationsInsightsTest(unittest.TestCase):
    def test_missing_source_has_specific_failure_hint(self):
        hint = ops.failure_hint("Source directory or mount not found. Check the saved source path.")
        self.assertEqual(hint["code"], "source")
        self.assertIn("source directory", hint["message"])

    def test_opaque_conflict_requires_safe_matching_log(self):
        backup = ".cink-conflict-" + "a" * 32
        logs = [f"Preserved conflict: folder/file.txt → folder/{backup}",
                f"Preserved conflict: ../escape → {backup}",
                f"Preserved conflict: other.txt → folder/{backup}"]
        mapping = ops.preserved_conflict_paths(logs)
        self.assertEqual(mapping, {f"folder/{backup}": "folder/file.txt"})
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            (root / "folder").mkdir()
            (root / "folder" / backup).write_text("previous")
            self.assertEqual(ops.local_conflicts(root)["items"], [])
            self.assertEqual(ops.local_conflicts(root, preserved=mapping)["items"],
                             [{"path": f"folder/{backup}", "original": "folder/file.txt"}])

    def test_analysis_guard_identifies_only_explicit_block(self):
        warning = "Mirror source has no eligible files. No files were removed."
        self.assertEqual(ops.analysis_guard("Would remove: keep.txt\n" + warning), warning)
        self.assertIsNone(ops.analysis_guard("Would remove: keep.txt"))

    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            CREATE TABLE jobs(id,name,enabled,created);
            CREATE TABLE runs(id,job_id,status,start,end);
            CREATE TABLE directories(id,name);
            CREATE TABLE connections(id,name);
            INSERT INTO jobs VALUES('a','Media_100%',1,1),('b','MediaX1000',0,1);
            INSERT INTO runs VALUES('r1','a','success',1,2),('r2','a','error',3,4),
                                   ('r3','a','interrupted',5,6);
            INSERT INTO directories VALUES('d','Media folder');
            INSERT INTO connections VALUES('s','Media server');
        """)

    def tearDown(self):
        self.db.close()

    def test_search_literal_wildcards_and_roles(self):
        rows = ops.search(self.db, "Media_100%", "general")
        self.assertEqual([(r["kind"], r["id"]) for r in rows],
                         [("job", "a"), ("run", "r3"), ("run", "r2"), ("run", "r1")])
        rows = ops.search(self.db, "Media", "network")
        self.assertIn("directory", {r["kind"] for r in rows})
        self.assertIn("source", {r["kind"] for r in rows})
        self.assertNotIn("source", {r["kind"] for r in ops.search(self.db, "Media", "general")})

    def test_health_and_activity(self):
        health = {r["id"]: r for r in ops.job_health(self.db)}
        self.assertEqual(health["a"]["state"], "attention")
        self.assertEqual(health["a"]["consecutive_failures"], 2)
        self.assertEqual(health["a"]["last_success"], 2)
        self.assertEqual(health["b"]["state"], "new")
        self.assertEqual({r["id"]: r["state"] for r in ops.job_health(self.db, ["a"])}["a"], "active")
        page = ops.activity(self.db, 1, 1)
        self.assertEqual(page["total"], 3)
        self.assertEqual(page["items"][0]["id"], "r2")
        self.assertEqual(ops.activity(self.db, status="error")["total"], 1)
