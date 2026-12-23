"""Loopback-only read-only SFTP and HTTPS WebDAV sources for manual UI QA.

Run with Python and stop with Ctrl+C. All served files are confined to the
new fixture directory. Connection details are written locally for the tester.
"""
import base64
import hashlib
import ipaddress
import json
import os
import secrets
import socket
import ssl
import sys
import threading
from datetime import datetime, timedelta, timezone
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote, urlsplit
from xml.sax.saxutils import escape

import paramiko
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID


def main():
    root = Path(sys.argv[1]).resolve()
    root.mkdir(parents=True, exist_ok=False)
    files = root / 'source'
    (files / 'nested').mkdir(parents=True)
    (files / 'hello.txt').write_text('Remote UI QA source\n', encoding='utf8')
    (files / 'nested' / 'notes.txt').write_text('Nested remote fixture\n', encoding='utf8')
    password = secrets.token_urlsafe(32)
    hostkey = paramiko.RSAKey.generate(2048)

    def local(path):
        parts = PurePosixPath(path).parts
        if '..' in parts or '\\' in path:
            raise PermissionError()
        target = files.joinpath(*(p for p in parts if p != '/')).resolve()
        if not target.is_relative_to(files):
            raise PermissionError()
        return target

    class Auth(paramiko.ServerInterface):
        def get_allowed_auths(self, username):
            return 'password'

        def check_auth_password(self, username, supplied):
            return paramiko.AUTH_SUCCESSFUL if username == 'qa' and secrets.compare_digest(supplied, password) else paramiko.AUTH_FAILED

        def check_channel_request(self, kind, channel_id):
            return paramiko.OPEN_SUCCEEDED if kind == 'session' else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

    class Files(paramiko.SFTPServerInterface):
        def canonicalize(self, path):
            return '/' + path.strip('/')

        def stat(self, path):
            try:
                return paramiko.SFTPAttributes.from_stat(local(path).stat())
            except OSError as exc:
                return paramiko.SFTPServer.convert_errno(exc.errno or 13)

        lstat = stat

        def list_folder(self, path):
            try:
                return [paramiko.SFTPAttributes.from_stat(p.stat(), filename=p.name) for p in local(path).iterdir()]
            except OSError as exc:
                return paramiko.SFTPServer.convert_errno(exc.errno or 13)

        def open(self, path, flags, attr):
            if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC):
                return paramiko.SFTP_PERMISSION_DENIED
            try:
                handle = paramiko.SFTPHandle(flags)
                handle.readfile = local(path).open('rb')
                return handle
            except OSError as exc:
                return paramiko.SFTPServer.convert_errno(exc.errno or 13)

    listener = socket.socket()
    listener.bind(('127.0.0.1', 0))
    listener.listen()
    transports = []

    def session(sock):
        transport = paramiko.Transport(sock)
        transports.append(transport)
        transport.add_server_key(hostkey)
        transport.set_subsystem_handler('sftp', paramiko.SFTPServer, Files)
        try:
            transport.start_server(server=Auth())
            while transport.is_active():
                threading.Event().wait(0.5)
        except (OSError, paramiko.SSHException):
            pass
        finally:
            transport.close()

    def sftp():
        while True:
            sock, _ = listener.accept()
            threading.Thread(target=session, args=(sock,), daemon=True).start()

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'Cink loopback QA')])
    now = datetime.now(timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - timedelta(minutes=5))
            .not_valid_after(now + timedelta(days=2))
            .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address('127.0.0.1'))]), False)
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), True).sign(key, hashes.SHA256()))
    certfile, keyfile = root / 'qa-cert.pem', root / 'qa-key.pem'
    certfile.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    keyfile.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    auth = 'Basic ' + base64.b64encode(('qa:' + password).encode()).decode()

    class Dav(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def authorized(self):
            if not secrets.compare_digest(self.headers.get('Authorization', ''), auth):
                self.send_error(401)
                return False
            return True

        def do_PROPFIND(self):
            self.rfile.read(int(self.headers.get('Content-Length', 0)))
            if not self.authorized():
                return
            try:
                path = unquote(urlsplit(self.path).path)
                target = local(path)
                entries = [target] + (list(target.iterdir()) if target.is_dir() and self.headers.get('Depth') == '1' else [])
                xml = '<d:multistatus xmlns:d="DAV:">'
                for entry in entries:
                    href = '/' + entry.relative_to(files).as_posix().removeprefix('.')
                    if entry.is_dir():
                        href = href.rstrip('/') + '/'
                    kind = '<d:collection/>' if entry.is_dir() else ''
                    xml += (f'<d:response><d:href>{escape(quote(href))}</d:href><d:propstat><d:prop>'
                            f'<d:resourcetype>{kind}</d:resourcetype><d:getcontentlength>{entry.stat().st_size}</d:getcontentlength>'
                            f'<d:getlastmodified>{formatdate(entry.stat().st_mtime, usegmt=True)}</d:getlastmodified>'
                            '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>')
                body = (xml + '</d:multistatus>').encode()
                self.send_response(207)
                self.send_header('Content-Type', 'application/xml')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except OSError:
                self.send_error(404)

        def do_GET(self):
            if not self.authorized():
                return
            try:
                data = local(unquote(urlsplit(self.path).path)).read_bytes()
            except OSError:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    server = ThreadingHTTPServer(('127.0.0.1', 0), Dav)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certfile, keyfile)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    (root / 'connection.json').write_text(json.dumps({'host': '127.0.0.1', 'username': 'qa', 'password': password,
        'sftp_port': listener.getsockname()[1], 'webdav_port': server.server_port,
        'ssh_fingerprint': 'SHA256:' + base64.b64encode(hashlib.sha256(hostkey.asbytes()).digest()).decode().rstrip('=')}), encoding='utf8')
    threading.Thread(target=sftp, daemon=True).start()
    server.serve_forever()


if __name__ == '__main__':
    main()
