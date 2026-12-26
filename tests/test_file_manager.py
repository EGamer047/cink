import os
import shutil
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import test_foundation as foundation
from app import main, file_manager as fm


class FileManagerTests(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_background_delete_validates_and_tracks_disposable_items(self):
        (self.mount / "first.txt").write_text("first")
        (self.mount / "second.txt").write_text("second")
        (self.mount / "keep.txt").write_text("keep")
        root = {"kind": "local", "id": "media", "path": ""}
        first = {**root, "path": "first.txt"}
        second = {**root, "path": "second.txt"}
        with foundation.server() as request:
            endpoint = "/api/file-manager/deletions"
            self.assertEqual(request("POST", endpoint, json={"sources": [first]}).status_code, 400)
            self.assertEqual(request("POST", endpoint, json={"sources": [root], "confirm": True}).status_code, 400)
            self.assertEqual(request("POST", endpoint, json={"sources": [first, first], "confirm": True}).status_code, 400)
            self.assertEqual(request("POST", endpoint, json={"sources": [first, {**root, "path": "sub/file"}], "confirm": True}).status_code, 400)
            started = request("POST", endpoint, json={"sources": [first, second], "confirm": True})
            started.raise_for_status()
            transfer_id = started.json()["id"]
            for _ in range(100):
                status = request("GET", "/api/file-manager/transfers/" + transfer_id).json()
                if status["status"] != "running":
                    break
                time.sleep(.02)
            self.assertEqual(status["status"], "success", status)
            self.assertEqual(status["files_done"], 2)
            self.assertEqual(status["percent"], 100)
            self.assertFalse((self.mount / "first.txt").exists())
            self.assertFalse((self.mount / "second.txt").exists())
            self.assertTrue((self.mount / "keep.txt").exists())

    def test_local_operations_and_protection(self):
        other = self.root / "downloads"
        other.mkdir()
        with patch.dict(os.environ, {"SYNC_MOUNTS": f"{self.mount},{other}"}), foundation.server() as request:
            sources = request("GET", "/api/file-manager/sources").json()
            self.assertEqual({s["id"] for s in sources}, {"media", "downloads"})
            root = {"kind": "local", "id": "media", "path": ""}
            other_root = {"kind": "local", "id": "downloads", "path": ""}

            def action(op, source, **kwargs):
                return request("POST", "/api/file-manager/action", json={"action": op, "source": source, **kwargs})

            self.assertEqual(request("GET", "/api/file-manager/list",
                                     params={**root, "path": "../escape"}).status_code, 400)
            self.assertEqual(action("delete", root, confirm=True).status_code, 403)
            action("mkdir", root, name="Photos").raise_for_status()
            upload = request("POST", "/api/file-manager/upload",
                             params={**root, "path": "Photos", "name": "a.txt"}, data=b"hello")
            upload.raise_for_status()
            file = {**root, "path": "Photos/a.txt"}
            self.assertEqual(request("GET", "/api/file-manager/download", params=file).content, b"hello")
            text = request("GET", "/api/file-manager/text", params=file).json()
            update = {"location": file, "content": "edited", "revision": text["revision"]}
            request("PUT", "/api/file-manager/text", json=update).raise_for_status()
            self.assertEqual(request("PUT", "/api/file-manager/text", json=update).status_code, 409)
            self.assertEqual((self.mount / "Photos" / "a.txt").read_bytes(), b"edited")
            self.assertEqual(request("GET", "/api/file-manager/preview", params=file).status_code, 415)
            self.assertEqual(action("delete", file).status_code, 400)
            action("copy", {**root, "path": "Photos"}, destination=other_root).raise_for_status()
            self.assertEqual((other / "Photos" / "a.txt").read_bytes(), b"edited")
            self.assertEqual(action("copy", {**root, "path": "Photos"}, destination=other_root).status_code, 409)
            action("rename", file, name="b.txt").raise_for_status()
            action("move", {**root, "path": "Photos/b.txt"}, destination=other_root).raise_for_status()
            self.assertFalse((self.mount / "Photos" / "b.txt").exists())
            self.assertEqual((other / "b.txt").read_bytes(), b"edited")
            image = {**root, "path": "Photos", "name": "test.png"}
            request("POST", "/api/file-manager/upload", params=image, data=b"image data").raise_for_status()
            preview = request("GET", "/api/file-manager/preview", params={**root, "path": "Photos/test.png"})
            self.assertEqual(preview.content, b"image data")
            self.assertEqual(preview.headers["content-type"], "image/png")
            action("delete", {**other_root, "path": "Photos"}, confirm=True).raise_for_status()
            self.assertFalse((other / "Photos").exists())
            self.assertFalse(list(other.glob(".cink-transfer-*")))

    def test_backup_notifications_respect_types_and_trigger(self):
        with patch.dict(os.environ, {"CINK_BACKUP_DIR": str(self.root / "backups")}), foundation.server() as request:
            request("PUT", "/api/settings/backup-password", json={"password": "test-password-123",
                    "new_password": "backup-password-456"}).raise_for_status()
            main.save_preference("notifications", main.CIPHER.encrypt(
                b'{"telegram":{"enabled":true},"gotify":{"enabled":false}}').decode())
            with patch.object(main, "send_notice") as send:
                main.run_automatic_backup("manual")
                self.assertEqual(send.call_args.args[0], "telegram")
                self.assertIn("Manual", send.call_args.args[2])
                self.assertIn("Backup completed", send.call_args.args[2])
                with patch.object(main.backups, "create_archive", side_effect=OSError()):
                    with self.assertRaises(main.HTTPException):
                        main.run_automatic_backup()
                self.assertIn("Backup failed", send.call_args.args[2])
                self.assertIn("Scheduled", send.call_args.args[2])
                main.save_preference("notification_types", [])
                send.reset_mock()
                main.run_automatic_backup()
                send.assert_not_called()

    def test_all_notification_types_can_be_saved(self):
        with foundation.server() as request:
            types = ["success", "error", "analyzed", "cancelled", "backup_success", "backup_error"]
            request("PUT", "/api/settings/notification-types", json={"types": types}).raise_for_status()
            self.assertEqual(request("GET", "/api/settings").json()["notification_types"], types)

    def test_transfer_progress_and_properties(self):
        other = self.root / "downloads"
        other.mkdir()
        (self.mount / "folder").mkdir()
        (self.mount / "folder" / "video.mkv").write_bytes(b"abc" * 100000)
        with patch.dict(os.environ, {"SYNC_MOUNTS": f"{self.mount},{other}"}), foundation.server() as request:
            source = {"kind": "local", "id": "media", "path": "folder"}
            destination = {"kind": "local", "id": "downloads", "path": ""}
            props = request("GET", "/api/file-manager/properties", params=source).json()
            self.assertEqual(props["child_files"], 1)
            self.assertIn("permissions", props)
            started = request("POST", "/api/file-manager/transfers",
                              json={"action": "copy", "sources": [source], "destination": destination})
            started.raise_for_status()
            transfer_id = started.json()["id"]
            for _ in range(100):
                status = request("GET", "/api/file-manager/transfers/" + transfer_id).json()
                if status["status"] != "running":
                    break
                time.sleep(.03)
            self.assertEqual(status["status"], "success", status)
            self.assertEqual(status["files_done"], 1)
            self.assertEqual(status["copied_bytes"], 300000)
            self.assertEqual(status["percent"], 100)
            self.assertEqual((other / "folder" / "video.mkv").read_bytes(), b"abc" * 100000)
            transfers = request("GET", "/api/file-manager/transfers").json()
            self.assertEqual(transfers[0]["id"], transfer_id)
            self.assertEqual(len(transfers[0]["speed_samples"]), 60)
            pdf = self.mount / "document.pdf"
            pdf.write_bytes(b"%PDF-1.4\n%%EOF")
            response = request("GET", "/api/file-manager/preview",
                               params={**source, "path": "document.pdf"})
            response.raise_for_status()
            self.assertEqual(response.headers["content-type"], "application/pdf")
            self.assertEqual(response.headers["x-frame-options"], "SAMEORIGIN")

    def test_move_progress_uses_move_label(self):
        progress = fm.TransferProgress("move")
        progress.phase("Copying", "file")
        progress.advance(100)
        state = progress.snapshot()
        self.assertEqual(state["phase"], "Moving")
        self.assertEqual(state["copied_bytes"], 100)

    def test_upload_progress_verifies_and_publishes(self):
        import io
        progress = fm.TransferProgress("upload")
        content = b"upload data" * 1000
        progress.discover(len(content))
        fm.upload_file(fm.Local(self.mount), "", "example.txt", io.BytesIO(content), progress)
        progress.finish()
        state = progress.snapshot()
        self.assertEqual(state["work_bytes"], len(content) * 2)
        self.assertEqual(state["files_done"], 1)
        self.assertEqual(state["percent"], 100)
        self.assertEqual((self.mount / "example.txt").read_bytes(), content)

    def test_cancelled_upload_never_publishes(self):
        import io
        progress = fm.TransferProgress("upload")
        progress.discover(100)
        self.assertTrue(progress.cancel())
        with self.assertRaises(fm.HTTPException):
            fm.upload_file(fm.Local(self.mount), "", "cancelled.txt", io.BytesIO(b"x" * 100), progress)
        self.assertFalse((self.mount / "cancelled.txt").exists())
        self.assertFalse(list(self.mount.glob(".cink-transfer-*")))
        publishing = fm.TransferProgress("upload")
        publishing.phase("Publishing file", "example.txt")
        self.assertFalse(publishing.cancel())

    def test_sftp_pipeline_counts_writes_and_preserves_data(self):
        import io

        class Output(io.BytesIO):
            def __init__(self):
                super().__init__()
                self.modes = []
            def set_pipelined(self, enabled):
                self.modes.append(enabled)
            def close(self):
                pass

        output = Output()
        remote = SimpleNamespace(c={"protocol": "sftp"}, base="/",
                                 ftp=SimpleNamespace(open=lambda *_: output))
        store = fm.RemoteFiles(remote)
        store.exists = lambda _: False
        data = b"x" * (5 * 1024 * 1024)
        counted = []
        store.upload("example", fm.ProgressReader(io.BytesIO(data), counted.append))
        self.assertEqual(output.getvalue(), data)
        self.assertEqual(sum(counted), len(data))
        self.assertEqual(output.modes[:3], [True, False, True])

    def test_sftp_adapter_cross_source_copy_and_move(self):
        remote_root = self.root / "remote"
        remote_root.mkdir()

        class SFTP:
            def path(self, path):
                return remote_root / path.lstrip("/")

            def listdir_attr(self, path):
                return [SimpleNamespace(filename=p.name, st_mode=p.stat().st_mode,
                                        st_size=p.stat().st_size, st_mtime=p.stat().st_mtime)
                        for p in self.path(path).iterdir()]

            def open(self, path, mode):
                return self.path(path).open("xb" if mode == "wx" else mode)

            def getfo(self, path, output, callback):
                with self.path(path).open("rb") as source:
                    shutil.copyfileobj(source, output)

            def mkdir(self, path):
                self.path(path).mkdir()

            def rename(self, path, target):
                self.path(path).rename(self.path(target))

            def remove(self, path):
                self.path(path).unlink()

            def rmdir(self, path):
                self.path(path).rmdir()

        remote = main.Remote({"protocol": "sftp", "path": "/"})
        remote.ftp = SFTP()
        store = fm.RemoteFiles(remote)
        (self.mount / "folder").mkdir()
        (self.mount / "folder" / "example.txt").write_text("content")
        fm.perform(fm.Local(self.mount), "folder", store, "", "copy")
        self.assertEqual((remote_root / "folder" / "example.txt").read_text(), "content")
        (self.mount / "destination").mkdir()
        fm.perform(store, "folder", fm.Local(self.mount), "destination", "move")
        self.assertFalse((remote_root / "folder").exists())
        self.assertEqual((self.mount / "destination" / "folder" / "example.txt").read_text(), "content")
