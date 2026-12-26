import threading
import unittest
from unittest.mock import patch

from app.job_queue import JobQueue


class JobQueueMetricsTests(unittest.TestCase):
    def test_samples_bounded_and_no_identifiers(self):
        queue = JobQueue(threading.Lock())
        cancel = threading.Event()
        with patch("app.job_queue.perf_counter", side_effect=(n / 1000 for n in range(2100))):
            for _ in range(1050):
                self.assertTrue(queue.acquire("private-job-id", 0, cancel, lambda _: None))
                queue.release()
        snapshot = queue.snapshot()
        self.assertEqual(snapshot["acquired"], 1050)
        self.assertEqual(snapshot["wait_samples"], 1024)
        self.assertEqual(snapshot["capacity"], 1024)
        self.assertEqual(snapshot["wait_p50_ms"], 1)
        self.assertEqual(snapshot["wait_p95_ms"], 1)
        self.assertNotIn("private-job-id", repr(snapshot))

    def test_cancel_and_report_failure_leave_queue_usable(self):
        queue = JobQueue(threading.Lock())
        cancel = threading.Event()
        cancel.set()
        self.assertFalse(queue.acquire("cancelled", 0, cancel, lambda _: None))
        cancel.clear()
        def fail(_):
            raise ValueError("fixture failure")
        with self.assertRaises(ValueError):
            queue.acquire("failure", 0, cancel, fail)
        snapshot = queue.snapshot()
        self.assertEqual((snapshot["waiting"], snapshot["cancelled"], snapshot["errors"]), (0, 1, 1))
        self.assertEqual(snapshot["wait_samples"], 0)
        self.assertIsNone(snapshot["wait_p95_ms"])
        self.assertTrue(queue.acquire("next", 0, cancel, lambda _: None))
        queue.release()

    def test_waiting_snapshot_and_priority(self):
        filesystem = threading.Lock()
        filesystem.acquire()
        queue = JobQueue(filesystem)
        ready = {name: threading.Event() for name in ("low", "high")}
        cancel = threading.Event()
        order = []
        def work(name, priority):
            if queue.acquire(name, priority, cancel, lambda _: ready[name].set()):
                try:
                    order.append(name)
                finally:
                    queue.release()
        threads = [threading.Thread(target=work, args=(name, priority))
                   for name, priority in (("low", 0), ("high", 2))]
        try:
            for thread in threads:
                thread.start()
            self.assertTrue(all(event.wait(2) for event in ready.values()))
            self.assertEqual(queue.snapshot()["waiting"], 2)
        finally:
            queue.release()
            for thread in threads:
                thread.join(3)
            cancel.set()
        self.assertTrue(all(not thread.is_alive() for thread in threads))
        self.assertEqual(order, ["high", "low"])
        self.assertEqual(queue.snapshot()["acquired"], 2)
