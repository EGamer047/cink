"""Operational tools and scoped integration routes."""
import json
import posixpath
import re
import time
import uuid
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from . import resource_access, remote_conflicts, automation, diagnostics, job_templates, operations_insights, file_manager as fm, storage, job_access
from .security import contained, component
from .auth_routes import Reauthenticate

def core():
    # Resolve core services at request time to keep route imports independent.
    from . import main
    return main


router = APIRouter()

@router.get("/api/runs/{rid}/failure-help")
def run_failure_help(rid: str):
    with core().db() as c:
        row = c.execute("SELECT logs FROM runs WHERE id=?", (rid,)).fetchone()
    if not row:
        raise HTTPException(404, "Run not found.")
    return operations_insights.failure_hint(row["logs"])


@router.get("/api/runs/{rid}/analysis")
def run_analysis(rid: str, offset: int = Query(default=0, ge=0), limit: int = Query(default=50, ge=1, le=100),
                 kind: Literal["folder", "create", "update", "remove", "copy", "conflict", "skip", "notice"] | None = None):
    with core().db() as c:
        row = c.execute("SELECT status,summary,logs FROM runs WHERE id=?", (rid,)).fetchone()
    if not row:
        raise HTTPException(404, "Run not found.")
    summary = json.loads(row["summary"] or "{}")
    if row["status"] != "analyzed" and (summary.get("progress") or {}).get("mode") != "analysis":
        raise HTTPException(400, "Choose an analysis run.")
    progress = summary.get("progress") or {}
    guard = operations_insights.analysis_guard(row["logs"])
    if "decisions" in progress:
        entries = progress["decisions"] + [
            item for item in operations_insights.analysis_entries(row["logs"], limit=2000, kind="notice")["items"]
        ]
        entries = [item for item in entries if not kind or item["kind"] == kind]
        return {"items": entries[offset:offset + limit], "total": len(entries),
                "omitted": progress.get("decisions_omitted", 0), "guard": guard}
    return {**operations_insights.analysis_entries(row["logs"], offset, limit, kind),
            "guard": operations_insights.analysis_guard(row["logs"])}


def has_recovery_files(folder):
    """Ignore empty directories left behind by successful restores."""
    import os
    from .security import linked
    if not folder.is_dir() or linked(folder):
        return False
    for parent, dirs, files in os.walk(folder, followlinks=False):
        from pathlib import Path
        dirs[:] = [name for name in dirs if name.casefold() not in {".cink-partials", ".cink-trash"}
                   and not linked(Path(parent) / name)]
        if any(not linked(Path(parent) / name) and (Path(parent) / name).is_file()
               for name in files if name.casefold() not in {".cink-partials", ".cink-trash"}):
            return True
    return False


def recovery_root(c, rid):
    job_access.require_run(c, rid)
    row = c.execute("""SELECT j.dest_mount,j.dest_path,j.dest_connection FROM runs r
        JOIN jobs j ON j.id=r.job_id WHERE r.id=?""", (rid,)).fetchone()
    if not row or row["dest_connection"] or not row["dest_mount"]:
        raise HTTPException(404, "Local recovery destination not found.")
    # Only application-generated run identifiers can select a Trash directory.
    if not re.fullmatch(r"[0-9a-f]{32}", rid):
        raise HTTPException(400, "Invalid run identifier.")
    return core().safe_path(row["dest_mount"], row["dest_path"])


@router.get("/api/operations/recovery")
def recovery_list(run_id: str | None = None, path: str = ""):
    if not run_id:
        with core().db() as c:
            rows = c.execute("""SELECT r.id,r.start,j.name FROM runs r JOIN jobs j ON j.id=r.job_id
                WHERE coalesce(json_extract(r.summary,'$.removed'),0)>0 ORDER BY r.start DESC""")
            items = []
            for row in rows:
                try:
                    root = recovery_root(c, row["id"])
                    if has_recovery_files(contained(root, ".cink-trash/" + row["id"], False)):
                        items.append(dict(row))
                        if len(items) >= 100:
                            break
                except (HTTPException, OSError):
                    continue
        return {"runs": items}
    relative = fm.relative(path)
    with core().db() as c:
        root = recovery_root(c, run_id)
    folder = contained(root, posixpath.join(".cink-trash", run_id, relative))
    return {"items": [i for i in fm.Local(folder).list("") if not i.get("unsupported")
                      and (not i["is_directory"] or has_recovery_files(folder / i["name"]))]}


class RecoveryRestore(BaseModel):
    run_id: str = Field(max_length=32)
    path: str = Field(min_length=1, max_length=4096)
    confirm: bool = False


@router.post("/api/operations/recovery/restore")
def restore_recovery(data: RecoveryRestore):
    if not data.confirm:
        raise HTTPException(400, "Confirmation required.")
    relative = fm.relative(data.path)
    if not relative or any(p.startswith(".cink-") for p in relative.split("/")):
        raise HTTPException(400, "Choose a valid original path.")
    if not core().FILESYSTEM.acquire(blocking=False):
        raise HTTPException(409, "Storage is busy. Try again later.")
    try:
        with core().db() as c:
            root = recovery_root(c, data.run_id)
        source = posixpath.join(".cink-trash", data.run_id, relative)
        contained(root, source)
        contained(root, posixpath.dirname(relative))
        return fm.perform(fm.Local(root), source, fm.Local(root), posixpath.dirname(relative),
                          "move", confirm=True, same=True)
    except FileExistsError:
        raise HTTPException(409, "The original path already exists.") from None
    finally:
        core().FILESYSTEM.release()


def conflict_job(c, jid):
    job_access.require(c, jid)
    row = c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
    if not row:
        raise HTTPException(404, "Job not found.")
    user = job_access.current_user.get()
    if not all(resource_access.job_locations(c, core().MOUNTS, row, user)):
        raise HTTPException(403, "Conflict details are unavailable for restricted directories.")
    if user and resource_access.access_feature.enabled(c):
        for cid in (row["source_connection"], row["dest_connection"]):
            if cid and not job_access.permits(resource_access.policy(c, "source", cid), user):
                raise HTTPException(404, "Resource not found.")
    return row


def conflict_remote(jid, side):
    with core().db() as c:
        row = conflict_job(c, jid)
    if side == "a":
        if row["sync_mode"] != "two_way" or row["source_type"] != "connection":
            return None
        connection, path = row["source_connection"], row["source_path"]
    else:
        connection, path = row["dest_connection"], row["dest_path"]
    if not connection:
        return None
    from .two_way import Endpoint
    return remote_conflicts.safe_call(Endpoint, core(), None, connection, path)


def conflict_root(jid, side="b"):
    with core().db() as c:
        row = conflict_job(c, jid)
    if not row:
        raise HTTPException(404, "Local destination not found.")
    if side == "a":
        if row["sync_mode"] != "two_way" or row["source_type"] != "local" or not row["source_mount"]:
            raise HTTPException(404, "Local Location A not found.")
        return core().safe_path(row["source_mount"], row["source_path"])
    if side != "b" or row["dest_connection"] or not row["dest_mount"]:
        raise HTTPException(404, "Local destination not found.")
    return core().safe_path(row["dest_mount"], row["dest_path"])


def conflict_paths(jid, side="b"):
    with core().db() as c:
        conflict_job(c, jid)
        logs = [row[0] for row in c.execute(
            "SELECT logs FROM runs WHERE job_id=? AND logs LIKE '%Preserved conflict%' ORDER BY start DESC LIMIT 200", (jid,))]
    if side == "a":
        logs = ["\n".join(line.replace("Preserved conflict at location A: ", "Preserved conflict: ", 1)
                            for line in (log or "").splitlines() if line.startswith("Preserved conflict at location A: "))
                for log in logs]
    return operations_insights.preserved_conflict_paths(logs)


@router.get("/api/operations/conflicts")
def list_conflicts(job_id: str = Query(max_length=32)):
    found, truncated = [], False
    for side in ("b", "a"):
        try:
            endpoint = conflict_remote(job_id, side)
            if endpoint is not None:
                try:
                    result = remote_conflicts.safe_call(remote_conflicts.listing, endpoint, conflict_paths(job_id, side))
                finally:
                    endpoint.close()
                found.extend({**item, "side": side} for item in result["items"])
                truncated = truncated or result["truncated"]
                continue
            root = conflict_root(job_id, side)
        except HTTPException as exc:
            if exc.status_code == 404:
                continue
            raise
        result = operations_insights.local_conflicts(root, preserved=conflict_paths(job_id, side))
        found.extend({**item, "side": side} for item in result["items"])
        truncated = truncated or result["truncated"]
    if not found:
        # Verify access even when neither location is available.
        with core().db() as c:
            job_access.require(c, job_id)
    return {"items": found, "truncated": truncated}


class ConflictRestore(BaseModel):
    job_id: str = Field(max_length=32)
    path: str = Field(min_length=1, max_length=4096)
    side: Literal["a", "b"] = "b"
    confirm: bool = False


@router.post("/api/operations/conflicts/restore")
def restore_conflict(data: ConflictRestore):
    if not data.confirm:
        raise HTTPException(400, "Confirmation required.")
    relative = fm.relative(data.path)
    if not core().FILESYSTEM.acquire(blocking=False):
        raise HTTPException(409, "Storage is busy. Try again later.")
    try:
        endpoint = conflict_remote(data.job_id, data.side)
        if endpoint is not None:
            try:
                return remote_conflicts.safe_call(remote_conflicts.restore, endpoint, relative, conflict_paths(data.job_id, data.side))
            finally:
                endpoint.close()
    finally:
        core().FILESYSTEM.release()
    mapped = conflict_paths(data.job_id, data.side).get(relative)
    original = posixpath.basename(mapped) if mapped else operations_insights.conflict_name(posixpath.basename(relative))
    if not original or any(p.startswith(".cink-") for p in relative.split("/")[:-1]) or (not mapped and posixpath.basename(relative).startswith(".cink-")):
        raise HTTPException(400, "Choose a preserved conflict file.")
    component(original)
    if not core().FILESYSTEM.acquire(blocking=False):
        raise HTTPException(409, "Storage is busy. Try again later.")
    try:
        root = conflict_root(data.job_id, data.side)
        source = contained(root, relative)
        target = contained(root, posixpath.join(posixpath.dirname(relative), original), False)
        if not source.is_file() or target.exists() and not target.is_file():
            raise HTTPException(409, "Conflict and original must be files.")
        with storage.directory(root, source.parent.relative_to(root).as_posix()) as folder:
            backup = original + ".previous-version-" + uuid.uuid4().hex
            moved = False
            if target.exists():
                storage.publish(folder / original, folder / backup)
                moved = True
            try:
                storage.publish(folder / source.name, folder / original)
            except Exception:
                if moved:
                    try:
                        storage.publish(folder / backup, folder / original)
                    except Exception:
                        raise HTTPException(409, "Current version retained as " + backup + ".") from None
                raise
        return {"status": "restored", "previous_version": posixpath.join(posixpath.dirname(relative), backup) if moved else None}
    except FileExistsError:
        raise HTTPException(409, "A file changed during restoration.") from None
    finally:
        core().FILESYSTEM.release()


@router.get("/api/operations/search")
def operations_search(request: Request, q: str = Query(default="", max_length=100)):
    q = q.strip()
    if len(q) < 2:
        return []
    with core().db() as c:
        results = operations_insights.search(c, q, request.state.user["role"], visible=job_access.visible)
        from . import resource_access
        user = request.state.user
        def accessible(item):
            if item["kind"] == "directory":
                row = c.execute("SELECT * FROM directories WHERE id=?", (item["id"],)).fetchone()
                return row and resource_access.directory_allowed(c, core().MOUNTS, row, user)
            if item["kind"] == "source":
                return resource_access.allowed(c, core().MOUNTS, "remote", item["id"], user=user)
            return True
        return [item for item in results if accessible(item)]


@router.get("/api/operations/diagnostics")
def operations_diagnostics():
    # Administrator-only through the API permission gate.
    with core().db() as c:
        return diagnostics.report(c, core().MOUNTS, core().sched.running, core().app.version)


class DependencyChange(BaseModel):
    parent_id: str | None = Field(default=None, max_length=32)


@router.get("/api/jobs/{jid}/revisions")
def job_revisions(jid: str):
    from . import resource_access
    with core().db() as c:
        row = c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
        if row and not all(resource_access.job_locations(c, core().MOUNTS, row, job_access.current_user.get())):
            raise HTTPException(403, "Revision details are unavailable for restricted directories.")
    with core().db() as c:
        if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
            raise HTTPException(404, "Job not found.")
        return [{"ts": r["ts"], "changes": json.loads(r["changes"])} for r in c.execute(
            "SELECT ts,changes FROM job_revisions WHERE job_id=? ORDER BY id DESC LIMIT 50", (jid,))]


@router.get("/api/jobs/{jid}/dependency")
def get_dependency(jid: str):
    with core().db() as c:
        if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
            raise HTTPException(404, "Job not found.")
        row = c.execute("SELECT parent_id FROM job_dependencies WHERE job_id=?", (jid,)).fetchone()
        parent = row[0] if row and job_access.visible(c, row[0]) else None
    return {"parent_id": parent}


@router.put("/api/jobs/{jid}/dependency")
def change_dependency(jid: str, data: DependencyChange):
    with core().db() as c:
        c.execute("BEGIN IMMEDIATE")
        if data.parent_id:
            job_access.require(c, data.parent_id)
        automation.set_dependency(c, jid, data.parent_id)
    return {"status": "saved"}


class JobNoticeChange(BaseModel):
    types: list[Literal["success", "error", "analyzed", "cancelled"]] | None = None


@router.get("/api/jobs/{jid}/notifications")
def job_notice_types(jid: str):
    with core().db() as c:
        if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
            raise HTTPException(404, "Job not found.")
        row = c.execute("SELECT types FROM job_notice_types WHERE job_id=?", (jid,)).fetchone()
    return {"types": json.loads(row[0]) if row else None}


@router.put("/api/jobs/{jid}/notifications")
def set_job_notice_types(jid: str, data: JobNoticeChange):
    with core().db() as c:
        c.execute("BEGIN IMMEDIATE")
        if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
            raise HTTPException(404, "Job not found.")
        if data.types is None:
            c.execute("DELETE FROM job_notice_types WHERE job_id=?", (jid,))
        else:
            c.execute("INSERT OR REPLACE INTO job_notice_types VALUES(?,?)", (jid, json.dumps(data.types)))
    return {"status": "saved"}


@router.get("/api/settings/notification-deliveries")
def notification_deliveries(limit: int = Query(default=50, ge=1, le=100), page: int | None = Query(default=None, ge=0)):
    with core().db() as c:
        all_rows = [dict(r) for r in c.execute("SELECT ts,provider,event,job_id,status,attempts FROM notification_deliveries ORDER BY id DESC")
                    if not r["job_id"] or job_access.visible(c, r["job_id"])]
        rows = all_rows[(page or 0)*limit:((page or 0)+1)*limit]
        if page is None:
            return rows
        return {"items": rows, "total": len(all_rows)}


class TokenCreate(Reauthenticate):
    name: str = Field(min_length=1, max_length=100)
    scopes: list[Literal["status:read", "runs:read", "jobs:trigger"]] = Field(min_length=1, max_length=3)
    jobs: list[str] = Field(default_factory=list, max_length=100)
    days: int = Field(default=30, ge=1, le=365)


@router.get("/api/settings/automation-tokens")
def list_automation_tokens():
    with core().db() as c:
        return [{"id": r["id"], "name": r["name"], "scopes": json.loads(r["scopes"]),
                 "jobs": json.loads(r["jobs"]), "expires": r["expires"], "created": r["created"], "created_by": r["created_by"]}
                for r in c.execute("SELECT id,name,scopes,jobs,expires,created,created_by FROM automation_tokens ORDER BY created DESC")]


@router.post("/api/settings/automation-tokens")
def create_automation_token(data: TokenCreate, request: Request):
    core().verify_recovery_owner(data, request)
    with core().db() as c:
        item = automation.issue(c, data.name, data.scopes, data.jobs, data.days, request.state.user["username"])
    core().event("info", "Automation token created.")
    return item


@router.delete("/api/settings/automation-tokens/{token_id}")
def revoke_automation_token(token_id: str):
    with core().db() as c:
        if not c.execute("DELETE FROM automation_tokens WHERE id=?", (token_id,)).rowcount:
            raise HTTPException(404, "Token not found.")
    core().event("info", "Automation token revoked.")
    return {"status": "revoked"}


def require_scope(request, scope):
    if scope not in request.state.integration["scopes"]:
        raise HTTPException(403, "Token scope does not permit this operation.")


@router.get("/api/integrations/status")
def integration_status(request: Request):
    require_scope(request, "status:read")
    with core().GUARD:
        active = [jid for jid in core().LOCKS if jid in request.state.integration["jobs"]]
    return {"version": core().app.version, "active_jobs": active}


@router.get("/api/integrations/runs")
def integration_runs(request: Request, limit: int = Query(default=20, ge=1, le=100)):
    require_scope(request, "runs:read")
    with core().db() as c:
        return [dict(r) for r in c.execute("SELECT id,job_id,start,end,status FROM runs ORDER BY start DESC")
                if r["job_id"] in request.state.integration["jobs"]][:limit]


@router.post("/api/integrations/jobs/{jid}/trigger")
def integration_trigger(jid: str, request: Request):
    require_scope(request, "jobs:trigger")
    if jid not in request.state.integration["jobs"]:
        raise HTTPException(403, "Token cannot trigger this job.")
    return core().start_job(jid)


@router.get("/api/operations/templates")
def list_job_templates(request: Request):
    with core().db() as c:
        return job_templates.load(c, request.state.user["id"])


@router.post("/api/operations/templates")
def create_job_template(data: job_templates.TemplateCreate, request: Request):
    if data.settings.sync_mode not in ("one_way", "two_way") or not data.name.strip():
        raise HTTPException(400, "Invalid template.")
    item = {"id": uuid.uuid4().hex, "name": data.name.strip(), "settings": data.settings.model_dump()}
    uid = request.state.user["id"]
    with core().db() as c:
        c.execute("BEGIN IMMEDIATE")
        for ref in (data.settings.source_ref, data.settings.dest_ref):
            if ref is None:
                continue
            kind, identifier = ref.split(":", 1)
            if kind == "local" and identifier not in core().MOUNTS:
                raise HTTPException(400, "Selected local mount is unavailable.")
            if kind == "dir" and not c.execute("SELECT 1 FROM directories WHERE id=?", (identifier,)).fetchone():
                raise HTTPException(400, "Selected directory is unavailable.")
        items = job_templates.load(c, uid)
        if len(items) >= 50:
            raise HTTPException(409, "Template limit reached.")
        job_templates.save(c, uid, items + [item])
    return item


@router.delete("/api/operations/templates/{template_id}")
def delete_job_template(template_id: str, request: Request):
    if request.state.user["role"] not in ("admin", "network"):
        raise HTTPException(403, "Network or administrator access required.")
    uid = request.state.user["id"]
    with core().db() as c:
        c.execute("BEGIN IMMEDIATE")
        items = job_templates.load(c, uid)
        remaining = [item for item in items if item["id"] != template_id]
        if len(items) == len(remaining):
            raise HTTPException(404, "Template not found.")
        job_templates.save(c, uid, remaining)
    return {"status": "deleted"}


@router.get("/api/operations/health")
def operations_health():
    with core().GUARD:
        active = set(core().LOCKS)
    with core().db() as c:
        rows = [r for r in operations_insights.job_health(c, active) if job_access.visible(c, r["id"])]
    for row in rows:
        scheduled = core().sched.get_job(row["id"])
        next_run = scheduled.next_run_time if scheduled else None
        row["next_run"] = next_run.timestamp() if next_run else None
    return rows


@router.get("/api/operations/availability")
def operations_availability():
    with core().db() as c:
        jobs = c.execute("""SELECT DISTINCT j.id FROM runs r JOIN jobs j ON j.id=r.job_id
            WHERE coalesce(json_extract(r.summary,'$.conflicts'),0)>0 LIMIT 20""").fetchall()
    conflicts = False
    for job in jobs:
        try:
            with core().db() as c:
                row = conflict_job(c, job["id"])
            for side in (("b", "a") if row["sync_mode"] == "two_way" else ("b",)):
                mapping = conflict_paths(job["id"], side)
                remote = row["dest_connection"] if side == "b" else row["source_connection"]
                if remote:
                    if mapping:
                        conflicts = True
                        break
                    continue
                try:
                    root = conflict_root(job["id"], side)
                except HTTPException:
                    continue
                if operations_insights.local_conflicts(root, max_entries=2000, preserved=mapping)["items"]:
                    conflicts = True
                    break
            if conflicts:
                break
        except (HTTPException, OSError):
            continue
    return {"recovery": bool(recovery_list()["runs"]), "conflicts": conflicts}


@router.get("/api/operations/monitoring")
def monitoring_status():
    entries = core().EVENT_MONITOR.entries.copy()
    pending = core().WATCHER.states.copy()
    now = time.monotonic()
    result = []
    for key, state in entries.items():
        with core().db() as c:
            if not job_access.visible(c, key[0]):
                continue
        observer = state.get("observer")
        waiting = pending.get(key)
        result.append({"job_id": key[0], "mode": "events" if observer and observer.is_alive() else "polling",
                       "last_scan_age": max(0, now - state["last_scan"]),
                       "pending": bool(waiting and waiting[1] is not None),
                       "error": key[0] in core().WATCH_ERRORS})
    return result


@router.get("/api/operations/activity")
def operations_activity(offset: int = Query(default=0, ge=0), limit: int = Query(default=50, ge=1, le=100),
                        status: Literal["success", "error", "analyzed", "cancelled", "interrupted"] | None = None):
    with core().GUARD:
        active = list(core().LOCKS)
        with core().PROGRESS_LOCK:
            progress = {jid: core().progress_snapshot(data) for jid, data in core().PROGRESS.items()}
    with core().db() as c:
        result = operations_insights.activity(c, offset, limit, status, job_access.visible)
        active = [jid for jid in active if job_access.visible(c, jid)]
        progress = {jid: value for jid, value in progress.items() if job_access.visible(c, jid)}
    return result | {"active": active, "progress": progress}

