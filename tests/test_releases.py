import base64
import json
import unittest

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from app.releases import verify_release, version_tuple


class ReleaseVerification(unittest.TestCase):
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
