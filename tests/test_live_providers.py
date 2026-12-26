"""Opt-in loopback interoperability tests. See README for fixture dependencies."""
import asyncio
import os
import secrets
import ssl
import threading
import unittest
from concurrent.futures import Future
from contextlib import contextmanager
from unittest.mock import patch
from wsgiref.simple_server import make_server

from app import main
import test_foundation as foundation


@contextmanager
def ftp_fixture(root, password, certificate, tls):
    from pyftpdlib.authorizers import DummyAuthorizer
    from pyftpdlib.handlers import FTPHandler, TLS_FTPHandler
    from pyftpdlib.servers import FTPServer

    class Handler(TLS_FTPHandler if tls else FTPHandler):
        auth_failed_timeout = 0
        certfile = keyfile = str(certificate)
        tls_control_required = tls_data_required = tls
        authorizer = DummyAuthorizer()

    Handler.authorizer.add_user("reader", password, str(root), perm="elr")
    server = FTPServer(("127.0.0.1", 0), Handler)
    stopped = threading.Event()

    def serve():
        while not stopped.is_set():
            server.ioloop.loop(timeout=0.02, blocking=False)

    worker = threading.Thread(target=serve)
    worker.start()
    try:
        yield server.socket.getsockname()[1], lambda value: Handler.authorizer.user_table["reader"].update(pwd=value)
    finally:
        stopped.set()
        worker.join()
        server.close_all()


@contextmanager
def sftp_fixture(root, password, trust):
    import asyncssh

    account = {"password": password}

    class Server(asyncssh.SSHServer):
        def begin_auth(self, username):
            return True

        def password_auth_supported(self):
            return True

        def validate_password(self, username, password):
            return username == "reader" and password == account["password"]

    ready = Future()
    key = asyncssh.generate_private_key("ssh-ed25519")

    async def serve():
        stop = asyncio.Event()
        async with await asyncssh.listen("127.0.0.1", 0, server_factory=Server,
                server_host_keys=[key], sftp_factory=lambda ch: asyncssh.SFTPServer(ch, chroot=str(root))) as server:
            ready.set_result((server.get_port(), asyncio.get_running_loop(), stop))
            await stop.wait()

    def run():
        try:
            asyncio.run(serve())
        except Exception as exc:
            if not ready.done():
                ready.set_exception(exc)
            else:
                raise

    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    port, loop, stop = ready.result(10)
    try:
        trust.write_bytes(f"[127.0.0.1]:{port} ".encode() + key.export_public_key())
        yield port, lambda value: account.update(password=value)
    finally:
        loop.call_soon_threadsafe(stop.set)
        worker.join()


@contextmanager
def dav_fixture(root, password, certificate):
    from wsgidav.wsgidav_app import WsgiDAVApp

    app = WsgiDAVApp({
        "provider_mapping": {"/": str(root)}, "verbose": 0,
        "http_authenticator": {"accept_digest": False, "default_to_digest": False},
        "simple_dc": {"user_mapping": {"*": {"reader": {"password": password}}}},
        "dir_browser": {"enable": False},
    })
    def serve(environ, start_response):
        if environ["PATH_INFO"].rstrip("/") == "/partial" and environ["REQUEST_METHOD"] == "PROPFIND":
            # A syntactically complete multistatus which omits the requested collection.
            body = (b'<multistatus xmlns="DAV:"><response><href>/partial/item</href><propstat>'
                    b'<prop><resourcetype/></prop><status>HTTP/1.1 200 OK</status>'
                    b'</propstat></response></multistatus>')
            start_response("207 Multi-Status", [("Content-Type", "application/xml")])
            return [body]
        return app(environ, start_response)

    with make_server("127.0.0.1", 0, serve) as server:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(certificate)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        worker = threading.Thread(target=server.serve_forever)
        worker.start()
        try:
            user = app.config["simple_dc"]["user_mapping"]["*"]["reader"]
            yield server.server_port, lambda value: user.update(password=value)
        finally:
            server.shutdown()
            worker.join()


@unittest.skipUnless(os.getenv("CINK_LIVE_TESTS") == "1", "Enable isolated protocol fixtures")
class LiveProviders(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def exercise(self, protocol):
        import trustme

        source = self.root / "source"
        source.mkdir()
        file = source / "example #1.txt"
        file.write_bytes(b"initial")
        password = secrets.token_urlsafe()
        ca = trustme.CA()
        cert = ca.issue_cert("127.0.0.1")
        chain = self.root / "server.pem"
        chain.write_bytes(cert.private_key_pem.bytes() + cert.cert_chain_pems[0].bytes())
        bundle = self.root / "ca.pem"
        ca.cert_pem.write_to_path(bundle)
        trust = self.root / "known_hosts"
        if protocol == "sftp":
            fixture = sftp_fixture(source, password, trust)
        elif protocol == "webdav":
            fixture = dav_fixture(source, password, chain)
        else:
            fixture = ftp_fixture(source, password, chain, protocol == "ftps")

        with fixture as (port, rotate), patch.dict(os.environ, {
            "CINK_CA_BUNDLE": str(bundle), "CINK_KNOWN_HOSTS": str(trust),
        }), foundation.server() as request:
            settings = dict(protocol=protocol, name="fixture", path="/", host="127.0.0.1", port=port, username="reader")
            if protocol == "sftp":
                address = dict(host="127.0.0.1", port=port)
                inspection = request("POST", "/api/ssh/inspect", json=address).json()
                self.assertFalse(inspection["approved"])
                self.assertEqual(request("POST", "/api/ssh/approve", json=dict(address, fingerprint="wrong")).status_code, 409)
                approval = dict(address, fingerprint=inspection["fingerprint"], previous=None)
                self.assertEqual(request("POST", "/api/ssh/approve", json=approval).status_code, 200)
                self.assertTrue(request("POST", "/api/ssh/inspect", json=address).json()["approved"])
            preview = request("POST", "/api/connections/test", json=dict(settings, password=password))
            self.assertTrue(preview.json()["file_read"])
            self.assertEqual(request("GET", "/api/connections").json(), [])
            cid = request("POST", "/api/connections", json=dict(settings, password=password)).json()["id"]
            route = "/api/connections/" + cid
            listing = request("GET", route + "/files", params={"path": ""})
            self.assertEqual(listing.status_code, 200)
            self.assertEqual(listing.json()["items"][0]["name"], file.name)
            job = dict(name="mirror", source_connection=cid, dest_mount="media", delete_extras=True)
            jid = request("POST", "/api/jobs", json=job).json()["id"]
            settings["name"] = "renamed"
            self.assertEqual(request("POST", route + "/preview", json=settings).status_code, 200)
            self.assertEqual(request("POST", route + "/preview", json=dict(settings, host="localhost")).status_code, 400)
            self.assertEqual(request("PUT", route, json=settings).json()["id"], cid)
            self.assertEqual(request("PUT", route, json=dict(settings, host="localhost")).status_code, 400)
            self.assertEqual(request("POST", route + "/test").json().get("entries"), 1)
            self.assertEqual(main.run_job(jid)["status"], "success")
            self.assertEqual((self.mount / file.name).read_bytes(), b"initial")
            new_password = secrets.token_urlsafe()
            rotate(new_password)
            failure = request("POST", route + "/test")
            self.assertEqual(failure.status_code, 400)
            self.assertIn("Authentication", failure.text)
            self.assertNotIn(password, failure.text)
            self.assertEqual(request("PUT", route, json=dict(settings, password=new_password)).json()["id"], cid)
            file.write_bytes(b"after rotation")
            self.assertEqual(main.run_job(jid)["status"], "success")
            self.assertEqual((self.mount / file.name).read_bytes(), file.read_bytes())
            if protocol == "sftp":
                import asyncssh
                wrong = asyncssh.generate_private_key("ssh-ed25519")
                verified = trust.read_bytes()
                trust.write_bytes(f"[127.0.0.1]:{port} ".encode() + wrong.export_public_key())
                self.assertIn("known_hosts", request("POST", route + "/test").text)
                trust.write_bytes(verified)
            elif protocol in ("webdav", "ftps"):
                trustme.CA().cert_pem.write_to_path(bundle)
                self.assertIn("TLS verification failed", request("POST", route + "/test").text)
                ca.cert_pem.write_to_path(bundle)
            # Exercise a partial nested listing over HTTPS and missing roots on the other servers.
            if protocol == "webdav":
                (source / "partial").mkdir()
            else:
                self.assertEqual(request("PUT", route, json=dict(settings, path="/missing")).status_code, 200)
            keep = self.mount / "destination-only"
            keep.touch()
            result = main.run_job(jid)
            self.assertEqual(result["status"], "error")
            self.assertEqual(result["counts"]["removed"], 0)
            expected = ("The server omitted the requested folder from its WebDAV listing. "
                        "Check the endpoint and folder permissions." if protocol == "webdav"
                        else "Remote listing failed")
            self.assertIn(expected, result["logs"])
            self.assertTrue(keep.exists())
            self.assertFalse((self.mount / ".cink-trash").exists())
            for endpoint in ("connections", "logs", "runs"):
                response = request("GET", "/api/" + endpoint)
                self.assertNotIn(new_password, response.text)
                self.assertNotIn(password, response.text)

    def test_sftp(self):
        self.exercise("sftp")

    def test_ftp(self):
        self.exercise("ftp")

    def test_ftps(self):
        self.exercise("ftps")

    def test_webdav(self):
        self.exercise("webdav")
