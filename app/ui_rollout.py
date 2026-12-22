"""Local UI rollout controls. The legacy UI remains available at all times."""
import os
from pathlib import Path

PAGES = ("dashboard", "sync", "directories", "sources", "files", "settings", "users")
BUILD = Path(__file__).parent / "react-static"


def rollout():
    mode = "react" if os.environ.get("CINK_UI", "react").lower() == "react" else "legacy"
    selected = {p.strip() for p in os.environ.get("CINK_UI_PAGES", "all").split(",")}
    if "all" in selected:
        selected.update(PAGES)
    pages = [p for p in PAGES if p in selected] if mode == "react" and (BUILD / "index.html").is_file() else []
    return {"mode": mode, "pages": pages}
