import os
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi import HTTPException

from app import storage


@unittest.skipUnless(sys.platform.startswith("linux"), "Linux descriptor-based reads")
class GuardedMetadataTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.root = self.base / "mount"
        self.root.mkdir()
        self.folder = self.root / "folder"
        self.folder.mkdir()
        (self.folder / "sample.txt").write_text("fixture")
        self.other = self.base / "other"
        self.other.mkdir()
        (self.other / "private.txt").write_text("other fixture")

    def test_file_and_root_properties(self):
        result = storage.file_properties(self.root, "folder/sample.txt", "sample.txt")
        self.assertEqual(result["type"], "file")
        self.assertEqual(result["size"], 7)
        self.assertTrue(result["readable"])
        self.assertEqual(storage.file_properties(self.root, "", "mount")["type"], "folder")

    def test_directory_replacement_does_not_follow_link(self):
        self.folder.rename(self.root / "original")
        self.folder.symlink_to(self.other, target_is_directory=True)
        with self.assertRaises(HTTPException):
            with storage.read_directory(self.root, "folder"):
                self.fail("Linked directory should not be opened")
        with self.assertRaises(HTTPException):
            storage.file_properties(self.root, "folder/private.txt", "private.txt")

    def test_leaf_link_is_reported_without_following(self):
        link = self.folder / "link"
        link.symlink_to(self.other / "private.txt")
        with storage.read_directory(self.root, "folder") as opened:
            entry = storage.listing_entry(opened / "link")
        self.assertTrue(entry["is_symlink"])
        self.assertFalse(entry["is_directory"])
        self.assertEqual(entry["size"], os.lstat(link).st_size)
        with self.assertRaises(HTTPException) as raised:
            storage.file_properties(self.root, "folder/link", "link")
        self.assertEqual(raised.exception.status_code, 403)

    def test_open_directory_remains_anchored_after_rename(self):
        with storage.read_directory(self.root, "folder") as opened:
            self.folder.rename(self.root / "original")
            self.folder.symlink_to(self.other, target_is_directory=True)
            self.assertEqual([entry.name for entry in opened.iterdir()], ["sample.txt"])
