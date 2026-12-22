"""Password-protected recovery envelopes for interactive and unattended backups."""
import base64
import io
import json
import os
import struct
import zipfile

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

MAGIC = b'CINKBACKUP\x01'
MAX_HEADER = 16384


def recovery_zip(snapshot, credential_key):
    """Build the inner ZIP in memory so plaintext archives never hit disk."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(snapshot, 'cink-backup.sqlite3')
        archive.writestr('credential-key.txt', credential_key + '\n')
    return buffer.getvalue()


def encode(data):
    return base64.b64encode(data).decode('ascii')


def decode(data):
    return base64.b64decode(data, validate=True)


def derive(password, salt):
    if not password or len(password) > 1024:
        raise ValueError('Invalid archive password.')
    return Scrypt(salt=salt, length=32, n=2**17, r=8, p=1).derive(password.encode())


def wrap(private_bytes, password):
    salt, nonce = os.urandom(16), os.urandom(12)
    encrypted = AESGCM(derive(password, salt)).encrypt(nonce, private_bytes, MAGIC)
    return {'salt': encode(salt), 'nonce': encode(nonce), 'private': encode(encrypted)}


def unwrap(bundle, password):
    salt, nonce = decode(bundle['salt']), decode(bundle['nonce'])
    if len(salt) != 16 or len(nonce) != 12:
        raise ValueError('Invalid archive header.')
    return AESGCM(derive(password, salt)).decrypt(nonce, decode(bundle['private']), MAGIC)


def create_bundle(password):
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    private = key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
                                serialization.NoEncryption())
    public = key.public_key().public_bytes(serialization.Encoding.DER,
                                          serialization.PublicFormat.SubjectPublicKeyInfo)
    return {**wrap(private, password), 'public': encode(public)}


def change_password(bundle, old_password, new_password):
    # Old archives contain the old private key. Rotate the entire key pair
    # so possession of an old archive and password cannot unlock future ones.
    unwrap(bundle, old_password)
    return create_bundle(new_password)


def oaep():
    return padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=MAGIC)


def encrypt(data, bundle):
    public = serialization.load_der_public_key(decode(bundle['public']))
    key, nonce = os.urandom(32), os.urandom(12)
    header = {k: bundle[k] for k in ('salt', 'nonce', 'private')}
    header['key'] = encode(public.encrypt(key, oaep()))
    header['iv'] = encode(nonce)
    raw = json.dumps(header, sort_keys=True, separators=(',', ':')).encode()
    prefix = MAGIC + struct.pack('>I', len(raw)) + raw
    return prefix + AESGCM(key).encrypt(nonce, data, prefix)


def decrypt(archive, password):
    if not archive.startswith(MAGIC) or len(archive) < len(MAGIC) + 4:
        raise ValueError('Invalid encrypted backup.')
    size = struct.unpack('>I', archive[len(MAGIC):len(MAGIC)+4])[0]
    if size > MAX_HEADER or size < 1:
        raise ValueError('Invalid archive header.')
    end = len(MAGIC) + 4 + size
    try:
        header = json.loads(archive[len(MAGIC)+4:end])
        private = serialization.load_der_private_key(unwrap(header, password), password=None)
        key = private.decrypt(decode(header['key']), oaep())
        return AESGCM(key).decrypt(decode(header['iv']), archive[end:], archive[:end])
    except Exception:
        raise ValueError('Incorrect archive password or damaged backup.') from None


def unpack(archive, password):
    data = decrypt(archive, password)
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if sorted(z.namelist()) != ['cink-backup.sqlite3', 'credential-key.txt']:
                raise ValueError()
            if z.getinfo('cink-backup.sqlite3').file_size > 64 * 1024 * 1024:
                raise ValueError()
            if z.getinfo('credential-key.txt').file_size > 128:
                raise ValueError()
            return z.read('cink-backup.sqlite3'), z.read('credential-key.txt').decode('ascii').strip()
    except (ValueError, KeyError, UnicodeError, zipfile.BadZipFile, RuntimeError):
        raise ValueError('Invalid recovery archive.') from None
