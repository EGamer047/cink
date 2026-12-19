import io
import stat
import sys
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from app import main
import test_foundation as foundation


class SMBTests(unittest.TestCase):
    setUp = foundation.Foundation.setUp

    def test_smb_read_and_session_isolation(self):
        client = MagicMock()
        entry = SimpleNamespace(name="file.txt", smb_info=SimpleNamespace(
            file_attributes=0, end_of_file=4, last_write_time=datetime.fromtimestamp(123, timezone.utc)))
        client.scandir.return_value.__enter__.return_value = [entry]
        client.open_file.return_value.__enter__.return_value = io.BytesIO(b"data")
        settings = dict(protocol="smb", host="server", port=445, username="DOMAIN\\reader",
                        password="fixture", path="/share/folder", verify_tls=True)
        with patch.dict(sys.modules, {"smbclient": client}):
            remote = main.Remote(settings)
            other = main.Remote(settings)
            remote.open()
            client.register_session.assert_called_once()
            remote.smb_cache["server:445"] = object()
            self.assertIsNot(remote.smb_cache, other.smb_cache)
            self.assertEqual(remote.list(""), [("file.txt", False, 4, 123)])
            output = io.BytesIO()
            remote.download("file.txt", output)
            self.assertEqual(output.getvalue(), b"data")
            self.assertEqual(client.open_file.call_args.args[0], r"\\server\share\folder\file.txt")
            self.assertTrue(client.open_file.call_args.kwargs["encrypt"])
            remote.close()
            client.reset_connection_cache.assert_called_once_with(
                connection_cache=remote.smb_cache, fail_on_error=False)

    def test_smb_configuration_requires_share(self):
        with foundation.server() as request:
            settings = dict(name="share", protocol="smb", host="server", username="reader", password="fixture")
            self.assertEqual(request("POST", "/api/connections", json=settings).status_code, 400)
            self.assertEqual(request("POST", "/api/connections", json=dict(settings, path="/media")).status_code, 200)
