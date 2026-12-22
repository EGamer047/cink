import errno
import os
import unittest
from unittest.mock import patch

import test_foundation as foundation
from app import main, storage


class StorageTests(unittest.TestCase):
    def setUp(self):
        foundation.Foundation.setUp(self)
        self.source = self.mount / "source"
        self.dest = self.mount / "out"
        self.other = self.root / "second"
        for path in (self.source, self.dest, self.other):
            path.mkdir()
        os.environ["SYNC_MOUNTS"] += "," + str(self.other)
        self.req = self.enterContext(foundation.server())
        self.job = dict(name="local", source_type="local", source_mount="media",
                        source_path="source", dest_mount="media", dest_path="out")

    def save(self, **changes):
        response = self.req("POST", "/api/jobs", json=dict(self.job, **changes))
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["id"]

    def action(self, op, path, status=200, **changes):
        data = dict(source_mount="media", source_path=path, **changes)
        response = self.req("POST", "/api/files/" + op, json=data)
        self.assertEqual(response.status_code, status, response.text)

    def test_copy_mirror_preview_and_recovery(self):
        extra = self.dest / "extra.txt"
        extra.write_text("keep")
        (self.source / "new").write_text("new")
        jid = self.save()
        self.assertFalse(main.jobs()[0]["delete_extras"])
        self.assertEqual(main.run_job(jid)["status"], "success")
        self.assertTrue(extra.exists())
        self.assertEqual(self.req("PUT", "/api/jobs/"+jid, json=dict(self.job, delete_extras=True)).status_code, 200)
        analysis = main.run_job(jid, True)
        self.assertEqual(analysis["counts"]["planned_removals"], 1)
        self.assertIn("Would remove: extra.txt", analysis["logs"])
        self.assertTrue(extra.exists())
        self.assertFalse((self.dest / ".cink-trash").exists())
        result = main.run_job(jid)
        self.assertEqual(result["counts"]["removed"], 1, result)
        self.assertFalse(extra.exists())
        saved = self.dest / ".cink-trash" / result["run_id"] / "extra.txt"
        self.assertEqual(saved.read_text(), "keep")
        self.assertEqual(main.run_job(jid)["counts"]["removed"], 0)
        self.assertTrue(saved.exists())
        duplicate = self.req("POST", f"/api/jobs/{jid}/duplicate").json()["id"]
        job = next(j for j in main.jobs() if j["id"] == duplicate)
        self.assertTrue(job["delete_extras"])
        self.assertFalse(job["enabled"])

    def test_empty_source_and_filters(self):
        # A nonempty eligible source permits testing destination filtering.
        (self.source / "keep.txt").write_text("keep")
        for name in ("nested/gone.txt", ".hidden.txt", "ignored/file.txt",
                     "ignore.txt", "other.mp4", "old.conflict-123.txt"):
            item = self.dest / name
            item.parent.mkdir(exist_ok=True)
            item.write_text("data")
        jid = self.save(delete_extras=True, include_patterns="*.txt", exclude_patterns="ignored\nignore.txt")
        result = main.run_job(jid)
        self.assertEqual(result["counts"]["removed"], 1, result)
        self.assertFalse((self.dest / "nested/gone.txt").exists())
        self.assertTrue((self.dest / "ignored/file.txt").exists())

    def test_partial_remote_and_cancel(self):
        extra = self.dest / "extra"
        extra.touch()
        connection = dict(protocol="sftp", name="test", host="test.invalid", username="u", password="p")
        cid = self.req("POST", "/api/connections", json=connection).json()["id"]
        jid = self.save(source_type="connection", source_connection=cid, source_path="", delete_extras=True)
        with patch.object(main, "Remote") as remote:
            provider = remote.return_value
            provider.list.side_effect = [[("sub",True,0,0)], OSError()]
            self.assertEqual(main.run_job(jid)["status"], "error")
            self.assertTrue(extra.exists())
            provider.list.side_effect = None
            provider.list.return_value = [("a",False,1,0)]
            provider.download.side_effect = OSError()
            self.assertEqual(main.run_job(jid)["status"], "error")
            self.assertTrue(extra.exists())
            provider.download.side_effect = lambda *_: main.LOCKS[jid].set()
            self.assertEqual(main.run_job(jid)["status"], "cancelled")
            self.assertTrue(extra.exists())
            provider.download.side_effect = lambda _, f: f.write(b"x")
            self.assertEqual(main.run_job(jid)["counts"]["removed"], 1)
            self.assertEqual((self.dest / "a").read_bytes(), b"x")

    def test_file_manager(self):
        self.action("mkdir", "", destination_mount="media", destination_path="source", name="folder")
        (self.source / "folder/a").write_text("sample")
        info = self.req("GET","/api/properties?mount=media&path=source/folder/a").json()
        self.assertEqual(info["size"], 6)
        self.action("copy", "source/folder", 409, destination_mount="media", destination_path="source/folder")
        self.action("copy", "source/folder", destination_mount="second")
        self.action("copy", "source/folder", 409, destination_mount="second")
        self.assertEqual((self.other / "folder/a").read_text(), "sample")
        self.action("rename", "source/folder", name="renamed")
        self.action("move", "source/renamed", destination_mount="media", destination_path="out")
        self.action("delete", "out/renamed", 400)
        self.action("delete", "out/renamed", confirm=True)
        self.assertFalse((self.dest / "renamed").exists())
        self.assertEqual(self.req("GET","/api/files?mount=media&path=out").json()["items"], [])

    def test_cross_device_failure_and_move(self):
        item = self.source / "a"
        item.write_text("sample")
        with patch.object(storage.shutil, "copyfileobj", side_effect=OSError(errno.ENOSPC, "test")):
            self.action("copy", "source/a", 507, destination_mount="second")
        self.assertFalse(list(self.other.iterdir()))
        publish = storage.publish
        def cross_device(source, dest):
            if source.name == "a":
                raise OSError(errno.EXDEV, "test")
            publish(source, dest)
        with patch.object(storage, "publish", side_effect=cross_device):
            self.action("move", "source/a", destination_mount="second")
        self.assertFalse(item.exists())
        self.assertEqual((self.other / "a").read_text(), "sample")

    def test_changed_child_retained_on_move(self):
        source = self.source / "folder"
        source.mkdir()
        (source / "a").write_text("original")
        publish = storage.publish
        def change_during_move(item, target):
            if item.name == "folder":
                raise OSError(errno.EXDEV, "test")
            publish(item, target)
            (source / "a").write_text("edited during move")
        with patch.object(storage, "publish", side_effect=change_during_move):
            self.action("move", "source/folder", 409, destination_mount="second")
        self.assertEqual((source / "a").read_text(), "edited during move")
        self.assertEqual((self.other / "folder/a").read_text(), "original")

    def test_changed_destination_retained(self):
        (self.source / "keep.txt").write_text("keep")
        extra = self.dest / "extra"
        extra.touch()
        jid = self.save(delete_extras=True)
        archive = storage.archive
        def edit_first(*args, **kwargs):
            extra.write_text("new content")
            archive(*args, **kwargs)
        with patch.object(storage, "archive", side_effect=edit_first):
            self.assertEqual(main.run_job(jid)["status"], "error")
        self.assertEqual(extra.read_text(), "new content")
