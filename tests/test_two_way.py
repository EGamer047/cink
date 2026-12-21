import json
import unittest

from app import main
import test_foundation as foundation


class TwoWay(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def folders(self):
        a, b = self.mount / "a", self.mount / "b"
        a.mkdir()
        b.mkdir()
        return a, b

    def job(self, request, **extra):
        data = dict(name="Two way", source_type="local", source_mount="media", source_path="a",
                    dest_mount="media", dest_path="b", sync_mode="two_way")
        data.update(extra)
        response = request("POST", "/api/jobs", json=data)
        response.raise_for_status()
        return response.json()["id"]

    def test_changes_conflicts_and_restore(self):
        a, b = self.folders()
        (a / "nested").mkdir()
        (a / "nested/file").write_bytes(b"initial")
        (b / "other").write_bytes(b"from B")
        with foundation.server() as request:
            jid = self.job(request)
            preview = main.run_job(jid, True)
            self.assertEqual(preview["status"], "analyzed", preview["logs"])
            self.assertFalse((b / "nested").exists())
            self.assertFalse((a / "other").exists())
            result = main.run_job(jid)
            self.assertEqual(result["status"], "success", result["logs"])
            self.assertEqual((b / "nested/file").read_bytes(), b"initial")
            self.assertEqual((a / "other").read_bytes(), b"from B")
            (b / "nested/file").write_bytes(b"edit B")
            self.assertEqual(main.run_job(jid)["status"], "success")
            self.assertEqual((a / "nested/file").read_bytes(), b"edit B")
            (a / "nested/file").write_bytes(b"edit A")
            self.assertEqual(main.run_job(jid)["status"], "success")
            self.assertEqual((b / "nested/file").read_bytes(), b"edit A")
            (a / "nested/file").write_bytes(b"conflict A")
            (b / "nested/file").write_bytes(b"conflict B")
            result = main.run_job(jid)
            self.assertEqual(result["status"], "success", result["logs"])
            self.assertEqual(result["counts"]["conflicts"], 1)
            self.assertEqual((b / "nested/file").read_bytes(), b"conflict A")
            self.assertEqual(next((b / "nested").glob(".cink-conflict-*")).read_bytes(), b"conflict B")
            (a / "nested/file").unlink()
            self.assertEqual(main.run_job(jid)["status"], "success")
            self.assertEqual((a / "nested/file").read_bytes(), b"conflict A")
            self.assertEqual(main.run_job(jid)["counts"]["downloaded"], 0)

    def test_initial_collision_and_job_lifecycle(self):
        a, b = self.folders()
        (a / "same").write_bytes(b"A")
        (b / "same").write_bytes(b"B")
        with foundation.server() as request:
            jid = self.job(request)
            result = main.run_job(jid)
            self.assertEqual(result["counts"]["conflicts"], 1)
            copy = request("POST", f"/api/jobs/{jid}/duplicate").json()["id"]
            with main.db() as c:
                self.assertEqual(c.execute("SELECT sync_mode FROM jobs WHERE id=?", (copy,)).fetchone()[0], "two_way")
                self.assertEqual(c.execute("SELECT count(*) FROM two_way_state WHERE job_id=?", (copy,)).fetchone()[0], 0)
            request("POST", f"/api/jobs/{jid}/reset").raise_for_status()
            with main.db() as c:
                self.assertEqual(c.execute("SELECT count(*) FROM two_way_state WHERE job_id=?", (jid,)).fetchone()[0], 0)
            request("DELETE", f"/api/jobs/{jid}").raise_for_status()
            self.assertEqual(request("POST", "/api/jobs", json=dict(name="bad", source_type="local",
                source_mount="media", source_path="a", dest_mount="media", dest_path="b",
                sync_mode="two_way", delete_extras=True)).status_code, 400)

    def test_file_directory_collision_does_not_write(self):
        a, b = self.folders()
        (a / "collision").write_bytes(b"file")
        (b / "collision").mkdir()
        with foundation.server() as request:
            jid = self.job(request)
            self.assertEqual(main.run_job(jid)["status"], "error")
            self.assertEqual((a / "collision").read_bytes(), b"file")
            self.assertTrue((b / "collision").is_dir())
