import threading
import unittest

from app.scheduler import create_scheduler


class SchedulerIsolation(unittest.TestCase):
    def test_maintenance_runs_when_sync_workers_are_occupied(self):
        scheduler = create_scheduler("UTC")
        release = threading.Event()
        entered = threading.Barrier(11)
        maintenance = threading.Event()

        def blocked_sync():
            entered.wait(timeout=10)
            release.wait(timeout=10)

        scheduler.start()
        try:
            for i in range(10):
                scheduler.add_job(blocked_sync, "date", id=f"sync-{i}", executor="sync")
            entered.wait(timeout=10)
            scheduler.add_job(maintenance.set, "date", id="maintenance")
            self.assertTrue(maintenance.wait(timeout=3))
        finally:
            release.set()
            scheduler.shutdown(wait=True)
