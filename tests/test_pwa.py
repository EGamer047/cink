import json
import struct
import unittest
from pathlib import Path

import test_foundation as foundation


class PWA(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_manifest_icons_and_worker(self):
        with foundation.server(authenticated=False) as request:
            response = request("GET", "/manifest.webmanifest")
            self.assertIn("application/manifest+json", response.headers["Content-Type"])
            manifest = response.json()
            self.assertEqual(manifest["display"], "standalone")
            self.assertEqual(manifest["start_url"], "/")
            self.assertEqual(manifest["scope"], "/")
            for icon in manifest["icons"]:
                image = request("GET", icon["src"])
                image.raise_for_status()
                self.assertEqual(image.content[:8], b"\x89PNG\r\n\x1a\n")
                width, height = struct.unpack(">II", image.content[16:24])
                self.assertEqual(icon["sizes"], f"{width}x{height}")
            worker = request("GET", "/sw.js")
            self.assertEqual(worker.status_code, 200)
            self.assertEqual(worker.headers["Cache-Control"], "no-cache")
            self.assertEqual(request("GET", "/", allow_redirects=False).headers["Location"], "/ui/dashboard")

    def test_forwarded_https_origin_and_cookie(self):
        with foundation.server(authenticated=False) as request:
            response = request("POST", "/api/auth/login", headers={"X-Cink-Request": "1",
                "X-Forwarded-Proto": "https"}, json={"username": "admin", "password": "admin"})
            response.raise_for_status()
            self.assertIn("Secure", response.headers.get("Set-Cookie", ""))
