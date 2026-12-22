import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from app.folder_monitor import EventMonitor


class FakeObserver:
    def schedule(self, handler, root, recursive):
        self.handler = handler

    def start(self):
        pass

    def is_alive(self):
        return True

    def stop(self):
        pass

    def join(self, timeout):
        pass


class EventMonitorTests(unittest.TestCase):
    def test_events_avoid_scans_and_reconciliation_detects_missed_changes(self):
        job = {'include_patterns': '', 'exclude_patterns': ''}
        with tempfile.TemporaryDirectory() as tmp, patch('app.folder_monitor.Observer', FakeObserver):
            root = Path(tmp).resolve()
            monitor = EventMonitor()
            self.addCleanup(monitor.retain, set())
            self.assertEqual(monitor.signature('job', root, job, 0), 0)
            handler = monitor.entries['job']['observer'].handler
            handler.on_any_event(SimpleNamespace(event_type='modified', is_directory=False,
                                                  src_path=str(root / 'file')))
            with patch('app.folder_monitor.fingerprint', side_effect=AssertionError('unexpected scan')):
                self.assertEqual(monitor.signature('job', root, job, 15), 1)
            (root / 'missed').write_text('changed')
            self.assertEqual(monitor.signature('job', root, job, 300), 2)

    def test_polling_when_observer_unavailable(self):
        job = {'include_patterns': '', 'exclude_patterns': ''}
        with tempfile.TemporaryDirectory() as tmp, patch('app.folder_monitor.Observer', None):
            root = Path(tmp).resolve()
            monitor = EventMonitor()
            self.assertEqual(monitor.signature('job', root, job, 0), 0)
            (root / 'file').write_text('changed')
            self.assertEqual(monitor.signature('job', root, job, 15), 1)
