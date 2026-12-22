import tempfile
import unittest
from pathlib import Path

from app.database import connect
from app.security_audit import action, record
import test_foundation as foundation


class SecurityAuditTests(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_http_access_redaction_and_restart(self):
        with foundation.server(authenticated=False) as request:
            self.assertEqual(request('GET', '/api/security-audit').status_code, 401)
            response = request('POST', '/api/auth/login', json={'username': 'admin', 'password': 'secret-marker'})
            self.assertEqual(response.status_code, 401)
        with foundation.server() as request:
            response = request('GET', '/api/security-audit')
            response.raise_for_status()
            self.assertNotIn('secret-marker', response.text)
            self.assertTrue(any(r['action'] == 'login' and r['status'] == 401 for r in response.json()))
            self.assertTrue(all(set(r) == {'ts', 'action', 'status'} for r in response.json()))

    def test_only_known_mutations_are_recorded(self):
        self.assertEqual(action('POST', '/api/auth/login'), 'login')
        self.assertEqual(action('PUT', '/api/connections/secret-id'), 'connection_change')
        self.assertIsNone(action('GET', '/api/auth/session'))
        self.assertIsNone(action('POST', '/api/unknown'))

    def test_records_only_event_and_status(self):
        with tempfile.TemporaryDirectory() as tmp:
            database = Path(tmp) / 'audit.sqlite3'
            record(database, 'login', 401)
            with connect(database) as c:
                row = c.execute('SELECT * FROM security_audit').fetchone()
                self.assertEqual(set(row.keys()), {'id', 'ts', 'action', 'status'})
                self.assertEqual((row['action'], row['status']), ('login', 401))
