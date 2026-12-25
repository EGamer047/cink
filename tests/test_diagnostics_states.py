import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from app import diagnostics


class DiagnosticsStates(unittest.TestCase):
    def test_multiple_mounts_and_unavailable_storage_are_redacted(self):
        with tempfile.TemporaryDirectory() as tmp, closing(sqlite3.connect(":memory:")) as db:
            root = Path(tmp)
            data, media = root / "data", root / "private-media"
            data.mkdir()
            media.mkdir()
            with patch.dict("os.environ", {"APP_DATA_DIR": str(data), "CINK_BACKUP_DIR": str(data / "backups")}):
                report = diagnostics.report(db, {"available": media, "offline": root / "missing"}, False, "test")
            self.assertTrue(report["database_ok"])
            self.assertFalse(report["scheduler_running"])
            self.assertEqual([m["available"] for m in report["mounts"]], [True, False])
            self.assertIsNone(report["mounts"][1]["free"])
            self.assertNotIn(str(root), json.dumps(report))
