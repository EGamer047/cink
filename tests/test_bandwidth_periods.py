import os
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from pydantic import ValidationError
from app.bandwidth import BandwidthLimiter
from app.schemas import BandwidthSettings
from test_foundation import server


class BandwidthPeriodTests(unittest.TestCase):
    def test_fractional_kib_preserves_byte_rate(self):
        settings = BandwidthSettings(rate_kib=1/1024, scheduled_kib=1000000/1024,
                                      periods=[{"start":"22:00","end":"06:00"}])
        self.assertEqual(settings.rate_kib * 1024, 1)
        self.assertEqual(settings.scheduled_kib * 1024, 1000000)

    def test_legacy_window_is_preserved(self):
        settings = BandwidthSettings.model_validate(
            {"rate_kib": 1024, "scheduled_kib": 512, "start": "22:00", "end": "06:00"})
        self.assertEqual(settings.model_dump()["periods"], [{"start": "22:00", "end": "06:00", "color": 0}])
        self.assertEqual(BandwidthSettings.model_validate({}).periods, [])

    def test_limit_overlap_and_invalid_windows(self):
        windows = [{"start": f"{hour:02}:00", "end": f"{hour+1:02}:00"} for hour in range(6)]
        BandwidthSettings(scheduled_kib=20, periods=windows[:5])
        for periods in (windows, [windows[0], windows[0]],
                        [{"start": "22:00", "end": "06:00"}, {"start": "05:59", "end": "07:00"}],
                        [{"start": "09:00", "end": "09:00"}],
                        [{"start": "25:00", "end": "06:00"}]):
            with self.subTest(periods=periods), self.assertRaises(ValidationError):
                BandwidthSettings(scheduled_kib=20, periods=periods)
        with self.assertRaises(ValidationError):
            BandwidthSettings(scheduled_kib=20)
        with self.assertRaises(ValidationError):
            BandwidthSettings(periods=windows[:1])
        with self.assertRaises(ValidationError):
            BandwidthSettings(scheduled_kib=20, periods=[dict(windows[0], color=2), dict(windows[1], color=2)])

    def test_shared_rate_at_minute_boundaries(self):
        limiter = BandwidthLimiter(rate_kib=1024, scheduled_kib=512, periods=[
            {"start": "09:30", "end": "12:15"}, {"start": "22:00", "end": "06:00"}])
        with patch("app.bandwidth.datetime") as clock:
            for hour, minute, expected in ((9, 29, 1024), (9, 30, 512), (12, 14, 512),
                                           (12, 15, 1024), (23, 0, 512), (5, 59, 512), (6, 0, 1024)):
                clock.now.return_value = datetime(2026, 1, 1, hour, minute)
                self.assertEqual(limiter.current_rate(), expected)

    def test_job_api_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            media = root / "media"
            for directory in ("source", "destination"):
                (media / directory).mkdir(parents=True)
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": str(media),
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(), "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                settings = {"rate_kib": 1024, "scheduled_kib": 512, "periods": [
                    {"start": "09:30", "end": "12:00", "color": 0}, {"start": "22:00", "end": "06:00", "color": 1}]}
                job = {"name": "Bandwidth test", "source_type": "local", "source_mount": "media",
                       "source_path": "source", "dest_mount": "media", "dest_path": "destination",
                       "bandwidth": settings}
                response = request("POST", "/api/jobs", json=job)
                response.raise_for_status()
                jid = response.json()["id"]
                saved = next(j for j in request("GET", "/api/jobs").json() if j["id"] == jid)
                self.assertEqual(saved["bandwidth"], settings)
                job["bandwidth"] = {**settings, "periods": settings["periods"] * 3}
                self.assertEqual(request("PUT", "/api/jobs/" + jid, json=job).status_code, 422)
