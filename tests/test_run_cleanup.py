import unittest
from unittest.mock import patch

from app import main
import test_foundation as foundation


class RunCleanup(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_shutdown_rejects_queued_runs_before_database_access(self):
        with patch.object(main, "SHUTTING_DOWN", True), patch.object(main, "db") as database:
            self.assertEqual(main.run_job("queued")["status"], "shutting_down")
            database.assert_not_called()

    def test_start_event_failure_releases_job(self):
        (self.mount / "source").mkdir()
        (self.mount / "destination").mkdir()
        with foundation.server() as request:
            response = request("POST", "/api/jobs", json={
                "name": "cleanup fixture", "source_type": "local", "source_mount": "media",
                "source_path": "source", "dest_mount": "media", "dest_path": "destination"})
            response.raise_for_status()
            jid = response.json()["id"]
            with patch.object(main, "event", side_effect=OSError("fixture failure")):
                with self.assertRaises(OSError):
                    main.run_job(jid)
            self.assertNotIn(jid, main.LOCKS)
            self.assertNotIn(jid, main.PROGRESS)
