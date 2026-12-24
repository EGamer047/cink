"""Routes served by the React workspace."""
from pathlib import Path

PAGES = ("dashboard", "sync", "directories", "sources", "files", "settings", "users")
BUILD = Path(__file__).parent / "react-static"


def rollout():
    pages = list(PAGES) if (BUILD / "index.html").is_file() else []
    return {"mode": "react", "pages": pages}
