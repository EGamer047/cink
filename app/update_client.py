"""Local-only client for the optional Docker updater."""
import http.client
import json
import socket


class UnixConnection(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect("/run/cink-updater/control.sock")


def request(path, body=None):
    connection = UnixConnection("localhost", timeout=25)
    try:
        data = json.dumps(body) if body is not None else None
        connection.request("POST" if body is not None else "GET", path, data,
                           {"Content-Type": "application/json"})
        response = connection.getresponse()
        payload = response.read(65537)
        if len(payload) > 65536 or response.status >= 400:
            raise ValueError("Updater request failed")
        return json.loads(payload)
    finally:
        connection.close()
