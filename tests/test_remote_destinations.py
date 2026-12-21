import hashlib
import posixpath
import unittest
from unittest.mock import patch

from app import main, remote_sync
import test_foundation as foundation


class RemoteDestinations(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_remote_metadata_matching_and_cancelled_history(self):
        remote = (False, 100, 150.0)
        history = (120.0, 180.0, 100)
        self.assertTrue(remote_sync.unchanged(100, 90.0, remote, history=history))
        self.assertFalse(remote_sync.unchanged(101, 90.0, remote, history=history))
        self.assertFalse(remote_sync.unchanged(100, 130.0, remote, history=history))
        self.assertFalse(remote_sync.unchanged(100, 90.0, (False, 100, 200.0), history=history))
        state = dict(source_size=100, source_mtime=90.0, dest_size=100, dest_mtime=150.0)
        self.assertTrue(remote_sync.unchanged(100, 90.0, remote, state=state))
        self.assertFalse(remote_sync.unchanged(100, 91.0, remote, state=state))
        self.assertFalse(remote_sync.unchanged(100, 90.0, (False, 100, 151.0), state=state))

    def test_remote_to_remote(self):
        stores = {"origin": {"file.txt": b"remote source"}, "target": {}}
        class Remote:
            def __init__(self, config):
                self.c = config
                self.files = stores[config["name"]]
            def open(self):
                pass
            def close(self):
                pass
            def list(self, path):
                return [(name, False, len(data), 1) for name, data in self.files.items()]
            def download_from(self, path, sink, offset=0):
                sink.write(self.files[path][offset:])
        class Writer:
            def __init__(self, remote):
                self.files = remote.files
            def can_copy_from(self, source):
                return False
            def upload(self, path, stream, size):
                self.files[path] = stream.read()
            def move_new(self, src, dst):
                if dst in self.files:
                    raise FileExistsError()
                self.files[dst] = self.files.pop(src)
            def remove_stage(self, path):
                self.files.pop(path, None)
        with foundation.server() as request:
            ids = []
            for name in ("origin", "target"):
                ids.append(request("POST", "/api/connections", json=dict(name=name, protocol="webdav",
                    host=name+".example.org", port=443, username="u", password="p", path="/")).json()["id"])
            jid = request("POST", "/api/jobs", json=dict(name="remote copy", source_type="connection",
                source_connection=ids[0], source_path="/", dest_connection=ids[1])).json()["id"]
            with patch.object(main, "Remote", Remote), patch.object(main.remote_write, "RemoteWriter", Writer), \
                    patch.object(main, "remote_identity", return_value=["stable"]):
                result = main.run_job(jid)
            self.assertEqual(result["status"], "success", list(result["logs"]))
            self.assertEqual(stores["target"]["file.txt"], b"remote source")

    def test_remote_copy_update_and_failed_verification(self):
        source = self.mount / "source"
        source.mkdir()
        (source / "folder").mkdir()
        (source / "folder" / "file.txt").write_bytes(b"first")
        files = {}
        folders = {""}
        corrupt = [False]

        class Remote:
            def __init__(self, config):
                self.c = config
            def open(self):
                pass
            def close(self):
                pass
            def list(self, path):
                path = path.strip("/")
                if path not in folders:
                    raise FileNotFoundError()
                return ([(posixpath.basename(p), True, 0, 1) for p in folders
                          if p and posixpath.dirname(p) == path] +
                        [(posixpath.basename(p), False, len(data), 1) for p, data in files.items()
                         if posixpath.dirname(p) == path])
            def download_from(self, path, sink, offset=0):
                sink.write(files[path][offset:])

        class Writer:
            def __init__(self, remote):
                pass
            def mkdir(self, path):
                folders.add(path)
            def upload(self, path, stream, size):
                data = bytearray()
                while block := stream.read(1024):
                    data.extend(block)
                files[path] = b"broken" if corrupt[0] else bytes(data)
            def move_new(self, src, dst):
                if dst in files:
                    raise FileExistsError()
                files[dst] = files.pop(src)
            def remove_stage(self, path):
                files.pop(path, None)

        with foundation.server() as request:
            connection = request("POST", "/api/connections", json=dict(name="target", protocol="webdav",
                host="example.org", port=443, username="u", password="p", path="/")).json()["id"]
            job = dict(name="remote", source_type="local", source_mount="media", source_path="source",
                       dest_connection=connection, dest_path="", enabled=False)
            jid = request("POST", "/api/jobs", json=job).json()["id"]
            self.assertEqual(request("DELETE", f"/api/connections/{connection}").status_code, 409)
            with patch.object(main, "Remote", Remote), patch.object(main.remote_write, "RemoteWriter", Writer):
                self.assertEqual(main.run_job(jid, analyze=True)["status"], "analyzed")
                self.assertEqual(files, {})
                self.assertEqual(main.run_job(jid)["status"], "success")
                self.assertEqual(files["folder/file.txt"], b"first")
                self.assertEqual(main.run_job(jid)["counts"]["skipped"], 1)
                (source / "folder" / "file.txt").write_bytes(b"second")
                corrupt[0] = True
                self.assertEqual(main.run_job(jid)["status"], "error")
                self.assertEqual(files["folder/file.txt"], b"first")
                corrupt[0] = False
                self.assertEqual(main.run_job(jid)["status"], "success")
                self.assertEqual(files["folder/file.txt"], b"second")
                self.assertIn(b"first", files.values())
                job["verify_transfers"] = False
                request("PUT", f"/api/jobs/{jid}", json=job).raise_for_status()
                (source / "folder" / "new.txt").write_bytes(b"unverified")
                original_download = Remote.download_from
                def no_stage_read(remote, path, sink, offset=0):
                    if ".cink-upload-" in path:
                        raise AssertionError("Unexpected checksum readback")
                    return original_download(remote, path, sink, offset)
                with patch.object(Remote, "download_from", no_stage_read):
                    self.assertEqual(main.run_job(jid)["status"], "success")
                self.assertEqual(files["folder/new.txt"], b"unverified")
            job["delete_extras"] = True
            self.assertEqual(request("PUT", f"/api/jobs/{jid}", json=job).status_code, 400)

    def test_same_remote_root_overlap_rejected(self):
        with foundation.server() as request:
            cid = request("POST", "/api/connections", json=dict(name="remote", protocol="sftp",
                host="example.org", port=22, username="u", password="p", path="/data")).json()["id"]
            response = request("POST", "/api/jobs", json=dict(name="overlap", source_type="connection",
                source_connection=cid, source_path="/", dest_connection=cid, dest_path="child"))
            self.assertEqual(response.status_code, 400)
