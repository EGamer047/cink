import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from test_foundation import server


class UserThemePreferences(unittest.TestCase):
    def test_restricted_users_own_their_theme(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            media = root / 'media'
            media.mkdir()
            env = {'APP_DATA_DIR': str(root / 'data'), 'SYNC_MOUNTS': str(media),
                   'CREDENTIAL_KEY': Fernet.generate_key().decode(), 'CINK_BACKUP_DIR': str(root / 'backups')}
            with patch.dict(os.environ, env), server() as request:
                for role in ('general', 'network'):
                    request('POST', '/api/users', json={'username': role, 'role': role,
                            'password': 'initial-password-123'}).raise_for_status()
                for role in ('general', 'network'):
                    request('POST', '/api/auth/login', json={'username': role,
                            'password': 'initial-password-123'}).raise_for_status()
                    request('POST', '/api/auth/password', json={'username': role,
                            'current_password': 'initial-password-123', 'password': 'changed-password-123'}).raise_for_status()
                    initial = request('GET', '/api/settings/theme')
                    initial.raise_for_status()
                    self.assertEqual(initial.json()['theme'], 'dark')
                    value = {'theme': 'light', 'dark_palette': 'amber', 'light_palette': 'mint'}
                    request('PUT', '/api/settings/theme', json=value).raise_for_status()
                    self.assertEqual(request('GET', '/api/settings/theme').json()['dark_palette'], 'amber')
                    self.assertEqual(request('PUT', '/api/settings/theme', json={'theme':'windows95'}).status_code, 400)
                    request('POST', '/api/auth/logout').raise_for_status()
                    self.assertEqual(request('GET', '/api/settings/theme').status_code, 401)
                request('POST', '/api/auth/login', json={'username':'general',
                        'password':'changed-password-123'}).raise_for_status()
                request('PUT', '/api/settings/theme', json={'theme':'dark','light_palette':'rose'}).raise_for_status()
                request('POST', '/api/auth/logout').raise_for_status()
                request('POST', '/api/auth/login', json={'username':'network',
                        'password':'changed-password-123'}).raise_for_status()
                self.assertEqual(request('GET', '/api/settings/theme').json()['theme'], 'light')
