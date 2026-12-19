import os
import unittest
from unittest.mock import MagicMock, patch

import requests

from app import main
import test_foundation as foundation


class WebDAVBrowsing(unittest.TestCase):
    @staticmethod
    def file_response(status, **headers):
        response = requests.Response()
        response.status_code = status
        response.headers.update(headers)
        response._content = b"test"
        response._content_consumed = True
        return response

    def test_resume_follows_approved_redirect_before_validating_range(self):
        remote = main.Remote({"protocol": "webdav", "host": "example.org", "path": "/"})
        remote.base = "https://example.org:443/"
        remote.session = MagicMock()
        remote.session.verify = True
        remote.session.get.return_value = self.file_response(307, Location="https://cdn.example.org/file")
        delivery = MagicMock()
        delivery.__enter__.return_value = delivery
        delivery.get.return_value = self.file_response(206, **{"Content-Range": "bytes 1024-2047/2048"})
        with patch.dict(os.environ, {"CINK_WEBDAV_DELIVERY_HOSTS": "example.org=cdn.example.org"}), \
                patch.object(main.requests, "Session", return_value=delivery):
            with remote.webdav_file("file", offset=1024) as response:
                self.assertEqual(response.status_code, 206)
        self.assertEqual(delivery.get.call_args.kwargs["headers"], {"Range": "bytes=1024-"})
        self.assertIsNot(delivery, remote.session)

    def test_resume_still_rejects_invalid_ranges_and_unapproved_redirects(self):
        remote = main.Remote({"protocol": "webdav", "host": "example.org", "path": "/"})
        remote.base = "https://example.org:443/"
        remote.session = MagicMock()
        remote.session.verify = True
        remote.session.get.return_value = self.file_response(206, **{"Content-Range": "bytes 0-9/10"})
        with self.assertRaises(main.DownloadError):
            with remote.webdav_file("file", offset=5):
                pass
        remote.session.get.return_value = self.file_response(307, Location="https://unapproved.example/file")
        with patch.dict(os.environ, {"CINK_WEBDAV_DELIVERY_HOSTS": ""}):
            with self.assertRaisesRegex(main.DownloadError, "not approved"):
                with remote.webdav_file("file", offset=5):
                    pass

    def remote(self, xml):
        remote = main.Remote({"protocol": "webdav", "host": "example.org", "path": "/"})
        remote.base = "https://example.org:443/"
        response = requests.Response()
        response.status_code = 207
        response._content = xml.encode()
        remote.session = MagicMock()
        remote.session.request.return_value = response
        return remote

    def test_split_properties_and_encoded_folder_names(self):
        xml = '''<d:multistatus xmlns:d="DAV:">
          <d:response><d:href>/Root/My%20folder/</d:href><d:propstat><d:prop>
          <d:resourcetype><d:collection/></d:resourcetype></d:prop>
          <d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
          <d:response><d:href>/Root/My%20folder/Child%20folder/</d:href>
          <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>
          <d:status>HTTP/1.1 200 OK</d:status></d:propstat>
          <d:propstat><d:prop><d:getlastmodified>Wed, 21 Oct 2015 07:28:00 GMT</d:getlastmodified></d:prop>
          <d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'''
        result = self.remote(xml).list("Root/My folder")
        self.assertEqual(result[0][:3], ("Child folder", True, None))
        self.assertGreater(result[0][3], 0)

    def test_optional_metadata_falls_back_to_basic_listing(self):
        xml = '''<d:multistatus xmlns:d="DAV:"><d:response><d:href>/Root/</d:href>
          <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop>
          <d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'''
        remote = self.remote(xml)
        rejected = requests.Response(); rejected.status_code = 403; rejected._content_consumed = True
        remote.session.request.side_effect = [rejected, remote.session.request.return_value]
        self.assertEqual(remote.list("Root"), [])
        self.assertEqual(remote.session.request.call_count, 2)
        self.assertNotIn("getlastmodified", remote.session.request.call_args.kwargs["data"])

    def test_cross_origin_listing_rejected(self):
        xml = '''<d:multistatus xmlns:d="DAV:"><d:response>
          <d:href>https://other.example/Root/</d:href></d:response></d:multistatus>'''
        with self.assertRaises(main.WebDAVListingError):
            self.remote(xml).list("Root")

    def test_colon_in_webdav_folder_name_can_be_browsed(self):
        xml = '''<d:multistatus xmlns:d="DAV:">
          <d:response><d:href>/Root/</d:href><d:propstat><d:prop>
          <d:resourcetype><d:collection/></d:resourcetype></d:prop>
          <d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
          <d:response><d:href>/Root/Season%3A%201/</d:href><d:propstat><d:prop>
          <d:resourcetype><d:collection/></d:resourcetype></d:prop>
          <d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'''
        self.assertEqual(self.remote(xml).list("Root")[0][:2], ("Season: 1", True))
        from app.security import validate_path
        self.assertEqual(str(validate_path("Root/Season: 1", remote=True, allow_colon=True)), "Root/Season: 1")
        with self.assertRaises(main.HTTPException):
            validate_path("Root/Season: 1")
        with self.assertRaises(main.HTTPException):
            validate_path("Root/../escape", remote=True, allow_colon=True)


class WebDAVSyncNames(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    @unittest.skipIf(os.name == "nt", "Windows cannot store literal colons in file names")
    def test_sync_and_mirror_preserve_colons_on_posix(self):
        class RemoteFixture:
            def __init__(self, settings):
                self.c = settings
            def open(self): pass
            def close(self): pass
            def list(self, path):
                return {"": [("Season: 1", True, 0, 100)],
                        "Season: 1": [("episode: 2.mkv", False, 3, 100)]}[path]
            def download(self, path, writer):
                writer.write(b"abc")
        with foundation.server() as request:
            cid = request("POST", "/api/connections", json=dict(name="test", protocol="webdav",
                host="example.org", username="reader", password="test")).json()["id"]
            target = self.mount / "target"; target.mkdir()
            (target / "old: 1").write_bytes(b"recover")
            jid = request("POST", "/api/jobs", json=dict(name="test", source_connection=cid,
                dest_mount="media", dest_path="target", delete_extras=True)).json()["id"]
            with patch.object(main, "Remote", RemoteFixture), patch.object(main, "remote_identity", return_value=None):
                result = main.run_job(jid)
            self.assertEqual(result["status"], "success", list(result["logs"]))
            self.assertEqual((target / "Season: 1" / "episode: 2.mkv").read_bytes(), b"abc")
            self.assertFalse((target / "old: 1").exists())
            self.assertEqual((target / ".cink-trash" / result["run_id"] / "old: 1").read_bytes(), b"recover")

    def test_errors_are_specific_and_do_not_disclose_urls(self):
        response = requests.Response(); response.status_code = 404
        response.url = "https://example.org/private?token=secret"
        error = requests.HTTPError("secret", response=response)
        message = main.browse_failure(error, "webdav")
        self.assertIn("not found", message)
        self.assertNotIn("secret", message)
        self.assertNotIn("SSH", message)
        self.assertIn("TLS", main.browse_failure(requests.exceptions.SSLError(), "webdav"))
