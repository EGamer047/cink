import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import requests
from cryptography.fernet import Fernet
from test_foundation import server
from app import main


class OperationsAPI(unittest.TestCase):
    def test_analysis_and_enabled_dependency(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            source, dest = root / "source", root / "dest"
            source.mkdir()
            dest.mkdir()
            (source / "example.txt").write_text("sample")
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": f"{source},{dest}",
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(), "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                ids = []
                for name, enabled in (("Parent", False), ("Child", True)):
                    response = request("POST", "/api/jobs", json={"name": name, "source_type": "local",
                        "source_mount": "source", "source_path": "", "dest_mount": "dest",
                        "dest_path": "", "enabled": enabled})
                    response.raise_for_status()
                    ids.append(response.json()["id"])
                request("PUT", f"/api/jobs/{ids[1]}/dependency", json={"parent_id": ids[0]}).raise_for_status()

                def wait_for(job, status):
                    deadline = time.monotonic() + 10
                    while time.monotonic() < deadline:
                        rows = request("GET", "/api/runs", params={"job_id": job}).json()
                        if rows and rows[0]["status"] == status:
                            return rows[0]
                        time.sleep(.05)
                    self.fail("Run did not finish")

                request("POST", f"/api/jobs/{ids[0]}/run", params={"analyze": "true"}).raise_for_status()
                analysis = wait_for(ids[0], "analyzed")
                entries = request("GET", f"/api/runs/{analysis['id']}/analysis", params={"kind": "create"}).json()
                self.assertEqual(entries["items"][0]["detail"], "example.txt")
                self.assertFalse((dest / "example.txt").exists())
                self.assertEqual(request("GET", "/api/runs", params={"job_id": ids[1]}).json(), [])
                request("POST", f"/api/jobs/{ids[0]}/run").raise_for_status()
                wait_for(ids[1], "success")
                self.assertEqual((dest / "example.txt").read_text(), "sample")

    def test_scopes_dependencies_and_recovery(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            source, dest = root / "source", root / "dest"
            source.mkdir()
            dest.mkdir()
            env = {"APP_DATA_DIR": str(root / "data"), "SYNC_MOUNTS": f"{source},{dest}",
                   "CREDENTIAL_KEY": Fernet.generate_key().decode(), "CINK_BACKUP_DIR": str(root / "backups")}
            with patch.dict(os.environ, env), server() as request:
                def create(name):
                    r = request("POST", "/api/jobs", json={"name": name, "source_type": "local",
                        "source_mount": "source", "source_path": "", "dest_mount": "dest",
                        "dest_path": "", "enabled": False})
                    r.raise_for_status()
                    return r.json()["id"]
                a, b = create("Alpha"), create("Beta")
                request("PUT", f"/api/jobs/{b}/dependency", json={"parent_id": a}).raise_for_status()
                self.assertEqual(request("PUT", f"/api/jobs/{a}/dependency", json={"parent_id": b}).status_code, 400)
                self.assertEqual(request("GET", "/api/operations/search", params={"q": "Alpha"}).json()[0]["id"], a)
                token = request("POST", "/api/settings/automation-tokens", json={"name": "reader",
                    "scopes": ["status:read"], "password": "test-password-123"} )
                token.raise_for_status()
                listed = request("GET", "/api/settings/automation-tokens").json()[0]
                self.assertTrue(listed["created_by"])
                self.assertGreater(listed["created"], 0)
                deliveries = request("GET", "/api/settings/notification-deliveries", params={"page": 0, "limit": 20}).json()
                self.assertEqual(deliveries, {"items": [], "total": 0})
                with requests.Session() as client:
                    client.trust_env = False
                    client.headers["Authorization"] = "Bearer " + token.json()["token"]
                    base = token.url.split("/api/")[0]
                    self.assertEqual(client.get(base + "/api/integrations/status").status_code, 200)
                    self.assertEqual(client.get(base + "/api/integrations/runs").status_code, 403)
                    self.assertEqual(client.get(base + "/api/jobs").status_code, 401)
                    request("DELETE", "/api/settings/automation-tokens/" + token.json()["id"]).raise_for_status()
                    self.assertEqual(client.get(base + "/api/integrations/status").status_code, 401)
                original = dest / "note.txt"
                original.write_text("current")
                conflict = "note.txt.conflict-" + "a" * 32
                (dest / conflict).write_text("preserved")
                result = request("GET", "/api/operations/conflicts", params={"job_id": a})
                self.assertEqual(result.json()["items"][0]["path"], conflict)
                self.assertEqual(request("POST", "/api/operations/conflicts/restore",
                    json={"job_id": a, "path": conflict}).status_code, 400)
                request("POST", "/api/operations/conflicts/restore",
                    json={"job_id": a, "path": conflict, "confirm": True}).raise_for_status()
                self.assertEqual(original.read_text(), "preserved")
                self.assertIn("current", [p.read_text() for p in dest.glob("*.previous-version-*")])
                self.assertEqual(request("GET", "/api/operations/conflicts", params={"job_id": a}).json()["items"], [])
                rid = "b" * 32
                trash = dest / ".cink-trash" / rid
                trash.mkdir(parents=True)
                (trash / "restored.txt").write_text("archived")
                with main.db() as c:
                    c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                              (rid, a, time.time(), time.time(), "success", '{"removed":1}', ""))
                self.assertEqual(request("GET", "/api/operations/recovery").json()["runs"][0]["id"], rid)
                request("POST", "/api/operations/recovery/restore",
                        json={"run_id": rid, "path": "restored.txt", "confirm": True}).raise_for_status()
                self.assertEqual((dest / "restored.txt").read_text(), "archived")
                self.assertTrue(request("GET", "/api/operations/diagnostics").json()["database_ok"])
