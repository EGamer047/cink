import os
import unittest
from unittest.mock import patch

from app import mirror_guard


class MirrorGuardTests(unittest.TestCase):
    def test_default_boundary(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(mirror_guard.blocked(100))
            self.assertTrue(mirror_guard.blocked(101))

    def test_configured_and_invalid_limits(self):
        with patch.dict(os.environ, {"CINK_MIRROR_MAX_REMOVALS": "2"}):
            self.assertTrue(mirror_guard.blocked(3))
        for value in ("0", "-1", "invalid"):
            with patch.dict(os.environ, {"CINK_MIRROR_MAX_REMOVALS": value}):
                with self.assertRaises(ValueError):
                    mirror_guard.blocked(1)
