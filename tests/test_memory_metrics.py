import unittest
from unittest.mock import patch
from pathlib import Path

from app import metrics


class MemoryMetrics(unittest.TestCase):
    def test_working_set_excludes_inactive_file_cache(self):
        with patch.object(metrics, "number", return_value=1000), patch.object(
            Path, "read_text", return_value="file 800\ninactive_file 600\n"
        ):
            self.assertEqual(metrics.container_memory(), (400, 1000, 800))

    def test_missing_stat_preserves_total(self):
        with patch.object(metrics, "number", return_value=1000), patch.object(
            Path, "read_text", side_effect=OSError
        ):
            self.assertEqual(metrics.container_memory(), (1000, 1000, None))
