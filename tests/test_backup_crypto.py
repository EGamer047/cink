import io
import unittest
import zipfile

from app import backup_crypto as crypto


class BackupCryptoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bundle = crypto.create_bundle('original-password-123')

    def test_round_trip_and_tamper(self):
        archive = crypto.encrypt(b'private recovery content', self.bundle)
        self.assertNotIn(b'private recovery content', archive)
        self.assertEqual(crypto.decrypt(archive, 'original-password-123'), b'private recovery content')
        with self.assertRaises(ValueError):
            crypto.decrypt(archive, 'incorrect-password')
        with self.assertRaises(ValueError):
            crypto.decrypt(archive[:-1] + bytes([archive[-1] ^ 1]), 'original-password-123')

    def test_rotation_preserves_old_archives(self):
        old_archive = crypto.encrypt(b'old', self.bundle)
        rotated = crypto.change_password(self.bundle, 'original-password-123', 'new-password-456')
        self.assertNotEqual(rotated['public'], self.bundle['public'])
        new_archive = crypto.encrypt(b'new', rotated)
        self.assertEqual(crypto.decrypt(old_archive, 'original-password-123'), b'old')
        self.assertEqual(crypto.decrypt(new_archive, 'new-password-456'), b'new')
        with self.assertRaises(ValueError):
            crypto.decrypt(new_archive, 'original-password-123')

    def test_unpack_rejects_unexpected_entries(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('../unexpected', 'bad')
        with self.assertRaises(ValueError):
            crypto.unpack(crypto.encrypt(buffer.getvalue(), self.bundle), 'original-password-123')
