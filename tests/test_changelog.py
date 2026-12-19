import unittest

import test_foundation as foundation
from app import main


class Changelog(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_release_notes_and_acknowledgement(self):
        with foundation.server() as request:
            response = request("GET", "/api/changelog")
            response.raise_for_status()
            notes = response.json()
            self.assertTrue(notes["unread"])
            self.assertEqual(notes["version"], main.app.version)
            self.assertTrue(any(r["version"] == main.app.version for r in notes["releases"]))
            self.assertEqual(request("POST", "/api/changelog/seen",
                                     json={"version": "old"}).status_code, 400)
            request("POST", "/api/changelog/seen", json={"version": main.app.version}).raise_for_status()
            self.assertFalse(request("GET", "/api/changelog").json()["unread"])
        with foundation.server() as request:
            self.assertFalse(request("GET", "/api/changelog").json()["unread"])
