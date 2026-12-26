import base64
import json
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from app.releases import verify_release, version_tuple, latest_tag_version, github_latest_release


class ReleaseVerification(unittest.TestCase):
    def test_stabilization_subversion_ordering_and_validation(self):
        self.assertEqual(version_tuple("1.0.7.8"), version_tuple("1.0.7.8.0"))
        self.assertGreater(version_tuple("1.0.7.8.1"), version_tuple("1.0.7.8"))
        self.assertLess(version_tuple("1.0.7.8.1"), version_tuple("1.0.7.9"))
        self.assertEqual(latest_tag_version([{"name": "v1.0.7.8"}, {"name": "v1.0.7.8.1"}]),
                         "1.0.7.8.1")
        for invalid in ("1.0", "1.0.7.8.1.2", "1.0.7.8.1-beta"):
            with self.assertRaises(ValueError):
                version_tuple(invalid)

    def test_latest_numeric_tag(self):
        self.assertEqual(latest_tag_version([{"name": "v1.0.9"}, {"name": "v1.0.10"},
                                             {"name": "v2.0.0-beta"}, {"name": "main"}]), "1.0.10")
        with self.assertRaises(ValueError):
            latest_tag_version([{"name": "main"}])

    def setUp(self):
        self.key = Ed25519PrivateKey.generate()
        self.public = self.key.public_key().public_bytes(
            serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        self.repo = "registry.example/cink"
        self.image = self.repo + "@sha256:" + "a" * 64

    def envelope(self, image=None):
        payload = json.dumps({"version": "1.0.3", "image": image or self.image}).encode()
        encode = lambda b: base64.b64encode(b).decode()
        return {"payload": encode(payload), "signature": encode(self.key.sign(payload))}

    def test_valid_release(self):
        self.assertEqual(verify_release(self.envelope(), self.public, self.repo)["image"], self.image)
        self.assertGreater(version_tuple("1.0.3"), version_tuple("1.0.2"))

    def test_reject_tampering_and_other_repository(self):
        envelope = self.envelope()
        envelope["payload"] = base64.b64encode(b'{"version":"9.0.0"}').decode()
        with self.assertRaises(Exception):
            verify_release(envelope, self.public, self.repo)
        with self.assertRaises(ValueError):
            verify_release(self.envelope("other/cink@sha256:" + "b" * 64), self.public, self.repo)

    def test_reject_unpinned_image(self):
        with self.assertRaises(ValueError):
            verify_release(self.envelope(self.repo + ":latest"), self.public, self.repo)

    def test_github_release_uses_expected_repository(self):
        with patch("app.releases.fetch_release", return_value={"version": "1.0.3"}) as fetch:
            self.assertEqual(github_latest_release("Owner/Cink", "token")["version"], "1.0.3")
            url, key, image_repo, token = fetch.call_args.args
            self.assertEqual(url, "https://api.github.com/repos/Owner/Cink/contents/latest.json?ref=release-metadata")
            self.assertIn(b"PUBLIC KEY", key)
            self.assertEqual(image_repo, "ghcr.io/owner/cink")
            self.assertEqual(token, "token")
        with self.assertRaises(ValueError):
            github_latest_release("../other/repo")
