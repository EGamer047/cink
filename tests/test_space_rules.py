import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app import file_rules, main, space, trash_cleanup
from app.releases import version_tuple
import test_foundation as foundation


class SpaceAndRules(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_space_estimate_includes_replacements_and_unknown_sizes(self):
        target = self.mount / "existing"
        target.write_bytes(b"1234")
        with patch.object(space.shutil, "disk_usage", return_value=SimpleNamespace(free=20)):
            plan = space.SpacePlan(3)
            plan.add(target, 10)
            plan.add(self.mount / "missing" / "file", None)
            volume = plan.snapshot()["volumes"][0]
            self.assertEqual(volume["required_bytes"], 14)
            self.assertIsNone(volume["sufficient"])
            plan.add(self.mount / "another", 4)
            self.assertFalse(plan.snapshot()["sufficient"])

    def test_rule_boundaries_and_unknown_metadata(self):
        rules = dict(extensions=".MP4, mkv", min_size_mib=1, max_size_mib=2,
                     min_age_minutes=5, max_age_minutes=10)
        self.assertTrue(file_rules.matches_rules(rules, "a.MP4", 1048576, 700, 1000))
        self.assertFalse(file_rules.matches_rules(rules, "a.txt", 1048576, 700, 1000))
        self.assertFalse(file_rules.matches_rules(rules, "a.mp4", None, 700, 1000))
        self.assertFalse(file_rules.matches_rules(rules, "a.mp4", 1048576, None, 1000))
        self.assertTrue(file_rules.matches_rules({}, "a", None, None, 1000))

    def test_mirror_preserves_filtered_source_and_destination(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir(); target.mkdir()
        (source / "keep.mp4").write_bytes(b"x")
        (source / "copy.mp4").write_bytes(b"x" * 1048576)
        (target / "keep.mp4").write_bytes(b"y" * 1048576)
        (target / "extra.mp4").write_bytes(b"z" * 1048576)
        (target / "extra.txt").write_bytes(b"z" * 1048576)
        with foundation.server() as request:
            job = dict(name="rules", source_type="local", source_mount="media", source_path="source",
                       dest_mount="media", dest_path="target", delete_extras=True,
                       file_rules=dict(extensions="mp4", min_size_mib=1))
            jid = request("POST", "/api/jobs", json=job).json()["id"]
            self.assertEqual(request("GET", "/api/jobs").json()[0]["file_rules"]["extensions"], "mp4")
            analysis = main.run_job(jid, analyze=True)
            self.assertEqual(analysis["status"], "analyzed", str(list(analysis["logs"])))
            self.assertFalse((target / "copy.mp4").exists())
            self.assertEqual(main.run_job(jid)["status"], "success")
            self.assertTrue((target / "copy.mp4").exists())
            self.assertTrue((target / "keep.mp4").exists())
            self.assertTrue((target / "extra.txt").exists())
            self.assertFalse((target / "extra.mp4").exists())
            copy = request("POST", f"/api/jobs/{jid}/duplicate").json()["id"]
            jobs = request("GET", "/api/jobs").json()
            self.assertEqual(next(j for j in jobs if j["id"] == copy)["file_rules"]["min_size_mib"], 1)
            job["file_rules"] = dict(min_size_mib=2, max_size_mib=1)
            self.assertEqual(request("PUT", f"/api/jobs/{jid}", json=job).status_code, 400)

    def test_four_part_versions(self):
        self.assertEqual(version_tuple("1.0.5"), version_tuple("1.0.5.0"))
        self.assertGreater(version_tuple("1.0.5.1"), version_tuple("1.0.5"))

    def test_local_content_check_detects_equal_timestamp_edit(self):
        source, target = self.mount / "source", self.mount / "target"
        source.write_bytes(b"abc")
        target.write_bytes(b"xyz")
        stamp = target.stat().st_mtime
        os.utime(source, (stamp, stamp))
        self.assertFalse(main.file_needs_transfer(target, 3, stamp, source))
        self.assertTrue(main.file_needs_transfer(target, 3, stamp, source, verify_contents=True))
        self.assertTrue(main.file_needs_transfer(target, 3, None))

    def test_cleanup_only_accepts_run_ids(self):
        run = "a" * 32
        trash = self.mount / ".cink-trash"
        (trash / run).mkdir(parents=True)
        (trash / run / "file").write_bytes(b"x")
        (trash / "other").mkdir()
        self.assertFalse(trash_cleanup.remove_run(self.mount, "../other"))
        self.assertFalse(trash_cleanup.remove_run(self.mount, "other"))
        self.assertTrue(trash_cleanup.remove_run(self.mount, run))
        self.assertTrue((trash / "other").exists())
