"""Cache policy for Vite's content-fingerprinted public assets."""

import re


_FINGERPRINTED_ASSET = re.compile(r"/ui-assets/assets/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(?:js|css)\Z")


def asset_cache_control(path: str, status: int) -> str | None:
    if status in (200, 304) and _FINGERPRINTED_ASSET.fullmatch(path):
        return "public, max-age=31536000, immutable"
    return None
