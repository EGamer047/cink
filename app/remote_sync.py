"""One-way sync to SFTP, SMB and WebDAV destinations."""
import hashlib
import json
import os
import posixpath
import shutil
import tempfile
import time
import uuid

from . import file_rules, remote_write, storage
from .verification import track, transfer_window
from .security import component, contained


class DigestSink:
    def __init__(self, cancel, output=None, on_bytes=None):
        self.cancel, self.output = cancel, output
        self.on_bytes = on_bytes
        self.digest = hashlib.sha256()
        self.size = 0

    def write(self, block):
        if self.cancel.is_set():
            raise InterruptedError("Transfer cancelled")
        if self.output:
            self.output.write(block)
        self.digest.update(block)
        self.size += len(block)
        if self.on_bytes:
            self.on_bytes(len(block))
        return len(block)


class UploadStream:
    def __init__(self, stream, size, cancel, progress, limiter):
        self.stream, self.size, self.cancel = stream, size, cancel
        self.progress, self.limiter = progress, limiter

    def __len__(self):
        return self.size

    def read(self, size=-1):
        if self.cancel.is_set():
            raise InterruptedError("Transfer cancelled")
        size = min(size if size >= 0 else 1024 * 1024, 16384 if self.limiter.current_rate() else 1024 * 1024)
        block = self.stream.read(size)
        if block:
            self.limiter.wait(len(block), self.cancel)
            self.progress.transferred(len(block))
        return block


def listing(remote, path):
    entries = remote.list(path)
    result = {}
    for name, directory, size, mtime in entries:
        component(name, allow_colon=remote.c["protocol"] == "webdav")
        if name in result:
            raise remote_write.RemoteSyncError("Duplicate remote entry.")
        result[name] = (directory, size, mtime)
    return result


def unchanged(size, mtime, remote, state=None, history=None):
    """Use recorded metadata to avoid staging files already published by this job."""
    if not remote or remote[0] or size is None or mtime is None or remote[1] != size or remote[2] is None:
        return False
    if state:
        return (state["source_size"] == size and state["source_mtime"] == mtime
                and state["dest_size"] == remote[1] and state["dest_mtime"] == remote[2])
    if history:
        start, end, old_size = history
        return old_size == size and mtime <= start and start - 5 <= remote[2] <= end + 5
    # Files created outside Cink can still match the usual size/time rule.
    return abs(remote[2] - mtime) <= 2


def previous_transfers(api, jid):
    """Recover completed entries from older runs that predate remote metadata tracking."""
    result = {}
    if api.preference("remote-history-disabled:" + jid, False):
        return result
    with api.db() as db:
        rows = db.execute("""SELECT start,end,summary FROM runs WHERE job_id=? AND end IS NOT NULL
            AND status IN ('success','cancelled','error') ORDER BY start DESC LIMIT 100""", (jid,)).fetchall()
    for row in rows:
        try:
            items = (json.loads(row["summary"] or "{}").get("progress") or {}).get("items", [])
            for item in items:
                if item.get("status") == "Transferred" and not item.get("directory"):
                    result.setdefault(item["path"], (row["start"], row["end"], item.get("size")))
        except (ValueError, TypeError, KeyError):
            continue
    return result


def remember(api, jid, path, size, mtime, remote):
    if not remote or remote[0] or remote[1] is None or remote[2] is None or mtime is None:
        return
    with api.db() as db:
        db.execute("""INSERT OR REPLACE INTO remote_sync_state
            (job_id,path,source_size,source_mtime,dest_size,dest_mtime) VALUES(?,?,?,?,?,?)""",
            (jid, path, size, mtime, remote[1], remote[2]))


def publish(writer, destination, stage, dstpath, parent, current, counts, logs):
    if listing(destination, parent).get(posixpath.basename(dstpath)) != current:
        raise remote_write.RemoteSyncError("Destination changed during transfer.")
    backup = None
    if current:
        if current[1] is None and current[2] is None:
            raise remote_write.RemoteSyncError("Destination metadata is unavailable.")
        backup = posixpath.join(parent, ".cink-conflict-" + uuid.uuid4().hex)
        writer.move_new(dstpath, backup)
    try:
        writer.move_new(stage, dstpath)
    except Exception:
        if backup:
            writer.move_new(backup, dstpath)
        raise
    if backup:
        counts["conflicts"] += 1
        logs.append(f"Preserved remote destination edit: {dstpath} → {backup}")


def server_copy(api, writer, source, destination, srcpath, dstpath, size, cancel, progress, counts, logs):
    """Return the outcome, or False when the server explicitly declines COPY."""
    parent, name = posixpath.split(dstpath)
    current = listing(destination, parent).get(name)
    if current and current[0]:
        raise remote_write.RemoteSyncError("Destination is a folder.")
    identity = api.remote_identity(source, srcpath)
    if not identity:
        raise remote_write.RemoteSyncError("Source metadata is insufficient for safe transfer.")
    stage = posixpath.join(parent, ".cink-upload-" + uuid.uuid4().hex)
    if posixpath.basename(stage) in listing(destination, parent):
        raise remote_write.RemoteSyncError("Remote staging name already exists.")
    owned = False
    try:
        progress.update(phase="Copying on WebDAV server")
        if cancel.is_set():
            raise InterruptedError()
        try:
            with transfer_window(progress):
                owned = writer.copy_from(source, srcpath, stage)
        except Exception:
            logs.append(f"Remote staging cleanup may be needed: {stage}")
            raise
        if not owned:
            if posixpath.basename(stage) in listing(destination, parent):
                logs.append(f"Remote staging cleanup may be needed: {stage}")
                raise remote_write.RemoteSyncError("WebDAV COPY left an unexpected staging file.")
            logs.append("WebDAV server declined COPY. Using the normal transfer path.")
            return False
        progress.update(phase="Verifying server copy")
        with track(progress, srcpath, None if size is None else size * 2, "Verifying server copy") as report:
            original, copied = DigestSink(cancel, on_bytes=report), DigestSink(cancel, on_bytes=report)
            source.download_from(srcpath, original)
            destination.download_from(stage, copied)
        if (original.size != copied.size or (size is not None and original.size != size)
                or original.digest.digest() != copied.digest.digest()
                or api.remote_identity(source, srcpath) != identity):
            raise remote_write.RemoteSyncError("Server copy verification failed or source changed.")
        if current and current[1] == original.size:
            with track(progress, srcpath, current[1], "Comparing existing file") as report:
                existing = DigestSink(cancel, on_bytes=report)
                destination.download_from(dstpath, existing)
            if existing.digest.digest() == original.digest.digest():
                counts["skipped"] += 1
                return "Skipped"
        if cancel.is_set():
            raise InterruptedError()
        publish(writer, destination, stage, dstpath, parent, current, counts, logs)
        owned = False
        progress.complete_server_copy(original.size)
        counts["downloaded"] += 1
        return "Transferred"
    finally:
        if owned:
            try:
                writer.remove_stage(stage)
            except Exception:
                logs.append(f"Remote staging cleanup may be needed: {stage}")
        progress.update(phase="Transferring", verification_bytes=0, verification_total=None)


def sync(api, job, analyze, retry_path, cancel, progress, counts, logs):
    destination = api.Remote(api.connrow(job["dest_connection"]))
    source = None
    try:
        destination.open()
        writer = remote_write.RemoteWriter(destination)
        if job["source_type"] == "connection":
            source = api.Remote(api.connrow(job["source_connection"]))
            source.open()
            local = None
        else:
            local = api.safe_path(job["source_mount"], job["source_path"])
        rules = job["file_rules"]
        now = time.time()
        limiter = api.bandwidth.BandwidthLimiter(**job["bandwidth"], zone=api.app_timezone())
        root = job["dest_path"].strip("/")
        found = False
        with api.db() as db:
            states = {r["path"]: dict(r) for r in db.execute(
                "SELECT * FROM remote_sync_state WHERE job_id=?", (job["id"],))}
        history = previous_transfers(api, job["id"])
        with tempfile.TemporaryFile(mode="w+t", encoding="utf8") as plan:
            def scan(relative="", exists=True):
                nonlocal found
                if cancel.is_set():
                    raise InterruptedError()
                srcpath = posixpath.join(job["source_path"], relative).strip("/")
                dstpath = posixpath.join(root, relative).strip("/")
                dest_entries = listing(destination, dstpath) if exists else {}
                if source:
                    entries = source.list(srcpath)
                else:
                    entries = []
                    for item in contained(local, relative).iterdir():
                        item = contained(local, posixpath.join(relative, item.name))
                        info = item.stat()
                        entries.append((item.name, item.is_dir(), info.st_size, info.st_mtime))
                for name, directory, size, mtime in entries:
                    if cancel.is_set():
                        raise InterruptedError()
                    component(name, allow_colon=destination.c["protocol"] == "webdav")
                    rel = posixpath.join(relative, name)
                    if retry_path and rel != retry_path and not retry_path.startswith(rel + "/"):
                        continue
                    if not storage.selected(job, rel, directory):
                        if not directory and hasattr(progress, "decision"):
                            progress.decision(rel, "skip", "Excluded by path patterns or hidden-file rules.")
                        continue
                    existing = dest_entries.get(name)
                    if existing and existing[0] != directory:
                        raise remote_write.RemoteSyncError("File and folder collision.")
                    if directory:
                        if not existing:
                            if hasattr(progress, "decision"):
                                progress.decision(rel, "folder", "Destination folder is missing.")
                            plan.write(json.dumps([rel, True, size, mtime]) + "\n")
                            counts["planned_folders"] += 1
                        scan(rel, bool(existing))
                    elif file_rules.matches_rules(rules, rel, size, mtime, now):
                        if retry_path == rel:
                            found = True
                        progress.discover(rel, False, size)
                        if unchanged(size, mtime, existing, states.get(rel), history.get(rel)):
                            if hasattr(progress, "decision"):
                                progress.decision(rel, "skip", "Destination already matches.")
                            counts["skipped"] += 1
                            progress.finish_file(rel, "Skipped")
                            if not analyze:
                                remember(api, job["id"], rel, size, mtime, existing)
                            continue
                        progress.plan_file(size)
                        if hasattr(progress, "decision"):
                            progress.decision(rel, "update" if existing else "create", "Destination differs." if existing else "Destination file is missing.")
                        plan.write(json.dumps([rel, False, size, mtime]) + "\n")
                    elif hasattr(progress, "decision"):
                        progress.decision(rel, "skip", file_rules.exclusion_reason(rules, rel, size, mtime, now) or "Excluded by file rules.")
            scan()
            if retry_path and not found:
                raise remote_write.RemoteSyncError("The selected source file was not found.")
            plan.seek(0)
            progress.update(phase="Analyzing" if analyze else "Transferring")
            for line in plan:
                if cancel.is_set():
                    raise InterruptedError()
                rel, directory, size, mtime = json.loads(line)
                dstpath = posixpath.join(root, rel).strip("/")
                if directory:
                    if analyze:
                        logs.append(f"Create remote folder: {rel}")
                    else:
                        writer.mkdir(dstpath)
                        counts["created_folders"] += 1
                    continue
                if analyze:
                    logs.append(f"Verify or copy to remote: {rel}")
                    counts["downloaded"] += 1
                    progress.finish_file(rel, "Planned")
                    continue
                stage = backup = None
                parent, name = posixpath.split(dstpath)
                try:
                    progress.item(rel, "Transferring", size)
                    srcpath = posixpath.join(job["source_path"], rel).strip("/")
                    if (source and job.get("verify_transfers", True) and not limiter.rate and limiter.scheduled is None
                            and writer.can_copy_from(source)):
                        outcome = server_copy(api, writer, source, destination, srcpath, dstpath, size,
                                              cancel, progress, counts, logs)
                        if outcome:
                            try:
                                remember(api, job["id"], rel, size, mtime,
                                         listing(destination, parent).get(name))
                            except Exception:
                                logs.append(f"Could not record destination metadata: {rel}")
                            progress.finish_file(rel, outcome, planned=outcome == "Skipped")
                            with api.db() as db:
                                db.execute("DELETE FROM failed_files WHERE job_id=? AND path=?", (job["id"], rel))
                            continue
                    with tempfile.TemporaryFile() as temp:
                        with track(progress, rel, size, "Preparing source", "Preparing") as report:
                            if size is not None and shutil.disk_usage(tempfile.gettempdir()).free < size + job["reserve_mib"] * 1048576:
                                raise remote_write.RemoteSyncError("Insufficient local staging space.")
                            sink = DigestSink(cancel, temp, on_bytes=report)
                            if source:
                                identity = api.remote_identity(source, srcpath)
                                if not identity:
                                    raise remote_write.RemoteSyncError("Source metadata is insufficient for safe transfer.")
                                source.download_from(srcpath, sink)
                                if api.remote_identity(source, srcpath) != identity:
                                    raise remote_write.RemoteSyncError("Source changed during staging.")
                            else:
                                path = contained(local, rel)
                                before = storage.signature(path)
                                with path.open("rb") as stream:
                                    while block := stream.read(1048576):
                                        sink.write(block)
                                if storage.signature(path) != before:
                                    raise remote_write.RemoteSyncError("Source changed during staging.")
                        if size is not None and sink.size != size:
                            raise remote_write.RemoteSyncError("Source length changed.")
                        digest = sink.digest.digest()
                        current = listing(destination, parent).get(name)
                        if current:
                            if current[0]:
                                raise remote_write.RemoteSyncError("Destination is a folder.")
                            if current[1] == sink.size and job.get("verify_transfers", True):
                                with track(progress, rel, current[1], "Comparing existing file") as report:
                                    check = DigestSink(cancel, on_bytes=report)
                                    destination.download_from(dstpath, check)
                                if check.digest.digest() == digest:
                                    remember(api, job["id"], rel, size, mtime, current)
                                    counts["skipped"] += 1
                                    progress.finish_file(rel, "Skipped", planned=True)
                                    with api.db() as db:
                                        db.execute("DELETE FROM failed_files WHERE job_id=? AND path=?", (job["id"], rel))
                                    continue
                        candidate = posixpath.join(parent, ".cink-upload-" + uuid.uuid4().hex)
                        if posixpath.basename(candidate) in listing(destination, parent):
                            raise remote_write.RemoteSyncError("Remote staging name already exists.")
                        temp.seek(0)
                        try:
                            progress.update(phase="Uploading to remote")
                            with transfer_window(progress):
                                writer.upload(candidate, UploadStream(temp, sink.size, cancel, progress, limiter), sink.size)
                        except Exception:
                            logs.append(f"Remote staging cleanup may be needed: {candidate}")
                            raise
                        stage = candidate
                        if job.get("verify_transfers", True):
                            with track(progress, rel, sink.size, "Verifying remote upload") as report:
                                check = DigestSink(cancel, on_bytes=report)
                                destination.download_from(stage, check)
                            if check.size != sink.size or check.digest.digest() != digest:
                                raise remote_write.RemoteSyncError("Remote staging checksum mismatch.")
                        publish(writer, destination, stage, dstpath, parent, current, counts, logs)
                        stage = None
                        # Publishing succeeded. Metadata refresh is best effort.
                        try:
                            remember(api, job["id"], rel, size, mtime, listing(destination, parent).get(name))
                        except Exception:
                            logs.append(f"Could not record destination metadata: {rel}")
                        counts["downloaded"] += 1
                        progress.finish_file(rel, "Transferred")
                        with api.db() as db:
                            db.execute("DELETE FROM failed_files WHERE job_id=? AND path=?", (job["id"], rel))
                except InterruptedError:
                    raise
                except Exception as exc:
                    counts["errors"] += 1
                    progress.finish_file(rel, "Failed")
                    reason = api.transfer_failure_reason(exc)
                    with api.db() as db:
                        db.execute("INSERT OR REPLACE INTO failed_files VALUES(?,?,?)", (job["id"], rel, reason))
                    logs.append(f"Transfer failed: {rel} ({reason})")
                finally:
                    if stage:
                        try:
                            writer.remove_stage(stage)
                        except Exception:
                            logs.append(f"Remote staging cleanup may be needed: {stage}")
    finally:
        if source:
            source.close()
        destination.close()
