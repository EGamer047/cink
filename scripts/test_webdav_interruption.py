"""Run an isolated HTTPS WebDAV interruption/resume test without remote writes."""
import hashlib
import ipaddress
import os
import socket
import ssl
import sys
import tempfile
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from cryptography import x509
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID


def main_test():
    with tempfile.TemporaryDirectory(prefix="cink-webdav-test-") as temporary:
        root = Path(temporary)
        state, mount = root / "state", root / "media"
        state.mkdir()
        mount.mkdir()
        (mount / "target").mkdir()
        target = mount / "target" / "file.bin"
        target.write_bytes(b"original destination")
        payload = os.urandom(6 * 1024 * 1024)
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
        now = datetime.now(timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
                .public_key(key.public_key()).serial_number(x509.random_serial_number())
                .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + timedelta(days=1))
                .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
                .add_extension(x509.BasicConstraints(ca=True, path_length=None), True)
                .sign(key, hashes.SHA256()))
        cert_file, key_file = root / "cert.pem", root / "tls-key.pem"
        cert_file.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        key_file.write_bytes(key.private_bytes(serialization.Encoding.PEM,
                             serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        credential = root / "credential"
        credential.write_bytes(Fernet.generate_key())
        os.environ.update(APP_DATA_DIR=str(state), SYNC_MOUNTS=str(mount),
                          CREDENTIAL_KEY_FILE=str(credential), CINK_CA_BUNDLE=str(cert_file))
        os.environ.pop("CREDENTIAL_KEY", None)
        os.environ.pop("CINK_WEBDAV_DELIVERY_HOSTS", None)
        requests_seen = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_PROPFIND(self):
                self.rfile.read(int(self.headers.get("Content-Length", 0)))
                def entry(path, directory):
                    kind = "<d:collection/>" if directory else ""
                    return (f"<d:response><d:href>{path}</d:href><d:propstat><d:prop>"
                            f"<d:resourcetype>{kind}</d:resourcetype>"
                            f"<d:getcontentlength>{len(payload)}</d:getcontentlength>"
                            "<d:getlastmodified>Wed, 01 Jan 2020 00:00:00 GMT</d:getlastmodified>"
                            "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>")
                entries = entry("/", True) + entry("/file.bin", False) if self.path == "/" else entry("/file.bin", False)
                body = ('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">' + entries + "</d:multistatus>").encode()
                self.send_response(207)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                if self.path != "/file.bin":
                    self.send_error(404)
                    return
                header = self.headers.get("Range", "")
                offset = int(header.removeprefix("bytes=").removesuffix("-")) if header else 0
                requests_seen.append(offset)
                self.send_response(206 if offset else 200)
                self.send_header("Content-Length", str(len(payload) - offset))
                if offset:
                    self.send_header("Content-Range", f"bytes {offset}-{len(payload)-1}/{len(payload)}")
                self.end_headers()
                if len(requests_seen) == 1:
                    self.wfile.write(payload[:2 * 1024 * 1024])
                    self.wfile.flush()
                    self.connection.shutdown(socket.SHUT_RDWR)
                    self.connection.close()
                else:
                    self.wfile.write(payload[offset:])

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert_file, key_file)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            from app import main
            from app.config import load_config
            from app.database import initialize
            from app.schemas import Connection

            main.DB, main.MOUNTS, main.CIPHER = load_config()
            initialize(main.DB, main.CIPHER)
            connection = main.save_connection(Connection(name="Isolated fixture", protocol="webdav",
                host="127.0.0.1", port=server.server_port, username="test", password="test", path="/"))["id"]
            import uuid
            jid = uuid.uuid4().hex
            with main.db() as db:
                db.execute("""INSERT INTO jobs(id,name,source_type,source_connection,source_path,dest_mount,
                    dest_path,enabled,retry_attempts) VALUES(?,?,?,?,?,?,?,?,?)""",
                    (jid, "WebDAV interruption fixture", "connection", connection, "/", mount.name, "target", 0, 1))
            first = main.run_job(jid)
            preserved = target.read_bytes() == b"original destination"
            with main.db() as db:
                failed = db.execute("SELECT count(*) FROM failed_files WHERE job_id=?", (jid,)).fetchone()[0]
            second = main.run_job(jid, retry_path="file.bin")
            matches = hashlib.sha256(target.read_bytes()).digest() == hashlib.sha256(payload).digest()
            resumed = any(offset > 0 for offset in requests_seen[1:])
            print(f"Interrupted run: {first['status']}")
            print(f"Original destination preserved: {preserved}")
            print(f"Failed files recorded: {failed}")
            print(f"Retry: {second['status']}")
            print(f"GET offsets: {requests_seen}")
            print(f"Resumed: {resumed}; SHA-256 matches: {matches}")
            if not (first["status"] == "error" and preserved and failed == 1
                    and second["status"] == "success" and resumed and matches):
                raise SystemExit("WebDAV interruption test failed.")
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


if __name__ == "__main__":
    main_test()
