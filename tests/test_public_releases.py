import hashlib
import json
import unittest
from unittest.mock import MagicMock, patch

from app.releases import PublicReleaseError, public_github_release


def response(body, status=200):
    result = MagicMock()
    result.__enter__.return_value = result
    result.status_code = status
    result.iter_content.return_value = [body]
    return result


class PublicReleaseTests(unittest.TestCase):
    def test_anonymous_registry_channel_verifies_blob_and_signature(self):
        envelope = b'{"payload":"example","signature":"example"}'
        digest = "sha256:" + hashlib.sha256(envelope).hexdigest()
        manifest = json.dumps({"layers": [{"mediaType": "application/vnd.cink.release.v1+json",
                                           "digest": digest}]}).encode()
        replies = [response(b'{"token":"anonymous"}'), response(manifest), response(envelope)]
        with patch("requests.get", side_effect=replies) as get, patch(
            "app.releases.verify_release", return_value={"version": "1.0.7.8", "image": "verified"}
        ) as verify:
            self.assertEqual(public_github_release("EGamer047/cink")["version"], "1.0.7.8")
        self.assertNotIn("headers", get.call_args_list[0].kwargs)
        self.assertEqual(get.call_args_list[0].kwargs["params"]["scope"], "repository:egamer047/cink:pull")
        self.assertEqual(get.call_args_list[1].kwargs["headers"]["Authorization"], "Bearer anonymous")
        self.assertEqual(verify.call_args.args[2], "ghcr.io/egamer047/cink")

    def test_private_or_missing_channel_is_reported(self):
        with patch("requests.get", return_value=response(b"", 403)):
            with self.assertRaises(PublicReleaseError):
                public_github_release("Owner/cink")

    def test_tampered_blob_is_rejected(self):
        manifest = json.dumps({"layers": [{"mediaType": "application/vnd.cink.release.v1+json",
                                           "digest": "sha256:" + "a" * 64}]}).encode()
        with patch("requests.get", side_effect=[response(b'{"token":"anonymous"}'),
                                               response(manifest), response(b"tampered")]):
            with self.assertRaisesRegex(ValueError, "digest mismatch"):
                public_github_release("Owner/cink")

    def test_invalid_repository_never_contacts_registry(self):
        with patch("requests.get") as get:
            with self.assertRaises(ValueError):
                public_github_release("../other")
            get.assert_not_called()
