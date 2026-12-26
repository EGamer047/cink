"""Publish signed metadata to a dedicated private repository branch."""
import base64
import json
import os
from pathlib import Path
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def main():
    repo = os.environ["GITHUB_REPOSITORY"]
    token = os.environ["GH_TOKEN"]
    base = f"https://api.github.com/repos/{repo}"

    def api(path, method="GET", data=None):
        body = json.dumps(data).encode() if data is not None else None
        request = Request(base + path, data=body, method=method, headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
        })
        with urlopen(request, timeout=30) as response:
            return json.load(response)

    branch = "release-metadata"
    try:
        api("/git/ref/heads/" + branch)
    except HTTPError as exc:
        if exc.code != 404:
            raise
        api("/git/refs", "POST", {"ref": "refs/heads/" + branch, "sha": os.environ["GITHUB_SHA"]})
    data = {"message": "Publish signed Cink Stor release metadata",
            "branch": branch, "content": base64.b64encode(Path(sys.argv[1]).read_bytes()).decode()}
    try:
        data["sha"] = api("/contents/latest.json?ref=" + branch)["sha"]
    except HTTPError as exc:
        if exc.code != 404:
            raise
    api("/contents/latest.json", "PUT", data)


if __name__ == "__main__":
    main()
