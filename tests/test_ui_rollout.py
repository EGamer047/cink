import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import test_foundation as foundation
from app import ui_rollout


class ReactServing(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_routes_ignore_retired_rollout_flags(self):
        with tempfile.TemporaryDirectory() as directory:
            build = Path(directory)
            (build / "index.html").write_text("<html>React test</html>", encoding="utf-8")
            with patch.object(ui_rollout, "BUILD", build), patch.dict(os.environ, {
                "CINK_UI": "legacy", "CINK_UI_PAGES": "files"
            }), foundation.server(authenticated=False) as request:
                self.assertEqual(request("GET", "/ui-config.json").json(), {
                    "mode": "react", "pages": list(ui_rollout.PAGES)
                })
                for path in ("/", "/?ui=legacy"):
                    response = request("GET", path, allow_redirects=False)
                    self.assertEqual(response.status_code, 307)
                    self.assertEqual(response.headers["Location"], "/ui/dashboard")
                for page in ui_rollout.PAGES:
                    response = request("GET", "/ui/" + page)
                    self.assertIn("React test", response.text)
                    self.assertEqual(response.headers["Cache-Control"], "no-store")
                self.assertEqual(request("GET", "/ui/unknown").status_code, 404)
                self.assertEqual(request("GET", "/api/nonexistent").status_code, 401)

    def test_missing_build_returns_actionable_error(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(ui_rollout, "BUILD", Path(directory)):
            with foundation.server(authenticated=False) as request:
                self.assertEqual(ui_rollout.rollout()["pages"], [])
                response = request("GET", "/ui/dashboard")
                self.assertEqual(response.status_code, 503)
                self.assertIn("Rebuild", response.json()["detail"])
