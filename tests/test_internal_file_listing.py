import tempfile
import unittest
from pathlib import Path

from app.file_manager import Local


class InternalListingTests(unittest.TestCase):
    def test_internal_folders_are_hidden(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            for name in (".cink-partials", ".cink-trash", "documents", ".ordinary"):
                (root / name).mkdir()
            self.assertEqual({entry["name"] for entry in Local(root).list("")}, {"documents", ".ordinary"})
