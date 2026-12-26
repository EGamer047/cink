import os
import unittest

from app import main
import test_foundation as foundation


class ConflictPolicyTests(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_policy_persistence_resolution_and_restore(self):
        with foundation.server() as request:
            for policy, a_time, b_time, winner in (
                ("location_a", 1000, 2000, "a"),
                ("location_b", 2000, 1000, "b"),
                ("newest", 1000, 2000, "b"),
                ("newest", 2000, 1000, "a"),
                ("newest", 1000, 1000, "a"),
            ):
                with self.subTest(policy=policy, a_time=a_time, b_time=b_time):
                    suffix = str(len(list(self.mount.iterdir())))
                    a, b = self.mount / ("a" + suffix), self.mount / ("b" + suffix)
                    a.mkdir()
                    b.mkdir()
                    (a / "file.txt").write_bytes(b"initial")
                    payload = dict(name="Policy test", source_type="local", source_mount="media",
                                   source_path=a.name, dest_mount="media", dest_path=b.name,
                                   sync_mode="two_way", conflict_policy=policy)
                    response = request("POST", "/api/jobs", json=payload)
                    response.raise_for_status()
                    jid = response.json()["id"]
                    self.assertEqual(main.run_job(jid)["status"], "success")
                    (a / "file.txt").write_bytes(b"edit A")
                    (b / "file.txt").write_bytes(b"edit B")
                    os.utime(a / "file.txt", (a_time, a_time))
                    os.utime(b / "file.txt", (b_time, b_time))
                    result = main.run_job(jid)
                    self.assertEqual(result["status"], "success", result["logs"])
                    self.assertEqual(result["counts"]["conflicts"], 1)
                    expected = b"edit A" if winner == "a" else b"edit B"
                    self.assertEqual((a / "file.txt").read_bytes(), expected)
                    self.assertEqual((b / "file.txt").read_bytes(), expected)
                    copies = request("GET", "/api/operations/conflicts", params={"job_id": jid}).json()["items"]
                    side = "b" if winner == "a" else "a"
                    self.assertTrue(request("GET", "/api/operations/availability").json()["conflicts"])
                    entry = next(x for x in copies if x["side"] == side)
                    root = b if side == "b" else a
                    self.assertEqual((root / entry["path"]).read_bytes(), b"edit B" if winner == "a" else b"edit A")
                    restore = request("POST", "/api/operations/conflicts/restore", json={
                        "job_id": jid, "side": side, "path": entry["path"], "confirm": True})
                    restore.raise_for_status()
                    self.assertEqual((root / "file.txt").read_bytes(), b"edit B" if winner == "a" else b"edit A")
                    self.assertEqual((root / restore.json()["previous_version"]).read_bytes(), expected)
                    self.assertFalse(any(x["path"] == entry["path"] for x in request("GET", "/api/operations/conflicts", params={"job_id": jid}).json()["items"]))
                    copy = request("POST", f"/api/jobs/{jid}/duplicate").json()["id"]
                    with main.db() as c:
                        self.assertEqual(c.execute("SELECT conflict_policy FROM jobs WHERE id=?", (copy,)).fetchone()[0], policy)

    def test_recovery_list_hides_empty_run_after_restore(self):
        a, b = self.mount / "a", self.mount / "b"
        a.mkdir()
        b.mkdir()
        (a / "keep").write_text("keep")
        (b / "nested").mkdir()
        (b / "nested" / "old").write_text("old")
        with foundation.server() as request:
            response = request("POST", "/api/jobs", json=dict(name="Mirror", source_type="local",
                source_mount="media", source_path="a", dest_mount="media", dest_path="b", delete_extras=True))
            response.raise_for_status()
            result = main.run_job(response.json()["id"])
            self.assertEqual(result["status"], "success", result["logs"])
            runs = request("GET", "/api/operations/recovery").json()["runs"]
            self.assertEqual(len(runs), 1)
            rid = runs[0]["id"]
            request("POST", "/api/operations/recovery/restore", json={
                "run_id": rid, "path": "nested/old", "confirm": True}).raise_for_status()
            self.assertEqual((b / "nested" / "old").read_text(), "old")
            self.assertEqual(request("GET", "/api/operations/recovery").json()["runs"], [])
