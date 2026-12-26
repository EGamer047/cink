"""Priority ordering for syncs waiting for exclusive filesystem access."""
from collections import deque
from math import ceil
import threading
from time import perf_counter


class JobQueue:
    WAIT_CAPACITY = 1024

    def __init__(self, filesystem):
        self.filesystem = filesystem
        self.condition = threading.Condition()
        self.waiting = []
        self.sequence = 0
        self.wait_samples = deque(maxlen=self.WAIT_CAPACITY)
        self.acquired = self.cancelled = self.errors = 0

    def acquire(self, job_id, priority, cancel, report):
        started = perf_counter()
        outcome = "errors"
        with self.condition:
            self.sequence += 1
            entry = (-priority, self.sequence, job_id)
            self.waiting.append(entry)
            try:
                while not cancel.is_set():
                    self.waiting.sort()
                    position = self.waiting.index(entry) + 1
                    report(position)
                    if position == 1 and self.filesystem.acquire(blocking=False):
                        outcome = "acquired"
                        return True
                    self.condition.wait(0.1)
                outcome = "cancelled"
                return False
            finally:
                if outcome == "acquired":
                    self.acquired += 1
                    self.wait_samples.append(max(0, (perf_counter() - started) * 1000))
                elif outcome == "cancelled":
                    self.cancelled += 1
                else:
                    self.errors += 1
                self.waiting.remove(entry)
                self.condition.notify_all()

    def release(self):
        with self.condition:
            self.filesystem.release()
            self.condition.notify_all()

    def snapshot(self):
        """Aggregate successful lock waits in milliseconds without retaining job IDs."""
        with self.condition:
            waits = list(self.wait_samples)
            waiting, acquired, cancelled, errors = (
                len(self.waiting), self.acquired, self.cancelled, self.errors)
        waits.sort()

        def percentile(fraction):
            return round(waits[ceil(len(waits) * fraction) - 1], 2) if waits else None

        return {"waiting": waiting, "acquired": acquired, "cancelled": cancelled,
                "errors": errors, "wait_samples": len(waits), "capacity": self.WAIT_CAPACITY,
                "wait_p50_ms": percentile(.5), "wait_p95_ms": percentile(.95),
                "wait_max_ms": round(waits[-1], 2) if waits else None}
