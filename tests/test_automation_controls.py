import threading
import time
import unittest
from datetime import datetime
from unittest.mock import patch

from app.bandwidth import BandwidthLimiter
from app.job_queue import JobQueue
from app.folder_monitor import Debouncer, fingerprint
import tempfile
from pathlib import Path


class AutomationControls(unittest.TestCase):
    def test_monitor_waits_for_quiet_period(self):
        monitor = Debouncer()
        self.assertFalse(monitor.observe("job", b"a", 10, 0))
        self.assertFalse(monitor.observe("job", b"b", 10, 1))
        self.assertFalse(monitor.observe("job", b"c", 10, 9))
        self.assertFalse(monitor.observe("job", b"c", 10, 18))
        self.assertTrue(monitor.observe("job", b"c", 10, 19))
        monitor.acknowledge("job")
        self.assertFalse(monitor.observe("job", b"c", 10, 30))
        monitor.retain(set())
        self.assertFalse(monitor.states)

    def test_fingerprint_detects_local_changes(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            job = dict(include_patterns="", exclude_patterns="")
            before = fingerprint(root, job)
            (root / "file").write_bytes(b"abc")
            self.assertNotEqual(before, fingerprint(root, job))

    def test_fingerprint_detects_nested_edits_and_removals(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            job = dict(include_patterns="", exclude_patterns="")
            nested = root / "nested"
            nested.mkdir()
            file = nested / "file"
            file.write_bytes(b"a")
            before = fingerprint(root, job)
            file.write_bytes(b"longer")
            edited = fingerprint(root, job)
            self.assertNotEqual(before, edited)
            file.unlink()
            self.assertNotEqual(edited, fingerprint(root, job))

    def test_priority_and_cancellation(self):
        filesystem = threading.Lock()
        filesystem.acquire()
        queue = JobQueue(filesystem)
        results = []
        events = {name: threading.Event() for name in ("low", "high", "cancel")}
        positions = {name: threading.Event() for name in events}

        def worker(name, priority):
            if queue.acquire(name, priority, events[name], lambda _: positions[name].set()):
                results.append(name)
                queue.release()
            else:
                results.append(name + "-cancelled")

        workers = []
        for name, priority in (("low", 0), ("high", 2), ("cancel", 1)):
            thread = threading.Thread(target=worker, args=(name, priority))
            thread.start()
            workers.append(thread)
            self.assertTrue(positions[name].wait(2))
        events["cancel"].set()
        workers[2].join(2)
        filesystem.release()
        for thread in workers:
            thread.join(2)
            self.assertFalse(thread.is_alive())
        self.assertEqual(results, ["cancel-cancelled", "high", "low"])

    def test_scheduled_bandwidth_and_cancel(self):
        limiter = BandwidthLimiter(100, 20, "22:00", "06:00")
        with patch("app.bandwidth.datetime") as clock:
            clock.now.return_value = datetime(2026, 1, 1, 23)
            self.assertEqual(limiter.current_rate(), 20)
            clock.now.return_value = datetime(2026, 1, 1, 12)
            self.assertEqual(limiter.current_rate(), 100)
        cancel = threading.Event()
        cancel.set()
        with self.assertRaises(InterruptedError):
            limiter.wait(1024, cancel)
