from __future__ import annotations

import ftplib, json, os, shutil, threading, time, uuid, fnmatch, posixpath
import asyncio
import logging
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from collections import deque
from itertools import islice
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Literal
from urllib.parse import quote, unquote, urljoin, urlparse, urlsplit
import xml.etree.ElementTree as ET

import ssl
import re
import base64
import hashlib
import socket
import ipaddress
import stat
import sys
import tempfile
from email.utils import parsedate_to_datetime
import paramiko
from .security import component, contained, validate_path, validate_tree, check_provider, linked
from .static_cache import asset_cache_control
import requests
from cryptography.fernet import Fernet, InvalidToken
from .scheduler import create_scheduler
from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from contextlib import asynccontextmanager, contextmanager
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from .config import load_config, credential_key
from . import storage
from . import mirror_guard
from . import dashboard, metrics, log_retention, avatars
from . import backups, backup_crypto
from . import file_manager as fm
from . import checkpoints, space, file_rules, bandwidth, job_queue, folder_monitor, trash_cleanup, remote_sync, remote_write, two_way
from .maintenance import copy_database, stamp_backup, prepare_recovery, activate_recovery
from . import auth
from . import security_audit
from . import ui_rollout
from . import operations_insights
from . import automation
from . import notice_delivery
from . import shortcuts
from . import access_feature, job_access, resource_access
from .auth_routes import COOKIE, owner_state, router as auth_router, Reauthenticate, throttle, clear_attempts, check_code

FILESYSTEM = threading.Lock()
SYNC_QUEUE = job_queue.JobQueue(FILESYSTEM)
WATCHER = folder_monitor.Debouncer()
EVENT_MONITOR = folder_monitor.EventMonitor()
WATCH_ERRORS = set()
from .database import connect, initialize
from .schemas import Action, Connection, ConnectionUpdate, Directory, Job, GeneralSettings, ProfileSettings, NoticeSettings, NoticeTypes, SSHHost, SSHApproval, FailedFileRetry

DEFAULT_PORTS = {"sftp": 2222, "ftp": 21, "ftps": 21, "webdav": 443, "smb": 445}

DB: Path
CIPHER: Fernet
MOUNTS: dict[str, Path]
sched: BackgroundScheduler
SCHEDULE_LOCK = threading.RLock()
SCHEDULE_KEYS = {}
NOTICE_LOCK = threading.Lock()
BACKUP_LOCK = threading.Lock()
LOCKS: dict[str, threading.Event] = {}; GUARD = threading.Lock()
TRAFFIC = deque()
PAYLOAD_TRAFFIC = deque()
TRAFFIC_LOCK = threading.Lock()
PROGRESS = {}
PROGRESS_LOCK = threading.Lock()
UPDATING = False
SHUTTING_DOWN = False
DEFAULT_NOTICE_TYPES = ["success", "error", "backup_success", "backup_error"]
RESTORING = False
RESTORE_INPUT_LOCK = asyncio.Lock()
API_REQUESTS = 0


class RunLog(list):
    """Keep diagnostic output bounded even for very large analyses."""
    LIMIT = 2000

    def __init__(self):
        super().__init__()
        self.omitted = 0
        self.lock = threading.Lock()

    def append(self, entry):
        with self.lock:
            if len(self) < self.LIMIT:
                super().append(entry)
            else:
                self.omitted += 1

    def __iter__(self):
        yield from super().__iter__()
        if self.omitted:
            yield f"Additional log entries omitted: {self.omitted}"


class RunProgress:
    def __init__(self, jid, rid, analyze):
        self.currents={}
        self.transfer_starts={}
        self.data = dict(run_id=rid, mode="analysis" if analyze else "sync",
                         start=time.time(), phase="Waiting", files=0, folders=0,
                         completed=0, bytes_total=0, bytes_done=0, bytes_planned=0, transfer_seconds=0, unknown_sizes=0,
                         planned_files=0, transferred_files=0, skipped_files=0, failed_files=0, analyzed_files=0, rechecked_skips=0,
                         current=None, items=[], speed=0, samples=[0] * 60,
                         phase_events=[{"phase": "Waiting", "at": time.time()}],
                         decisions=[], decisions_omitted=0)
        self.data["_transfer_starts"]=self.transfer_starts
        self.data["_currents"]=self.currents
        with PROGRESS_LOCK:
            PROGRESS[jid] = self.data

    def update(self, **values):
        with PROGRESS_LOCK:
            if "phase" in values:
                self._phase(values["phase"])
            self.data.update(values)

    def _phase(self, phase):
        # Caller holds PROGRESS_LOCK. Bound history for long-running transfers.
        if self.data["phase"] != phase:
            self.data["phase_events"].append({"phase": phase, "at": time.time()})
            del self.data["phase_events"][:-200]
            self.data["phase"] = phase

    def discover(self, name, directory, size):
        with PROGRESS_LOCK:
            self.data["folders" if directory else "files"] += 1
            if not directory:
                self.data["bytes_total"] += size or 0
                self.data["unknown_sizes"] += size is None
            if not directory:
                for item in self.data["items"]:
                    if item["directory"] and name.startswith(item["path"] + "/"):
                        item["size"] += size or 0
            self.data["items"].append(dict(path=name, directory=directory, size=0 if directory else size,
                                           status="Found"))
            del self.data["items"][:-100]

    def item(self, name, status, size=None):
        with PROGRESS_LOCK:
            self.currents[threading.get_ident()] = dict(path=name, size=size, done=0, status=status)
            self.data["current"] = next(iter(self.currents.values()),None)
            for item in reversed(self.data["items"]):
                if item["path"] == name:
                    item["status"] = status
                    break

    def plan_file(self, size):
        with PROGRESS_LOCK:
            self.data["bytes_planned"] += size or 0
            self.data["planned_files"] += 1

    def decision(self, path, kind, reason):
        if self.data["mode"] != "analysis":
            return
        with PROGRESS_LOCK:
            if len(self.data["decisions"]) < 2000:
                self.data["decisions"].append({"kind": kind, "detail": path, "reason": reason})
            else:
                self.data["decisions_omitted"] += 1

    def retry_wait(self, attempt, seconds):
        with PROGRESS_LOCK:
            current = self.currents.get(threading.get_ident())
            if current:
                current.update(status="Waiting to retry", retry_attempt=attempt, retry_at=time.time() + seconds)

    def retry_resume(self):
        with PROGRESS_LOCK:
            current = self.currents.get(threading.get_ident())
            if current and "retry_at" in current:
                current.pop("retry_at", None)
                current.pop("retry_attempt", None)
                current["status"] = "Transferring"

    def finish_file(self, name, status, planned=False):
        with PROGRESS_LOCK:
            self.data["completed"] += 1
            counter = {"Transferred":"transferred_files", "Skipped":"skipped_files",
                       "Failed":"failed_files", "Planned":"analyzed_files"}.get(status)
            if counter:
                self.data[counter] += 1
            if planned and status == "Skipped":
                self.data["rechecked_skips"] += 1
            self.currents.pop(threading.get_ident(),None)
            self.data["current"] = next(iter(self.currents.values()),None)
            for item in reversed(self.data["items"]):
                if item["path"] == name:
                    item["status"] = status
                    break

    def transferred(self, size):
        record_traffic(size, PAYLOAD_TRAFFIC)
        with PROGRESS_LOCK:
            self.data["bytes_done"] += size
            current=self.currents.get(threading.get_ident())
            if current:
                current["done"] += size
            now = int(time.time())
            samples = self.data["samples"]
            last = self.data.get("_second", now)
            elapsed = min(60, max(0, now - last))
            if elapsed:
                samples[:] = samples[elapsed:] + [0] * elapsed
            samples[-1] += size
            self.data["_second"] = now

    def complete_server_copy(self, size):
        # Server-side COPY does not consume the desktop's upload bandwidth.
        with PROGRESS_LOCK:
            self.data["bytes_done"] += size
            current = self.currents.get(threading.get_ident())
            if current:
                current["done"] += size

    def verification_started(self, name, size, phase, status="Verifying"):
        with PROGRESS_LOCK:
            ident = threading.get_ident()
            previous = self.currents.get(ident)
            previous = dict(previous) if previous else None
            current = self.currents.setdefault(ident, dict(path=name, size=size, done=0))
            current.update(status=status, work_phase=phase, verify_done=0, verify_total=size)
            old_phase = self.data["phase"]
            self._phase(phase)
            return previous, old_phase

    def verification_read(self, size):
        with PROGRESS_LOCK:
            current = self.currents.get(threading.get_ident())
            if current:
                current["verify_done"] = current.get("verify_done", 0) + size

    def verification_ended(self, state):
        previous, old_phase = state
        with PROGRESS_LOCK:
            ident = threading.get_ident()
            if previous is None:
                self.currents.pop(ident, None)
            else:
                self.currents[ident] = previous
            self._phase(old_phase)
            self.data["current"] = next(iter(self.currents.values()), None)

    def cancel_active_files(self):
        # Called after transfer workers have stopped.
        with PROGRESS_LOCK:
            for item in self.data["items"]:
                if item["status"] in ("Transferring", "Preparing", "Verifying"):
                    item["status"] = "Cancelled"
            self.currents.clear()
            self.data["current"] = None

    def snapshot(self):
        with PROGRESS_LOCK:
            return progress_snapshot(self.data)

    def transfer_started(self):
        with PROGRESS_LOCK:
            if not self.transfer_starts:
                self.data["_active_since"]=time.monotonic()
            self.transfer_starts[threading.get_ident()]=time.monotonic()

    def transfer_ended(self):
        with PROGRESS_LOCK:
            start=self.transfer_starts.pop(threading.get_ident(),None)
            if start is not None and not self.transfer_starts:
                self.data["transfer_seconds"]+=time.monotonic()-self.data.pop("_active_since")


def progress_snapshot(data, include_decisions=False):
    snapshot = dict(data, items=[dict(item) for item in data["items"]],
                    current=dict(data["current"]) if data["current"] else None,
                    samples=list(data["samples"]))
    elapsed = min(60, max(0, int(time.time()) - data.get("_second", int(time.time()))))
    if elapsed:
        snapshot["samples"] = snapshot["samples"][elapsed:] + [0] * elapsed
    snapshot["speed"] = sum(snapshot["samples"][-5:]) / 5
    snapshot["elapsed"] = max(0, time.time() - data["start"])
    snapshot["transfer_seconds"]=data["transfer_seconds"] + (
        time.monotonic()-data["_active_since"] if "_active_since" in data else 0)
    snapshot.pop("_active_since",None)
    snapshot.pop("_transfer_starts",None)
    snapshot["currents"]=[dict(v) for v in data["_currents"].values()]
    snapshot.pop("_currents",None)
    snapshot["average_speed"] = (data["bytes_done"] / snapshot["transfer_seconds"]
                                 if snapshot["transfer_seconds"] > 0 else 0)
    snapshot["overall_speed"] = data["bytes_done"] / max(0.001, snapshot["elapsed"])
    snapshot.pop("_second", None)
    if "phase_events" in data:
        snapshot["phase_events"] = [dict(event) for event in data["phase_events"]]
    if include_decisions and "decisions" in data:
        snapshot["decisions"] = [dict(item) for item in data["decisions"]]
    else:
        snapshot.pop("decisions", None)
        snapshot.pop("decisions_omitted", None)
    return snapshot


class ProgressWriter:
    def __init__(self, output, progress, cancel=None, space_path=None, reserve=0, limiter=None):
        self.output = output
        self.progress = progress
        self.cancel = cancel
        self.digest = hashlib.sha256()
        self.space_path = space_path
        self.reserve = reserve
        self.limiter = limiter
        self.next_space_check = 0
        self.checkpoint = None
        self.next_checkpoint = 0

    def __enter__(self):
        self.progress.transfer_started()
        return self

    def __exit__(self, exc_type, exc, traceback):
        self.progress.transfer_ended()

    def write(self, block):
        if self.limiter and self.limiter.current_rate():
            written = 0
            for offset in range(0, len(block), 16 * 1024):
                chunk = block[offset:offset + 16 * 1024]
                self.limiter.wait(len(chunk), self.cancel)
                written += self.write_chunk(chunk)
            return written
        return self.write_chunk(block)

    def write_chunk(self, block):
        if self.cancel and self.cancel.is_set():
            raise InterruptedError("Transfer cancelled")
        if self.space_path and time.monotonic() >= self.next_space_check:
            check_free_space(self.space_path, self.reserve, len(block))
            self.next_space_check = time.monotonic() + 1
            if self.limiter:
                self.progress.update(bandwidth_kib=self.limiter.current_rate())
        written = self.output.write(block)
        self.digest.update(block[:written])
        self.progress.transferred(written)
        if self.checkpoint and self.output.tell() >= self.next_checkpoint:
            self.output.flush()
            os.fsync(self.output.fileno())
            self.checkpoint(self.output.tell(), self.digest.hexdigest())
            self.next_checkpoint = self.output.tell() + 8 * 1024 * 1024
        return written
    def rewind(self):
        self.output.seek(0)
        self.output.truncate()
        self.digest = hashlib.sha256()
        with PROGRESS_LOCK:
            current = self.progress.currents.get(threading.get_ident())
            if current:
                self.progress.data["bytes_done"] -= current["done"]
                current["done"] = 0


def check_free_space(path, reserve, required=0):
    if shutil.disk_usage(path).free < reserve + max(0, required):
        raise DownloadError("Destination has insufficient free space for the transfer and reserve.")


def transfer_failure_reason(exc):
    if isinstance(exc, DownloadError):
        return str(exc)
    if isinstance(exc, remote_write.RemoteSyncError):
        return str(exc)
    if isinstance(exc, PermissionError):
        return "Permission denied. Check source and destination permissions."
    if isinstance(exc, (TimeoutError, ConnectionError, EOFError, requests.exceptions.RequestException)):
        return "Connection interrupted. Check the network and retry."
    if isinstance(exc, OSError) and exc.errno == 28:
        return "Destination is out of space. Free space and retry."
    return "Transfer failed. Check source, destination and connection settings."


def file_digest(path, cancel=None, on_bytes=None):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            if cancel and cancel.is_set():
                raise InterruptedError("Verification cancelled")
            digest.update(block)
            if on_bytes:
                on_bytes(len(block))
    return digest.digest()


def download_with_retry(remote, path, writer, cancel, attempts=3, delay=1):
    for attempt in range(attempts):
        try:
            if cancel.is_set():
                raise InterruptedError("Transfer cancelled")
            if attempt:
                remote.open()
            remote.download(path, writer)
            return
        except requests.exceptions.SSLError:
            raise
        except (TimeoutError, ConnectionError, EOFError, ftplib.error_temp,
                requests.exceptions.Timeout, requests.exceptions.ConnectionError,
                requests.exceptions.ChunkedEncodingError):
            if attempt == attempts - 1:
                raise
            writer.rewind()
            remote.close()
            seconds = min(60, delay * (attempt + 1))
            if hasattr(getattr(writer, "progress", None), "retry_wait"):
                writer.progress.retry_wait(attempt + 1, seconds)
            if cancel.wait(seconds):
                raise InterruptedError("Transfer cancelled") from None
            if hasattr(getattr(writer, "progress", None), "retry_resume"):
                writer.progress.retry_resume()


def sftp_identity(remote, path):
    info = remote.ftp.stat(posixpath.join(remote.base, path.lstrip('/')))
    if info.st_size is None or not info.st_mtime:
        return None
    return [remote.c["id"], remote.c["host"], remote.c["port"], remote.c["username"],
            remote.base, path, int(info.st_size), int(info.st_mtime)]


class ResumeUnsupported(Exception):
    pass


def remote_identity(remote, path):
    if remote.c["protocol"] == "sftp":
        return sftp_identity(remote, path)
    protocol = remote.c["protocol"]
    size = modified = None
    if protocol == "smb":
        import smbclient
        info = smbclient.stat(remote.smb_path(path), **remote.smb_options())
        size, modified = info.st_size, info.st_mtime
    elif protocol in ("ftp", "ftps"):
        full = posixpath.join(remote.base, path.lstrip('/'))
        try:
            remote.ftp.voidcmd("TYPE I")
            size = remote.ftp.size(full)
            response = remote.ftp.sendcmd("MDTM " + full)
            if response.startswith("213 "):
                modified = timestamp_value(response[4:].strip(), ftp=True)
        except (ftplib.error_perm, ftplib.error_reply):
            pass
    else:
        url = remote.base.rstrip("/") + "/" + quote(path.strip("/"))
        response = remote.session.request("PROPFIND", url, headers={"Depth":"0", "Content-Type":"application/xml"},
            data='<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>',
            timeout=45, allow_redirects=False)
        if response.status_code in (405, 501):
            return None
        if response.status_code != 207:
            response.raise_for_status()
            return None
        root = ET.fromstring(response.content)
        expected = urlsplit(url)
        for node in root.findall('{DAV:}response'):
            href = urlsplit(node.findtext('{DAV:}href') or '')
            if ((href.scheme or href.netloc) and (href.scheme != 'https' or href.hostname != expected.hostname
                    or (href.port or 443) != (expected.port or 443) or href.username is not None)):
                continue
            if unquote(href.path).rstrip('/') != unquote(expected.path).rstrip('/') or href.query or href.fragment:
                continue
            for propstat in node.findall('{DAV:}propstat'):
                if ' 200 ' in propstat.findtext('{DAV:}status', ''):
                    prop = propstat.find('{DAV:}prop')
                    if prop is not None:
                        length = prop.findtext('{DAV:}getcontentlength')
                        if length and length.isdigit():
                            size = int(length)
                        modified = timestamp_value(prop.findtext('{DAV:}getlastmodified')) or modified
                        if size is not None and modified:
                            break
            break
    if size is not None and modified:
        return [remote.c["id"], remote.c["host"], remote.c["port"], remote.c["username"],
                protocol, remote.base, path, int(size), int(modified)]
    return None


def local_identity(path):
    info = path.stat()
    return ["local", str(path), info.st_size, info.st_mtime_ns]


def timestamp_value(value, ftp=False):
    if not value:
        return 0
    try:
        if ftp:
            return datetime.strptime(value.split('.')[0], "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc).timestamp()
        return parsedate_to_datetime(value).timestamp()
    except (ValueError, TypeError, OverflowError):
        return 0


def download_resumable(remote, source, path, writer, cancel, identity, attempts, delay):
    def current_identity():
        return remote_identity(remote, path) if remote else local_identity(source)

    for attempt in range(attempts):
        try:
            if cancel.is_set():
                raise InterruptedError("Transfer cancelled")
            if attempt and remote:
                remote.close()
                remote.open()
            if current_identity() != identity:
                raise DownloadError("Source changed during transfer. Retry the file.")
            offset = writer.output.tell()
            if remote:
                try:
                    remote.download_from(path, writer, offset)
                except ResumeUnsupported:
                    if not offset:
                        raise
                    writer.rewind()
                    remote.download_from(path, writer, 0)
            else:
                with source.open("rb") as stream:
                    stream.seek(offset)
                    shutil.copyfileobj(stream, writer, 1024 * 1024)
            if current_identity() != identity:
                raise DownloadError("Source changed during transfer. Retry the file.")
            return
        except (paramiko.AuthenticationException, requests.exceptions.SSLError):
            raise
        except (TimeoutError, ConnectionError, EOFError, paramiko.SSHException, ftplib.error_temp,
                requests.exceptions.Timeout, requests.exceptions.ConnectionError,
                requests.exceptions.ChunkedEncodingError):
            if attempt == attempts - 1:
                raise
            seconds = min(60, delay * (attempt + 1))
            if hasattr(getattr(writer, "progress", None), "retry_wait"):
                writer.progress.retry_wait(attempt + 1, seconds)
            if cancel.wait(seconds):
                raise InterruptedError("Transfer cancelled") from None
            if hasattr(getattr(writer, "progress", None), "retry_resume"):
                writer.progress.retry_resume()


def same_local_content(source, destination, cancel):
    """Compare equal-size files whose timestamps cannot establish equality."""
    with source.open("rb") as left, destination.open("rb") as right:
        while not cancel or not cancel.is_set():
            a = left.read(1024 * 1024)
            b = right.read(1024 * 1024)
            if a != b:
                return False
            if not a:
                return True
    raise InterruptedError("Verification cancelled")


def file_needs_transfer(destination, size, mtime, local_source=None, cancel=None, verify_contents=False):
    if not destination.exists():
        return True
    if size is None and not mtime:
        return True
    info = destination.stat()
    if size is not None and info.st_size != size:
        return True
    if local_source is not None and verify_contents:
        return not same_local_content(local_source, destination, cancel)
    if size is None or not mtime:
        return not same_local_content(local_source, destination, cancel) if local_source else True
    if mtime and abs(info.st_mtime - mtime) > 2:
        if local_source is not None:
            return not same_local_content(local_source, destination, cancel)
        return True
    return False

def record_traffic(size, traffic=None):
    if traffic is None: traffic=TRAFFIC
    with TRAFFIC_LOCK:
        now = int(time.time())
        if traffic and traffic[-1][0] == now:
            _, previous = traffic.pop()
            traffic.append((now, previous + size))
        else:
            traffic.append((now, size))
        while traffic and traffic[0][0] < now-65: traffic.popleft()


def db():
    return connect(DB)


@asynccontextmanager
async def lifespan(app):
    global DB, MOUNTS, CIPHER, sched, SHUTTING_DOWN
    with GUARD:
        SHUTTING_DOWN = False
    DB, MOUNTS, CIPHER = load_config()
    initialize(DB, CIPHER)
    with db() as c:
        log_retention.prune(c)
    if not preference("backup_notice_types_initialized", False):
        types = preference("notification_types", DEFAULT_NOTICE_TYPES)
        save_preference("notification_types", list(dict.fromkeys([*types, "backup_success", "backup_error"])))
        save_preference("backup_notice_types_initialized", True)
    SCHEDULE_KEYS.clear()
    sched = create_scheduler(app_timezone())
    sched.start(paused=True)
    try:
        WATCHER.retain(set())
        WATCH_ERRORS.clear()
        sched.add_job(check_local_folders, "interval", seconds=15, id="local-folder-monitor",
                      max_instances=1, coalesce=True, next_run_time=datetime.now(timezone.utc))
        sched.add_job(clean_expired_trash, "interval", hours=1, id="trash-retention-cleanup",
                      max_instances=1, coalesce=True)
        sched.add_job(prune_history, "interval", hours=1, id="history-retention",
                      max_instances=1, coalesce=True)
        refresh_schedule()
        refresh_backup_schedule()
        event("info", "Application started")
        sched.resume()
        yield
    finally:
        with GUARD:
            SHUTTING_DOWN = True
            for cancellation in LOCKS.values():
                cancellation.set()
        sched.shutdown(wait=True)
        EVENT_MONITOR.retain(set())


app = FastAPI(title="Cink Stor", version="1.0.7.9", lifespan=lifespan, docs_url=None, redoc_url=None)


@app.middleware("http")
async def audit_security_actions(request, call_next):
    event = security_audit.action(request.method, request.url.path)
    user = getattr(request.state, "user", None)
    if user:
        parts = request.url.path.strip("/").split("/")
        try:
            with db() as c:
                if len(parts) >= 3 and parts[:2] == ["api", "jobs"]:
                    if not (len(parts) == 4 and parts[3] == "access"):
                        job_access.require(c, parts[2], user)
                if len(parts) >= 3 and parts[:2] == ["api", "runs"]:
                    job_access.require_run(c, parts[2], user)
        except HTTPException as exc:
            return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    token = job_access.current_user.set(user)
    cache_token = job_access.policy_cache.set({})
    try:
        response = await call_next(request)
    finally:
        job_access.policy_cache.reset(cache_token)
        job_access.current_user.reset(token)
    if event:
        try:
            await run_in_threadpool(security_audit.record, DB, event, response.status_code)
        except sqlite3.Error:
            logging.getLogger(__name__).error("Security audit persistence failed")
    return response


@app.get("/api/security-audit")
def get_security_audit():
    with db() as c:
        exists = c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='security_audit'").fetchone()
        rows = c.execute("SELECT ts,action,status FROM security_audit ORDER BY id DESC LIMIT 500").fetchall() if exists else []
    return [dict(row) for row in rows]
app.include_router(auth_router(db, lambda: CIPHER, lambda: app.version))
from . import user_routes, onboarding
app.include_router(user_routes.router(db))
app.include_router(onboarding.router(db))


@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    # Never reflect a rejected request body or credential into the browser.
    return JSONResponse(status_code=422, content={"detail": "Invalid request. Check the supplied fields."})


def preference(key, default=None):
    with db() as c:
        row=c.execute('select value from preferences where key=?',(key,)).fetchone()
    return json.loads(row['value']) if row else default

def save_preference(key,value):
    with db() as c:
        c.execute('insert or replace into preferences values(?,?)',(key,json.dumps(value)))

def event(level,message):
    with db() as c:
        c.execute('insert into app_events(ts,level,message) values(?,?,?)',(time.time(),level,message))
        c.execute('delete from app_events where id not in (select id from app_events order by id desc limit 2000)')

def prune_history():
    with db() as c:
        log_retention.prune(c)

def app_timezone():
    return preference('timezone',os.getenv('TZ','UTC'))

def safe_path(mount, rel="", must=True):
    with db() as c:
        resource_access.require(c, MOUNTS, "local", mount, rel)
    return contained(MOUNTS.get(mount), rel, must)


@app.middleware("http")
async def protect_browser(request, call_next):
    host=request.url.hostname or ""
    allowed={"localhost", *[h.strip().lower() for h in os.getenv("CINK_ALLOWED_HOSTS","").split(",") if h.strip()]}
    try:
        ipaddress.ip_address(host)
        literal_ip=True
    except ValueError:
        literal_ip=False
    if not literal_ip and host.lower() not in allowed:
        return JSONResponse(status_code=400, content={"detail":"Untrusted host"})
    if request.url.path.startswith("/api/"):
        origin = request.headers.get("origin")
        if (request.headers.get("sec-fetch-site") == "cross-site"
                or (origin and origin != f"{request.url.scheme}://{request.headers.get('host')}")):
            return JSONResponse(status_code=403, content={"detail": "Cross-origin request denied"})
        integration = request.url.path.startswith("/api/integrations/")
        if request.method not in ("GET", "HEAD", "OPTIONS") and not integration and request.headers.get("x-cink-request") != "1":
            return JSONResponse(status_code=403, content={"detail": "Request header required"})
        path = request.url.path
        if integration:
            with db() as c:
                credential = automation.authenticate(c, request.headers.get("authorization"))
            if not credential:
                return JSONResponse(status_code=401, content={"detail": "Valid automation token required."})
            request.state.integration = credential
        public_paths = {"/api/auth/session", "/api/auth/login", "/api/auth/mfa", "/api/auth/logout"}
        if path not in public_paths and not integration:
            with db() as c:
                state = owner_state(c, request.cookies.get(COOKIE))
            if not state or state[1] != "session":
                return JSONResponse(status_code=401, content={"detail": "Sign in required."})
            if state[0]["must_change"] and path != "/api/auth/password":
                return JSONResponse(status_code=403, content={"detail": "Change your password first."})
            if state[0]["force_mfa"] and not state[0]["totp_secret"] and path not in {
                "/api/auth/password", "/api/auth/mfa/setup", "/api/auth/mfa/confirm"
            }:
                return JSONResponse(status_code=403, content={"detail": "Set up MFA first."})
            request.state.user = state[0]
            role = state[0]["role"]
            if role != "admin":
                own = {"/api/onboarding", "/api/settings", "/api/settings/profile", "/api/settings/avatar", "/api/settings/theme", "/api/preferences/shortcuts",
                       "/api/dashboard", "/api/status", "/api/mounts", "/api/changelog",
                       "/api/operations/search", "/api/operations/health", "/api/operations/activity",
                       "/api/operations/recovery", "/api/operations/recovery/restore", "/api/operations/templates",
                       "/api/operations/conflicts", "/api/operations/conflicts/restore",
                       "/api/operations/monitoring", "/api/operations/availability"}
                shared_prefixes = ("/api/auth/", "/api/jobs", "/api/runs", "/api/file-manager/", "/api/operations/templates/")
                allowed = path in own or any(path.startswith(p) for p in shared_prefixes)
                # Existing resource metadata is needed when selecting endpoints for a sync.
                if request.method == "GET" and path in {"/api/connections", "/api/directories", "/api/providers"}:
                    allowed = True
                if role == "network":
                    if request.method in {"GET", "PUT"} and path.startswith("/api/mounts/") and (
                            len(path.removeprefix("/api/mounts/").split("/")) == 2 and path.endswith("/access")):
                        allowed = True
                    if request.method in {"GET", "PUT"} and any(
                        path.startswith(prefix) and len(path.removeprefix(prefix).split("/")) == 2
                        and path.endswith("/access") for prefix in ("/api/directories/", "/api/connections/")
                    ):
                        allowed = True
                    if request.method == "POST" and path in {
                        "/api/connections", "/api/directories", "/api/connections/test",
                        "/api/connections/browse", "/api/ssh/inspect", "/api/ssh/approve"
                    }:
                        allowed = True
                    if path.startswith("/api/connections/"):
                        tail = path.removeprefix("/api/connections/").split("/")
                        if len(tail) == 2 and ((request.method == "GET" and tail[1] == "files")
                                or (request.method == "POST" and tail[1] in {"test", "preview"})):
                            allowed = True
                        if allowed and tail[0] not in {"test", "browse"}:
                            with db() as c:
                                if not job_access.permits(resource_access.policy(c, "source", tail[0]), state[0]):
                                    allowed = False
                if not allowed:
                    return JSONResponse(status_code=403, content={"detail": "Insufficient permissions."})
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; "
        "base-uri 'self'; form-action 'self'; object-src 'none'")
    if (request.url.path == "/api/file-manager/preview" and
            response.headers.get("content-type", "").startswith("application/pdf")):
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'self'"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    else:
        cache_control = asset_cache_control(request.url.path, response.status_code)
        if cache_control:
            response.headers["Cache-Control"] = cache_control
    return response


@app.middleware("http")
async def recovery_gate(request, call_next):
    global API_REQUESTS
    if not request.url.path.startswith("/api/"):
        return await call_next(request)
    if RESTORING:
        return JSONResponse(status_code=503, content={"detail": "Database restore is in progress."})
    API_REQUESTS += 1
    try:
        return await call_next(request)
    finally:
        API_REQUESTS -= 1


def connrow(cid):
    with db() as c:
        resource_access.require(c, MOUNTS, "remote", cid)
        r=c.execute('select * from connections where id=?',(cid,)).fetchone()
    if not r: raise HTTPException(404, 'Connection not found')
    out=dict(r)
    try: out['password']=CIPHER.decrypt(out['password'].encode()).decode()
    except InvalidToken as e: raise ValueError('Cannot decrypt connection password. Check the credential key backup.') from e
    return out

class DownloadError(ValueError):
    """A local diagnostic safe to present without disclosing a signed URL."""


class WebDAVListingError(DownloadError):
    """A WebDAV listing problem described without credentials or server URLs."""


def webdav_properties(node):
    """WebDAV may split successful properties across several propstat blocks."""
    properties = ET.Element("{DAV:}prop")
    for block in node.findall("{DAV:}propstat"):
        if " 200 " in block.findtext("{DAV:}status", ""):
            prop = block.find("{DAV:}prop")
            if prop is not None:
                properties.extend(list(prop))
    return properties


def ssh_fingerprint(key):
    digest = hashlib.sha256(key.asbytes()).digest()
    return "SHA256:" + base64.b64encode(digest).decode().rstrip("=")


def ssh_host_key(host, port):
    with socket.create_connection((host, port), timeout=20) as sock:
        transport = paramiko.Transport(sock)
        try:
            transport.start_client(timeout=20)
            return transport.get_remote_server_key()
        finally:
            transport.close()


def ssh_hostname(host, port):
    return host.lower() if port == 22 else f"[{host.lower()}]:{port}"




class PinnedHostKey(paramiko.MissingHostKeyPolicy):
    def missing_host_key(self, client, hostname, key):
        if preference("ssh-host-key:" + hostname.lower()) != ssh_fingerprint(key):
            raise paramiko.SSHException("SSH host key requires approval")


class Remote:
    def __init__(self,c):
        self.c=c
        self.ssh=self.ftp=self.session=None
        self.smb_cache={}
        self.base=c['path'].rstrip('/') or '/'

    def smb_path(self, path):
        parts = validate_path(posixpath.join(self.base, path.lstrip('/')), remote=True).parts
        return "\\\\" + self.c["host"] + "\\" + "\\".join(p for p in parts if p != "/")

    def smb_options(self):
        return {"connection_cache": self.smb_cache, "port": self.c["port"] or 445,
                "encrypt": True, "require_signing": True}

    def open(self):
        c=self.c; check_provider(c); proto=c['protocol']; port=c['port'] or DEFAULT_PORTS[proto]
        if proto=='sftp':
            self.ssh = paramiko.SSHClient()
            known_hosts = Path(os.getenv("CINK_KNOWN_HOSTS", "/run/secrets/known_hosts"))
            if known_hosts.is_file():
                self.ssh.load_host_keys(str(known_hosts))
            self.ssh.set_missing_host_key_policy(PinnedHostKey())
            self.ssh.connect(c["host"], port=port, username=c["username"], password=c["password"],
                             allow_agent=False, look_for_keys=False, timeout=20,
                             auth_timeout=20, banner_timeout=20)
            self.ftp = self.ssh.open_sftp()
        elif proto == "smb":
            import smbclient
            smbclient.register_session(c["host"], username=c["username"], password=c["password"],
                                       connection_cache=self.smb_cache, port=port, encrypt=True,
                                       require_signing=True, connection_timeout=30)
        elif proto in ('ftp','ftps'):
            self.ftp = (ftplib.FTP_TLS(context=ssl.create_default_context(cafile=os.getenv("CINK_CA_BUNDLE")))
                        if proto == 'ftps' else ftplib.FTP())
            self.ftp.connect(c['host'],port,timeout=30)
            self.ftp.login(c['username'],c['password'])
            if proto=='ftps': self.ftp.prot_p()
        else:
            self.session = requests.Session()
            self.session.trust_env = False
            self.session.auth = (c["username"], c["password"])
            self.session.verify = os.getenv("CINK_CA_BUNDLE") or True
            self.base = f'https://{c["host"]}:{port}{quote("/" + self.base.strip("/"))}'
    def list(self,path):
        if self.c["protocol"] == "smb":
            import smbclient
            entries = []
            with smbclient.scandir(self.smb_path(path), **self.smb_options()) as listing:
                for entry in listing:
                    info = entry.smb_info
                    if info.file_attributes & 0x400:
                        raise ValueError("Unsupported SMB file type")
                    entries.append((component(entry.name), bool(info.file_attributes & 0x10),
                                    info.end_of_file, info.last_write_time.timestamp()))
            return entries
        p=posixpath.join(self.base,path.lstrip('/')) if self.c['protocol']!='webdav' else self.base.rstrip('/')+'/'+quote(path.strip('/'))
        if self.c['protocol'] == 'webdav':
            p = p.rstrip('/') + '/'
        if self.c['protocol']=='sftp':
            out=[]
            for a in self.ftp.listdir_attr(p): 
                if not (stat.S_ISREG(a.st_mode) or stat.S_ISDIR(a.st_mode)):
                    raise ValueError("Unsupported remote file type")
                out.append((component(a.filename), stat.S_ISDIR(a.st_mode),a.st_size,a.st_mtime))
            return out
        if self.c['protocol'] in ('ftp','ftps'):
            out=[]
            for name,facts in self.ftp.mlsd(p):
                kind = facts.get('type', '').lower()
                if kind in ('cdir', 'pdir'):
                    continue
                if kind not in ('file', 'dir'):
                    raise ValueError("Incomplete FTP listing")
                out.append((component(name),kind=='dir',int(facts['size']) if 'size' in facts else None,
                            timestamp_value(facts.get('modify'), ftp=True)))
            return out
        def propfind(include_modified):
            optional = "<d:getlastmodified/>" if include_modified else ""
            body = ('<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop>'
                    '<d:resourcetype/><d:getcontentlength/>' + optional + '</d:prop></d:propfind>')
            return self.session.request('PROPFIND',p,headers={'Depth':'1','Content-Type':'application/xml'},
                                        data=body,timeout=45,allow_redirects=False)
        res = propfind(True)
        if res.status_code in (400, 403, 422, 500, 501):
            res.close()
            res = propfind(False)
        res.raise_for_status()
        out=[]
        if res.status_code != 207:
            raise WebDAVListingError("The server did not return a WebDAV folder listing. Check the HTTPS WebDAV endpoint.")
        root = ET.fromstring(res.content)
        if root.tag != '{DAV:}multistatus':
            raise WebDAVListingError("The server returned an invalid WebDAV listing.")
        nodes = root.findall('{DAV:}response')
        folder = urlsplit(p)
        folder_path = unquote(folder.path).rstrip('/')
        seen = set()
        for node in nodes:
            if node.find('{DAV:}status') is not None or not node.findtext('{DAV:}href'):
                raise WebDAVListingError("The server returned an incomplete WebDAV listing. Check folder permissions.")
            href = urlsplit(node.findtext("{DAV:}href"))
            if ((href.scheme or href.netloc) and
                    (href.scheme != 'https' or href.hostname != folder.hostname or
                     (href.port or 443) != folder.port or href.username is not None)):
                raise WebDAVListingError("The listing references a different server. Check the WebDAV endpoint configuration.")
            raw_path = href.path.rstrip('/')
            entry = unquote(raw_path)
            if not href.path.startswith('/') or href.query or href.fragment or entry in seen:
                raise WebDAVListingError("The server returned an invalid or duplicate WebDAV folder entry.")
            seen.add(entry)
            prop = webdav_properties(node)
            if prop.find('{DAV:}resourcetype') is None:
                raise WebDAVListingError("The server did not return folder properties. Check WebDAV listing permissions.")
            isdir=prop.find('{DAV:}resourcetype/{DAV:}collection') is not None
            if entry == folder_path and isdir:
                continue
            if unquote(raw_path.rpartition('/')[0]) != folder_path or entry == folder_path:
                raise WebDAVListingError("The server returned an entry outside the requested folder. Check the WebDAV endpoint path.")
            name = component(unquote(raw_path.rpartition('/')[2]), allow_colon=True)
            out.append((name,isdir,int(prop.findtext('{DAV:}getcontentlength')) if prop.findtext('{DAV:}getcontentlength') else None,
                        timestamp_value(prop.findtext('{DAV:}getlastmodified'))))
        if folder_path not in seen:
            raise WebDAVListingError("The server omitted the requested folder from its WebDAV listing. Check the endpoint and folder permissions.")
        return out

    @contextmanager
    def webdav_file(self, path, sample=False, offset=0):
        url = self.base.rstrip("/") + "/" + quote(path.strip("/"))
        origin = urlsplit(self.base)
        headers = {"Range": "bytes=0-0"} if sample else ({"Range": f"bytes={offset}-"} if offset else {})
        # A separate session keeps Basic auth, cookies and netrc off CDN requests.
        with requests.Session() as delivery:
            delivery.trust_env = False
            delivery.verify = self.session.verify
            client = self.session
            for _ in range(5):
                with client.get(url, headers=headers, stream=True, timeout=(30, 180),
                                allow_redirects=False) as response:
                    if offset and not response.is_redirect and response.status_code in (200, 416):
                        raise ResumeUnsupported("WebDAV server did not honor the requested range.")
                    if offset and not response.is_redirect and (response.status_code != 206 or not re.fullmatch(
                            rf"bytes {offset}-\d+/\d+", response.headers.get("Content-Range", ""))):
                        raise DownloadError("WebDAV returned an invalid partial response.")
                    if response.status_code == 200 or ((sample or offset) and response.status_code == 206):
                        yield response
                        return
                    if not response.is_redirect:
                        raise DownloadError(f"WebDAV file request returned HTTP {response.status_code}.")
                    url = urljoin(url, response.headers["Location"])
                    target = urlsplit(url)
                    if (target.scheme != "https" or target.username is not None or
                            "\\" in url or target.fragment):
                        raise DownloadError("WebDAV file redirect has an unsupported address.")
                    if target.hostname == origin.hostname and (target.port or 443) == origin.port:
                        continue
                    approved={}
                    for entry in os.getenv("CINK_WEBDAV_DELIVERY_HOSTS","").split(";"):
                        source,separator,hosts=entry.partition("=")
                        if separator:
                            approved[source.strip().lower()]={h.strip().lower() for h in hosts.split(",") if h.strip()}
                    seedr=(origin.hostname=="dav.seedr.cc" and
                           re.fullmatch(r"(?:nw|rd)[0-9]+\.seedr\.cc",target.hostname or ""))
                    if ((origin.port or 443)!=443 or (target.port or 443)!=443 or
                            not (seedr or target.hostname in approved.get(origin.hostname,set()))):
                        host=target.hostname or "unknown"
                        raise DownloadError(f"WebDAV redirect to {host} is not approved. Ask the administrator to verify and allow this delivery host.")
                    client = delivery
            raise DownloadError("WebDAV file exceeded the redirect limit.")

    def download(self,path,dst):
        self.download_from(path, dst, 0)

    def download_from(self, path, dst, offset=0):
        protocol = self.c['protocol']
        full = posixpath.join(self.base, path.lstrip('/'))
        def write(block):
            dst.write(block)
            record_traffic(len(block))
        if protocol == 'sftp':
            with self.ftp.open(full, 'rb') as stream:
                stream.seek(offset)
                while block := stream.read(1024 * 1024):
                    write(block)
        elif protocol == 'smb':
            import smbclient
            with smbclient.open_file(self.smb_path(path), mode='rb', **self.smb_options()) as stream:
                stream.seek(offset)
                while block := stream.read(1024 * 1024):
                    write(block)
        elif protocol in ('ftp', 'ftps'):
            try:
                self.ftp.retrbinary('RETR ' + full, write, blocksize=1024*1024, rest=offset or None)
            except (ftplib.error_perm, ftplib.error_reply) as exc:
                if offset and str(exc)[:3] in ('500', '501', '502', '504'):
                    raise ResumeUnsupported() from exc
                raise
        else:
            with self.webdav_file(path, offset=offset) as response:
                for block in response.iter_content(1024 * 1024):
                    write(block)

    def read_sample(self, path):
        protocol = self.c["protocol"]
        if protocol == "webdav":
            with self.webdav_file(path, sample=True) as response:
                return next(response.iter_content(1), b"")
        if protocol == "smb":
            import smbclient
            with smbclient.open_file(self.smb_path(path), mode="rb", **self.smb_options()) as source:
                return source.read(1)
        full_path = posixpath.join(self.base, path.lstrip("/"))
        if protocol == "sftp":
            with self.ftp.open(full_path, "rb") as source:
                return source.read(1)
        with self.ftp.transfercmd("RETR " + full_path) as stream:
            return stream.recv(1)
    def close(self):
        if self.smb_cache:
            import smbclient
            smbclient.reset_connection_cache(connection_cache=self.smb_cache, fail_on_error=False)
        for resource in (self.ftp, self.ssh, self.session):
            if resource is not None:
                try:
                    resource.close()
                except Exception:
                    pass


def notification_config():
    encrypted=preference('notifications','')
    return json.loads(CIPHER.decrypt(encrypted.encode()).decode()) if encrypted else {}

def valid_service_url(value, https_only=False):
    try:
        parsed = urlsplit(value)
        return bool(parsed.scheme in (("https",) if https_only else ("http", "https"))
                    and parsed.hostname and parsed.username is None and parsed.password is None
                    and not parsed.fragment and not parsed.query and parsed.port != 0)
    except ValueError:
        return False

def send_notice(provider,config,message):
    if not config.get("token") or (provider == "telegram" and not config.get("target")):
        raise ValueError("Complete the notification configuration first")
    if provider == "gotify" and not valid_service_url(config.get("url", "")):
        raise ValueError("Invalid notification server")
    if provider=='telegram':
        response=requests.post('https://api.telegram.org/bot'+config['token']+'/sendMessage',json={'chat_id':config['target'],'text':message},timeout=10,allow_redirects=False)
    else:
        response=requests.post(config['url'].rstrip('/')+'/message',headers={'X-Gotify-Key':config['token']},json={'title':'Cink Stor','message':message},timeout=10,allow_redirects=False)
    if not 200 <= response.status_code < 300: raise ValueError('Notification delivery failed')
    if provider == 'telegram' and response.json().get('ok') is False:
        raise ValueError('Telegram rejected the notification')

def format_run_notice(name,status,run):
    summary=json.loads(run['summary']) if run else {}
    progress=summary.get('progress',{})
    zone=ZoneInfo(app_timezone())
    def date(value):
        return datetime.fromtimestamp(value,zone).strftime('%d %b %Y, %I:%M:%S %p %Z') if value else 'Unavailable'
    seconds=max(0,int((run['end'] or run['start'])-run['start'])) if run else 0
    duration=f'{seconds//3600:02}:{seconds//60%60:02}:{seconds%60:02}'
    size=progress.get('bytes_done',0)
    units=['B','KiB','MiB','GiB','TiB']
    unit=0
    while size>=1024 and unit<len(units)-1:
        size/=1024
        unit+=1
    titles={'success':'✅ Sync completed','analyzed':'🔎 Analysis completed',
            'error':'❌ Sync or analysis failed','cancelled':'⚠️ Run cancelled'}
    lines=[titles.get(status,'Cink Stor run'),'',f'📁 Job: {name}',f'⏱ Duration: {duration}']
    if status in ('success','analyzed'):
        if status=='success':
            elapsed=progress.get('transfer_seconds') or (max(0,(run['end'] or run['start'])-run['start']) if run else 0)
            speed=progress.get('bytes_done',0)/elapsed if elapsed else 0
            speed_unit=0
            while speed>=1024 and speed_unit<len(units)-1:
                speed/=1024
                speed_unit+=1
            if progress.get('bytes_done',0):
                lines.extend([f'📦 Transferred: {size:.2f} {units[unit]}',
                              f'🚀 Average speed: {speed:.2f} {units[speed_unit]}/s'])
            folders=progress.get('folders',0)
            created=summary.get('created_folders',0)
            outcomes=[('📄 Files synced',summary.get('downloaded',0)),
                      ('⏭ Files skipped',summary.get('skipped',0)),
                      ('📂 Folders created',created),
                      ('⏭ Folders already present',max(0,folders-created)),
                      ('🗑 Files removed',summary.get('removed',0)),
                      ('⚠️ Conflicts preserved',summary.get('conflicts',0)),
                      ('❌ Errors',summary.get('errors',0))]
            lines.extend(f'{label}: {count}' for label,count in outcomes if count)
        else:
            folders=progress.get('folders',0)
            planned_folders=summary.get('planned_folders',0)
            outcomes=[('📄 Files to copy or update',summary.get('downloaded',0)),
                      ('⏭ Files skipped',summary.get('skipped',0)),
                      ('📂 Folders to create',planned_folders),
                      ('⏭ Folders already present',max(0,folders-planned_folders)),
                      ('🗑 Files to remove',summary.get('planned_removals',0)),
                      ('❌ Errors',summary.get('errors',0))]
            lines.extend(f'{label}: {count}' for label,count in outcomes if count)
    if status=='error':
        logs=(run['logs'] or '') if run else ''
        reason=('A transfer failed. Check file access and the run details.' if 'Transfer failed:' in logs
                else 'Source listing failed. Check connection and folder permissions.' if 'listing failed' in logs
                else 'Check paths, permissions and connection settings.')
        lines.append('🔴 Reason: '+reason)
    if status=='cancelled':
        lines.append('ℹ️ The run stopped before completion.')
    lines.extend([f'🕒 Started: {date(run["start"] if run else None)}',
                  f'🏁 Completed: {date(run["end"] if run else None)}'])
    return '\n'.join(lines)

def notify_run(jid,status,rid=None):
    try:
        with db() as c:
            override = c.execute("SELECT types FROM job_notice_types WHERE job_id=?", (jid,)).fetchone()
            row=c.execute("SELECT name FROM jobs WHERE id=?", (jid,)).fetchone()
            run=c.execute("SELECT * FROM runs WHERE id=?", (rid,)).fetchone() if rid else None
        types = json.loads(override[0]) if override else preference('notification_types', ['success', 'error'])
        if status not in types: return
        name=row['name'] if row else 'Sync job'
        message=format_run_notice(name,status,run)
        for provider,config in notification_config().items():
            if provider in ('telegram','gotify') and config.get('enabled'):
                if not notice_delivery.deliver(provider, config, message, status, jid, send_notice, db):
                    event('error',provider+' notification delivery failed')
    except Exception: event('error','Notification configuration could not be read')

def run_job(jid,analyze=False,retry_path=None):
    cancel = threading.Event()
    try:
        return _run_job(jid, analyze, retry_path, cancel)
    finally:
        # Release only this invocation's reservation, including startup failures.
        with GUARD:
            if LOCKS.get(jid) is cancel:
                LOCKS.pop(jid, None)
                with PROGRESS_LOCK:
                    PROGRESS.pop(jid, None)


def _run_job(jid, analyze, retry_path, cancel):
    rid=uuid.uuid4().hex
    with GUARD:
        if SHUTTING_DOWN: return {'status':'shutting_down'}
        if UPDATING: return {'status':'update_in_progress'}
        if jid in LOCKS: return {'status':'already_running'}
        with db() as c:
            job_row = c.execute("SELECT name,priority FROM jobs WHERE id=?", (jid,)).fetchone()
            if not job_row:
                return {"status": "not_found"}
            job_name = job_row["name"]
        LOCKS[jid]=cancel
        progress=RunProgress(jid,rid,analyze)
    event('info',f'{"Analysis" if analyze else "Sync"} started for “{job_name}”.')
    start=time.time(); logs=RunLog(); counts={'downloaded':0,'skipped':0,'conflicts':0,'errors':0};
    with db() as c:
        c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,?)",
                  (rid, jid, start, None, "running", json.dumps(counts), ""))
    remote = None
    counts.update(removed=0, planned_removals=0, planned_folders=0, created_folders=0)
    seen = set()
    acquired = False
    status = "error"
    try:
        progress.update(phase="Queued")
        acquired = SYNC_QUEUE.acquire(jid, job_row["priority"], cancel,
                                      lambda position: progress.update(queue_position=position))
        if not acquired:
            raise InterruptedError("Queued job cancelled")
        progress.update(queue_position=None)
        progress.update(phase="Scanning")
        with db() as c: j=c.execute('select * from jobs where id=?',(jid,)).fetchone()
        if not j: raise ValueError('Job not found')
        j=dict(j)
        j["file_rules"] = json.loads(j["file_rules"])
        j["bandwidth"] = json.loads(j["bandwidth"])
        validate_job(Job(**{k:v for k,v in j.items() if k != "schedule_ui"}))
        if j["sync_mode"] == "two_way":
            two_way.sync(__import__(__name__, fromlist=[""]), j, analyze, retry_path, cancel, progress, counts, logs)
        elif j.get("dest_connection"):
            remote_sync.sync(__import__(__name__, fromlist=[""]), j, analyze, retry_path, cancel, progress, counts, logs)
        else:
            root=safe_path(j["dest_mount"],j["dest_path"])
            remote=None; localroot=None
            if j['source_type']=='local':
                localroot=safe_path(j['source_mount'],j['source_path'])
            else: remote=Remote(connrow(j['source_connection'])); remote.open()
            webdav_colons = bool(remote and remote.c["protocol"] == "webdav" and os.name != "nt")
            def destination_path(relative, must=False):
                return contained(root, relative, must, allow_colon=webdav_colons)
            progress.update(phase="Verifying")
            # Keep the plan on disk so large trees do not require a list of every file.
            with tempfile.TemporaryFile(mode="w+t", encoding="utf8") as plan_file:
                retry_found = False
                source_files = 0
                space_plan = space.SpacePlan(j["reserve_mib"] * 1024 * 1024)
                rules = j["file_rules"]
                rules_now = time.time()
                limiter = bandwidth.BandwidthLimiter(**j["bandwidth"], zone=app_timezone())
                progress.update(bandwidth_kib=limiter.current_rate())
                def plan_item(relative, directory, size, mtime):
                    plan_file.write(json.dumps([relative, directory, size, mtime]) + "\n")

                def scan(rel=""):
                    nonlocal retry_found, source_files
                    if cancel.is_set():
                        return
                    try:
                        if remote:
                            entries = remote.list(posixpath.join(j["source_path"], rel).strip("/"))
                        else:
                            def local_entries():
                                for item in contained(localroot, rel).iterdir():
                                    relative = "/".join(filter(None, (rel, item.name)))
                                    item = contained(localroot, relative)
                                    info = item.stat()
                                    yield item.name, item.is_dir(), info.st_size, info.st_mtime
                            entries = local_entries()
                        for name, isdir, size, mtime in entries:
                            if cancel.is_set():
                                return
                            if ":" in name and remote and remote.c["protocol"] == "webdav" and not webdav_colons:
                                raise DownloadError("This destination cannot safely store a colon in a file or folder name.")
                            component(name, allow_colon=webdav_colons)
                            relative = "/".join(filter(None, (rel, name)))
                            if retry_path and relative != retry_path and not retry_path.startswith(relative + "/"):
                                continue
                            if retry_path == relative and isdir:
                                raise ValueError("Failed file is now a directory")
                            if not storage.selected(j, relative, isdir):
                                if not isdir:
                                    progress.decision(relative, "skip", "Excluded by path patterns or hidden-file rules.")
                                continue
                            destination = destination_path(relative)
                            progress.discover(relative, isdir, size)
                            if j["delete_extras"]:
                                seen.add(os.path.normcase(relative))
                            if destination.exists() and destination.is_dir() != isdir:
                                raise ValueError("File and folder collision")
                            if isdir:
                                if localroot and contained(localroot, relative).samefile(root):
                                    raise ValueError("Source contains destination alias")
                                if not destination.exists():
                                    progress.decision(relative, "folder", "Destination folder is missing.")
                                    counts["planned_folders"] += 1
                                    plan_item(relative, True, size, mtime)
                                scan(relative)
                            else:
                                reason = file_rules.exclusion_reason(rules, relative, size, mtime, rules_now)
                                if reason:
                                    progress.decision(relative, "skip", reason)
                                    counts["skipped"] += 1
                                    progress.finish_file(relative, "Skipped")
                                    continue
                                source_files += 1
                                if retry_path == relative:
                                    retry_found = True
                                source = contained(localroot, relative) if localroot else None
                                if file_needs_transfer(destination, size, mtime, source, cancel, j["verify_contents"]):
                                    progress.decision(relative, "update" if destination.exists() else "create",
                                                      "Destination differs." if destination.exists() else "Destination file is missing.")
                                    space_plan.add(destination, size)
                                    progress.plan_file(size)
                                    plan_item(relative, False, size, mtime)
                                else:
                                    progress.decision(relative, "skip", "Destination already matches.")
                                    counts["skipped"] += 1
                                    progress.finish_file(relative, "Skipped")
                                    if not analyze:
                                        with db() as c:
                                            c.execute("DELETE FROM failed_files WHERE job_id=? AND path=?", (jid,relative))
                                        info = destination.stat()
                                        if source and mtime and abs(info.st_mtime - mtime) > 2:
                                            source_info = source.stat()
                                            try:
                                                os.utime(destination, ns=(info.st_atime_ns, source_info.st_mtime_ns))
                                            except OSError:
                                                pass
                                            info = destination.stat()
                                        with db() as c:
                                            c.execute("INSERT OR REPLACE INTO state VALUES(?,?,?,?)",
                                                      (jid, relative, info.st_size, info.st_mtime))
                    except InterruptedError:
                        cancel.set()
                    except Exception as exc:
                        counts["errors"] += 1
                        logs.append(str(exc) if isinstance(exc, DownloadError) else
                                    "Remote listing failed" if remote else
                                    "Source verification failed. Check paths and permissions.")

                scan()
                if retry_path and not retry_found and not cancel.is_set():
                    counts["errors"] += 1
                    logs.append("The selected file was not found in the current source or is excluded by the job filters.")
                if not cancel.is_set() and not counts["errors"]:
                    storage_check = space_plan.snapshot()
                    progress.update(storage=storage_check)
                    if storage_check["sufficient"] is False:
                        logs.append("Destination has insufficient free space for the planned transfers and reserve.")
                        if not analyze:
                            counts["errors"] += 1
                    elif storage_check["sufficient"] is None:
                        logs.append("Some source sizes are unknown. Free space will also be checked during transfer.")
                if not cancel.is_set() and not counts["errors"]:
                    plan_file.seek(0)
                    progress.update(phase="Analyzing" if analyze else "Transferring")
                    workers=1 if analyze else max(1,min(4,int(j.get("parallel_transfers",1))))
                    counts_lock=threading.Lock()
                    shared_remote_needs_reconnect = False
                    def transfer_file(relative,size,mtime):
                        nonlocal shared_remote_needs_reconnect
                        temp = None
                        partial = metadata = None
                        worker_remote=remote
                        try:
                            destination=destination_path(relative)
                            if remote and workers>1:
                                worker_remote=Remote(remote.c)
                                worker_remote.open()
                            elif remote and shared_remote_needs_reconnect:
                                remote.close()
                                remote.open()
                                shared_remote_needs_reconnect = False
                            source = contained(localroot, relative) if localroot else None
                            # Recheck the destination in case another process changed it after verification.
                            if not file_needs_transfer(destination, size, mtime, source, cancel, j["verify_contents"]):
                                with counts_lock: counts["skipped"] += 1
                                progress.finish_file(relative, "Skipped", planned=True)
                                return
                            progress.item(relative, "Transferring", size)
                            destination.parent.mkdir(parents=True, exist_ok=True)
                            before = source.stat() if source else None
                            if before and (before.st_size != size or before.st_mtime != mtime):
                                raise ValueError("Source changed after verification")
                            reserve = j["reserve_mib"] * 1024 * 1024
                            extra = destination.stat().st_size if destination.exists() else 0
                            remote_path = posixpath.join(j["source_path"], relative).strip("/")
                            identity = (remote_identity(worker_remote, remote_path) if worker_remote
                                        else local_identity(source))
                            if identity:
                                partial, metadata = checkpoints.paths(destination.parent, jid, relative)
                                output_context = checkpoints.open_partial(partial, metadata, identity)
                            else:
                                output_context = tempfile.NamedTemporaryFile(dir=destination.parent, prefix=".cink-", delete=False)
                            with output_context as output:
                                temp = Path(output.name)
                                offset = output.tell()
                                check_free_space(destination.parent, reserve, max(0, (size or 0) - offset) + extra)
                                with ProgressWriter(output, progress, cancel, destination.parent, reserve, limiter) as writer:
                                    if identity:
                                        if offset:
                                            output.seek(0)
                                            for block in iter(lambda: output.read(1024 * 1024), b""):
                                                if cancel.is_set(): raise InterruptedError("Transfer cancelled")
                                                writer.digest.update(block)
                                            output.seek(offset)
                                            progress.transferred(offset)
                                        writer.checkpoint = lambda size, digest: checkpoints.save(metadata, identity, size, digest)
                                        writer.next_checkpoint = offset + 8 * 1024 * 1024
                                        download_resumable(worker_remote, source, remote_path, writer, cancel, identity,
                                                           j["retry_attempts"], j["retry_delay"])
                                    elif worker_remote:
                                        download_with_retry(worker_remote, remote_path, writer, cancel,
                                                            j["retry_attempts"], j["retry_delay"])
                                    else:
                                        with source.open("rb") as stream:
                                            shutil.copyfileobj(stream, writer, 1024 * 1024)
                                    output.flush()
                                    os.fsync(output.fileno())
                            if metadata:
                                metadata.unlink(missing_ok=True)
                            if cancel.is_set():
                                return
                            if size is not None and temp.stat().st_size != size:
                                raise ValueError("Transfer length mismatch")
                            if j["verify_transfers"]:
                                from .verification import track
                                with track(progress, relative, temp.stat().st_size, "Verifying staged file") as report:
                                    if file_digest(temp, cancel, report) != writer.digest.digest():
                                        raise ValueError("Staged file checksum mismatch")
                            if source:
                                after = source.stat()
                                if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                                    raise ValueError("Source changed during transfer")
                                os.utime(temp, ns=(after.st_atime_ns, after.st_mtime_ns))
                            elif mtime:
                                os.utime(temp, (mtime, mtime))
                            destination = destination_path(relative)
                            existed = destination.exists()
                            if existed:
                                with db() as c:
                                    prev = c.execute("SELECT size,mtime FROM state WHERE job_id=? AND path=?",
                                                     (jid, relative)).fetchone()
                                info = destination.stat()
                                if not prev or info.st_size != prev["size"] or abs(info.st_mtime - prev["mtime"]) > 2:
                                    backup = destination.with_name(destination.name + ".conflict-" + uuid.uuid4().hex)
                                    with destination.open("rb") as original, backup.open("xb") as saved:
                                        shutil.copyfileobj(original, saved)
                                        saved.flush()
                                        os.fsync(saved.fileno())
                                    if file_digest(backup, cancel) != file_digest(destination, cancel):
                                        raise ValueError("Conflict backup verification failed")
                                    with counts_lock: counts["conflicts"] += 1
                                    logs.append(f"Preserved destination edit: {backup.name}")
                                latest = destination.stat()
                                if (latest.st_size, latest.st_mtime_ns) != (info.st_size, info.st_mtime_ns):
                                    raise ValueError("Destination changed before replacement")
                            if existed:
                                os.replace(temp, destination)
                            else:
                                storage.publish(temp, destination)
                            with counts_lock: counts["downloaded"] += 1
                            progress.finish_file(relative, "Transferred")
                            info = destination.stat()
                            with db() as c:
                                c.execute("INSERT OR REPLACE INTO state VALUES(?,?,?,?)",
                                          (jid, relative, info.st_size, info.st_mtime))
                                c.execute("DELETE FROM failed_files WHERE job_id=? AND path=?", (jid,relative))
                        except InterruptedError:
                            cancel.set()
                            return
                        except Exception as exc:
                            if remote and worker_remote is remote:
                                shared_remote_needs_reconnect = True
                            with counts_lock: counts["errors"] += 1
                            progress.finish_file(relative, "Failed")
                            reason = transfer_failure_reason(exc)
                            with db() as c:
                                c.execute("INSERT OR REPLACE INTO failed_files VALUES(?,?,?)", (jid,relative,reason))
                            logs.append(f"Transfer failed: {relative} ({reason})")
                        finally:
                            if partial and metadata and (cancel.is_set() or not metadata.exists()):
                                checkpoints.clear(partial, metadata)
                            elif temp and not partial:
                                temp.unlink(missing_ok=True)
                            if worker_remote is not None and worker_remote is not remote:
                                worker_remote.close()
                    with ThreadPoolExecutor(max_workers=workers) as pool:
                        pending=deque()
                        for line in plan_file:
                            if cancel.is_set():
                                break
                            relative, isdir, size, mtime = json.loads(line)
                            destination = destination_path(relative)
                            if isdir:
                                if analyze:
                                    logs.append(f"Create folder: {relative}")
                                else:
                                    existed=destination.exists()
                                    destination.mkdir(parents=True, exist_ok=True)
                                    if not existed: counts["created_folders"] += 1
                                continue
                            if analyze:
                                logs.append(f'{"Update" if destination.exists() else "Create"}: {relative}')
                                counts["downloaded"] += 1
                                progress.finish_file(relative, "Planned")
                                continue
                            pending.append(pool.submit(transfer_file,relative,size,mtime))
                            if len(pending)>=workers:
                                pending.popleft().result()
                        while pending:
                            pending.popleft().result()
            if j["delete_extras"] and not retry_path and not cancel.is_set() and not counts["errors"]:
                plan = list(storage.candidates(root, j, seen, cancel, source=localroot, allow_colon=webdav_colons,
                    file_filter=lambda rel, info: file_rules.matches_rules(rules, rel, info.st_size, info.st_mtime, rules_now)))
                counts["planned_removals"] = len(plan)
                if mirror_guard.empty_source_blocked(source_files, len(plan)):
                    warning = "Mirror source has no eligible files. No files were removed."
                    logs.append(warning)
                    if not analyze:
                        raise ValueError(warning)
                if mirror_guard.blocked(len(plan)):
                    warning = (f"Mirror removal limit exceeded ({len(plan)} planned, "
                               f"limit {mirror_guard.limit()}). No files were removed.")
                    logs.append(warning)
                    if not analyze:
                        raise ValueError(warning)
                for rel, snapshot in plan:
                    if cancel.is_set():
                        break
                    if analyze:
                        progress.decision(rel, "remove", "Destination-only file in Mirror mode.")
                        logs.append(f"Would remove: {rel}")
                        continue
                    if localroot and contained(localroot, rel, False).exists():
                        raise ValueError("Source changed since listing")
                    storage.archive(root, rid, rel, snapshot, allow_colon=webdav_colons)
                    counts["removed"] += 1
                    logs.append(f"Removed: {rel} → .cink-trash/{rid}/{rel}")
                    with db() as c:
                        c.execute("DELETE FROM state WHERE job_id=? AND path=?", (jid,rel))
            elif j["delete_extras"] and not retry_path:
                logs.append("Skipped removals because the run did not finish cleanly.")
        status='cancelled' if cancel.is_set() else ('error' if counts['errors'] else 'analyzed' if analyze else 'success')
    except InterruptedError:
        status='cancelled'
    except remote_write.RemoteSyncError as e:
        status='error'; counts['errors']+=1; logs.append(str(e))
    except HTTPException as e:
        status='error'; counts['errors']+=1
        logs.append(e.detail if isinstance(e.detail, str) and e.detail.startswith("Source directory or mount not found.")
                    else 'Operation failed. Check paths, permissions and connection settings.')
    except Exception as e: status='error'; counts['errors']+=1; logs.append('Operation failed. Check paths, permissions and connection settings.')
    finally:
        if acquired:
            SYNC_QUEUE.release()
        if remote:
            try:
                remote.close()
            except Exception:
                if status != "cancelled":
                    status = "error"
                counts["errors"] += 1
                logs.append("Remote connection cleanup failed.")
        if status == "cancelled":
            progress.cancel_active_files()
        progress.update(phase="Cancelled" if status == "cancelled" else "Finished")
        with PROGRESS_LOCK:
            counts["progress"] = progress_snapshot(progress.data, include_decisions=True)
    try:
        summary=json.dumps(counts)
        with db() as c:
            c.execute("UPDATE runs SET end=?,status=?,summary=?,logs=? WHERE id=?",
                      (time.time(), status, summary, "\n".join(logs), rid))
    finally:
        with GUARD:
            LOCKS.pop(jid,None)
            with PROGRESS_LOCK:
                PROGRESS.pop(jid,None)
    outcome = {"success":"completed", "analyzed":"completed", "error":"failed",
               "cancelled":"was cancelled", "interrupted":"was interrupted"}.get(status, "finished")
    event('error' if status=='error' else 'info',
          f'{"Analysis" if analyze else "Sync"} for “{job_name}” {outcome}.')
    notify_run(jid,status,rid)
    if status == "success" and not analyze and not retry_path:
        with db() as c:
            children = c.execute("""SELECT d.job_id FROM job_dependencies d JOIN jobs j ON j.id=d.job_id
                WHERE d.parent_id=? AND j.enabled=1""", (jid,)).fetchall()
        for child in children:
            with GUARD:
                busy = child["job_id"] in LOCKS
            if busy:
                event("info", "Dependent sync skipped because it is already active.")
            else:
                threading.Thread(target=run_job, args=(child["job_id"],), daemon=True).start()
    return {'run_id':rid,'status':status,'counts':counts,'logs':logs}

def scheduled(jid):
    # Keep the scheduler worker occupied until completion so max_instances applies.
    with db() as c:
        row = c.execute("SELECT enabled FROM jobs WHERE id=?", (jid,)).fetchone()
    if row and row["enabled"]:
        run_job(jid)


def check_local_folders():
    with db() as c:
        jobs = c.execute("SELECT * FROM jobs WHERE watch_enabled=1 AND source_type='local'").fetchall()
    keys = {(j["id"], j["source_mount"], j["source_path"], j["include_patterns"], j["exclude_patterns"]) for j in jobs}
    WATCHER.retain(keys)
    EVENT_MONITOR.retain(keys)
    WATCH_ERRORS.intersection_update(j["id"] for j in jobs)
    for job in jobs:
        jid = job["id"]
        key = (jid, job["source_mount"], job["source_path"], job["include_patterns"], job["exclude_patterns"])
        try:
            signature = EVENT_MONITOR.signature(key, safe_path(job["source_mount"], job["source_path"]), job)
            if jid in WATCH_ERRORS:
                WATCH_ERRORS.remove(jid)
                event("info", f'Folder monitoring resumed for “{job["name"]}”.')
            if WATCHER.observe(key, signature, job["watch_delay"]):
                with GUARD:
                    busy = jid in LOCKS or UPDATING
                if not busy:
                    EVENT_MONITOR.checkpoint(key, safe_path(job["source_mount"], job["source_path"]), job)
                    WATCHER.acknowledge(key)
                    threading.Thread(target=run_job, args=(jid,), daemon=True).start()
        except Exception:
            WATCHER.states.pop(key, None)
            if jid not in WATCH_ERRORS:
                WATCH_ERRORS.add(jid)
                event("error", f'Could not monitor the source folder for “{job["name"]}”. Check its path and permissions.')


def clean_expired_trash():
    if not FILESYSTEM.acquire(blocking=False):
        return
    removed = 0
    failures = 0
    try:
        with db() as c:
            rows = c.execute("""SELECT r.id,j.dest_mount,j.dest_path,j.trash_retention_days,r.end
                FROM runs r JOIN jobs j ON j.id=r.job_id
                WHERE j.trash_retention_days>0 AND r.end IS NOT NULL AND r.status!='running'
                AND coalesce(json_extract(r.summary,'$.removed'),0)>0""").fetchall()
        for row in rows:
            if row["end"] > time.time() - row["trash_retention_days"] * 86400:
                continue
            try:
                root = safe_path(row["dest_mount"], row["dest_path"])
                removed += trash_cleanup.remove_run(root, row["id"])
            except Exception:
                failures += 1
    finally:
        FILESYSTEM.release()
    if removed:
        event("info", f"Expired Cink Stor Trash removed for {removed} sync runs.")
    if failures:
        event("error", f"Cink Stor Trash cleanup could not process {failures} runs. Check destination permissions.")

def refresh_schedule():
    with SCHEDULE_LOCK:
        zone = app_timezone()
        with db() as c:
            jobs = c.execute("SELECT * FROM jobs WHERE enabled=1").fetchall()
        names = {j["id"]: j["name"] for j in jobs}
        wanted = {}
        for j in jobs:
            if j["cron"]:
                key = ("cron", j["cron"], zone)
            elif j["interval"] > 0:
                key = ("interval", max(60, j["interval"]), j["schedule_anchor"] or j["created"] or time.time())
            else:
                continue
            wanted[j["id"]] = key
        for jid in list(SCHEDULE_KEYS):
            if jid not in wanted:
                if sched.get_job(jid):
                    sched.remove_job(jid)
                del SCHEDULE_KEYS[jid]
        for jid, key in wanted.items():
            if SCHEDULE_KEYS.get(jid) == key and sched.get_job(jid):
                continue
            try:
                if key[0] == "cron":
                    trigger = CronTrigger.from_crontab(key[1], timezone=key[2])
                else:
                    trigger = IntervalTrigger(seconds=key[1],
                        start_date=datetime.fromtimestamp(key[2], timezone.utc), timezone=timezone.utc)
                sched.add_job(scheduled, trigger, args=[jid], id=jid, replace_existing=True,
                              executor="sync", max_instances=1, coalesce=True, misfire_grace_time=60)
                SCHEDULE_KEYS[jid] = key
            except (ValueError, TypeError, OverflowError):
                if sched.get_job(jid):
                    sched.remove_job(jid)
                SCHEDULE_KEYS.pop(jid, None)
                event("error", f"Schedule for “{names[jid]}” needs attention.")


@app.get('/health')
def health(): return {'status':'ok'}
@app.get('/api/mounts')
def mounts():
    with db() as c:
        return [{'id': k, 'path': str(v), 'available': v.is_dir(),
                 'can_manage_access': resource_access.manage(c, "mount", k, job_access.current_user.get())}
                for k, v in MOUNTS.items() if resource_access.allowed(c, MOUNTS, "local", k)]

@app.post('/api/ssh/inspect')
def inspect_ssh(x: SSHHost):
    try:
        fingerprint = ssh_fingerprint(ssh_host_key(x.host, x.port))
    except (OSError, paramiko.SSHException, EOFError):
        raise HTTPException(400, "Could not read the SSH host key. Check the hostname and port.") from None
    saved = preference("ssh-host-key:" + ssh_hostname(x.host, x.port))
    return {"fingerprint": fingerprint, "previous": saved, "approved": saved == fingerprint}

@app.post('/api/ssh/approve')
def approve_ssh(x: SSHApproval):
    result = inspect_ssh(x)
    if result["fingerprint"] != x.fingerprint:
        raise HTTPException(409, "The SSH host key changed. Inspect it again.")
    key = "ssh-host-key:" + ssh_hostname(x.host, x.port)
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        row = c.execute("SELECT value FROM preferences WHERE key=?", (key,)).fetchone()
        previous = json.loads(row["value"]) if row else None
        if previous != x.previous:
            raise HTTPException(409, "SSH approval changed. Inspect it again.")
        c.execute("INSERT OR REPLACE INTO preferences VALUES(?,?)", (key, json.dumps(x.fingerprint)))
    return {"status": "approved"}

@app.get('/api/connections')
def connections():
    with db() as c:
        user = job_access.current_user.get()
        rows = c.execute("SELECT id,name,protocol,host,port,username,path,verify_tls FROM connections")
        result = []
        for row in rows:
            if user and user["role"] == "general":
                result.append({k: row[k] for k in ("id", "name", "protocol")} | {"can_manage_access": False})
            elif job_access.permits(resource_access.policy(c, "source", row["id"]), user):
                result.append(dict(row) | {"can_manage_access": resource_access.manage(c, "source", row["id"], user)})
        return result

@app.get('/api/providers')
def providers():
    return {protocol: {
        "list": True, "read": True, "destination": protocol == "local" or protocol in remote_write.SUPPORTED,
        "compare_mtime": protocol in ("local", "sftp", "smb"),
        "default_port": DEFAULT_PORTS.get(protocol),
    } for protocol in ("local", *DEFAULT_PORTS)}

@app.post('/api/connections')
def save_connection(x:Connection):
    check_provider(x.model_dump())
    cid=uuid.uuid4().hex; port=x.port or DEFAULT_PORTS[x.protocol]
    with db() as c:c.execute('insert into connections values(?,?,?,?,?,?,?,?,?)',(cid,x.name,x.protocol,x.host,port,x.username,CIPHER.encrypt(x.password.encode()).decode(),x.path,int(x.verify_tls)))
    return {'id':cid,'status':'saved'}

@app.put('/api/connections/{cid}')
def update_connection(cid: str, x: ConnectionUpdate):
    check_provider(x.model_dump())
    port = x.port or DEFAULT_PORTS[x.protocol]
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        row = c.execute("SELECT protocol,host,port,username,path FROM connections WHERE id=?", (cid,)).fetchone()
        if row is None:
            raise HTTPException(404, "Connection not found")
        encrypted = None
        if x.password is not None:
            encrypted = CIPHER.encrypt(x.password.encode()).decode()
        elif tuple(row)[:4] != (x.protocol, x.host, port, x.username):
            raise HTTPException(400, "Enter a password for the changed server or account")
        if tuple(row) != (x.protocol, x.host, port, x.username, x.path):
            c.execute("""DELETE FROM two_way_state WHERE job_id IN
                         (SELECT id FROM jobs WHERE source_connection=? OR dest_connection=?)""", (cid, cid))
            c.execute("""DELETE FROM remote_sync_state WHERE job_id IN
                         (SELECT id FROM jobs WHERE source_connection=? OR dest_connection=?)""", (cid, cid))
            for job in c.execute("SELECT id FROM jobs WHERE source_connection=? OR dest_connection=?", (cid, cid)).fetchall():
                c.execute("INSERT OR REPLACE INTO preferences(key,value) VALUES(?,?)",
                          ("remote-history-disabled:" + job["id"], "true"))
        c.execute("""UPDATE connections SET name=?,protocol=?,host=?,port=?,username=?,
                     path=?,verify_tls=?,password=coalesce(?,password) WHERE id=?""",
                  (x.name, x.protocol, x.host, port, x.username, x.path, x.verify_tls, encrypted, cid))
    return {"id": cid, "status": "saved"}

@app.post('/api/connections/{cid}/test')
def test_connection(cid):
    return check_connection(connrow(cid))

@app.post('/api/connections/test')
def test_new_connection(x: Connection):
    settings = x.model_dump()
    check_provider(settings)
    return check_connection(settings)

def browse_failure(exc, protocol):
    if isinstance(exc, WebDAVListingError):
        return str(exc)
    if isinstance(exc, requests.exceptions.SSLError):
        return "WebDAV TLS verification failed. Check the certificate chain and hostname."
    if isinstance(exc, requests.HTTPError) and exc.response is not None:
        status = exc.response.status_code
        if status == 401:
            return "WebDAV authentication failed. Check the username and password."
        if status == 403:
            return "The server denied access to this folder. Check folder permissions."
        if status == 404:
            return "This folder was not found. Check the configured root and folder path."
        if status in (405, 501):
            return "This endpoint does not support WebDAV folder listing (PROPFIND)."
        return f"The WebDAV server returned HTTP {status} while listing this folder."
    if isinstance(exc, (TimeoutError, requests.exceptions.Timeout)):
        return "The server timed out while browsing. Check connectivity and try again."
    if isinstance(exc, paramiko.AuthenticationException):
        return "SFTP authentication failed. Check the username and password."
    if isinstance(exc, paramiko.SSHException):
        return "Check the SFTP server and its approved SSH host key."
    if isinstance(exc, ET.ParseError):
        return "The WebDAV server returned an invalid XML listing."
    if protocol == "webdav":
        return "Could not list this WebDAV folder. Check the HTTPS endpoint, folder path and permissions."
    return "Could not browse this folder. Check the server, credentials and folder permissions."


@app.post('/api/connections/browse')
def browse_connection(x: ConnectionUpdate, path: str = "", connection_id: str | None = None):
    settings = x.model_dump()
    settings["port"] = x.port or DEFAULT_PORTS[x.protocol]
    if not x.password:
        if not connection_id:
            raise HTTPException(400, "Enter a password first.")
        saved = connrow(connection_id)
        if (any(saved[k] != settings[k] for k in ("host", "protocol", "username")) or
                saved["port"] != (x.port or DEFAULT_PORTS[x.protocol])):
            raise HTTPException(400, "Enter a password for the changed server or account.")
        settings["password"] = saved["password"]
    check_provider(settings)
    path = str(validate_path(path, remote=True, allow_colon=settings["protocol"] == "webdav")).strip("/")
    if path == ".":
        path = ""
    with db() as c:
        if not resource_access.remote_settings_allowed(c, settings, path):
            raise HTTPException(404, "Resource not found.")
    remote = Remote(settings)
    try:
        remote.open()
        entries = remote.list(path)
        with db() as c:
            return {"items": [{"name": name, "is_directory": directory}
                              for name, directory, _, _ in entries if directory and
                              resource_access.remote_settings_allowed(c, settings, fm.child(path, name))]}
    except Exception as exc:
        raise HTTPException(400, browse_failure(exc, settings["protocol"])) from None
    finally:
        remote.close()

@app.post('/api/connections/{cid}/preview')
def test_edited_connection(cid: str, x: ConnectionUpdate):
    settings = x.model_dump()
    saved = connrow(cid)
    if x.password is None:
        if (any(saved[k] != settings[k] for k in ("host", "protocol", "username")) or
                saved["port"] != (x.port or DEFAULT_PORTS[x.protocol])):
            raise HTTPException(400, "Enter a password for the changed server or account")
        settings["password"] = saved["password"]
    check_provider(settings)
    return check_connection(settings)

def check_connection(settings):
    settings = dict(settings)
    settings["port"] = settings.get("port") or DEFAULT_PORTS[settings["protocol"]]
    with db() as c:
        if not resource_access.remote_settings_allowed(c, settings):
            raise HTTPException(404, "Resource not found.")
    remote = None
    detail = "Could not connect. Check the hostname, port and protocol."
    try:
        remote = Remote(settings)
        remote.open()
        detail = "Could not list the configured root. Check the path, listing permissions and server response."
        entries = remote.list("")
        read = False
        sample = next((name for name, isdir, size, _ in entries if not isdir and size != 0), None)
        if sample is not None:
            detail = "Folder listed, but reading a sample file failed. Check download permissions and connectivity."
            if not remote.read_sample(sample):
                raise DownloadError("The sample file returned no data.")
            read = True
        return {"status": "ok", "entries": len(entries), "file_read": read}
    except DownloadError as exc:
        detail = str(exc)
    except (ssl.SSLError, requests.exceptions.SSLError):
        detail = "TLS verification failed. Check the certificate chain and hostname."
    except paramiko.AuthenticationException:
        detail = "Authentication failed. Check the username and password."
    except (FileNotFoundError, paramiko.SSHException):
        if settings["protocol"] == "sftp" and remote.ftp is None:
            detail = "Check the SSH service and its verified key in the configured known_hosts file."
    except ftplib.error_perm as exc:
        if str(exc).startswith("530"):
            detail = "Authentication failed. Check the username and password."
    except requests.HTTPError as exc:
        if exc.response.status_code == 401:
            detail = "Authentication failed. Check the username and password."
    except Exception:
        pass
    finally:
        if remote:
            remote.close()
    raise HTTPException(400, detail)

@app.delete('/api/connections/{cid}')
def del_connection(cid):
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        if c.execute('select 1 from jobs where source_connection=? OR dest_connection=?',(cid,cid)).fetchone():raise HTTPException(409,'Connection is used by a job')
        if c.execute("SELECT 1 FROM directories WHERE connection_id=?", (cid,)).fetchone():
            raise HTTPException(409, "Connection is used by a directory")
        c.execute('delete from connections where id=?',(cid,))
    return {'status':'deleted'}

def directory_values(x, c):
    if bool(x.mount) == bool(x.connection_id):
        raise HTTPException(400, "Choose one storage source")
    connection = (c.execute("SELECT protocol FROM connections WHERE id=?", (x.connection_id,)).fetchone()
                  if x.connection_id else None)
    if x.connection_id and not connection:
        raise HTTPException(404, "Connection not found")
    path = str(validate_path(x.path, remote=bool(x.connection_id),
                             allow_colon=bool(connection and connection["protocol"] == "webdav"))).strip("/")
    if path == ".":
        path = ""
    resource_access.require(c, MOUNTS, "remote" if x.connection_id else "local", x.connection_id or x.mount, path)
    if x.mount:
        if not safe_path(x.mount, path).is_dir():
            raise HTTPException(400, "Choose a local folder")
    elif not c.execute("SELECT 1 FROM connections WHERE id=?", (x.connection_id,)).fetchone():
        raise HTTPException(404, "Connection not found")
    if not x.name.strip():
        raise HTTPException(400, "Enter a directory name")
    return x.name.strip(), x.mount, x.connection_id, path

@app.get('/api/directories')
def directories():
    with db() as c:
        return [dict(row) | {"can_manage_access": resource_access.manage(c, "directory", row["id"], job_access.current_user.get())}
                for row in c.execute("SELECT * FROM directories ORDER BY name")
                if resource_access.directory_allowed(c, MOUNTS, row)]

@app.post('/api/directories')
def create_directory(x: Directory):
    did = uuid.uuid4().hex
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        values = directory_values(x, c)
        existing = c.execute("""SELECT id FROM directories WHERE name=? AND mount IS ?
                                AND connection_id IS ? AND path=?""", values).fetchone()
        if existing:
            return {"id": existing["id"]}
        c.execute("INSERT INTO directories VALUES(?,?,?,?,?)", (did, *values))
    return {"id": did}

@app.put('/api/directories/{did}')
def update_directory(did: str, x: Directory):
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        row = c.execute("SELECT * FROM directories WHERE id=?", (did,)).fetchone()
        if row is None:
            raise HTTPException(404, "Directory not found")
        values = directory_values(x, c)
        used = c.execute("SELECT 1 FROM jobs WHERE source_directory=? OR dest_directory=?", (did, did)).fetchone()
        if used and values[1:] != (row["mount"], row["connection_id"], row["path"]):
            raise HTTPException(409, "A job uses this directory. Change the job first.")
        c.execute("UPDATE directories SET name=?,mount=?,connection_id=?,path=? WHERE id=?", (*values, did))
    return {"id": did}

@app.delete('/api/directories/{did}')
def delete_directory(did: str):
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        if c.execute("SELECT 1 FROM jobs WHERE source_directory=? OR dest_directory=?", (did, did)).fetchone():
            raise HTTPException(409, "Directory is used by a job")
        c.execute("DELETE FROM directories WHERE id=?", (did,))
    return {"status": "deleted"}

@app.get('/api/connections/{cid}/files')
def remote_files(cid: str, path: str = ""):
    settings = connrow(cid)
    validate_path(path, remote=True, allow_colon=settings["protocol"] == "webdav")
    with db() as c:
        resource_access.require(c, MOUNTS, "remote", cid, path)
    remote = Remote(settings)
    try:
        remote.open()
        entries = remote.list(path.strip("/"))
        with db() as c:
            return {"items": [{"name": name, "is_directory": directory, "size": size, "modified": mtime}
                              for name, directory, size, mtime in entries
                              if resource_access.allowed(c, MOUNTS, "remote", cid, fm.child(path, name))]}
    except Exception as exc:
        raise HTTPException(400, browse_failure(exc, settings["protocol"])) from None
    finally:
        remote.close()

@app.get('/api/jobs')
def jobs():
    with db() as c:
        rows = [r for r in c.execute('select * from jobs order by created desc') if job_access.visible(c, r["id"])]
        manageable = {r["id"] for r in rows if job_access.can_manage(c, r["id"], job_access.current_user.get())}
        result = []
        for row in rows:
            scheduled_job = sched.get_job(row["id"])
            next_run = scheduled_job.next_run_time if scheduled_job else None
            public = resource_access.public_job(c, MOUNTS, row, job_access.current_user.get())
            result.append(public | {"can_manage_access": row["id"] in manageable,
                                   "schedule_ui": json.loads(row["schedule_ui"]) if row["schedule_ui"] else None,
                                   "file_rules": json.loads(row["file_rules"]),
                                   "bandwidth": json.loads(row["bandwidth"]),
                                   "delete_extras": bool(row["delete_extras"]),
                                   "next_run": next_run.timestamp() if next_run else None})
    return result


@app.get("/api/jobs/{jid}/access")
def get_job_access(jid: str, request: Request):
    user = request.state.user
    with db() as c:
        if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone() or not job_access.can_manage(c, jid, user):
            raise HTTPException(404, "Job not found.")
        accounts = access_accounts(c, user)
        return {"policy": job_access.policy(c, jid), "accounts": accounts, "role": user["role"],
                "current_user_id": user["id"]}


def access_accounts(c, user):
    accounts = []
    for row in c.execute("SELECT id,username,role FROM owner WHERE enabled=1 ORDER BY username"):
        if user["role"] != "admin" and row["role"] == "admin":
            continue
        key = "avatar" if row["id"] == 1 else f'avatar:{row["id"]}'
        avatar = c.execute("SELECT value FROM preferences WHERE key=?", (key,)).fetchone()
        accounts.append(dict(row) | {"avatar": json.loads(avatar[0]) if avatar else None})
    return accounts


def resource_editor(c, kind, rid, user):
    if kind == "mount":
        accessible = rid in MOUNTS and resource_access.allowed(c, MOUNTS, "local", rid, user=user)
    else:
        table = {"directory": "directories", "source": "connections"}[kind]
        row = c.execute(f"SELECT * FROM {table} WHERE id=?", (rid,)).fetchone()
        accessible = row and (resource_access.directory_allowed(c, MOUNTS, row, user) if kind == "directory"
                              else resource_access.allowed(c, MOUNTS, "remote", rid, user=user))
    if not accessible or not resource_access.manage(c, kind, rid, user):
        raise HTTPException(404, "Resource not found.")


@app.get("/api/directories/{rid}/access")
def get_directory_access(rid: str, request: Request):
    return get_resource_access("directory", rid, request)


@app.get("/api/connections/{rid}/access")
def get_source_access(rid: str, request: Request):
    return get_resource_access("source", rid, request)


@app.get("/api/mounts/{rid}/access")
def get_mount_access(rid: str, request: Request):
    return get_resource_access("mount", rid, request)


def get_resource_access(kind, rid, request):
    user = request.state.user
    with db() as c:
        resource_editor(c, kind, rid, user)
        return {"policy": resource_access.policy(c, kind, rid), "accounts": access_accounts(c, user),
                "role": user["role"], "current_user_id": user["id"]}


@app.put("/api/directories/{rid}/access")
def set_directory_access(rid: str, data: job_access.Policy, request: Request):
    return set_resource_access("directory", rid, data, request)


@app.put("/api/connections/{rid}/access")
def set_source_access(rid: str, data: job_access.Policy, request: Request):
    return set_resource_access("source", rid, data, request)


@app.put("/api/mounts/{rid}/access")
def set_mount_access(rid: str, data: job_access.Policy, request: Request):
    return set_resource_access("mount", rid, data, request)


def set_resource_access(kind, rid, data, request):
    user = request.state.user
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        resource_editor(c, kind, rid, user)
        resource_access.save(c, kind, rid, user, data)
    return {"status": "saved"}


@app.put("/api/jobs/{jid}/access")
def set_job_access(jid: str, data: job_access.Policy, request: Request):
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        job_access.save(c, jid, request.state.user, data)
    return {"status": "saved"}

@contextmanager
def editable_job(jid):
    with GUARD:
        if jid in LOCKS:
            raise HTTPException(409, "Cancel the active run first")
        with db() as c:
            c.execute("BEGIN IMMEDIATE")
            if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
                raise HTTPException(404, "Job not found")
            yield c

def validate_job_settings(job):
    for lower, upper in ((job.file_rules.min_size_mib, job.file_rules.max_size_mib),
                         (job.file_rules.min_age_minutes, job.file_rules.max_age_minutes)):
        if lower is not None and upper is not None and lower > upper:
            raise HTTPException(400, "File filter minimum cannot exceed its maximum.")
    if not job.name.strip() or len(job.name) > 100:
        raise HTTPException(400, "Enter a sync job name of up to 100 characters")
    if job.cron:
        try:
            CronTrigger.from_crontab(job.cron, timezone=app_timezone())
        except (ValueError, TypeError):
            raise HTTPException(400, "Enter a valid five-field cron schedule") from None
    if job.interval and job.interval < 60:
        raise HTTPException(400, "Schedule intervals must be at least 60 seconds")
    for patterns in (job.include_patterns, job.exclude_patterns):
        if len(patterns) > 8192:
            raise HTTPException(400, "File filters are too long")
        for pattern in patterns.splitlines():
            if pattern.startswith("/") or "\\" in pattern or ".." in pattern.split("/") or chr(0) in pattern:
                raise HTTPException(400, "Use relative file filter patterns")

def normalize_schedule(job):
    if job.automatic is False:
        return job.model_copy(update={"enabled": False, "cron": "", "interval": 0})
    if job.automatic is True and not job.cron and not job.interval:
        return job.model_copy(update={"cron": "0 0 1 * *"})
    return job
def validate_job(job):
    with db() as c:
        resource_access.require(c, MOUNTS, "local" if job.source_type == "local" else "remote",
                                job.source_mount if job.source_type == "local" else job.source_connection,
                                job.source_path, recursive=True)
        resource_access.require(c, MOUNTS, "remote" if job.dest_connection else "local",
                                job.dest_connection or job.dest_mount, job.dest_path, recursive=True)
    if job.sync_mode == "two_way":
        if job.delete_extras or job.trash_retention_days or job.watch_enabled:
            raise HTTPException(400, "Two-way sync does not support mirror, Trash cleanup or folder monitoring.")
        if job.source_type == "connection":
            with db() as c:
                source = c.execute("SELECT protocol FROM connections WHERE id=?", (job.source_connection,)).fetchone()
            if not source or source["protocol"] not in remote_write.SUPPORTED:
                raise HTTPException(400, "Two-way sync requires a local, SFTP, SMB or WebDAV source.")
    if job.watch_enabled and job.source_type != "local":
        raise HTTPException(400, "Folder monitoring requires a local source")
    dest = None
    if job.dest_connection:
        if job.delete_extras or job.trash_retention_days:
            raise HTTPException(400, "Mirror and Trash retention require a local destination.")
        with db() as c:
            target = c.execute("SELECT * FROM connections WHERE id=?", (job.dest_connection,)).fetchone()
            origin = c.execute("SELECT * FROM connections WHERE id=?", (job.source_connection,)).fetchone() if job.source_connection else None
        if not target or target["protocol"] not in remote_write.SUPPORTED:
            raise HTTPException(400, "Choose an SFTP, SMB or WebDAV destination.")
        validate_path(job.dest_path, remote=True, allow_colon=target["protocol"] == "webdav")
        if origin and (origin["host"].lower(), origin["port"]) == (target["host"].lower(), target["port"]):
            src = PurePosixPath(posixpath.normpath(posixpath.join(origin["path"], job.source_path.strip("/"))))
            dst = PurePosixPath(posixpath.normpath(posixpath.join(target["path"], job.dest_path.strip("/"))))
            if src.is_relative_to(dst) or dst.is_relative_to(src):
                raise HTTPException(400, "Remote source and destination must not overlap.")
    else:
        dest = safe_path(job.dest_mount, job.dest_path)
        if any(part in ('.cink-trash', '.cink-partials') for part in dest.parts):
            raise HTTPException(400, 'Choose a folder outside mirror recovery storage')
        if not dest.is_dir():
            raise HTTPException(400, "Destination must be a directory")
    if job.source_type == "local":
        try:
            source = safe_path(job.source_mount, job.source_path)
        except HTTPException as exc:
            if exc.status_code == 404:
                raise HTTPException(404, "Source directory or mount not found. Check the saved source path.") from None
            raise
        if not source.is_dir() or (dest and storage.overlaps(source, dest)):
            raise HTTPException(400, "Choose separate, non-overlapping directories")
    else:
        with db() as c:
            connection = c.execute("SELECT protocol FROM connections WHERE id=?", (job.source_connection,)).fetchone()
            if not connection:
                raise HTTPException(400, "Choose an existing connection")
            validate_path(job.source_path, remote=True, allow_colon=connection["protocol"] == "webdav")


def save_directory_refs(c, jid, job):
    for did, mount, connection, path in (
        (job.source_directory, job.source_mount if job.source_type == "local" else None,
         job.source_connection if job.source_type == "connection" else None, job.source_path),
        (job.dest_directory, None if job.dest_connection else job.dest_mount, job.dest_connection, job.dest_path),
    ):
        if not did:
            continue
        row = c.execute("SELECT * FROM directories WHERE id=?", (did,)).fetchone()
        normalized = str(PurePosixPath(path or ".")).strip("/")
        if normalized == ".":
            normalized = ""
        if not row or (row["mount"], row["connection_id"], row["path"]) != (mount or None, connection or None, normalized):
            raise HTTPException(409, "Directory changed. Select it again.")
    c.execute("UPDATE jobs SET source_directory=?,dest_directory=? WHERE id=?",
              (job.source_directory, job.dest_directory, jid))

@app.post('/api/jobs')
def save_job(x:Job):
    x=normalize_schedule(x)
    validate_job_settings(x)
    validate_job(x)
    if x.source_type=='connection' and not x.source_connection:raise HTTPException(400,'Choose a source connection')
    if not x.dest_connection and x.dest_mount not in MOUNTS:raise HTTPException(400,'Invalid destination mount')
    jid=uuid.uuid4().hex
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        c.execute('insert into jobs(id,name,source_type,source_connection,source_path,dest_mount,dest_path,enabled,interval,cron,include_patterns,exclude_patterns,created,source_mount,delete_extras) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',(jid,x.name,x.source_type,x.source_connection,x.source_path,x.dest_mount,x.dest_path,int(x.enabled),x.interval,x.cron,x.include_patterns,x.exclude_patterns,time.time(),x.source_mount,int(x.delete_extras)))
        c.execute("UPDATE jobs SET schedule_anchor=created WHERE id=?", (jid,))
        c.execute("UPDATE jobs SET schedule_ui=? WHERE id=?", (json.dumps(x.schedule_ui) if x.schedule_ui else None, jid))
        c.execute("UPDATE jobs SET parallel_transfers=? WHERE id=?", (x.parallel_transfers,jid))
        c.execute("UPDATE jobs SET retry_attempts=?,retry_delay=?,reserve_mib=? WHERE id=?",
                  (x.retry_attempts,x.retry_delay,x.reserve_mib,jid))
        c.execute("UPDATE jobs SET file_rules=? WHERE id=?", (x.file_rules.model_dump_json(), jid))
        c.execute("UPDATE jobs SET bandwidth=? WHERE id=?", (x.bandwidth.model_dump_json(), jid))
        c.execute("UPDATE jobs SET priority=? WHERE id=?", (x.priority, jid))
        c.execute("UPDATE jobs SET watch_enabled=?,watch_delay=? WHERE id=?", (int(x.watch_enabled), x.watch_delay, jid))
        c.execute("UPDATE jobs SET trash_retention_days=? WHERE id=?", (x.trash_retention_days, jid))
        c.execute("UPDATE jobs SET verify_contents=? WHERE id=?", (int(x.verify_contents), jid))
        c.execute("UPDATE jobs SET verify_transfers=? WHERE id=?", (int(x.verify_transfers), jid))
        c.execute("UPDATE jobs SET dest_connection=? WHERE id=?", (x.dest_connection, jid))
        c.execute("UPDATE jobs SET sync_mode=? WHERE id=?", (x.sync_mode, jid))
        c.execute("UPDATE jobs SET conflict_policy=? WHERE id=?", (x.conflict_policy, jid))
        save_directory_refs(c, jid, x)
    refresh_schedule();event('info',f'“{x.name}” was created.');return {'id':jid}
@app.put('/api/jobs/{jid}')
def update_job(jid,x:Job):
    with db() as c:
        previous = c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
        if previous and not all(resource_access.job_locations(c, MOUNTS, previous, job_access.current_user.get())):
            raise HTTPException(403, "This job uses a restricted directory and cannot be edited.")
    x=normalize_schedule(x)
    validate_job_settings(x)
    validate_job(x)
    with editable_job(jid) as c:
        previous = c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
        identity = ("source_type", "source_mount", "source_connection", "source_path", "dest_mount", "dest_connection", "dest_path", "sync_mode")
        if any(previous[k] != getattr(x, k) for k in identity):
            c.execute("DELETE FROM two_way_state WHERE job_id=?", (jid,))
            c.execute("DELETE FROM remote_sync_state WHERE job_id=?", (jid,))
            c.execute("INSERT OR REPLACE INTO preferences(key,value) VALUES(?,?)",
                      ("remote-history-disabled:" + jid, "true"))
        if (previous["interval"], previous["cron"]) != (x.interval, x.cron):
            c.execute("UPDATE jobs SET schedule_anchor=? WHERE id=?", (time.time(), jid))
            if not x.schedule_ui:
                c.execute("UPDATE jobs SET schedule_ui=NULL WHERE id=?", (jid,))
        if x.schedule_ui is not None:
            c.execute("UPDATE jobs SET schedule_ui=? WHERE id=?", (json.dumps(x.schedule_ui), jid))
        c.execute('update jobs set name=?,source_type=?,source_connection=?,source_mount=?,source_path=?,dest_mount=?,dest_path=?,enabled=?,interval=?,cron=?,include_patterns=?,exclude_patterns=?,delete_extras=? where id=?',(x.name,x.source_type,x.source_connection,x.source_mount,x.source_path,x.dest_mount,x.dest_path,int(x.enabled),x.interval,x.cron,x.include_patterns,x.exclude_patterns,int(x.delete_extras),jid))
        c.execute("UPDATE jobs SET parallel_transfers=? WHERE id=?", (x.parallel_transfers,jid))
        c.execute("UPDATE jobs SET retry_attempts=?,retry_delay=?,reserve_mib=? WHERE id=?",
                  (x.retry_attempts,x.retry_delay,x.reserve_mib,jid))
        c.execute("UPDATE jobs SET file_rules=? WHERE id=?", (x.file_rules.model_dump_json(), jid))
        c.execute("UPDATE jobs SET bandwidth=? WHERE id=?", (x.bandwidth.model_dump_json(), jid))
        c.execute("UPDATE jobs SET priority=? WHERE id=?", (x.priority, jid))
        c.execute("UPDATE jobs SET watch_enabled=?,watch_delay=? WHERE id=?", (int(x.watch_enabled), x.watch_delay, jid))
        c.execute("UPDATE jobs SET trash_retention_days=? WHERE id=?", (x.trash_retention_days, jid))
        c.execute("UPDATE jobs SET verify_contents=? WHERE id=?", (int(x.verify_contents), jid))
        c.execute("UPDATE jobs SET verify_transfers=? WHERE id=?", (int(x.verify_transfers), jid))
        c.execute("UPDATE jobs SET dest_connection=? WHERE id=?", (x.dest_connection, jid))
        c.execute("UPDATE jobs SET sync_mode=? WHERE id=?", (x.sync_mode, jid))
        c.execute("UPDATE jobs SET conflict_policy=? WHERE id=?", (x.conflict_policy, jid))
        save_directory_refs(c, jid, x)
        current = c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
        operations_insights.record_revision(c, jid, dict(previous), dict(current))
    refresh_schedule();event('info',f'“{x.name}” was updated.');return {'status':'saved'}
@app.get('/api/jobs/{jid}/failed-files')
def failed_files(jid):
    with db() as c:
        if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
            raise HTTPException(404, "Job not found")
        return [dict(row) for row in c.execute(
            "SELECT path,reason FROM failed_files WHERE job_id=? ORDER BY path", (jid,))]


@app.post('/api/jobs/{jid}/retry-file')
def retry_file(jid, data: FailedFileRetry):
    validate_path(data.path)
    with db() as c:
        if not c.execute("SELECT 1 FROM failed_files WHERE job_id=? AND path=?", (jid,data.path)).fetchone():
            raise HTTPException(404, "Failed file not found")
    with GUARD:
        if jid in LOCKS:
            raise HTTPException(409, "This sync job is already running")
    threading.Thread(target=run_job, args=(jid,False,data.path), daemon=True).start()
    return {"status": "started"}


@app.post('/api/jobs/{jid}/run')
def start_job(jid,analyze:bool=False):
    with db() as c:
        if not c.execute("SELECT 1 FROM jobs WHERE id=?", (jid,)).fetchone():
            raise HTTPException(404, "Job not found")
    with GUARD:
        if jid in LOCKS:
            raise HTTPException(409, "This sync job is already running")
    threading.Thread(target=run_job,args=(jid,analyze),daemon=True).start();return {'status':'started'}
@app.post('/api/jobs/{jid}/cancel')
def cancel_job(jid):
    with GUARD:e=LOCKS.get(jid)
    if not e:raise HTTPException(409,'Job is not running')
    e.set()
    with db() as c:
        row=c.execute("SELECT name FROM jobs WHERE id=?", (jid,)).fetchone()
    event('info',f'Stop requested for “{row["name"] if row else "Cink Stor job"}”.')
    return {'status':'cancelling'}
@app.post('/api/jobs/{jid}/duplicate')
def duplicate_job(jid):
    with db() as c:
        j=c.execute('select * from jobs where id=?',(jid,)).fetchone()
        if not j:raise HTTPException(404,'Job not found')
        if not all(resource_access.job_locations(c, MOUNTS, j, job_access.current_user.get())):
            raise HTTPException(403, "Cannot duplicate a job with restricted directories.")
        d=dict(j);d['id']=uuid.uuid4().hex;d['name']+=' (copy)';d['enabled']=0;d['created']=time.time()
        c.execute('insert into jobs(id,name,source_type,source_connection,source_path,dest_mount,dest_path,enabled,interval,cron,include_patterns,exclude_patterns,created,source_mount,delete_extras) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',tuple(d.get(k,'') for k in ['id','name','source_type','source_connection','source_path','dest_mount','dest_path','enabled','interval','cron','include_patterns','exclude_patterns','created','source_mount','delete_extras']))
        c.execute("UPDATE jobs SET source_directory=?,dest_directory=? WHERE id=?",
                  (d["source_directory"], d["dest_directory"], d["id"]))
        c.execute("UPDATE jobs SET schedule_anchor=created WHERE id=?", (d["id"],))
        c.execute("UPDATE jobs SET schedule_ui=? WHERE id=?", (d["schedule_ui"], d["id"]))
        c.execute("UPDATE jobs SET parallel_transfers=? WHERE id=?", (d["parallel_transfers"],d["id"]))
        c.execute("UPDATE jobs SET retry_attempts=?,retry_delay=?,reserve_mib=? WHERE id=?",
                  (d["retry_attempts"],d["retry_delay"],d["reserve_mib"],d["id"]))
        c.execute("UPDATE jobs SET file_rules=? WHERE id=?", (d["file_rules"], d["id"]))
        c.execute("UPDATE jobs SET bandwidth=? WHERE id=?", (d["bandwidth"], d["id"]))
        c.execute("UPDATE jobs SET priority=? WHERE id=?", (d["priority"], d["id"]))
        c.execute("UPDATE jobs SET watch_enabled=?,watch_delay=? WHERE id=?", (d["watch_enabled"], d["watch_delay"], d["id"]))
        c.execute("UPDATE jobs SET trash_retention_days=? WHERE id=?", (d["trash_retention_days"], d["id"]))
        c.execute("UPDATE jobs SET verify_contents=? WHERE id=?", (d["verify_contents"], d["id"]))
        c.execute("UPDATE jobs SET verify_transfers=? WHERE id=?", (d["verify_transfers"], d["id"]))
        c.execute("UPDATE jobs SET dest_connection=? WHERE id=?", (d["dest_connection"], d["id"]))
        c.execute("UPDATE jobs SET sync_mode=? WHERE id=?", (d["sync_mode"], d["id"]))
        c.execute("UPDATE jobs SET conflict_policy=? WHERE id=?", (d["conflict_policy"], d["id"]))
        c.execute("INSERT INTO job_access SELECT ?,roles,users,authority FROM job_access WHERE job_id=?",
                  (d["id"], jid))
    return {'id':d['id']}
@app.delete('/api/jobs/{jid}')
def delete_job(jid):
    with editable_job(jid) as c:
        c.execute("DELETE FROM job_dependencies WHERE job_id=? OR parent_id=?", (jid, jid))
        c.execute("DELETE FROM job_notice_types WHERE job_id=?", (jid,))
        c.execute("DELETE FROM job_revisions WHERE job_id=?", (jid,))
        c.execute('delete from jobs where id=?',(jid,))
        c.execute('delete from state where job_id=?',(jid,))
        c.execute('delete from failed_files where job_id=?',(jid,))
        c.execute('delete from two_way_state where job_id=?',(jid,))
        c.execute('delete from remote_sync_state where job_id=?',(jid,))
        c.execute('delete from preferences where key=?',("remote-history-disabled:" + jid,))
    refresh_schedule();return {'status':'deleted'}
@app.post('/api/jobs/{jid}/reset')
def reset_job(jid):
    with editable_job(jid) as c:
        c.execute('delete from state where job_id=?',(jid,))
        c.execute('delete from two_way_state where job_id=?',(jid,))
        c.execute('delete from remote_sync_state where job_id=?',(jid,))
        c.execute("INSERT OR REPLACE INTO preferences(key,value) VALUES(?,?)",
                  ("remote-history-disabled:" + jid, "true"))
    return {'status':'state reset'}
@app.get('/api/runs')
def runs(job_id:str|None=None):
    with db() as c:
        if job_id:
            job_access.require(c, job_id)
        visibility = {}
        def visible(jid):
            if jid not in visibility:
                visibility[jid] = job_access.visible(c, jid)
            return visibility[jid]
        query, parameters = ('select * from runs where job_id=? order by start desc', (job_id,)) if job_id is not None else (
            'select * from runs order by start desc', ())
        rows = list(islice((r for r in c.execute(query, parameters)
            if visible(r["job_id"])), 100))
    return [public_run(x) for x in rows]


def public_run(row):
    result = dict(row)
    # Decisions have their own paginated endpoint.
    try:
        summary = json.loads(result.get("summary") or "{}")
        if isinstance(summary.get("progress"), dict) and "decisions" in summary["progress"]:
            summary["progress"].pop("decisions")
            result["summary"] = json.dumps(summary)
    except (ValueError, AttributeError, TypeError):
        pass
    return result

@app.get('/api/runs/{rid}')
def run_detail(rid: str):
    with db() as c:
        row = c.execute("SELECT * FROM runs WHERE id=?", (rid,)).fetchone()
    if row is None:
        raise HTTPException(404, "Run not found")
    return public_run(row)


@app.get('/api/status')
def status():
    with db() as c:
        with GUARD:
            visible_active = [jid for jid in LOCKS if job_access.visible(c, jid)]
            with PROGRESS_LOCK:
                visible_progress = {jid:progress_snapshot(data) for jid,data in PROGRESS.items()
                                    if job_access.visible(c, jid)}
    with GUARD:
        active=visible_active
        progress=visible_progress
    now=int(time.time())
    samples=[0]*60
    with TRAFFIC_LOCK:
        for ts,size in PAYLOAD_TRAFFIC:
            age=now-ts
            if 0<=age<60: samples[59-age]+=size
    return {'active':active,'progress':progress,'timezone':app_timezone(),'traffic':samples,'sample_time':now}

@app.get('/api/dashboard')
def dashboard_overview(period: Literal["today", "week"] = "today"):
    with db() as c:
        return dashboard.overview(c, app_timezone(), period, visible=job_access.visible)


@app.get('/api/settings')
def settings(request: Request):
    user = request.state.user
    if user["role"] != "admin":
        return {"timezone": app_timezone(), "clock_hours": preference("clock_hours", "24"),
                "clock_date": preference("clock_date", "short"),
                "profile": preference(f'profile:{user["id"]}', {"display_name": user["username"], "email": ""}),
                "avatar": preference(f'avatar:{user["id"]}', None)}
    notices=notification_config()
    with db() as c:
        idle = auth.idle_minutes(c)
    return {'timezone':app_timezone(),'idle_minutes':idle,'dashboard_show_manual':preference('dashboard_show_manual',False),
            'resource_access_enabled':preference('resource_access_enabled',False),
            'strict_resource_access':preference('strict_resource_access',False),
            'critical_verification':preference('critical_verification',True),
            'clock_hours':preference('clock_hours','24'),'clock_date':preference('clock_date','short'),
            'avatar':preference('avatar' if user["id"] == 1 else f'avatar:{user["id"]}',None),
            'profile':preference('profile' if user["id"] == 1 else f'profile:{user["id"]}',
                                 {'display_name':'Owner' if user["id"] == 1 else user["username"],'email':''}),
            'notification_types':preference('notification_types',DEFAULT_NOTICE_TYPES),
            'notifications':{k:{'enabled':v.get('enabled',False),'configured':bool(v.get('token')),
                'target':v.get('target',''),'url':v.get('url','')} for k,v in notices.items()},
            'version':app.version}


class ChangelogSeen(BaseModel):
    version: str = Field(max_length=40)


@app.get("/api/changelog")
def changelog():
    notes = json.loads(Path(__file__).with_name("release_notes.json").read_text(encoding="utf-8"))
    current = next((entry for entry in notes if entry["version"] == app.version), None)
    return {"version": app.version, "releases": notes,
            "unread": bool(current and preference("changelog_seen", "") != app.version)}


@app.post("/api/changelog/seen")
def acknowledge_changelog(data: ChangelogSeen):
    if data.version != app.version:
        raise HTTPException(400, "The installed version has changed. Refresh the changelog.")
    save_preference("changelog_seen", data.version)
    return {"status": "saved"}


@app.put('/api/settings/general')
def general_settings(data:GeneralSettings):
    try: ZoneInfo(data.timezone)
    except (ZoneInfoNotFoundError,ValueError): raise HTTPException(400,'Unknown time zone')
    save_preference('timezone',data.timezone)
    if data.idle_minutes is not None:
        save_preference('idle_minutes',data.idle_minutes)
    if data.dashboard_show_manual is not None:
        save_preference('dashboard_show_manual',data.dashboard_show_manual)
    if data.clock_hours is not None:
        save_preference('clock_hours',data.clock_hours)
    if data.clock_date is not None:
        save_preference('clock_date',data.clock_date)
    refresh_schedule()
    refresh_backup_schedule()
    event('info','General settings updated')
    return {'status':'saved'}

@app.get('/api/settings/usage')
def sync_usage():
    # Include payload actually written by sync runs, including interrupted transfers.
    with db() as c:
        row=c.execute("""SELECT count(*) AS runs,
            coalesce(sum(CASE WHEN json_valid(summary) THEN
                coalesce(json_extract(summary,'$.progress.bytes_done'),0) ELSE 0 END),0) AS bytes,
            coalesce(sum(CASE WHEN json_valid(summary) THEN
                coalesce(json_extract(summary,'$.downloaded'),0) ELSE 0 END),0) AS files
            FROM runs WHERE status IN ('success','error','cancelled','interrupted')""").fetchone()
    archived = preference("archived_usage", {"runs": 0, "bytes": 0, "files": 0})
    return {k: row[k] + archived.get(k, 0) for k in ("runs", "bytes", "files")}

class AvatarChange(BaseModel):
    action: Literal["generate", "upload", "reset"]
    image: str = Field(default="", max_length=350000)

@app.put("/api/settings/avatar")
def change_avatar(data: AvatarChange, request: Request):
    if data.action == "generate":
        value = {"seed": uuid.uuid4().hex}
    elif data.action == "upload":
        try:
            value = {"png": avatars.normalize(data.image)}
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from None
    else:
        value = None
    uid = request.state.user["id"]
    save_preference("avatar" if uid == 1 else f"avatar:{uid}", value)
    event("info", "Profile image updated")
    return {"avatar": value}

@app.put('/api/settings/profile')
def profile_settings(data:ProfileSettings, request: Request):
    if not data.display_name.strip(): raise HTTPException(400,'Enter a display name')
    uid = request.state.user["id"]
    save_preference('profile' if uid == 1 else f'profile:{uid}',data.model_dump())
    event('info','User profile updated')
    return {'status':'saved'}


class ShortcutPreferences(BaseModel):
    shortcuts: dict[str, str] = Field(max_length=len(shortcuts.DEFAULTS))


@app.get("/api/preferences/shortcuts")
def user_shortcuts(request: Request):
    key = f"shortcuts:{request.state.user['id']}"
    return {"shortcuts": shortcuts.complete_bindings(preference(key, shortcuts.DEFAULTS)),
            "defaults": shortcuts.DEFAULTS, "actions": shortcuts.EXTRA_ACTIONS}


@app.put("/api/preferences/shortcuts")
def save_user_shortcuts(data: ShortcutPreferences, request: Request):
    if any(len(value) > 64 for value in data.shortcuts.values()):
        raise HTTPException(400, "Shortcut bindings must be at most 64 characters.")
    try:
        bindings = shortcuts.validate_bindings(data.shortcuts)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from None
    save_preference(f"shortcuts:{request.state.user['id']}", bindings)
    return {"shortcuts": bindings}


class UserTheme(BaseModel):
    theme: Literal['dark', 'light', 'windows95'] = 'dark'
    dark_palette: Literal['mint','ocean','violet','amber','rose','teal','indigo','lime','custom'] = 'mint'
    light_palette: Literal['mint','ocean','violet','amber','rose','teal','indigo','lime','custom'] = 'mint'
    dark_custom: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    light_custom: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    windows95_unlocked: bool = False


@app.get('/api/settings/theme')
def user_theme(request: Request):
    uid = request.state.user['id']
    return preference(f'theme:{uid}', UserTheme().model_dump())


@app.put('/api/settings/theme')
def save_user_theme(data: UserTheme, request: Request):
    if data.theme == 'windows95' and not data.windows95_unlocked:
        raise HTTPException(400, 'Unlock Windows 95 before selecting it.')
    if (data.dark_palette == 'custom' and not data.dark_custom) or (data.light_palette == 'custom' and not data.light_custom):
        raise HTTPException(400, 'Choose a custom accent color.')
    save_preference(f"theme:{request.state.user['id']}", data.model_dump())
    return {'status':'saved'}

@app.put('/api/settings/notifications/{provider}')
def notice_settings(provider:str,data:NoticeSettings):
    if provider not in ('telegram','gotify'): raise HTTPException(404,'Unknown integration')
    with NOTICE_LOCK:
        configs=notification_config()
        config=data.model_dump()
        if not config['token']: config['token']=configs.get(provider,{}).get('token','')
        if provider == 'gotify' and config['url'] and not valid_service_url(config['url']):
            raise HTTPException(400, 'Enter a server URL without credentials, query or fragment')
        if config['enabled'] and (not config['token'] or (provider=='telegram' and not config['target']) or (provider=='gotify' and not valid_service_url(config['url']))):
            raise HTTPException(400,'Complete the integration details first')
        configs[provider]=config
        save_preference('notifications',CIPHER.encrypt(json.dumps(configs).encode()).decode())
    event('info',provider+' settings updated')
    return {'status':'saved'}

@app.put('/api/settings/notification-types')
def notice_types(data:NoticeTypes):
    save_preference('notification_types',list(dict.fromkeys(data.types)))
    event('info','Notification preferences updated')
    return {'status':'saved'}

@app.post('/api/settings/notifications/{provider}/test')
def test_notice(provider:str):
    if provider not in ('telegram','gotify'): raise HTTPException(404,'Unknown integration')
    config=notification_config().get(provider,{})
    try: send_notice(provider,config,'Cink Stor notification test')
    except Exception: raise HTTPException(400,'Notification delivery failed. Check the saved configuration.')
    event('info',provider+' test notification sent')
    return {'status':'sent'}

@app.get('/api/logs')
def application_logs():
    with db() as c:
        # Legacy application events have no job identifier. Suppress them when
        # any job is hidden to avoid exposing names through free-text messages.
        if any(not job_access.visible(c, r[0]) for r in c.execute(
                "SELECT id FROM jobs UNION SELECT job_id FROM job_access")) or any(
                not job_access.permits(resource_access.policy(c, r["kind"], r["resource_id"]),
                                       job_access.current_user.get())
                for r in c.execute("SELECT kind,resource_id FROM resource_access")):
            return []
        return [dict(r) for r in c.execute('select ts,level,message from app_events order by ts desc limit 2000')]

@app.get('/api/logs/runs')
def application_run_logs():
    with db() as c:
        return [dict(r) for r in c.execute(
            "SELECT id,job_id,start,status FROM runs WHERE status != 'running' ORDER BY start DESC")
            if job_access.visible(c, r["job_id"])][:2000]

@app.get('/api/settings/details')
def application_details():
    usage = shutil.disk_usage(DB.parent)
    with db() as c:
        schema = c.execute("PRAGMA user_version").fetchone()[0]
        counts = {table: c.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                  for table in ("jobs", "runs", "connections", "directories")}
    return {'name':'Cink Stor','version':app.version,'update_check_available':True,
            'update_install_available':False,
            'schema_version':schema,'records':counts,'disk':{'total':usage.total,'used':usage.used,'free':usage.free}}

@app.get('/api/settings/resources')
def resource_usage():
    return metrics.sample()

def verify_recovery_owner(data, request):
    attempt = throttle(db, request, "recovery")
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        state = owner_state(c, request.cookies.get(COOKIE))
        if not state or state[1] != "session" or not auth.verify_password(data.password, state[0]["password_hash"]):
            raise HTTPException(403, "Password or verification code is incorrect.")
        if state[0]["totp_secret"] and not check_code(c, state[0], data.code, CIPHER):
            raise HTTPException(403, "Password or verification code is incorrect.")
    clear_attempts(db, attempt)


class CriticalVerificationChange(Reauthenticate):
    enabled: bool


class ResourceAccessChange(BaseModel):
    enabled: bool
    confirm_wipe: bool = False
    strict: bool | None = None


@app.get("/api/settings/resource-access")
def resource_access_settings():
    with db() as c:
        return {"enabled": access_feature.enabled(c), "strict": access_feature.strict(c), "restricted_count":
                c.execute("SELECT (SELECT count(*) FROM job_access) + "
                          "(SELECT count(*) FROM resource_access)").fetchone()[0]}


@app.put("/api/settings/resource-access")
def set_resource_access_settings(data: ResourceAccessChange):
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        if access_feature.enabled(c) and not data.enabled:
            if not data.confirm_wipe:
                raise HTTPException(409, "Confirm permanent removal of all access controls.")
            c.execute("DELETE FROM job_access")
            c.execute("DELETE FROM resource_access")
        c.execute("INSERT OR REPLACE INTO preferences(key,value) VALUES('resource_access_enabled',?)",
                  ("true" if data.enabled else "false",))
        if not data.enabled or data.strict is not None:
            c.execute("INSERT OR REPLACE INTO preferences(key,value) VALUES('strict_resource_access',?)",
                      ("true" if data.enabled and data.strict else "false",))
    event("info", "Resource access controls " + ("enabled" if data.enabled else "disabled"))
    with db() as c:
        return {"status": "saved", "enabled": data.enabled, "strict": access_feature.strict(c)}


def verify_critical_owner(data, request):
    if preference("critical_verification", True):
        verify_recovery_owner(data, request)


@app.put("/api/settings/critical-verification")
def set_critical_verification(data: CriticalVerificationChange, request: Request):
    # Changing the protection always requires full verification.
    verify_recovery_owner(data, request)
    save_preference("critical_verification", data.enabled)
    event("info", "Critical-action verification " + ("enabled" if data.enabled else "disabled"))
    return {"status": "saved", "enabled": data.enabled}


def backup_settings():
    return backups.BackupSettings.model_validate(preference("backup_settings", backups.DEFAULTS))


def ensure_backup_bundle():
    with db() as c:
        rows = {r["key"]: json.loads(r["value"]) for r in c.execute(
            "SELECT key,value FROM preferences WHERE key IN ('backup_envelope','backup_password_configured')")}
    if not rows.get("backup_password_configured") or not rows.get("backup_envelope"):
        raise HTTPException(409, "Configure a dedicated backup password first.")
    return rows["backup_envelope"]


class BackupPasswordChange(Reauthenticate):
    model_config = {"extra": "forbid"}
    new_password: str = Field(min_length=12, max_length=1024)
    old_password: str = Field(default="", max_length=1024)


@app.put("/api/settings/backup-password")
def set_backup_password(data: BackupPasswordChange, request: Request):
    verified = bool(preference("critical_verification", True))
    if verified:
        verify_recovery_owner(data, request)
    if not BACKUP_LOCK.acquire(blocking=False):
        raise HTTPException(409, "A backup is running. Try again after it finishes.")
    try:
        save_backup_password(data, verified, request.state.user["id"])
    finally:
        BACKUP_LOCK.release()
    refresh_backup_schedule()
    event("info", "Dedicated backup password configured")
    return {"status": "saved"}


def save_backup_password(data, verified, user_id=1):
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        policy = c.execute("SELECT value FROM preferences WHERE key='critical_verification'").fetchone()
        if (not policy or json.loads(policy[0])) and not verified:
            raise HTTPException(403, "Owner verification is required.")
        owner = c.execute("SELECT password_hash FROM owner WHERE id=? AND role='admin' AND enabled=1", (user_id,)).fetchone()
        if not owner or (verified and not auth.verify_password(data.password, owner[0])):
            raise HTTPException(403, "Owner password changed. Sign in again.")
        if auth.verify_password(data.new_password, owner[0]):
            raise HTTPException(400, "Choose a backup password different from the login password.")
        configured = c.execute("SELECT value FROM preferences WHERE key='backup_password_configured'").fetchone()
        existing = c.execute("SELECT value FROM preferences WHERE key='backup_envelope'").fetchone()
        if configured and json.loads(configured[0]):
            if not existing:
                raise HTTPException(409, "Backup encryption configuration is incomplete.")
            try:
                backup_crypto.unwrap(json.loads(existing[0]), data.old_password)
            except Exception:
                raise HTTPException(403, "Current backup password is incorrect.") from None
        bundle = backup_crypto.create_bundle(data.new_password)
        c.execute("INSERT OR REPLACE INTO preferences VALUES('backup_envelope',?)", (json.dumps(bundle),))
        c.execute("INSERT OR REPLACE INTO preferences VALUES('backup_password_configured','true')")


def authorize_backup(data, request):
    """Verify backup actions when enabled and require a dedicated key."""
    ensure_backup_bundle()
    if preference("critical_verification", True):
        verify_recovery_owner(data, request)


def refresh_backup_schedule():
    with SCHEDULE_LOCK:
        config = backup_settings()
        job_id = "automated-recovery-backup"
        if sched.get_job(job_id):
            sched.remove_job(job_id)
        if not config.enabled or not preference("backup_password_configured", False):
            return
        hour, minute = map(int, config.time.split(":"))
        options = {"hour": hour, "minute": minute, "timezone": app_timezone()}
        if config.frequency == "weekly":
            options["day_of_week"] = config.weekday
        elif config.frequency == "monthly":
            options["day"] = config.month_day
        sched.add_job(run_automatic_backup, CronTrigger(**options), id=job_id,
                      max_instances=1, coalesce=True, misfire_grace_time=3600)


def notify_backup(status, trigger, archive=None):
    try:
        if status not in preference("notification_types", DEFAULT_NOTICE_TYPES):
            return
        now = datetime.now(ZoneInfo(app_timezone())).strftime("%d %b %Y, %H:%M:%S %Z")
        lines = ["✅ Backup completed" if status == "backup_success" else "❌ Backup failed",
                 "", f"⚙️ Trigger: {trigger.capitalize()}", f"🕒 Time: {now}"]
        if archive:
            lines.extend([f"📦 Archive: {archive.name}", f"💾 Size: {archive.stat().st_size:,} bytes"])
        else:
            lines.append("🔴 Check backup folder permissions and available space.")
        for provider, config in notification_config().items():
            if provider in ("telegram", "gotify") and config.get("enabled"):
                if not notice_delivery.deliver(provider, config, "\n".join(lines), status, None, send_notice, db):
                    event("error", provider + " backup notification delivery failed")
    except Exception:
        event("error", "Backup notification could not be prepared")


def run_automatic_backup(trigger="scheduled"):
    with GUARD:
        if UPDATING or not BACKUP_LOCK.acquire(blocking=False):
            raise HTTPException(409, "A backup or maintenance operation is already running.")
    try:
        config = backup_settings()
        directory = backups.backup_directory(MOUNTS)
        bundle = ensure_backup_bundle()
        archive = backups.create_archive(DB, CIPHER, credential_key(), directory, config.retention, bundle)
        save_preference("backup_last", {"time": time.time(), "status": "success", "name": archive.name})
        event("info", "Recovery archive created")
        notify_backup("backup_success", trigger, archive)
        return archive.name
    except Exception:
        save_preference("backup_last", {"time": time.time(), "status": "error"})
        event("error", "Recovery backup failed. Check backup folder permissions and available space.")
        notify_backup("backup_error", trigger)
        raise HTTPException(500, "Backup failed. Check the backup folder permissions and available space.") from None
    finally:
        BACKUP_LOCK.release()


@app.get("/api/settings/backups")
def get_backup_settings():
    try:
        directory = backups.backup_directory(MOUNTS)
        files = [{"name": p.name, "size": p.stat().st_size, "time": p.stat().st_mtime}
                 for p in backups.list_archives(directory)]
    except (OSError, ValueError):
        raise HTTPException(400, "The backup directory is unavailable or overlaps a sync mount.") from None
    return {"settings": backup_settings().model_dump(), "directory": str(directory),
            "timezone": app_timezone(), "last": preference("backup_last"), "archives": files,
            "encryption_configured": bool(preference("backup_password_configured", False) and preference("backup_envelope"))}


@app.put("/api/settings/backups")
def update_backup_settings(data: backups.BackupChange, request: Request):
    authorize_backup(data, request)
    try:
        backups.backup_directory(MOUNTS)
    except ValueError:
        raise HTTPException(400, "Configure a separate backup directory first.") from None
    save_preference("backup_settings", data.model_dump(exclude={"password", "code"}))
    refresh_backup_schedule()
    event("info", "Automated backup settings updated")
    return {"status": "saved"}


@app.post("/api/settings/backups/run")
def manual_backup(data: Reauthenticate, request: Request):
    authorize_backup(data, request)
    return {"name": run_automatic_backup("manual")}


@app.post("/api/settings/backups/download")
def download_stored_backup(data: Reauthenticate, request: Request, name: str):
    authorize_backup(data, request)
    if not backups.ARCHIVE.fullmatch(name):
        raise HTTPException(404, "Backup not found.")
    directory = backups.backup_directory(MOUNTS)
    path = directory / name
    if path.is_symlink() or not path.is_file():
        raise HTTPException(404, "Backup not found.")
    if path.suffix == ".zip":
        if path.stat().st_size > 90 * 1024 * 1024:
            raise HTTPException(413, "Legacy backup is too large to encrypt.")
        bundle = ensure_backup_bundle()
        try:
            encrypted = backup_crypto.encrypt(path.read_bytes(), bundle)
        except (OSError, ValueError):
            raise HTTPException(500, "Could not encrypt the legacy backup.") from None
        return Response(encrypted, media_type="application/octet-stream",
                        headers={"Content-Disposition": f'attachment; filename="{path.stem}.cink"'})
    return FileResponse(path, media_type="application/octet-stream", filename=name)


@app.post('/api/settings/backup')
def download_backup(data: Reauthenticate, request: Request):
    raise HTTPException(410, "Plaintext database exports are disabled. Use the encrypted recovery export.")


@app.post("/api/settings/recovery-export")
def export_recovery(data: Reauthenticate, request: Request):
    authorize_backup(data, request)
    bundle = ensure_backup_bundle()
    directory = tempfile.TemporaryDirectory(prefix="cink-recovery-export-")
    try:
        root = Path(directory.name)
        key = credential_key()
        # Ensure the exported key matches the cipher currently in use.
        Fernet(key.encode("ascii")).decrypt(CIPHER.encrypt(b"check"))
        snapshot = root / "cink-backup.sqlite3"
        copy_database(DB, snapshot)
        stamp_backup(snapshot, CIPHER)
        archive = root / "cink-recovery.cink"
        archive.write_bytes(backup_crypto.encrypt(backup_crypto.recovery_zip(snapshot, key), bundle))
        event("info", "Recovery backup and credential key exported")
        return FileResponse(archive, media_type="application/octet-stream", filename=archive.name,
                            background=BackgroundTask(directory.cleanup))
    except Exception:
        directory.cleanup()
        raise HTTPException(500, "Could not export the recovery files.") from None


def install_recovery(source, key):
    global DB, CIPHER, UPDATING
    with GUARD:
        if UPDATING or LOCKS or BACKUP_LOCK.locked() or not FILESYSTEM.acquire(blocking=False):
            raise HTTPException(409, "Finish active operations before restoring.")
        UPDATING = True
    generation = None
    activated = False
    try:
        with db() as c:
            if any(c.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                   for table in ("jobs", "runs", "connections", "directories")):
                raise HTTPException(409, "Restore is available only on a fresh installation without configured jobs, sources or directories.")
        data_dir = Path(os.getenv("APP_DATA_DIR", "/app/data")).resolve()
        generation, cipher = prepare_recovery(source, data_dir, key)
        activate_recovery(data_dir, generation)
        activated = True
        DB, CIPHER = generation / "sync.sqlite3", cipher
        try:
            refresh_schedule()
            refresh_backup_schedule()
            event("info", "Database recovery completed")
        except Exception:
            logging.exception("Recovery activated; scheduling or audit refresh failed")
    finally:
        if generation and not activated:
            shutil.rmtree(generation, ignore_errors=True)
        with GUARD:
            UPDATING = False
            FILESYSTEM.release()


@app.post("/api/settings/restore")
async def restore_backup(request: Request):
    # Bound buffering and decoding before reading a potentially large body.
    if RESTORE_INPUT_LOCK.locked():
        raise HTTPException(409, "A restore is already in progress.")
    async with RESTORE_INPUT_LOCK:
        return await _restore_backup(request)


async def _restore_backup(request: Request):
    global RESTORING
    ensure_backup_bundle()
    limit = 90 * 1024 * 1024
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > limit:
            raise HTTPException(413, "Backup exceeds the 64 MiB limit.")
        body.extend(chunk)
    try:
        payload = json.loads(body)
        credentials = Reauthenticate.model_validate({"password": payload.get("password", ""), "code": payload.get("code", "")})
        raw = base64.b64decode(payload["backup"], validate=True)
        encrypted = raw.startswith(backup_crypto.MAGIC)
        if not encrypted:
            key = payload["key"].strip()
        if len(raw) > 90 * 1024 * 1024:
            raise ValueError()
    except (ValueError, TypeError, KeyError, AttributeError):
        raise HTTPException(400, "Provide a valid Cink SQLite backup and credential key (maximum 64 MiB).") from None
    await asyncio.to_thread(verify_recovery_owner, credentials, request)
    try:
        if encrypted:
            raw, key = await asyncio.to_thread(backup_crypto.unpack, raw, payload.get("archive_password", ""))
        if len(key) != 44 or len(raw) > 64 * 1024 * 1024 or not raw.startswith(b"SQLite format 3\x00"):
            raise ValueError()
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(400, "Incorrect archive password or invalid backup.") from None
    if RESTORING:
        raise HTTPException(409, "A restore is already in progress.")
    RESTORING = True
    try:
        for _ in range(300):
            if API_REQUESTS <= 1:
                break
            await asyncio.sleep(0.1)
        else:
            raise HTTPException(409, "Other requests are still running. Try again later.")
        with tempfile.TemporaryDirectory(prefix="cink-upload-") as directory:
            source = Path(directory) / "backup.sqlite3"
            source.write_bytes(raw)
            task = asyncio.create_task(asyncio.to_thread(install_recovery, source, key))
            try:
                await asyncio.shield(task)
            except asyncio.CancelledError:
                await task
                raise
        return {"status": "restored", "sign_in_required": True}
    except HTTPException:
        raise
    except (ValueError, RuntimeError, OSError, sqlite3.Error):
        raise HTTPException(400, "Backup or key could not be verified. Check that they belong together.") from None
    finally:
        RESTORING = False

@app.post('/api/settings/check-updates')
def check_updates():
    from urllib.error import HTTPError
    url=os.getenv('CINK_RELEASE_URL','')
    if url and not valid_service_url(url, https_only=True):
        raise HTTPException(503,'The configured release feed must use HTTPS.')
    image = None
    try:
        from .releases import public_github_release, PublicReleaseError, version_tuple
        if url:
            with requests.get(url,timeout=10,allow_redirects=False,stream=True) as response:
                if response.status_code != 200:
                    raise ValueError("Unexpected response")
                body = bytearray()
                for block in response.iter_content(4096):
                    body.extend(block)
                    if len(body) > 65536:
                        raise ValueError("Feed too large")
            latest=str(json.loads(body)['version']).removeprefix('v')
        else:
            repository=os.getenv('CINK_GITHUB_REPOSITORY','EGamer047/cink')
            release=public_github_release(repository)
            latest=release['version']
            image=release['image']
        newer=version_tuple(latest)>version_tuple(app.version)
    except PublicReleaseError as exc:
        if exc.status in (401, 403, 404):
            raise HTTPException(502, 'Public GHCR release metadata is unavailable. The Cink Stor package may be private or its signed release metadata has not been published yet.') from None
        raise HTTPException(502, 'The public release channel is unavailable. Check internet access and that the Cink Stor GHCR package and release metadata are public.') from None
    except HTTPError as exc:
        if exc.code in (401, 403, 404):
            raise HTTPException(502, 'GitHub denied access to release metadata. Check repository access, token permissions and API rate limits.') from None
        raise HTTPException(502, 'GitHub release metadata is unavailable. Try again later.') from None
    except Exception:
        raise HTTPException(502, 'Could not check for updates. Check network access and release metadata verification.') from None
    event('info','Update check completed')
    return {'installed':app.version,'latest':latest,'update_available':newer,'install_available':False,'image':image}


@app.get('/api/files')
def list_files(mount:str,path:str=''):
    f=safe_path(mount,path)
    if sys.platform.startswith("linux"):
        with storage.read_directory(MOUNTS.get(mount), path) as opened, db() as c:
            items = []
            for entry in opened.iterdir():
                if entry.name.casefold() in {'.cink-partials','.cink-trash'} or not resource_access.allowed(
                        c, MOUNTS, "local", mount, posixpath.join(path, entry.name)):
                    continue
                try:
                    items.append(storage.listing_entry(entry))
                except FileNotFoundError:
                    continue  # An entry removed during listing is no longer available.
            items.sort(key=lambda item: (not item["is_directory"], item["name"].casefold()))
            return {'mount':mount,'path':path,'items':items}
    if not f.is_dir():raise HTTPException(400,'Not a folder')
    with db() as c:
        return {'mount':mount,'path':path,'items':[{'name':x.name,'is_directory':not linked(x) and x.is_dir(),'is_symlink':linked(x),'size':x.lstat().st_size,'modified':x.lstat().st_mtime} for x in sorted(f.iterdir(),key=lambda x:(linked(x) or not x.is_dir(),x.name.casefold())) if x.name.casefold() not in {'.cink-partials','.cink-trash'} and resource_access.allowed(c, MOUNTS, "local", mount, posixpath.join(path, x.name))]}
@app.get('/api/properties')
def properties(mount:str,path:str):
    p=safe_path(mount,path)
    if sys.platform.startswith("linux"):
        return storage.file_properties(MOUNTS.get(mount), path, p.name or mount)
    s=p.stat();return {'name':p.name or mount,'type':'folder' if p.is_dir() else 'file','size':s.st_size,'modified':s.st_mtime,'readable':os.access(p,os.R_OK),'writable':os.access(p,os.W_OK)}
@app.post('/api/files/{action}')
def file_action(action:Literal['copy','move','rename','delete','mkdir'],b:Action):
    with db() as c:
        if action == "mkdir":
            resource_access.require(c, MOUNTS, "local", b.destination_mount,
                                    fm.child(b.destination_path or "", b.name or ""), True)
        else:
            resource_access.require(c, MOUNTS, "local", b.source_mount, b.source_path, True)
            if action == "rename":
                target = fm.child(posixpath.dirname(b.source_path), b.name or "")
                resource_access.require(c, MOUNTS, "local", b.source_mount, target, True)
            elif action in ("copy", "move") and posixpath.basename(b.source_path):
                target = fm.child(b.destination_path or "", posixpath.basename(b.source_path))
                resource_access.require(c, MOUNTS, "local", b.destination_mount, target, True)
    if not FILESYSTEM.acquire(blocking=False):
        raise HTTPException(409, "Storage is busy. Retry after the current operation finishes.")
    try:
        return storage.perform(MOUNTS, action, b)
    except FileExistsError:
        raise HTTPException(409, "Destination already exists") from None
    except FileNotFoundError:
        raise HTTPException(404, "Item no longer exists") from None
    except PermissionError:
        raise HTTPException(403, "Storage permission denied") from None
    except OSError as exc:
        if exc.errno == 28:
            raise HTTPException(507, "Storage is full") from None
        raise HTTPException(409, "File operation failed. Check both locations.") from None
    finally:
        FILESYSTEM.release()


@contextmanager
def file_store(location):
    path = fm.relative(location.path)
    with db() as c:
        resource_access.require(c, MOUNTS, location.kind, location.id, path)
    if location.kind == "local":
        root = MOUNTS.get(location.id)
        contained(root, path)
        yield fm.Local(root)
    else:
        remote = Remote(connrow(location.id))
        try:
            remote.open()
            store = fm.RemoteFiles(remote)
            # Resolve each component through listings, which reject links and special files.
            parent = ""
            for part in fm.validate_path(path).parts:
                entry = next((item for item in store.list(parent) if item["name"] == part), None)
                if entry is None:
                    raise HTTPException(404, "Remote path not found.")
                if entry.get("unsupported"):
                    raise HTTPException(403, "Unsupported remote item.")
                parent = fm.child(parent, part)
            yield store
        finally:
            remote.close()


@app.get("/api/file-manager/sources")
def file_manager_sources():
    with db() as c:
        remote = [dict(r) for r in c.execute("SELECT id,name,protocol,path FROM connections ORDER BY name")
                  if resource_access.allowed(c, MOUNTS, "remote", r["id"])]
        local = [{"kind": "local", "id": k, "name": k, "protocol": "local", "available": v.is_dir()}
                 for k, v in MOUNTS.items() if resource_access.allowed(c, MOUNTS, "local", k)]
    return (local +
            [dict(r, kind="remote", available=True) for r in remote])


@app.get("/api/file-manager/list")
def file_manager_list(kind: Literal["local", "remote"], id: str, path: str = ""):
    location = fm.FileLocation(kind=kind, id=id, path=path)
    try:
        with file_store(location) as store:
            items = store.list(fm.relative(path))
        with db() as c:
            items = [i for i in items if resource_access.allowed(c, MOUNTS, kind, id, fm.child(path, i["name"]))]
        return {"items": sorted(items, key=lambda i: (not i["is_directory"], i["name"].casefold()))}
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(400, "Could not list this folder. Check the source connection and permissions.") from None


@app.post("/api/file-manager/action")
def file_manager_action(data: fm.FileOperation):
    with db() as c:
        source, destination = data.source, data.destination or data.source
        if data.action == "mkdir":
            resource_access.require(c, MOUNTS, source.kind, source.id, fm.child(source.path, data.name), True)
        else:
            resource_access.require(c, MOUNTS, source.kind, source.id, source.path, True)
            if data.action == "rename":
                target = fm.child(posixpath.dirname(fm.relative(source.path)), data.name)
                resource_access.require(c, MOUNTS, source.kind, source.id, target, True)
            elif data.action in ("copy", "move"):
                target = fm.child(destination.path, posixpath.basename(fm.relative(source.path)))
                resource_access.require(c, MOUNTS, destination.kind, destination.id, target, True)
    if not FILESYSTEM.acquire(blocking=False):
        raise HTTPException(409, "Storage is busy. Try again after the current operation.")
    try:
        with file_store(data.source) as src:
            destination = data.destination or data.source
            same = (data.source.kind, data.source.id) == (destination.kind, destination.id)
            if same:
                return fm.perform(src, data.source.path, src, destination.path, data.action,
                                  data.name, data.confirm, True)
            with file_store(destination) as dst:
                return fm.perform(src, data.source.path, dst, destination.path, data.action,
                                  data.name, data.confirm, False)
    except HTTPException:
        raise
    except FileExistsError:
        raise HTTPException(409, "Destination already exists.") from None
    except PermissionError:
        raise HTTPException(403, "Storage permission denied.") from None
    except Exception:
        raise HTTPException(409, "File operation failed. Check both sources and their permissions.") from None
    finally:
        FILESYSTEM.release()


FILE_TRANSFERS = {}
FILE_TRANSFERS_LOCK = threading.Lock()


def track_transfer(progress, locations):
    user = job_access.current_user.get()
    progress.owner_id = user["id"] if user else None
    progress.locations = locations


def transfer_visible(progress):
    user = job_access.current_user.get()
    if not user or getattr(progress, "owner_id", None) != user["id"]:
        return False
    with db() as c:
        return all(resource_access.allowed(c, MOUNTS, loc.kind, loc.id, loc.path)
                   for loc in getattr(progress, "locations", ()))


@app.post("/api/file-manager/transfers")
def start_file_transfer(data: fm.TransferRequest):
    with db() as c:
        for source in data.sources:
            resource_access.require(c, MOUNTS, source.kind, source.id, source.path, True)
            target = fm.child(data.destination.path, posixpath.basename(fm.relative(source.path)))
            resource_access.require(c, MOUNTS, data.destination.kind, data.destination.id, target, True)
    first = data.sources[0]
    parent = posixpath.dirname(fm.relative(first.path))
    if any((s.kind, s.id, posixpath.dirname(fm.relative(s.path))) != (first.kind, first.id, parent)
           for s in data.sources):
        raise HTTPException(400, "Select items from one source folder.")
    if not FILESYSTEM.acquire(blocking=False):
        raise HTTPException(409, "Storage is busy. Try again after the current operation.")
    transfer_id = uuid.uuid4().hex
    progress = fm.TransferProgress(data.action, data.sources, data.destination)
    track_transfer(progress, [*data.sources, data.destination])
    with FILE_TRANSFERS_LOCK:
        now = time.time()
        for key, value in list(FILE_TRANSFERS.items()):
            finished = value.snapshot()["finished"]
            if finished and now - finished > 3600:
                del FILE_TRANSFERS[key]
        while len(FILE_TRANSFERS) >= 100:
            oldest = next((key for key, value in FILE_TRANSFERS.items() if value.snapshot()["finished"]), None)
            if oldest is None:
                FILESYSTEM.release()
                raise HTTPException(409, "Too many transfers are being tracked.")
            del FILE_TRANSFERS[oldest]
        FILE_TRANSFERS[transfer_id] = progress

    def work():
        try:
            with file_store(first) as src, file_store(data.destination) as dst:
                same = (first.kind, first.id) == (data.destination.kind, data.destination.id)
                for source in data.sources:
                    fm.scan_transfer(src, source.path, fm.item_at(src, source.path), progress)
                for source in data.sources:
                    fm.perform(src, source.path, dst, data.destination.path, data.action,
                               same=same, progress=progress)
                if same and data.action == "move":
                    with progress.lock:
                        progress.data["files_done"] = progress.data["files"]
            progress.finish()
        except HTTPException as exc:
            progress.finish(str(exc.detail))
        except Exception:
            progress.finish("Transfer failed. Check source access and available space.")
        finally:
            FILESYSTEM.release()

    try:
        threading.Thread(target=work, daemon=True, name="cink-file-transfer").start()
    except Exception:
        FILESYSTEM.release()
        with FILE_TRANSFERS_LOCK:
            FILE_TRANSFERS.pop(transfer_id, None)
        raise HTTPException(500, "Could not start transfer.") from None
    return {"id": transfer_id}


@app.post("/api/file-manager/deletions")
def start_file_deletion(data: fm.DeleteRequest):
    if not data.confirm:
        raise HTTPException(400, "Confirmation required.")
    first = data.sources[0]
    parent = posixpath.dirname(fm.relative(first.path))
    paths = [fm.relative(source.path) for source in data.sources]
    if any(not path for path in paths) or len(set(paths)) != len(paths):
        raise HTTPException(400, "Choose distinct files or folders, not storage roots.")
    if any((s.kind, s.id, posixpath.dirname(path)) != (first.kind, first.id, parent)
           for s, path in zip(data.sources, paths)):
        raise HTTPException(400, "Select items from one source folder.")
    with db() as c:
        for source in data.sources:
            resource_access.require(c, MOUNTS, source.kind, source.id, source.path, True)
    if not FILESYSTEM.acquire(blocking=False):
        raise HTTPException(409, "Storage is busy. Try again after the current operation.")
    transfer_id = uuid.uuid4().hex
    progress = fm.TransferProgress("delete", data.sources)
    track_transfer(progress, data.sources)
    with FILE_TRANSFERS_LOCK:
        now = time.time()
        for key, value in list(FILE_TRANSFERS.items()):
            finished = value.snapshot()["finished"]
            if finished and now - finished > 3600:
                del FILE_TRANSFERS[key]
        while len(FILE_TRANSFERS) >= 100:
            oldest = next((key for key, value in FILE_TRANSFERS.items() if value.snapshot()["finished"]), None)
            if oldest is None:
                FILESYSTEM.release()
                raise HTTPException(409, "Too many transfers are being tracked.")
            del FILE_TRANSFERS[oldest]
        FILE_TRANSFERS[transfer_id] = progress

    def work():
        try:
            for _ in data.sources:
                progress.discover(0)
            with file_store(first) as src:
                for source in data.sources:
                    progress.phase("Deleting", source.path)
                    src.delete(source.path)
                    progress.file_done(0)
            progress.finish()
        except HTTPException as exc:
            progress.finish(str(exc.detail))
        except Exception:
            progress.finish("Deletion failed. Some selected items may already have been deleted. Check storage permissions.")
        finally:
            FILESYSTEM.release()

    try:
        threading.Thread(target=work, daemon=True, name="cink-file-deletion").start()
    except Exception:
        FILESYSTEM.release()
        with FILE_TRANSFERS_LOCK:
            FILE_TRANSFERS.pop(transfer_id, None)
        raise HTTPException(500, "Could not start deletion.") from None
    return {"id": transfer_id}


@app.get("/api/file-manager/transfers")
def list_file_transfers():
    with FILE_TRANSFERS_LOCK:
        entries = [(key, value.snapshot()) for key, value in FILE_TRANSFERS.items() if transfer_visible(value)]
    return [dict(snapshot, id=key) for key, snapshot in
            sorted((entry for entry in entries if entry[1]["action"] != "upload"),
                   key=lambda entry: entry[1]["started"], reverse=True)[:20]]


@app.get("/api/file-manager/transfers/{transfer_id}")
def file_transfer_status(transfer_id: str):
    with FILE_TRANSFERS_LOCK:
        progress = FILE_TRANSFERS.get(transfer_id)
    if not progress or not transfer_visible(progress):
        raise HTTPException(404, "Transfer not found.")
    return progress.snapshot()


@app.post("/api/file-manager/transfers/{transfer_id}/cancel")
def cancel_file_upload(transfer_id: str):
    with FILE_TRANSFERS_LOCK:
        progress = FILE_TRANSFERS.get(transfer_id)
    if not progress or not transfer_visible(progress):
        raise HTTPException(404, "Upload not found.")
    if not progress.cancel():
        raise HTTPException(409, "This upload can no longer be cancelled.")
    return {"status": "cancelling"}


@app.get("/api/file-manager/properties")
def file_manager_properties(kind: Literal["local", "remote"], id: str, path: str):
    try:
        with file_store(fm.FileLocation(kind=kind, id=id, path=path)) as store:
            return fm.properties(store, path)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(409, "Could not retrieve properties from this source.") from None


@app.get("/api/file-manager/download")
def file_manager_download(kind: Literal["local", "remote"], id: str, path: str):
    location = fm.FileLocation(kind=kind, id=id, path=path)
    name = component(posixpath.basename(fm.relative(path)))
    directory = tempfile.TemporaryDirectory(prefix="cink-file-download-")
    try:
        target = Path(directory.name) / name
        with file_store(location) as store, target.open("xb") as output:
            if fm.item_at(store, path)["is_directory"]:
                raise HTTPException(400, "Choose a file to download.")
            store.download(path, output)
        return FileResponse(target, media_type="application/octet-stream", filename=name,
                            background=BackgroundTask(directory.cleanup))
    except HTTPException:
        directory.cleanup()
        raise
    except Exception:
        directory.cleanup()
        raise HTTPException(409, "Download failed. Check source access.") from None


PREVIEW_TYPES = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif",
    ".webp": "image/webp", ".avif": "image/avif", ".mp3": "audio/mpeg", ".wav": "audio/wav",
    ".ogg": "audio/ogg", ".mp4": "video/mp4", ".webm": "video/webm", ".pdf": "application/pdf",
}


@app.get("/api/file-manager/preview")
def file_manager_preview(kind: Literal["local", "remote"], id: str, path: str):
    location = fm.FileLocation(kind=kind, id=id, path=path)
    media = PREVIEW_TYPES.get(Path(path).suffix.lower())
    if not media:
        raise HTTPException(415, "Preview is unavailable for this file type.")
    directory = tempfile.TemporaryDirectory(prefix="cink-preview-")
    try:
        target = Path(directory.name) / "preview"
        with file_store(location) as store, target.open("xb") as output:
            item = fm.item_at(store, path)
            if item["is_directory"] or item.get("size") is None or item["size"] > 256 * 1024**2:
                raise HTTPException(413, "Media previews require a known size below 256 MiB.")
            class BoundedWriter:
                def write(self, block):
                    if output.tell() + len(block) > 256 * 1024**2:
                        raise HTTPException(413, "Media preview is too large.")
                    return output.write(block)
            store.download(path, BoundedWriter())
        return FileResponse(target, media_type=media, headers={"Content-Disposition": "inline"},
                            background=BackgroundTask(directory.cleanup))
    except HTTPException:
        directory.cleanup()
        raise
    except Exception:
        directory.cleanup()
        raise HTTPException(409, "Preview failed. Check source access.") from None


@app.get("/api/file-manager/text")
def file_manager_text(kind: Literal["local", "remote"], id: str, path: str):
    try:
        with file_store(fm.FileLocation(kind=kind, id=id, path=path)) as store:
            content, revision = fm.read_text(store, path)
            return {"content": content, "revision": revision}
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(409, "Could not read this file.") from None


@app.put("/api/file-manager/text")
def file_manager_update_text(data: fm.TextUpdate):
    if not FILESYSTEM.acquire(blocking=False):
        raise HTTPException(409, "Storage is busy. Try again later.")
    try:
        with file_store(data.location) as store:
            return fm.update_text(store, fm.relative(data.location.path), data.content, data.revision)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(409, "Could not save this file. Check storage permissions.") from None
    finally:
        FILESYSTEM.release()


@app.post("/api/file-manager/upload")
async def file_manager_upload(request: Request, kind: Literal["local", "remote"], id: str,
                              name: str, path: str = "", upload_id: str | None = None):
    location = fm.FileLocation(kind=kind, id=id, path=path)
    component(name)
    fm.relative(path)
    with db() as c:
        resource_access.require(c, MOUNTS, kind, id, fm.child(path, name), True)
    progress = None
    if upload_id is not None:
        try:
            if uuid.UUID(hex=upload_id).hex != upload_id:
                raise ValueError()
        except ValueError:
            raise HTTPException(400, "Invalid upload identifier.") from None
        progress = fm.TransferProgress("upload")
        track_transfer(progress, [fm.FileLocation(kind=kind, id=id, path=fm.child(path, name))])
        progress.phase("Receiving upload", name)
        with FILE_TRANSFERS_LOCK:
            if upload_id in FILE_TRANSFERS:
                raise HTTPException(409, "Upload identifier already exists.")
            for key, value in list(FILE_TRANSFERS.items()):
                finished = value.snapshot()["finished"]
                if finished and time.time() - finished > 3600:
                    del FILE_TRANSFERS[key]
            if len(FILE_TRANSFERS) >= 100:
                oldest = next((key for key, value in FILE_TRANSFERS.items() if value.snapshot()["finished"]), None)
                if oldest is None:
                    raise HTTPException(409, "Too many transfers being tracked.")
                del FILE_TRANSFERS[oldest]
            FILE_TRANSFERS[upload_id] = progress
    with tempfile.TemporaryFile() as stream:
        size = 0
        try:
            async for block in request.stream():
                if progress and progress.cancelled.is_set():
                    raise HTTPException(409, "Upload cancelled.")
                size += len(block)
                if size > 1024 ** 3:
                    raise HTTPException(413, "Uploads are limited to 1 GiB.")
                stream.write(block)
        except BaseException:
            if progress:
                progress.finish("Upload interrupted.")
            raise
        stream.seek(0)
        if progress:
            progress.discover(size)
        def save():
            if not FILESYSTEM.acquire(blocking=False):
                if progress:
                    progress.finish("Storage is busy.")
                raise HTTPException(409, "Storage is busy. Try again later.")
            try:
                with file_store(location) as store:
                    fm.upload_file(store, path, name, stream, progress)
                if progress:
                    progress.finish()
                return {"status": "uploaded"}
            except HTTPException as exc:
                if progress:
                    progress.finish(str(exc.detail))
                raise
            except Exception:
                if progress:
                    progress.finish("Upload failed.")
                raise HTTPException(409, "Upload failed. Check destination permissions and space.") from None
            finally:
                FILESYSTEM.release()
        task = asyncio.create_task(asyncio.to_thread(save))
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            await task
            raise


app.mount('/static',StaticFiles(directory=Path(__file__).parent/'static'),name='static')
app.mount('/ui-assets', StaticFiles(directory=ui_rollout.BUILD, check_dir=False), name='ui-assets')

@app.get('/ui-config.json', include_in_schema=False)
def ui_config():
    return JSONResponse(ui_rollout.rollout(), headers={"Cache-Control": "no-store"})

@app.get('/ui/{page}', include_in_schema=False)
def react_page(page: str):
    if page not in ui_rollout.PAGES:
        raise HTTPException(404, "Page not found.")
    if not (ui_rollout.BUILD / 'index.html').is_file():
        raise HTTPException(503, "The React workspace build is unavailable. Rebuild the application.")
    return FileResponse(ui_rollout.BUILD / 'index.html', headers={"Cache-Control": "no-store"})
@app.get('/manifest.webmanifest', include_in_schema=False)
def pwa_manifest():
    return FileResponse(Path(__file__).parent/'static'/'manifest.webmanifest', media_type="application/manifest+json")

@app.get('/sw.js', include_in_schema=False)
def pwa_worker():
    return FileResponse(Path(__file__).parent/'static'/'sw.js', media_type="application/javascript",
                        headers={"Cache-Control": "no-cache"})

@app.get('/')
def index(request: Request):
    # Browsers retain the original fragment across this redirect. The React
    # workspace translates old page and settings hashes on arrival.
    return RedirectResponse('/ui/dashboard', status_code=307, headers={"Cache-Control": "no-store"})


# Register operational routes after core services are defined.
from .operations_routes import router as operations_router
app.include_router(operations_router)
from .request_metrics_routes import install as install_request_metrics
install_request_metrics(app, lambda: sched.cink_metrics.snapshot(), lambda: SYNC_QUEUE.snapshot())
