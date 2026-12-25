import unittest
from types import SimpleNamespace

from fastapi import HTTPException
from app import remote_conflicts as conflicts


class FakeEndpoint:
    def __init__(self):
        self.files = {"folder/.cink-conflict-" + "a" * 32: b"old",
                      "folder/file.txt": b"current"}
        self.fail = None

    def entries(self, parent):
        return {p.rsplit("/", 1)[-1]: SimpleNamespace(directory=False)
                for p in self.files if p.rpartition("/")[0] == parent}

    def info(self, path):
        return SimpleNamespace(directory=False) if path in self.files else None

    def move(self, source, target):
        if source == self.fail or target in self.files:
            raise RuntimeError("move failed")
        self.files[target] = self.files.pop(source)


class RemoteConflictTests(unittest.TestCase):
    def setUp(self):
        self.endpoint = FakeEndpoint()
        self.path = "folder/.cink-conflict-" + "a" * 32
        self.mapping = {self.path: "folder/file.txt"}

    def test_list_restore_and_restore_previous_version(self):
        items = conflicts.listing(self.endpoint, self.mapping)["items"]
        self.assertEqual(items, [{"path": self.path, "original": "folder/file.txt"}])
        result = conflicts.restore(self.endpoint, self.path, self.mapping)
        self.assertEqual(self.endpoint.files["folder/file.txt"], b"old")
        self.assertEqual(conflicts.listing(self.endpoint, self.mapping)["items"], [])
        self.assertEqual(self.endpoint.files[result["previous_version"]], b"current")

    def test_rejects_unrecorded_and_traversal_paths(self):
        for path in ("../file", "/file", "folder/other", "other/a.conflict-" + "b" * 32):
            with self.subTest(path=path), self.assertRaises(HTTPException):
                conflicts.restore(self.endpoint, path, self.mapping)

    def test_failed_publish_restores_current_file(self):
        self.endpoint.fail = self.path
        with self.assertRaises(RuntimeError):
            conflicts.restore(self.endpoint, self.path, self.mapping)
        self.assertEqual(self.endpoint.files["folder/file.txt"], b"current")
        self.assertEqual(self.endpoint.files[self.path], b"old")

class ConflictAccessTests(unittest.TestCase):
    def setUp(self):
        import test_foundation as foundation
        foundation.Foundation.setUp(self)

    def test_restricted_job_blocks_listing_and_restore(self):
        import test_foundation as foundation
        from unittest.mock import patch
        (self.mount / "a").mkdir()
        (self.mount / "b").mkdir()
        with foundation.server() as request:
            response = request("POST", "/api/jobs", json=dict(name="Restricted", source_type="local",
                source_mount="media", source_path="a", dest_mount="media", dest_path="b", sync_mode="two_way"))
            response.raise_for_status()
            jid = response.json()["id"]
            with patch("app.operations_routes.resource_access.job_locations", return_value=(True, False)):
                self.assertEqual(request("GET", "/api/operations/conflicts", params={"job_id": jid}).status_code, 403)
                self.assertEqual(request("POST", "/api/operations/conflicts/restore", json={
                    "job_id": jid, "path": "file.conflict-" + "a" * 32, "confirm": True}).status_code, 403)
