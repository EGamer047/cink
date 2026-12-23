"""Loopback Gotify test double. Set the mode file to ok, fail, or retry.

In retry mode the first request is disconnected and the next succeeds.
No request headers or message contents are logged.
"""
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

mode_file = Path(sys.argv[1]).resolve()
mode_file.write_text('ok', encoding='ascii')
retried = False


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        global retried
        self.rfile.read(int(self.headers.get('Content-Length', 0)))
        mode = mode_file.read_text(encoding='ascii').strip()
        if self.path != '/message' or self.headers.get('X-Gotify-Key') != 'qa-local-only':
            self.send_error(403)
            return
        if mode == 'retry' and not retried:
            retried = True
            self.connection.shutdown(socket.SHUT_RDWR)
            self.connection.close()
            return
        self.send_response(503 if mode == 'fail' else 200)
        self.end_headers()
        self.wfile.write(b'{}')


ThreadingHTTPServer(('127.0.0.1', 18782), Handler).serve_forever()
