"""Validate signed release metadata before allowing an image deployment."""
import base64
import json
import re
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener, Request

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def version_tuple(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d+\.\d+\.\d+(?:\.\d+)?", value):
        raise ValueError("Invalid release version")
    parts = tuple(map(int, value.split(".")))
    return parts + (0,) * (4 - len(parts))


def verify_release(envelope, public_key, repository):
    payload = base64.b64decode(envelope["payload"], validate=True)
    signature = base64.b64decode(envelope["signature"], validate=True)
    key = serialization.load_pem_public_key(public_key)
    if not isinstance(key, Ed25519PublicKey):
        raise ValueError("An Ed25519 public key is required")
    key.verify(signature, payload)
    release = json.loads(payload)
    version_tuple(release["version"])
    image = release["image"]
    if not repository or not re.fullmatch(re.escape(repository) + r"@sha256:[0-9a-f]{64}", image):
        raise ValueError("Release image is outside the configured repository")
    return {"version": release["version"], "image": image}


def fetch_release(url, public_key, repository, token=None):
    parsed = urlsplit(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("A public HTTPS release feed is required")
    headers = {"Accept": "application/json"}
    if token:
        # Never send a GitHub credential to another host or follow redirects.
        if parsed.hostname != "api.github.com" or parsed.port not in (None, 443):
            raise ValueError("GitHub credentials require the GitHub API")
        headers.update({"Authorization": "Bearer " + token,
                        "Accept": "application/vnd.github.raw+json",
                        "X-GitHub-Api-Version": "2022-11-28"})
    with build_opener(NoRedirect).open(Request(url, headers=headers), timeout=15) as response:
        body = response.read(65537)
    if len(body) > 65536:
        raise ValueError("Release feed is too large")
    return verify_release(json.loads(body), public_key, repository)
