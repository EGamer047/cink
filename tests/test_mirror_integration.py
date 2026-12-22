import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from test_foundation import server


class MirrorIntegration(unittest.TestCase):
    def test_limit_preserves_destination_and_analyze_reports(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            source, dest = root / 'source', root / 'dest'
            source.mkdir()
            dest.mkdir()
            (source / 'keep.txt').write_text('source fixture')
            for i in range(3):
                (dest / f'{i}.txt').write_text('fixture')
            env = {'APP_DATA_DIR': str(root / 'data'), 'SYNC_MOUNTS': f'{source},{dest}',
                   'CREDENTIAL_KEY': Fernet.generate_key().decode(), 'CINK_MIRROR_MAX_REMOVALS': '2',
                   'CINK_BACKUP_DIR': str(root / 'backups')}
            with patch.dict(os.environ, env), server() as request:
                job = request('POST', '/api/jobs', json={'name': 'guard', 'source_type': 'local',
                    'source_mount': 'source', 'source_path': '', 'dest_mount': 'dest', 'dest_path': '',
                    'delete_extras': True, 'enabled': False}).json()['id']
                previous = None
                for analyze in (True, False):
                    request('POST', f'/api/jobs/{job}/run', params={'analyze': str(analyze).lower()}).raise_for_status()
                    deadline = time.monotonic() + 10
                    while time.monotonic() < deadline:
                        runs = request('GET', '/api/runs').json()
                        if runs and runs[0]['id'] != previous and runs[0]['status'] != 'running':
                            break
                        time.sleep(.05)
                    else:
                        self.fail('Run did not finish')
                    self.assertIn('Mirror removal limit exceeded', runs[0]['logs'])
                    previous = runs[0]['id']
                    self.assertTrue(all((dest / f'{i}.txt').exists() for i in range(3)))
                (source / 'keep.txt').unlink()
                request('POST', f'/api/jobs/{job}/run').raise_for_status()
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline:
                    runs = request('GET', '/api/runs').json()
                    if runs[0]['id'] != previous and runs[0]['status'] != 'running':
                        break
                    time.sleep(.05)
                else:
                    self.fail('Run did not finish')
                self.assertIn('Mirror source has no eligible files', runs[0]['logs'])
                self.assertTrue(all((dest / f'{i}.txt').exists() for i in range(3)))
