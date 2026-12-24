import os
import io
import unittest
from unittest.mock import patch

from fastapi import HTTPException
import requests

from app import main
from app.security import component, contained
import test_foundation as foundation


class Security(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_webdav_delivery_redirect(self):
        remote = main.Remote(dict(protocol="webdav", host="dav.seedr.cc", port=443,
                                  path="/", username="fixture", password="sample", verify_tls=True))
        remote.open()
        self.addCleanup(remote.close)
        remote.session.cookies.set("account", "fixture", domain=".seedr.cc", path="/")
        for target, allowed in [
            ("https://nw33.seedr.cc/object?signature=fixture", True),
            ("https://rd8.seedr.cc/object?signature=fixture", True),
            ("https://rd8.seedr.cc.other.invalid/object", False),
            ("https://rd8.seedr.cc:8443/object", False),
            ("http://nw33.seedr.cc/object", False),
            ("https://nw33.seedr.cc.other.invalid/object", False),
            ("https://nw33.seedr.cc:8443/object", False),
            ("https://fixture@nw33.seedr.cc/object", False),
            ("https://cdn.example.org/object?signature=fixture", True),
        ]:
            sent = []
            def reply(adapter, request, **kwargs):
                sent.append(request)
                response = requests.Response()
                response.url = request.url
                response.request = request
                response.status_code = 307 if len(sent) == 1 else 200
                response.raw = io.BytesIO(b"" if len(sent) == 1 else b"contents")
                if len(sent) == 1:
                    response.headers["Location"] = target
                return response
            with self.subTest(target=target), patch.dict(os.environ, {
                "CINK_WEBDAV_DELIVERY_HOSTS": "dav.seedr.cc=cdn.example.org"
            }), patch.object(requests.adapters.HTTPAdapter, "send", reply):
                output = io.BytesIO()
                if allowed:
                    remote.download("example.txt", output)
                    self.assertEqual(output.getvalue(), b"contents")
                    self.assertEqual(sent[1].url, target)
                    self.assertNotIn("Authorization", sent[1].headers)
                    self.assertNotIn("Cookie", sent[1].headers)
                else:
                    with self.assertRaises(main.DownloadError):
                        remote.download("example.txt", output)
                    self.assertEqual(len(sent), 1)
                self.assertIn("Authorization", sent[0].headers)

    def test_connection_edit_contract(self):
        with foundation.server() as request:
            settings = dict(name="source", protocol="sftp", host="localhost", username="reader")
            cid = request("POST", "/api/connections", json=dict(settings, password="first")).json()["id"]
            route = "/api/connections/" + cid
            with main.db() as db:
                def stored():
                    return db.execute("SELECT password FROM connections WHERE id=?", (cid,)).fetchone()[0]
                original = stored()
                self.assertEqual(request("PUT", route, json=dict(settings, name="renamed")).status_code, 200)
                self.assertEqual(stored(), original)
                self.assertEqual(request("PUT", route, json=dict(settings, protocol="ftp")).status_code, 400)
                self.assertEqual(request("PUT", route, json=dict(settings, password="")).status_code, 422)
                self.assertEqual(stored(), original)
                self.assertEqual(request("PUT", route, json=dict(settings, password="second")).json()["id"], cid)
                self.assertNotEqual(stored(), original)
                self.assertEqual(main.CIPHER.decrypt(stored().encode()), b"second")
            self.assertNotIn("password", request("GET", "/api/connections").json()[0])
            self.assertEqual(request("PUT", "/api/connections/missing", json=settings).status_code, 404)
            capabilities = request("GET", "/api/providers").json()
            self.assertEqual(set(capabilities), {"local", "sftp", "ftp", "ftps", "webdav", "smb"})
            self.assertEqual({p for p, features in capabilities.items() if features["destination"]},
                             {"local", "sftp", "webdav", "smb"})

    def test_files_and_browser(self):
        with foundation.server() as request:
            source = dict(source_mount="media", source_path="", confirm=True, name="new")
            for op in ("copy", "move", "delete", "rename"):
                self.assertEqual(request("POST", "/api/files/" + op, json=source).status_code, 403)
            for name in ("../unsafe", "nested/file", "x\\y", ".", "C:stream"):
                body = dict(source, destination_mount="media", name=name)
                self.assertEqual(request("POST", "/api/files/mkdir", json=body).status_code, 400)
            for path in ("../credential_key", "/etc", "a/../../b"):
                response = request("GET", "/api/files", params={"mount":"media","path":path})
                self.assertEqual(response.status_code, 400)
            body = dict(source, destination_mount="media")
            self.assertEqual(request("POST", "/api/files/mkdir", json=body,
                                     headers={"Origin":"https://other.invalid"}).status_code, 403)
            self.assertFalse((self.mount / "new").exists())
            self.assertEqual(request("POST", "/api/files/mkdir", json=body).status_code, 200)

    def test_analysis_and_sync(self):
        src = self.mount / "src"
        out = self.mount / "out"
        (src / "nested").mkdir(parents=True)
        out.mkdir()
        (src / "nested/file").write_text("content")
        with foundation.server() as request:
            job = dict(name="local", source_type="local", source_mount="media",
                       source_path="src", dest_mount="media", dest_path="out")
            for path in ("src/nested", "src", ""):
                self.assertEqual(request("POST", "/api/jobs", json=dict(job, dest_path=path)).status_code, 400)
            jid = request("POST", "/api/jobs", json=job).json()["id"]
            self.assertEqual(main.run_job(jid, True)["status"], "analyzed")
            self.assertEqual(list(out.iterdir()), [])
            self.assertEqual(main.run_job(jid)["status"], "success")
            self.assertEqual((out / "nested/file").read_text(), "content")

    def test_nested_link(self):
        nested = self.mount / "folder"
        nested.mkdir()
        try:
            (nested / "link").symlink_to(self.key)
        except OSError as exc:
            if os.name == "nt" and exc.winerror == 1314:
                self.skipTest("Windows symlink privilege unavailable. Run the Docker suite.")
            raise
        else:
            with self.assertRaises(HTTPException):
                contained(self.mount, "folder/link")
        with self.assertRaises(HTTPException):
            main.validate_tree(nested)

    def test_remote_names_and_errors(self):
        for name in ("../x", "a/b", "a\\b", "..", "a\r\n", "NUL:stream"):
            with self.assertRaises(HTTPException):
                component(name)
        with foundation.server() as request:
            data = dict(name="fixture", host="example.invalid", username="test",
                        password="private-value", protocol="webdav", port=8443)
            for invalid in (dict(verify_tls=False), dict(host="user@host"), dict(path="../a")):
                self.assertEqual(request("POST", "/api/connections", json=dict(data, **invalid)).status_code, 400)
            cid = request("POST", "/api/connections", json=data).json()["id"]
            with patch.object(main.Remote, "open", side_effect=ValueError(data["password"])):
                result = request("POST", f"/api/connections/{cid}/test")
                self.assertEqual(result.status_code, 400)
                self.assertNotIn(data["password"], result.text)
            job = dict(name="remote", source_connection=cid, dest_mount="media")
            jid = request("POST", "/api/jobs", json=job).json()["id"]
            with patch.object(main, "Remote") as remote:
                remote.return_value.list.return_value = [("../unsafe", False, 3, 0)]
                self.assertEqual(main.run_job(jid)["status"], "error")
                remote.return_value.download.assert_not_called()
                remote.return_value.list.side_effect = ValueError(data["password"])
                main.run_job(jid)
                self.assertNotIn(data["password"], request("GET", "/api/runs").text)

    def test_pinned_host_key_normalizes_hostname(self):
        with patch.object(main, "preference", return_value="fingerprint") as preference, \
             patch.object(main, "ssh_fingerprint", return_value="fingerprint"):
            main.PinnedHostKey().missing_host_key(None, "[HOST.Example]:2222", object())
            preference.assert_called_once_with("ssh-host-key:" + main.ssh_hostname("HOST.Example", 2222))

    def test_provider_identity(self):
        data = dict(host="example.invalid", username="test", password="secret",
                    protocol="webdav", port=8443, path="/", verify_tls=True)
        remote = main.Remote(data)
        remote.open()
        self.assertEqual(remote.base, "https://example.invalid:8443/")
        self.assertTrue(remote.session.verify)
        remote.close()
        with patch.object(main.paramiko, "SSHClient") as client:
            main.Remote(dict(data, protocol="sftp")).open()
            policy = client.return_value.set_missing_host_key_policy.call_args.args[0]
            self.assertIsInstance(policy, main.PinnedHostKey)
            self.assertFalse(client.return_value.connect.call_args.kwargs["allow_agent"])
        with patch.object(main.ftplib, "FTP_TLS") as ftp:
            main.Remote(dict(data, protocol="ftps")).open()
            self.assertTrue(ftp.call_args.kwargs["context"].check_hostname)
            ftp.return_value.prot_p.assert_called_once()
