import io
import json
import os
import threading
import unittest
from unittest.mock import MagicMock, patch

from app import main
import test_foundation as foundation


class SyncVerification(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_parallel_mirror_preserves_and_skips_files(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir()
        target.mkdir()
        for i in range(12):
            (source / f"file-{i}").write_bytes(bytes([i])*1024)
        (target / "extra").write_bytes(b"recover me")
        with foundation.server() as request:
            job=dict(name="parallel",source_type="local",source_mount="media",source_path="source",
                     dest_mount="media",dest_path="target",delete_extras=True,parallel_transfers=4)
            jid=request("POST","/api/jobs",json=job).json()["id"]
            self.assertEqual(request("GET","/api/jobs").json()[0]["parallel_transfers"],4)
            first=main.run_job(jid)
            self.assertEqual(first["status"],"success")
            self.assertEqual(first["counts"]["downloaded"],12)
            self.assertFalse((target/"extra").exists())
            second=main.run_job(jid)
            self.assertEqual(second["counts"]["skipped"],12)
            self.assertEqual(second["counts"]["downloaded"],0)

    def test_planned_bytes_exclude_skips_and_speed_uses_transfer_time(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir()
        target.mkdir()
        (source / "existing").write_bytes(b"existing")
        (source / "new").write_bytes(b"new content")
        (target / "existing").write_bytes(b"existing")
        with foundation.server() as request:
            jid = request("POST", "/api/jobs", json=dict(
                name="metrics", source_type="local", source_mount="media", source_path="source",
                dest_mount="media", dest_path="target")).json()["id"]
            result = main.run_job(jid)["counts"]["progress"]
            self.assertEqual(result["bytes_planned"], len(b"new content"))
            self.assertEqual(result["bytes_done"], len(b"new content"))
            self.assertGreater(result["transfer_seconds"], 0)
            self.assertAlmostEqual(result["average_speed"],
                                   result["bytes_done"] / result["transfer_seconds"])

    def test_repeated_mirror_and_legacy_timestamps(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir()
        target.mkdir()
        (source / "nested").mkdir()
        file = source / "nested" / "file.txt"
        file.write_bytes(b"first")
        os.utime(file, (1_600_000_000, 1_600_000_000))
        with foundation.server() as request:
            jid = request("POST", "/api/jobs", json=dict(
                name="mirror", source_type="local", source_mount="media", source_path="source",
                dest_mount="media", dest_path="target", delete_extras=True)).json()["id"]
            self.assertEqual(main.run_job(jid)["counts"]["downloaded"], 1)
            copied = target / "nested" / "file.txt"
            self.assertEqual(copied.stat().st_mtime_ns, file.stat().st_mtime_ns)
            # Simulate a destination copied by the previous implementation.
            os.utime(copied, (1_700_000_000, 1_700_000_000))
            result = main.run_job(jid)
            self.assertEqual(result["counts"]["downloaded"], 0)
            self.assertEqual(result["counts"]["skipped"], 1)
            file.write_bytes(b"other")
            os.utime(file, (1_600_000_010, 1_600_000_010))
            self.assertEqual(main.run_job(jid, True)["counts"]["downloaded"], 1)
            self.assertEqual(copied.read_bytes(), b"first")
            self.assertEqual(main.run_job(jid)["counts"]["downloaded"], 1)
            self.assertEqual(copied.read_bytes(), b"other")
            self.assertEqual(main.run_job(jid)["counts"]["downloaded"], 0)

    def test_optional_post_transfer_verification(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir()
        target.mkdir()
        (source / "first").write_bytes(b"first")
        (source / "second").write_bytes(b"second")
        with foundation.server() as request:
            job = dict(name="optional", source_type="local", source_mount="media",
                       source_path="source", dest_mount="media", dest_path="target",
                       verify_transfers=False)
            jid = request("POST", "/api/jobs", json=job).json()["id"]
            with patch.object(main, "file_digest", wraps=main.file_digest) as checksum:
                self.assertEqual(main.run_job(jid)["status"], "success")
                checksum.assert_not_called()
            self.assertEqual((target / "first").read_bytes(), b"first")
            (source / "third").write_bytes(b"third")
            job["verify_transfers"] = True
            request("PUT", f"/api/jobs/{jid}", json=job).raise_for_status()
            with patch.object(main, "file_digest", wraps=main.file_digest) as checksum:
                self.assertEqual(main.run_job(jid)["status"], "success")
                self.assertTrue(checksum.called)

    def test_verification_progress_is_separate_from_copy(self):
        from app.verification import track
        progress = main.RunProgress("verify-fixture", "run", False)
        self.addCleanup(lambda: main.PROGRESS.pop("verify-fixture", None))
        progress.item("file", "Transferring", 100)
        progress.transferred(100)
        with track(progress, "file", 100, "Verifying remote upload") as report:
            report(40)
            current = progress.snapshot()["currents"][0]
            self.assertEqual((current["status"], current["verify_done"]), ("Verifying", 40))
            self.assertEqual(progress.snapshot()["bytes_done"], 100)
        self.assertEqual(progress.snapshot()["currents"][0]["status"], "Transferring")

    def test_remote_transfer_window_records_average_speed(self):
        from app.verification import transfer_window
        progress = main.RunProgress("remote-speed", "run", False)
        self.addCleanup(lambda: main.PROGRESS.pop("remote-speed", None))
        with transfer_window(progress):
            progress.transferred(4096)
            self.assertGreater(progress.snapshot()["average_speed"], 0)
        snapshot = progress.snapshot()
        self.assertGreater(snapshot["transfer_seconds"], 0)
        self.assertGreater(snapshot["average_speed"], 0)

    def test_retry_rewinds_partial_payload(self):
        progress = main.RunProgress("fixture", "run", False)
        progress.item("file", "Transferring", 4)
        self.addCleanup(lambda: main.PROGRESS.pop("fixture", None))
        output = io.BytesIO()
        writer = main.ProgressWriter(output, progress)
        remote = MagicMock()
        attempts = []

        def download(path, destination):
            attempts.append(path)
            destination.write(b"ab" if len(attempts) == 1 else b"abcd")
            if len(attempts) == 1:
                raise TimeoutError()

        remote.download.side_effect = download
        cancel = MagicMock()
        cancel.is_set.return_value = False
        cancel.wait.return_value = False
        main.download_with_retry(remote, "file", writer, cancel)
        self.assertEqual(output.getvalue(), b"abcd")
        self.assertEqual(progress.snapshot()["bytes_done"], 4)
        remote.open.assert_called_once()

    def test_restart_marks_interrupted_run(self):
        from app.database import initialize, connect
        initialize(self.db, self.cipher)
        with connect(self.db) as c:
            c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                      ("run", "job", 1, None, "running", json.dumps({}), ""))
        initialize(self.db, self.cipher)
        with connect(self.db) as c:
            row = c.execute("SELECT status,end,logs FROM runs WHERE id='run'").fetchone()
            self.assertEqual(row["status"], "interrupted")
            self.assertIsNotNone(row["end"])
            self.assertIn("restart", row["logs"])
