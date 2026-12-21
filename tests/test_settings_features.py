import base64
import json
import sqlite3
import struct
import unittest
import zlib

from app import avatars, log_retention


class SettingsFeatures(unittest.TestCase):
    def test_png_normalization(self):
        def chunk(kind, data):
            return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
        header = struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)
        raw = avatars.SIGNATURE + chunk(b"IHDR", header) + chunk(b"tEXt", b"private") + chunk(b"IDAT", zlib.compress(b"\0\xff\0\0\xff")) + chunk(b"IEND", b"")
        clean = base64.b64decode(avatars.normalize(base64.b64encode(raw).decode()))
        self.assertNotIn(b"private", clean)
        for bad in ["not base64", base64.b64encode(raw[:-8]).decode()]:
            with self.assertRaises(ValueError):
                avatars.normalize(bad)

    def test_prune_preserves_usage_and_running_jobs(self):
        c = sqlite3.connect(":memory:")
        c.row_factory = sqlite3.Row
        c.executescript("""
            CREATE TABLE app_events(id INTEGER PRIMARY KEY, ts REAL);
            CREATE TABLE runs(id TEXT PRIMARY KEY, start REAL, status TEXT, summary TEXT);
            CREATE TABLE preferences(key TEXT PRIMARY KEY, value TEXT);
        """)
        now = 10000000
        summary = json.dumps({"downloaded": 2, "progress": {"bytes_done": 42}})
        c.executemany("INSERT INTO runs VALUES(?,?,?,?)", [
            ("old", 1, "success", summary), ("analysis", 1, "analyzed", summary),
            ("active", 1, "running", summary), ("recent", now, "success", summary)])
        log_retention.prune(c, now)
        log_retention.prune(c, now)
        self.assertEqual({r[0] for r in c.execute("SELECT id FROM runs")}, {"active", "recent"})
        totals = json.loads(c.execute("SELECT value FROM preferences WHERE key='archived_usage'").fetchone()[0])
        self.assertEqual(totals, {"runs": 1, "files": 2, "bytes": 42})
        c.close()
