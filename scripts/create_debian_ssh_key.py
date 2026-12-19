"""Create a dedicated local SSH key without overwriting existing keys."""
from pathlib import Path
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

private = Path("secrets/cink-debian-ssh")
public = Path("secrets/cink-debian-ssh.pub")
if private.exists() or public.exists():
    raise SystemExit("SSH key already exists; refusing to overwrite.")
key = Ed25519PrivateKey.generate()
with private.open("xb") as f:
    f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.OpenSSH,
                              serialization.NoEncryption()))
with public.open("xb") as f:
    f.write(key.public_key().public_bytes(serialization.Encoding.OpenSSH,
                                         serialization.PublicFormat.OpenSSH) + b" cink-debian\n")
print("Dedicated SSH key created in secrets/.")
