"""Configure private GHCR access on a trusted Linux host. Run interactively."""
import base64
import getpass
import json
import os
from pathlib import Path


def main():
    directory = Path("secrets/updater")
    if directory.exists():
        raise SystemExit("Updater credentials directory already exists; refusing to overwrite.")
    username = input("GitHub username: ").strip()
    contents_token = getpass.getpass("GitHub token with repository Contents read access: ").strip()
    packages_token = getpass.getpass("GitHub token (classic) with read:packages: ").strip()
    if not username or not contents_token or not packages_token:
        raise SystemExit("All values are required.")
    directory.mkdir(parents=True, mode=0o700)
    docker = directory / "docker"
    docker.mkdir(mode=0o700)
    auth = base64.b64encode(f"{username}:{packages_token}".encode()).decode()
    for path, content in ((directory / "github-token", contents_token),
                          (docker / "config.json", json.dumps({"auths": {"ghcr.io": {"auth": auth}}}))):
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf8") as output:
            output.write(content)
    print("Updater credentials saved locally. Keep secrets/updater private.")


if __name__ == "__main__":
    main()
