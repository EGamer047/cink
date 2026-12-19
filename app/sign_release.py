"""Create a signed release feed from a published image digest."""
import argparse
import base64
import json
from pathlib import Path
import re

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from .releases import version_tuple


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True)
    parser.add_argument("--image", required=True, help="Registry repository pinned with @sha256:digest")
    parser.add_argument("--key", required=True, type=Path, help="Private PEM key stored outside the project")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    version_tuple(args.version)
    if not re.fullmatch(r"[a-z0-9][a-z0-9./:_-]*@sha256:[0-9a-f]{64}", args.image):
        parser.error("Image must be pinned to a SHA-256 digest")
    key = serialization.load_pem_private_key(args.key.read_bytes(), password=None)
    if not isinstance(key, Ed25519PrivateKey):
        parser.error("An Ed25519 private key is required")
    payload = json.dumps({"version": args.version, "image": args.image},
                         separators=(",", ":"), sort_keys=True).encode()
    encode = lambda value: base64.b64encode(value).decode("ascii")
    envelope = {"payload": encode(payload), "signature": encode(key.sign(payload))}
    with args.output.open("x", encoding="utf8") as output:
        json.dump(envelope, output)


if __name__ == "__main__":
    main()
