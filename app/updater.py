"""Opt-in Docker updater. Run only in the separately privileged updater container."""
import json
import os
import re
from pathlib import Path
import socketserver
import subprocess
import threading
from http.server import BaseHTTPRequestHandler

from app.releases import fetch_release, version_tuple

SOCKET = Path("/run/cink-updater/control.sock")
PROJECT = Path(os.environ.get("CINK_PROJECT_DIR", "/project"))
LOCK = threading.Lock()
STATE = {"status": "idle"}
MARKER = "# Managed by Cink updater\n"


def release():
    key = Path("/run/cink-release/public.pem").read_bytes()
    token_path = Path("/run/cink-updater-credentials/github-token")
    token = token_path.read_text(encoding="utf8").strip() if token_path.is_file() else None
    return fetch_release(os.environ["CINK_RELEASE_URL"], key, os.environ["CINK_IMAGE_REPOSITORY"], token)


def command(*args):
    subprocess.run(["docker", *args], check=True, timeout=900,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def deploy(installed):
    try:
        item = release()
        if version_tuple(item["version"]) <= version_tuple(installed):
            raise ValueError("Release is not newer")
        project_name = os.environ["CINK_COMPOSE_PROJECT"]
        if not project_name:
            raise ValueError("Missing Compose project name")
        override = PROJECT / "compose.override.yaml"
        previous = override.read_text(encoding="utf8") if override.exists() else None
        if previous is not None and not previous.startswith(MARKER):
            raise ValueError("Existing Compose override must be managed manually")
        compose = ["compose", "--project-directory", str(PROJECT), "-p", project_name,
                   "-f", str(PROJECT / "compose.yaml")]
        container = subprocess.check_output(["docker", *compose, "ps", "-q", "sync-app"],
                                            text=True, timeout=30).strip()
        if not container or "\n" in container:
            raise ValueError("Expected exactly one Cink container")
        old_image = subprocess.check_output(
            ["docker", "inspect", "--format", "{{.Image}}", container],
            text=True, timeout=30).strip()
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", old_image):
            raise ValueError("Could not identify the previous image")
        command("pull", item["image"])
        content = MARKER + "services:\n  sync-app:\n    image: " + item["image"] + "\n"
        temporary = PROJECT / ".cink-update-override.tmp"
        with temporary.open("x", encoding="utf8") as stream:
            stream.write(content)
        temporary.replace(override)
        try:
            command(*compose, "-f", str(override),
                    "up", "-d", "--no-build", "--no-deps", "--wait", "--wait-timeout", "120", "sync-app")
        except Exception:
            # Try the exact previous image even if the new container failed its health check.
            override.write_text(MARKER + "services:\n  sync-app:\n    image: " + old_image + "\n",
                                encoding="utf8")
            try:
                command(*compose, "-f", str(override), "up", "-d", "--no-build", "--no-deps",
                        "--wait", "--wait-timeout", "120", "sync-app")
            finally:
                if previous is None:
                    override.unlink(missing_ok=True)
                else:
                    override.write_text(previous, encoding="utf8")
            raise
        with LOCK:
            STATE.update(status="completed", version=item["version"])
    except Exception as exc:
        print("Cink update failed:", type(exc).__name__, flush=True)
        with LOCK:
            STATE.update(status="failed", message="Update failed. Check updater logs and Compose status.")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        try:
            if self.path == "/status":
                with LOCK:
                    self.reply(200, dict(STATE))
            elif self.path == "/check":
                self.reply(200, release())
            else:
                self.reply(404, {})
        except Exception:
            self.reply(502, {"detail": "Release verification failed."})

    def do_POST(self):
        if self.path != "/install":
            return self.reply(404, {})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 256:
                raise ValueError()
            installed = json.loads(self.rfile.read(length))["installed"]
            version_tuple(installed)
            with LOCK:
                if STATE["status"] == "running":
                    return self.reply(409, {"detail": "Update already running."})
                STATE.clear()
                STATE.update(status="running")
            threading.Thread(target=deploy, args=(installed,), daemon=True).start()
            self.reply(202, {"status": "running"})
        except Exception:
            self.reply(400, {"detail": "Invalid update request."})


def main():
    SOCKET.parent.mkdir(parents=True, exist_ok=True)
    os.chown(SOCKET.parent, 0, int(os.getenv("CINK_SOCKET_GID", "10001")))
    os.chmod(SOCKET.parent, 0o770)
    SOCKET.unlink(missing_ok=True)
    with socketserver.ThreadingUnixStreamServer(str(SOCKET), Handler) as server:
        os.chown(SOCKET, 0, int(os.getenv("CINK_SOCKET_GID", "10001")))
        os.chmod(SOCKET, 0o660)
        server.serve_forever()


if __name__ == "__main__":
    main()
