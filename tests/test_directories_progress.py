import threading
import unittest
from unittest.mock import patch

from app import main
import test_foundation as foundation


class DirectoriesAndProgress(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_directory_defaults_to_source_root(self):
        with foundation.server() as request:
            local = request("POST", "/api/directories", json={"name": "Local root", "mount": "media"})
            local.raise_for_status()
            source = request("POST", "/api/connections", json={"name": "Fixture", "protocol": "sftp",
                "host": "example.invalid", "port": 22, "username": "test", "password": "fixture-password"})
            source.raise_for_status()
            remote = request("POST", "/api/directories", json={"name": "Remote root", "connection_id": source.json()["id"]})
            remote.raise_for_status()
            rows = {row["id"]: row for row in request("GET", "/api/directories").json()}
            self.assertEqual(rows[local.json()["id"]]["path"], "")
            self.assertEqual(rows[remote.json()["id"]]["path"], "")
            self.assertEqual(request("POST", "/api/directories", json={"name": "Unsafe", "mount": "media",
                "path": "../outside"}).status_code, 400)

    def test_directory_references_and_progress(self):
        (self.mount / "source").mkdir()
        (self.mount / "target").mkdir()
        (self.mount / "source" / "file.txt").write_bytes(b"hello")
        entered, resume = threading.Event(), threading.Event()
        write = main.ProgressWriter.write

        def pause(writer, block):
            entered.set()
            if not resume.wait(5):
                raise RuntimeError("Test timed out")
            return write(writer, block)

        with foundation.server() as request:
            ids = []
            for path in ("source", "target"):
                response = request("POST", "/api/directories", json=dict(name=path, mount="media", path=path))
                self.assertEqual(response.status_code, 200)
                ids.append(response.json()["id"])
            job = dict(name="test", source_type="local", source_mount="media", source_path="source",
                       dest_mount="media", dest_path="target", source_directory=ids[0], dest_directory=ids[1])
            jid = request("POST", "/api/jobs", json=job).json()["id"]
            self.assertEqual(request("DELETE", "/api/directories/" + ids[0]).status_code, 409)
            self.assertEqual(request("PUT", "/api/directories/" + ids[0],
                                     json=dict(name="source", mount="media", path="target")).status_code, 409)
            with patch.object(main.ProgressWriter, "write", pause):
                worker = threading.Thread(target=main.run_job, args=(jid,))
                worker.start()
                try:
                    self.assertTrue(entered.wait(5))
                    progress = request("GET", "/api/status").json()["progress"][jid]
                    self.assertEqual(progress["files"], 1)
                    self.assertEqual(progress["current"]["size"], 5)
                    self.assertEqual(request("POST", f"/api/jobs/{jid}/reset").status_code, 409)
                    self.assertEqual(request("DELETE", f"/api/jobs/{jid}").status_code, 409)
                    self.assertEqual(request("PUT", f"/api/jobs/{jid}", json=job).status_code, 409)
                    self.assertEqual(request("POST", f"/api/jobs/{jid}/run").status_code, 409)
                finally:
                    resume.set()
                    worker.join(5)
            run = request("GET", "/api/runs/" + progress["run_id"]).json()
            import json
            final = json.loads(run["summary"])["progress"]
            self.assertEqual(final["bytes_done"], 5)
            self.assertEqual(final["completed"], 1)
            self.assertEqual(final["planned_files"], 1)
            self.assertEqual(final["transferred_files"], 1)
            self.assertEqual(final["skipped_files"], 0)
            self.assertEqual(final["failed_files"], 0)
            self.assertEqual(final["items"][0]["status"], "Transferred")
            self.assertEqual(run["status"], "success")

    def test_job_schedule_and_filter_validation(self):
        (self.mount / "source").mkdir()
        (self.mount / "target").mkdir()
        job = dict(name="Scheduled", source_type="local", source_mount="media", source_path="source",
                   dest_mount="media", dest_path="target")
        with foundation.server() as request:
            for invalid in (dict(cron="61 * * * *"), dict(cron="* * *"),
                            dict(interval=10), dict(include_patterns="../secret"), dict(name=" ")):
                self.assertEqual(request("POST", "/api/jobs", json=dict(job, **invalid)).status_code, 400)
            jid = request("POST", "/api/jobs", json=dict(job, cron="0 2 * * mon-fri")).json()["id"]
            saved = request("GET", "/api/jobs").json()[0]
            self.assertIsNotNone(saved["next_run"])
            duplicate = request("POST", f"/api/jobs/{jid}/duplicate").json()["id"]
            copy = next(j for j in request("GET", "/api/jobs").json() if j["id"] == duplicate)
            self.assertFalse(copy["enabled"])
            self.assertIsNone(copy["next_run"])
            self.assertEqual(request("POST", f"/api/jobs/{duplicate}/reset").status_code, 200)
            self.assertEqual(request("DELETE", f"/api/jobs/{duplicate}").status_code, 200)
            self.assertEqual(request("POST", f"/api/jobs/{duplicate}/reset").status_code, 404)
