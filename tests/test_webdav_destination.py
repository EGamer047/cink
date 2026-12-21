import ipaddress
import os
import ssl
import threading
import unittest
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.parse import unquote, urlsplit
from xml.sax.saxutils import escape

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

from app import main
import test_foundation as foundation


class WebDAVDestination(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_https_upload_move_and_verify(self):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
        now = datetime.now(timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(now-timedelta(minutes=5))
                .not_valid_after(now+timedelta(days=1))
                .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
                .add_extension(x509.BasicConstraints(ca=True, path_length=None), True).sign(key, hashes.SHA256()))
        certpath, keypath = self.root / "cert.pem", self.root / "key.pem"
        certpath.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        keypath.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                              serialization.NoEncryption()))
        files, folders = {}, {""}
        copies = []
        copy_supported = [True]
        put_supported = [True]
        put_status = [201]
        omitted_from_listing = set()

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def path_key(self):
                return unquote(urlsplit(self.path).path).strip("/")
            def reply(self, status, body=b""):
                self.send_response(status)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            def do_PROPFIND(self):
                self.rfile.read(int(self.headers.get("Content-Length", 0)))
                path = self.path_key()
                if path not in folders and path not in files:
                    self.reply(404)
                    return
                entries = [(path, path in folders)]
                if self.headers.get("Depth") == "1":
                    entries += [(p, True) for p in folders if p and p.rpartition("/")[0] == path]
                    entries += [(p, False) for p in files if p.rpartition("/")[0] == path and p not in omitted_from_listing]
                xml = '<d:multistatus xmlns:d="DAV:">'
                for p, directory in entries:
                    kind = "<d:collection/>" if directory else ""
                    xml += (f"<d:response><d:href>/{escape(p)}{'/' if p else ''}</d:href><d:propstat><d:prop>"
                            f"<d:resourcetype>{kind}</d:resourcetype>"
                            f"<d:getcontentlength>{len(files.get(p, b''))}</d:getcontentlength>"
                            "<d:getlastmodified>Wed, 01 Jan 2020 00:00:00 GMT</d:getlastmodified>"
                            "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>")
                self.reply(207, (xml + "</d:multistatus>").encode())
            def do_MKCOL(self):
                folders.add(self.path_key())
                self.reply(201)
            def do_PUT(self):
                if not put_supported[0]:
                    self.reply(404)
                    return
                path = self.path_key()
                if path in files or self.headers.get("If-None-Match") != "*":
                    self.reply(412)
                    return
                files[path] = self.rfile.read(int(self.headers["Content-Length"]))
                self.reply(put_status[0])
            def do_GET(self):
                path = self.path_key()
                self.reply(200, files[path]) if path in files else self.reply(404)
            def do_MOVE(self):
                src = self.path_key()
                dst = unquote(urlsplit(self.headers["Destination"]).path).strip("/")
                if dst in files or self.headers.get("Overwrite") != "F":
                    self.reply(412)
                    return
                files[dst] = files.pop(src)
                self.reply(201)
            def do_COPY(self):
                src = self.path_key()
                dst = unquote(urlsplit(self.headers["Destination"]).path).strip("/")
                copies.append((src, dst))
                if not copy_supported[0]:
                    self.reply(405)
                    return
                if dst in files or self.headers.get("Overwrite") != "F":
                    self.reply(412)
                    return
                files[dst] = files[src]
                self.reply(201)
            def do_DELETE(self):
                files.pop(self.path_key(), None)
                self.reply(204)

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(certpath, keypath)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            source = self.mount / "source"
            (source / "folder").mkdir(parents=True)
            (source / "folder" / "file.txt").write_bytes(b"hello")
            with patch.dict(os.environ, {"CINK_CA_BUNDLE": str(certpath)}), foundation.server() as request:
                cid = request("POST", "/api/connections", json=dict(name="test", protocol="webdav",
                    host="127.0.0.1", port=server.server_port, username="test", password="test", path="/")).json()["id"]
                jid = request("POST", "/api/jobs", json=dict(name="upload", source_type="local",
                    source_mount="media", source_path="source", dest_connection=cid, enabled=False)).json()["id"]
                result = main.run_job(jid)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual(files["folder/file.txt"], b"hello")
                self.assertEqual(main.run_job(jid)["counts"]["skipped"], 1)
                (source / "folder" / "file.txt").write_bytes(b"updated")
                self.assertEqual(main.run_job(jid)["status"], "success")
                self.assertEqual(files["folder/file.txt"], b"updated")
                self.assertIn(b"hello", files.values())
                folders.update(("input", "output"))
                files["input/remote.txt"] = b"server copy"
                ids = []
                for name in ("input", "output"):
                    ids.append(request("POST", "/api/connections", json=dict(name=name, protocol="webdav",
                        host="127.0.0.1", port=server.server_port, username="test", password="test",
                        path="/"+name)).json()["id"])
                remote_job = request("POST", "/api/jobs", json=dict(name="server copy", source_type="connection",
                    source_connection=ids[0], source_path="/", dest_connection=ids[1])).json()["id"]
                result = main.run_job(remote_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual(files["output/remote.txt"], b"server copy")
                self.assertEqual(len(copies), 1)
                files["input/remote.txt"] = b"fallback"
                copy_supported[0] = False
                result = main.run_job(remote_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual(files["output/remote.txt"], b"fallback")
                self.assertEqual(len(copies), 2)
                two_way_job = request("POST", "/api/jobs", json=dict(name="two way", source_type="local",
                    source_mount="media", source_path="source", dest_connection=cid,
                    dest_path="output", sync_mode="two_way")).json()["id"]
                result = main.run_job(two_way_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                files["output/folder/file.txt"] = b"remote edit"
                result = main.run_job(two_way_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual((source / "folder/file.txt").read_bytes(), b"remote edit")
                files["output/folder/file.txt"] = b"remote conflict"
                (source / "folder/file.txt").write_bytes(b"local conflict")
                result = main.run_job(two_way_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual(files["output/folder/file.txt"], b"local conflict")
                put_supported[0] = True
                put_status[0] = 404
                (source / "folder/file.txt").write_bytes(b"verified despite 404")
                result = main.run_job(two_way_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual(files["output/folder/file.txt"], b"verified despite 404")
                self.assertFalse(any(".cink-upload-check-" in p for p in files))
                omitted_from_listing.add("output/folder/file.txt")
                result = main.run_job(two_way_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual(result["counts"]["downloaded"], 0)
                (source / "folder/file.txt").write_bytes(b"edit with stale listing")
                result = main.run_job(two_way_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual(files["output/folder/file.txt"], b"edit with stale listing")
                (source / "folder/file.txt").unlink()
                result = main.run_job(two_way_job)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual((source / "folder/file.txt").read_bytes(), b"edit with stale listing")
                omitted_from_listing.clear()
                self.assertIn(b"remote conflict", files.values())
                reverse = request("POST", "/api/jobs", json=dict(name="remote two way",
                    source_type="connection", source_connection=ids[0], source_path="/",
                    dest_connection=ids[1], sync_mode="two_way")).json()["id"]
                result = main.run_job(reverse)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                files["output/remote.txt"] = b"edited remotely"
                result = main.run_job(reverse)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual(files["input/remote.txt"], b"edited remotely")
                put_supported[0] = False
                (source / "folder/file.txt").write_bytes(b"new local edit")
                result = main.run_job(two_way_job)
                self.assertEqual(result["status"], "error")
                self.assertIn("does not permit PUT", "\n".join(result["logs"]))
                self.assertEqual(files["output/folder/file.txt"], b"edit with stale listing")
        finally:
            server.shutdown()
            server.server_close()
            thread.join()
