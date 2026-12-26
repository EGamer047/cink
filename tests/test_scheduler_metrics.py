import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from apscheduler.events import (EVENT_JOB_SUBMITTED, EVENT_JOB_MAX_INSTANCES,
                                EVENT_JOB_MISSED, EVENT_JOB_ERROR)
from app.scheduler import SchedulerMetrics, create_scheduler


class SchedulerMetricsTests(unittest.TestCase):
    def test_counts_and_bounded_delay_samples(self):
        metrics = SchedulerMetrics()
        past = datetime.now(timezone.utc) - timedelta(seconds=1)
        metrics.observe(SimpleNamespace(code=EVENT_JOB_SUBMITTED, scheduled_run_times=[past] * 1100))
        metrics.observe(SimpleNamespace(code=EVENT_JOB_MAX_INSTANCES, scheduled_run_times=[past] * 3))
        metrics.observe(SimpleNamespace(code=EVENT_JOB_MISSED))
        metrics.observe(SimpleNamespace(code=EVENT_JOB_ERROR))
        result = metrics.snapshot()
        self.assertEqual(result["submitted"], 1100)
        self.assertEqual(result["delay_samples"], 1024)
        self.assertEqual(result["max_instance_skips"], 3)
        self.assertEqual(result["missed"], 1)
        self.assertEqual(result["errors"], 1)
        self.assertGreaterEqual(result["submission_p95_ms"], result["submission_p50_ms"])
        self.assertNotIn("job_id", result)

    def test_scheduler_has_listener_and_empty_snapshot(self):
        scheduler = create_scheduler("UTC")
        self.assertIsNone(scheduler.cink_metrics.snapshot()["submission_p50_ms"])
        scheduler.start(paused=True)
        try:
            self.assertTrue(scheduler.running)
        finally:
            scheduler.shutdown()
