import hashlib
import io
import json
import os
import threading
import unittest
import requests
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch, MagicMock

from app import checkpoints, main
import test_foundation as foundation


class TransferReliability(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_checkpoint_resume_and_reject_corruption_or_changed_source(self):
        part, metadata = checkpoints.paths(self.mount, "job", "file")
        identity = ["server", 10, 100]
        with self.assertRaises(TimeoutError):
            with checkpoints.open_partial(part, metadata, identity) as output:
                output.write(b"hello")
                raise TimeoutError()
        with checkpoints.open_partial(part, metadata, identity) as output:
            self.assertEqual(output.tell(), 5)
            output.write(b" world")
        part.write_bytes(b"corrupted")
        with checkpoints.open_partial(part, metadata, identity) as output:
            self.assertEqual(output.tell(), 0)
        with checkpoints.open_partial(part, metadata, ["other", 10, 100]) as output:
            self.assertEqual(output.tell(), 0)

    def test_periodic_checkpoint_discards_uncommitted_tail(self):
        part, metadata = checkpoints.paths(self.mount, "job", "file")
        part.write_bytes(b"goodbad tail")
        checkpoints.save(metadata, [1], 4, hashlib.sha256(b"good").hexdigest())
        with checkpoints.open_partial(part, metadata, [1]) as output:
            self.assertEqual(output.tell(), 4)
        self.assertEqual(part.read_bytes(), b"good")

    def test_sftp_resume_rechecks_identity_and_seeks(self):
        class Sftp:
            def stat(self, path):
                return SimpleNamespace(st_size=6, st_mtime=100)
            def open(self, path, mode):
                return io.BytesIO(b"abcdef")
        remote = main.Remote({"id":"id", "host":"host", "port":22, "username":"user", "protocol":"sftp", "path":"/"})
        remote.ftp = Sftp()
        output = io.BytesIO(b"abc")
        output.seek(3)
        progress = main.RunProgress("resume-test", "run", False)
        self.addCleanup(lambda: main.PROGRESS.pop("resume-test", None))
        progress.item("file", "Transferring", 6)
        writer = main.ProgressWriter(output, progress)
        identity = main.sftp_identity(remote, "file")
        main.download_resumable(remote, None, "file", writer, threading.Event(), identity, 1, 1)
        self.assertEqual(output.getvalue(), b"abcdef")
        with self.assertRaises(main.DownloadError):
            main.download_resumable(remote, None, "file", writer, threading.Event(), ["changed"], 1, 1)

    def test_local_resume_and_changed_source(self):
        source = self.mount / "source"
        source.write_bytes(b"abcdef")
        output = io.BytesIO(b"abc"); output.seek(3)
        progress = main.RunProgress("local-resume", "run", False)
        self.addCleanup(lambda: main.PROGRESS.pop("local-resume", None))
        progress.item("file", "Transferring", 6)
        writer = main.ProgressWriter(output, progress)
        identity = main.local_identity(source)
        main.download_resumable(None, source, "file", writer, threading.Event(), identity, 1, 1)
        self.assertEqual(output.getvalue(), b"abcdef")
        source.write_bytes(b"changed")
        with self.assertRaises(main.DownloadError):
            main.download_resumable(None, source, "file", writer, threading.Event(), identity, 1, 1)

    def test_webdav_range_ignored_restarts_from_zero(self):
        remote = MagicMock()
        remote.c = {"protocol":"webdav", "id":"id", "host":"host", "port":443, "username":"user"}
        remote.base = "https://host:443/"
        identity = ["id", "host", 443, "user", "webdav", remote.base, "file", 6, 100]
        output = io.BytesIO(b"abc"); output.seek(3)
        progress = main.RunProgress("webdav-resume", "run", False)
        self.addCleanup(lambda: main.PROGRESS.pop("webdav-resume", None))
        progress.item("file", "Transferring", 6)
        writer = main.ProgressWriter(output, progress)
        def download(path, destination, offset):
            if offset:
                raise main.ResumeUnsupported()
            destination.write(b"abcdef")
        remote.download_from.side_effect = download
        with patch.object(main, "remote_identity", return_value=identity):
            main.download_resumable(remote, None, "file", writer, threading.Event(), identity, 1, 1)
        self.assertEqual(output.getvalue(), b"abcdef")
        self.assertEqual(writer.digest.digest(), hashlib.sha256(b"abcdef").digest())

    def test_ftp_and_ftps_pass_restart_offset(self):
        for protocol in ("ftp", "ftps"):
            remote = main.Remote({"protocol":protocol, "path":"/", "host":"host"})
            remote.ftp = MagicMock()
            remote.ftp.retrbinary.side_effect = lambda cmd, callback, **kw: callback(b"def")
            output = io.BytesIO()
            remote.download_from("file", output, 3)
            self.assertEqual(output.getvalue(), b"def")
            self.assertEqual(remote.ftp.retrbinary.call_args.kwargs["rest"], 3)

    def test_webdav_validates_range_response(self):
        remote = main.Remote({"protocol":"webdav", "path":"/", "host":"example.org"})
        remote.base = "https://example.org:443/"
        remote.session = requests.Session()
        self.addCleanup(remote.session.close)
        sent = []
        def reply(adapter, request, **kwargs):
            sent.append(request)
            response = requests.Response()
            response.status_code = 206
            response.headers["Content-Range"] = "bytes 3-5/6"
            response.raw = io.BytesIO(b"def")
            return response
        with patch.object(requests.adapters.HTTPAdapter, "send", reply):
            output = io.BytesIO()
            remote.download_from("file", output, 3)
        self.assertEqual(sent[0].headers["Range"], "bytes=3-")
        self.assertEqual(output.getvalue(), b"def")

    def test_smb_seeks_to_offset(self):
        remote = main.Remote({"protocol":"smb", "host":"server", "path":"/share", "port":445})
        stream = io.BytesIO(b"abcdef")
        client = MagicMock()
        client.open_file.return_value.__enter__.return_value = stream
        with patch.dict("sys.modules", {"smbclient":client}):
            output = io.BytesIO()
            remote.download_from("file", output, 3)
        self.assertEqual(output.getvalue(), b"def")

    def test_next_file_reconnects_after_network_failure(self):
        class RemoteFixture:
            def __init__(self, connection):
                self.c = connection
                self.connected = False
                self.opens = 0
            def open(self):
                self.connected = True
                self.opens += 1
            def close(self):
                self.connected = False
            def list(self, path):
                return [("first", False, 3, 100), ("second", False, 3, 100)]
            def download(self, path, writer):
                self.download_from(path, writer, 0)
            def download_from(self, path, writer, offset):
                if path == "first":
                    self.connected = False
                    raise ConnectionError("test disconnect")
                if not self.connected:
                    raise ConnectionError("stale session")
                writer.write(b"abc")
        with foundation.server() as request:
            cid = request("POST", "/api/connections", json=dict(name="test", protocol="sftp",
                host="example.org", username="reader", password="test")).json()["id"]
            (self.mount / "target").mkdir()
            jid = request("POST", "/api/jobs", json=dict(name="test", source_connection=cid,
                dest_mount="media", dest_path="target", retry_attempts=1)).json()["id"]
            fixture = RemoteFixture(main.connrow(cid))
            with patch.object(main, "Remote", return_value=fixture), patch.object(main, "remote_identity", return_value=None):
                result = main.run_job(jid)
            self.assertEqual(result["status"], "error")
            self.assertEqual(fixture.opens, 2)
            self.assertFalse((self.mount / "target" / "first").exists())
            self.assertEqual((self.mount / "target" / "second").read_bytes(), b"abc")
            self.assertEqual(request("GET", f"/api/jobs/{jid}/failed-files").json()[0]["path"], "first")

    def test_low_space_blocks_publish_and_individual_retry_never_mirrors(self):
        source, target = self.mount / "source", self.mount / "target"
        source.mkdir(); target.mkdir()
        (source / "bad").write_bytes(b"new")
        (target / "extra").write_bytes(b"keep")
        with foundation.server() as request:
            jid = request("POST", "/api/jobs", json=dict(name="safe", source_type="local", source_mount="media",
                source_path="source", dest_mount="media", dest_path="target", delete_extras=True)).json()["id"]
            with patch.object(main.shutil, "disk_usage", return_value=SimpleNamespace(free=0)):
                result = main.run_job(jid)
            self.assertEqual(result["status"], "error")
            self.assertFalse((target / "bad").exists())
            self.assertTrue((target / "extra").exists())
            failures = request("GET", f"/api/jobs/{jid}/failed-files").json()
            self.assertEqual(failures, [])
            self.assertFalse(result["counts"]["progress"]["storage"]["sufficient"])
            self.assertEqual(main.run_job(jid, retry_path="bad")["status"], "success")
            self.assertEqual((target / "bad").read_bytes(), b"new")
            self.assertTrue((target / "extra").exists())
            self.assertEqual(request("GET", f"/api/jobs/{jid}/failed-files").json(), [])

    @unittest.skipUnless(os.getenv("CINK_LIVE_TESTS") == "1", "Enable isolated protocol fixtures")
    def test_live_sftp_resumes_checkpoint(self):
        from test_live_providers import sftp_fixture
        source = self.root / "remote"
        source.mkdir()
        (source / "file").write_bytes(b"abcdef")
        trust = self.root / "known_hosts"
        with sftp_fixture(source, "test-password", trust) as (port, _):
            with patch.dict(os.environ, {"CINK_KNOWN_HOSTS": str(trust)}), foundation.server() as request:
                cid = request("POST", "/api/connections", json=dict(name="test", protocol="sftp",
                    host="127.0.0.1", port=port, username="reader", password="test-password", path="/")).json()["id"]
                (self.mount / "target").mkdir()
                jid = request("POST", "/api/jobs", json=dict(name="resume", source_connection=cid,
                    source_path="/", dest_mount="media", dest_path="target")).json()["id"]
                remote = main.Remote(main.connrow(cid))
                remote.open()
                try:
                    identity = main.sftp_identity(remote, "file")
                finally:
                    remote.close()
                part, metadata = checkpoints.paths(self.mount / "target", jid, "file")
                part.write_bytes(b"abc")
                checkpoints.save(metadata, identity, 3, hashlib.sha256(b"abc").hexdigest())
                self.assertEqual(main.run_job(jid)["status"], "success")
                self.assertEqual((self.mount / "target" / "file").read_bytes(), b"abcdef")
                self.assertFalse(part.exists())
