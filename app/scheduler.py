"""Separate scheduled sync workers from maintenance and monitor callbacks."""
from collections import deque
from datetime import datetime, timezone
from math import ceil
from threading import Lock

from apscheduler.events import (EVENT_JOB_SUBMITTED, EVENT_JOB_MAX_INSTANCES,
                                EVENT_JOB_MISSED, EVENT_JOB_ERROR)
from apscheduler.executors.pool import ThreadPoolExecutor
from apscheduler.schedulers.background import BackgroundScheduler


class SchedulerMetrics:
    """Process-local scheduling counters without job identifiers or payloads."""
    def __init__(self):
        self.lock = Lock()
        self.delays = deque(maxlen=1024)
        self.submitted = self.skipped = self.missed = self.errors = 0

    def observe(self, event):
        with self.lock:
            if event.code == EVENT_JOB_SUBMITTED:
                now = datetime.now(timezone.utc)
                self.submitted += len(event.scheduled_run_times)
                for scheduled in event.scheduled_run_times[-1024:]:
                    self.delays.append(max(0, (now - scheduled).total_seconds() * 1000))
            elif event.code == EVENT_JOB_MAX_INSTANCES:
                self.skipped += len(event.scheduled_run_times)
            elif event.code == EVENT_JOB_MISSED:
                self.missed += 1
            elif event.code == EVENT_JOB_ERROR:
                self.errors += 1

    def snapshot(self):
        with self.lock:
            delays = sorted(self.delays)
            counts = (self.submitted, self.skipped, self.missed, self.errors)
        def percentile(fraction):
            return round(delays[ceil(len(delays) * fraction) - 1], 2) if delays else None
        return {"submitted": counts[0], "max_instance_skips": counts[1], "missed": counts[2],
                "errors": counts[3], "delay_samples": len(delays), "capacity": 1024,
                "submission_p50_ms": percentile(.5), "submission_p95_ms": percentile(.95)}


def create_scheduler(timezone):
    scheduler = BackgroundScheduler(timezone=timezone, executors={
        "default": ThreadPoolExecutor(max_workers=10),
        "sync": ThreadPoolExecutor(max_workers=10),
    })
    scheduler.cink_metrics = SchedulerMetrics()
    scheduler.add_listener(scheduler.cink_metrics.observe, EVENT_JOB_SUBMITTED |
                           EVENT_JOB_MAX_INSTANCES | EVENT_JOB_MISSED | EVENT_JOB_ERROR)
    return scheduler
