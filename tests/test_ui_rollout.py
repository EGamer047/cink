import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import test_foundation as foundation
from app import ui_rollout


class UIRollout(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_page_rollback_and_api_isolation(self):
        with tempfile.TemporaryDirectory() as directory:
            build = Path(directory)
            (build / 'index.html').write_text('<html>React test</html>', encoding='utf-8')
            with patch.object(ui_rollout, 'BUILD', build), patch.dict(os.environ, {
                'CINK_UI': 'react', 'CINK_UI_PAGES': 'dashboard,files'
            }), foundation.server(authenticated=False) as request:
                self.assertEqual(request('GET', '/ui-config.json').json()['pages'], ['dashboard', 'files'])
                self.assertIn('React test', request('GET', '/ui/dashboard').text)
                fallback = request('GET', '/ui/settings', allow_redirects=False)
                self.assertEqual(fallback.headers['Location'], '/?ui=legacy#settings')
                legacy = request('GET', '/?ui=legacy').text
                self.assertIn('Cink sign in', legacy)
                self.assertIn('/static/ui-bridge.js', legacy)
                self.assertEqual(request('GET', '/ui/unknown').status_code, 404)
                with patch.dict(os.environ, {'CINK_UI_PAGES': 'all'}):
                    self.assertIn('users', request('GET', '/ui-config.json').json()['pages'])
                    self.assertIn('React test', request('GET', '/ui/users').text)
                fallback = request('GET', '/ui/users', allow_redirects=False)
                self.assertEqual(fallback.headers['Location'], '/?ui=legacy#users')
                self.assertEqual(request('GET', '/api/nonexistent').status_code, 401)
                with patch.dict(os.environ, {'CINK_UI_PAGES': 'files'}):
                    self.assertIn('Cink sign in', request('GET', '/').text)
                with patch.dict(os.environ, {'CINK_UI': 'legacy'}):
                    self.assertEqual(request('GET', '/ui-config.json').json()['pages'], [])
                    self.assertNotIn('/static/ui-bridge.js', request('GET', '/').text)

    def test_missing_build_stays_legacy(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(ui_rollout, 'BUILD', Path(directory)), patch.dict(
            os.environ, {'CINK_UI': 'react', 'CINK_UI_PAGES': 'all'}
        ):
            self.assertEqual(ui_rollout.rollout()['pages'], [])
