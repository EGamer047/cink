"""Validate signed release metadata before allowing an image deployment."""
import base64
import json
import re
from pathlib import Path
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


def latest_tag_version(tags):
    versions = []
    for tag in tags:
        name = tag.get("name", "")
        if not isinstance(name, str):
            continue
        name = name.removeprefix("v")
        try:
            versions.append((version_tuple(name), name))
        except ValueError:
            continue
    if not versions:
        raise ValueError("No version tags found")
    return max(versions)[1]


def github_latest_version(repository, token=None):
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise ValueError("Invalid GitHub repository")
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "Cink",
               "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        headers["Authorization"] = "Bearer " + token
    tags = []
    opener = build_opener(NoRedirect)
    for page in range(1, 11):
        url = f"https://api.github.com/repos/{repository}/tags?per_page=100&page={page}"
        with opener.open(Request(url, headers=headers), timeout=10) as response:
            body = response.read(262145)
            has_next = 'rel="next"' in response.headers.get("Link", "")
        if len(body) > 262144:
            raise ValueError("GitHub tags response is too large")
        entries = json.loads(body)
        if not isinstance(entries, list):
            raise ValueError("Invalid GitHub tags response")
        tags.extend(entries)
        if not has_next:
            return latest_tag_version(tags)
    raise ValueError("GitHub tag history exceeds the check limit")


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
    if parsed.hostname == "api.github.com" and parsed.port in (None, 443):
        headers.update({"Accept": "application/vnd.github.raw+json",
                        "X-GitHub-Api-Version": "2022-11-28",
                        "User-Agent": "Cink"})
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


def github_latest_release(repository, token=None):
    """Read the signed release produced after a successful image publication."""
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise ValueError("Invalid GitHub repository")
    url = f"https://api.github.com/repos/{repository}/contents/latest.json?ref=release-metadata"
    public_key = (Path(__file__).resolve().parent.parent / "release-public.pub").read_bytes()
    return fetch_release(url, public_key, "ghcr.io/" + repository.lower(), token)
