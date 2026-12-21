import unittest
from unittest.mock import patch

from app import main


class CancelledProgressTests(unittest.TestCase):
    def test_cancel_only_finalizes_active_files(self):
        with patch.dict(main.PROGRESS, {}, clear=False):
            progress = main.RunProgress("test-cancelled", "run", False)
            for name in ("done", "active", "waiting"):
                progress.discover(name, False, 10)
            progress.finish_file("done", "Transferred")
            progress.item("active", "Transferring", 10)
            progress.cancel_active_files()
            snapshot = progress.snapshot()
            self.assertEqual([i["status"] for i in snapshot["items"]],
                             ["Transferred", "Cancelled", "Found"])
            self.assertIsNone(snapshot["current"])
            self.assertEqual(snapshot["currents"], [])
            self.assertEqual(snapshot["completed"], 1)


if __name__ == "__main__":
    unittest.main()
