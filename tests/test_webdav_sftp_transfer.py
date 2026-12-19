"""Real loopback HTTPS WebDAV to SFTP interoperability test."""
import ipaddress
import os
import posixpath
import secrets
import socket
import ssl
import threading
import unittest
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from unittest.mock import patch
from urllib.parse import urlsplit

import paramiko
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

from app import main
import test_foundation as foundation


class WebDAVToSFTP(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_real_protocol_copy_and_update(self):
        payload = [os.urandom(8 * 1024 * 1024)]
        password = secrets.token_urlsafe(24)
        destination = self.root / "sftp"
        destination.mkdir()
        key = paramiko.RSAKey.generate(2048)
        stop = threading.Event()
        transports = []

        class Auth(paramiko.ServerInterface):
            def get_allowed_auths(self, username):
                return "password"
            def check_auth_password(self, username, supplied):
                return paramiko.AUTH_SUCCESSFUL if username == "test" and secrets.compare_digest(supplied, password) else paramiko.AUTH_FAILED
            def check_channel_request(self, kind, channel_id):
                return paramiko.OPEN_SUCCEEDED if kind == "session" else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

        class Files(paramiko.SFTPServerInterface):
            def local(self, path):
                parts = PurePosixPath(path).parts
                if ".." in parts:
                    raise PermissionError()
                target = destination.joinpath(*(p for p in parts if p != "/")).resolve()
                if not target.is_relative_to(destination.resolve()):
                    raise PermissionError()
                return target
            def canonicalize(self, path):
                return "/" + path.strip("/")
            def stat(self, path):
                try:
                    return paramiko.SFTPAttributes.from_stat(self.local(path).stat())
                except OSError as exc:
                    return paramiko.SFTPServer.convert_errno(exc.errno)
            lstat = stat
            def list_folder(self, path):
                try:
                    return [paramiko.SFTPAttributes.from_stat(p.stat(), filename=p.name)
                            for p in self.local(path).iterdir()]
                except OSError as exc:
                    return paramiko.SFTPServer.convert_errno(exc.errno)
            def open(self, path, flags, attr):
                try:
                    fd = os.open(self.local(path), flags, 0o600)
                    stream = os.fdopen(fd, "r+b" if flags & os.O_RDWR else "wb" if flags & os.O_WRONLY else "rb")
                    handle = paramiko.SFTPHandle(flags)
                    if flags & (os.O_WRONLY | os.O_RDWR):
                        handle.writefile = stream
                    if not flags & os.O_WRONLY:
                        handle.readfile = stream
                    return handle
                except OSError as exc:
                    return paramiko.SFTPServer.convert_errno(exc.errno)
            def mkdir(self, path, attr):
                try:
                    self.local(path).mkdir()
                    return paramiko.SFTP_OK
                except OSError as exc:
                    return paramiko.SFTPServer.convert_errno(exc.errno)
            def rename(self, old, new):
                try:
                    if self.local(new).exists():
                        return paramiko.SFTP_FAILURE
                    self.local(old).rename(self.local(new))
                    return paramiko.SFTP_OK
                except OSError as exc:
                    return paramiko.SFTPServer.convert_errno(exc.errno)
            def remove(self, path):
                try:
                    self.local(path).unlink()
                    return paramiko.SFTP_OK
                except OSError as exc:
                    return paramiko.SFTPServer.convert_errno(exc.errno)

        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        listener.settimeout(.2)
        port = listener.getsockname()[1]
        known = self.root / "known_hosts"
        hosts = paramiko.HostKeys()
        hosts.add(f"[127.0.0.1]:{port}", key.get_name(), key)
        hosts.save(str(known))

        def serve_sftp():
            while not stop.is_set():
                try:
                    sock, _ = listener.accept()
                except socket.timeout:
                    continue
                except OSError:
                    break
                transport = paramiko.Transport(sock)
                transports.append(transport)
                transport.add_server_key(key)
                transport.set_subsystem_handler("sftp", paramiko.SFTPServer, Files)
                try:
                    transport.start_server(server=Auth())
                except paramiko.SSHException:
                    transport.close()

        tlskey = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
        now = datetime.now(timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(tlskey.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(now-timedelta(minutes=5))
                .not_valid_after(now+timedelta(days=1))
                .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
                .add_extension(x509.BasicConstraints(ca=True, path_length=None), True).sign(tlskey, hashes.SHA256()))
        certfile, keyfile = self.root / "cert.pem", self.root / "tls.pem"
        certfile.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        keyfile.write_bytes(tlskey.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                                 serialization.NoEncryption()))

        class Dav(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_PROPFIND(self):
                self.rfile.read(int(self.headers.get("Content-Length", 0)))
                path = urlsplit(self.path).path.rstrip("/")
                paths = [(path, not path)]
                if not path and self.headers.get("Depth") == "1":
                    paths.append(("/file.bin", False))
                xml = '<d:multistatus xmlns:d="DAV:">'
                for p, directory in paths:
                    kind = "<d:collection/>" if directory else ""
                    xml += (f"<d:response><d:href>{p or '/'}</d:href><d:propstat><d:prop>"
                            f"<d:resourcetype>{kind}</d:resourcetype><d:getcontentlength>{len(payload[0])}</d:getcontentlength>"
                            "<d:getlastmodified>Wed, 01 Jan 2020 00:00:00 GMT</d:getlastmodified>"
                            "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>")
                body = (xml + "</d:multistatus>").encode()
                self.send_response(207)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Length", str(len(payload[0])))
                self.end_headers()
                self.wfile.write(payload[0])

        server = ThreadingHTTPServer(("127.0.0.1", 0), Dav)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(certfile, keyfile)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        threads = [threading.Thread(target=serve_sftp, daemon=True),
                   threading.Thread(target=server.serve_forever, daemon=True)]
        for thread in threads:
            thread.start()
        try:
            with patch.dict(os.environ, {"CINK_CA_BUNDLE": str(certfile), "CINK_KNOWN_HOSTS": str(known)}), foundation.server() as request:
                dav = request("POST", "/api/connections", json=dict(name="WebDAV", protocol="webdav",
                    host="127.0.0.1", port=server.server_port, username="test", password=password)).json()["id"]
                sftp = request("POST", "/api/connections", json=dict(name="SFTP", protocol="sftp",
                    host="127.0.0.1", port=port, username="test", password=password)).json()["id"]
                jid = request("POST", "/api/jobs", json=dict(name="protocol test", source_type="connection",
                    source_connection=dav, dest_connection=sftp)).json()["id"]
                result = main.run_job(jid)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual((destination / "file.bin").read_bytes(), payload[0])
                self.assertEqual(main.run_job(jid)["counts"]["skipped"], 1)
                payload[0] = b"updated " + payload[0]
                result = main.run_job(jid)
                self.assertEqual(result["status"], "success", list(result["logs"]))
                self.assertEqual((destination / "file.bin").read_bytes(), payload[0])
                self.assertEqual(len(list(destination.glob(".cink-conflict-*"))), 1)
        finally:
            stop.set()
            listener.close()
            for transport in transports:
                transport.close()
            server.shutdown()
            server.server_close()
            for thread in threads:
                thread.join(timeout=3)
