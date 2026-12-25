"""Conservative two-way synchronization with persistent content baselines."""
import hashlib
import io
import json
import os
import posixpath
import shutil
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from urllib.parse import unquote, urlsplit

from . import file_rules, remote_sync, remote_write, storage
from .verification import track, transfer_window
from .security import component, contained


@dataclass(frozen=True)
class Entry:
    directory: bool
    size: int | None
    mtime: float | None
    token: tuple


class Endpoint:
    def __init__(self, api, mount, connection, path):
        self.remote = self.writer = self.root = None
        self.prefix = path.strip("/")
        if connection:
            self.remote = api.Remote(api.connrow(connection))
            try:
                self.remote.open()
                self.writer = remote_write.RemoteWriter(self.remote)
            except Exception:
                self.remote.close()
                raise
        else:
            self.root = api.safe_path(mount, path)

    def close(self):
        if self.remote:
            self.remote.close()

    def path(self, rel):
        return posixpath.join(self.prefix, rel).strip("/")

    def entries(self, rel):
        result = {}
        if self.remote:
            for name, directory, size, mtime in self.remote.list(self.path(rel)):
                component(name, allow_colon=self.remote.c["protocol"] == "webdav")
                if name in result:
                    raise remote_write.RemoteSyncError("Duplicate remote entry.")
                result[name] = Entry(directory, size, mtime, (size, mtime))
        else:
            for item in contained(self.root, rel).iterdir():
                p = posixpath.join(rel, item.name)
                item = contained(self.root, p)
                s = item.stat()
                result[item.name] = Entry(item.is_dir(), s.st_size, s.st_mtime,
                                         (s.st_size, s.st_mtime_ns, s.st_ctime_ns))
        return result

    def info(self, rel):
        if self.remote and self.remote.c["protocol"] == "webdav":
            return self.webdav_info(rel)
        parent, name = posixpath.split(rel)
        return self.entries(parent).get(name)

    def webdav_info(self, rel):
        """Read the resource directly when a collection listing may be stale."""
        url = self.writer.url(self.path(rel))
        with self.remote.session.request("PROPFIND", url, headers={"Depth": "0",
                "Content-Type": "application/xml"},
                data='<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/>'
                     '<d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>',
                timeout=45, allow_redirects=False) as response:
            if response.status_code == 404:
                return None
            if response.status_code != 207:
                raise remote_write.RemoteSyncError(f"WebDAV file check failed (HTTP {response.status_code}).")
            root = ET.fromstring(response.content)
        expected = urlsplit(url)
        for node in root.findall("{DAV:}response"):
            href = urlsplit(node.findtext("{DAV:}href") or "")
            if ((href.scheme or href.netloc) and
                    (href.scheme != "https" or href.hostname != expected.hostname or
                     (href.port or 443) != (expected.port or 443) or href.username is not None)):
                continue
            if href.query or href.fragment or unquote(href.path).rstrip("/") != unquote(expected.path).rstrip("/"):
                continue
            # Use the same property and timestamp parsing as directory listings.
            from .main import webdav_properties, timestamp_value
            prop = webdav_properties(node)
            if prop.find("{DAV:}resourcetype") is None:
                raise remote_write.RemoteSyncError("WebDAV returned incomplete file metadata.")
            directory = prop.find("{DAV:}resourcetype/{DAV:}collection") is not None
            size = prop.findtext("{DAV:}getcontentlength")
            size = int(size) if size and size.isdigit() else None
            mtime = timestamp_value(prop.findtext("{DAV:}getlastmodified"))
            return Entry(directory, size, mtime, (size, mtime))
        raise remote_write.RemoteSyncError("WebDAV returned metadata for a different resource.")

    def read(self, rel, sink):
        if self.remote:
            self.remote.download_from(self.path(rel), sink)
        else:
            with contained(self.root, rel).open("rb") as stream:
                shutil.copyfileobj(stream, sink, 1024 * 1024)

    def mkdir(self, rel):
        if self.remote:
            self.writer.mkdir(self.path(rel))
        else:
            contained(self.root, rel, False).mkdir()

    def move(self, src, dst):
        if self.remote:
            self.writer.move_new(self.path(src), self.path(dst))
        else:
            storage.publish(contained(self.root, src), contained(self.root, dst, False))

    def remove(self, rel):
        if self.remote:
            self.writer.remove_stage(self.path(rel))
        else:
            contained(self.root, rel).unlink()

    def upload(self, rel, stream, size):
        if self.remote:
            self.writer.upload(self.path(rel), stream, size)
        else:
            with contained(self.root, rel, False).open("xb") as output:
                shutil.copyfileobj(stream, output, 1024 * 1024)
                output.flush()
                os.fsync(output.fileno())

    def check_name(self, name):
        component(name, allow_colon=bool(self.remote and self.remote.c["protocol"] == "webdav"))


def digest(endpoint, path, entry, cancel, output=None, on_bytes=None):
    if endpoint.info(path) != entry:
        raise remote_write.RemoteSyncError("File changed during verification.")
    sink = remote_sync.DigestSink(cancel, output, on_bytes)
    endpoint.read(path, sink)
    if (entry.size is not None and sink.size != entry.size) or endpoint.info(path) != entry:
        raise remote_write.RemoteSyncError("File changed during verification.")
    return sink.digest.hexdigest(), sink.size


def sync(api, job, analyze, retry_path, cancel, progress, counts, logs):
    endpoints = []
    try:
        a = Endpoint(api, job["source_mount"], job["source_connection"] if job["source_type"] == "connection" else None, job["source_path"])
        endpoints.append(a)
        b = Endpoint(api, job["dest_mount"], job["dest_connection"], job["dest_path"])
        endpoints.append(b)
        limiter = api.bandwidth.BandwidthLimiter(**job["bandwidth"], zone=api.app_timezone())
        trees = [{}, {}]
        def scan(endpoint, tree, parent=""):
            if cancel.is_set():
                raise InterruptedError()
            for name, entry in endpoint.entries(parent).items():
                path = posixpath.join(parent, name)
                if retry_path and path != retry_path and not retry_path.startswith(path + "/"):
                    continue
                if not storage.selected(job, path, entry.directory):
                    continue
                tree[path] = entry
                if entry.directory:
                    scan(endpoint, tree, path)
        progress.update(phase="Scanning both folders")
        scan(a, trees[0])
        scan(b, trees[1])
        with api.db() as c:
            baselines = {r["path"]: dict(r) for r in c.execute("SELECT * FROM two_way_state WHERE job_id=?", (job["id"],))}
        paths = set(trees[0]) | set(trees[1])
        # A previously synchronized file can be absent from both the local tree
        # and a stale WebDAV listing. Check its direct URL before forgetting it.
        candidates = {p for p in baselines if storage.selected(job, p, False)
                      and (not retry_path or p == retry_path)}
        for path in candidates - paths:
            for side, endpoint in enumerate(endpoints):
                if endpoint.remote and endpoint.remote.c["protocol"] == "webdav":
                    entry = endpoint.info(path)
                    if entry:
                        trees[side][path] = entry
                        paths.add(path)
                        parent = posixpath.dirname(path)
                        while parent and parent not in trees[side]:
                            directory = endpoint.info(parent)
                            if not directory or not directory.directory:
                                raise remote_write.RemoteSyncError("WebDAV returned inconsistent folder metadata.")
                            trees[side][parent] = directory
                            paths.add(parent)
                            parent = posixpath.dirname(parent)
        # Some servers omit recently written files from Depth: 1 listings.
        # Check known counterparts directly before planning a no-overwrite move.
        for path in paths:
            for side, endpoint in enumerate(endpoints):
                if (path not in trees[side] and endpoint.remote and
                        endpoint.remote.c["protocol"] == "webdav"):
                    entry = endpoint.info(path)
                    if entry:
                        trees[side][path] = entry
        folded = {}
        for path in paths:
            for name in path.split("/"):
                a.check_name(name)
                b.check_name(name)
            # Reject names that collide on case-insensitive endpoints.
            insensitive = any((e.root and os.name == "nt") or
                              (e.remote and e.remote.c["protocol"] == "smb") for e in endpoints)
            key = path.casefold() if insensitive else path
            if key in folded and folded[key] != path:
                raise remote_write.RemoteSyncError("Folder names collide on a case-insensitive endpoint.")
            folded[key] = path
        def save(path, value):
            if analyze:
                return
            with api.db() as c:
                if value:
                    c.execute("INSERT OR REPLACE INTO two_way_state VALUES(?,?,?,?,?)",
                              (job["id"], path, value[0], json.dumps(value[1].token), json.dumps(value[2].token)))
                else:
                    c.execute("DELETE FROM two_way_state WHERE job_id=? AND path=?", (job["id"], path))
                c.execute("DELETE FROM failed_files WHERE job_id=? AND path=?", (job["id"], path))
        folders, actions, equal = [], [], []
        now = time.time()
        progress.update(phase="Verifying both folders")
        for path in sorted(paths, key=lambda p: (p.count("/"), p)):
            if cancel.is_set():
                raise InterruptedError()
            ea, eb = (t.get(path) for t in trees)
            if ea and eb and ea.directory != eb.directory:
                raise remote_write.RemoteSyncError("File and folder names conflict: " + path)
            entry = ea or eb
            if entry.directory:
                if not ea or not eb:
                    if hasattr(progress, "decision"):
                        progress.decision(path, "folder", "Folder is missing on one side.")
                    folders.append((path, 0 if not ea else 1))
                    counts["planned_folders"] += 1
                continue
            if not any(file_rules.matches_rules(job["file_rules"], path, e.size, e.mtime, now)
                       for e in (ea, eb) if e):
                if hasattr(progress, "decision"):
                    reasons = dict.fromkeys(file_rules.exclusion_reason(job["file_rules"], path, e.size, e.mtime, now)
                                            for e in (ea, eb) if e)
                    progress.decision(path, "skip", " ".join(reason for reason in reasons if reason) or "Excluded by file rules.")
                counts["skipped"] += 1
                continue
            progress.discover(path, False, entry.size)
            hashes = []
            for index, (endpoint, e) in enumerate(zip(endpoints, (ea, eb))):
                # Timestamps can be coarse or preserved by external tools.
                if e:
                    with track(progress, path, e.size, "Comparing file contents") as report:
                        hashes.append(digest(endpoint, path, e, cancel, on_bytes=report)[0])
                else:
                    hashes.append(None)
            ha, hb = hashes
            if ha == hb:
                if hasattr(progress, "decision"):
                    progress.decision(path, "skip", "Both versions match.")
                equal.append((path, (ha, ea, eb)))
                counts["skipped"] += 1
                progress.finish_file(path, "Skipped")
                continue
            base = baselines.get(path, {}).get("digest")
            conflict = bool(ha and hb and (not base or (ha != base and hb != base)))
            direction = 0 if not hb or conflict or (ha and ha != base) else 1
            if ha and hb and base and ha == base:
                direction = 1
            if conflict:
                policy = job.get("conflict_policy", "location_a")
                if policy == "location_b":
                    direction = 1
                elif (policy == "newest" and ea.mtime is not None and eb.mtime is not None
                      and eb.mtime > ea.mtime):
                    direction = 1
                # Equal or unavailable timestamps deterministically favor A.
            if conflict:
                counts["conflicts"] += 1
            if hasattr(progress, "decision"):
                progress.decision(path, "conflict" if conflict else "copy",
                                  ("Both sides changed. Location A wins; the previous Location B version is preserved."
                                   if direction == 0 else
                                   "Both sides changed. Location B wins; the previous Location A version is preserved.") if conflict else
                                  "Copy source to destination." if direction == 0 else "Copy destination to source.")
            actions.append((path, direction, (ea, eb), hashes, conflict))
            progress.plan_file((ea, eb)[direction].size or 0)
        if retry_path and not any(p == retry_path for p, *_ in actions + equal):
            raise remote_write.RemoteSyncError("Selected file is missing or excluded.")
        if analyze:
            for path, side in folders:
                logs.append(f"Create folder: {path}")
            for path, direction, _, _, conflict in actions:
                logs.append(f"{'Conflict · ' if conflict else ''}{path}: {'source → destination' if direction == 0 else 'destination → source'}")
                counts["downloaded"] += 1
                progress.finish_file(path, "Planned")
            return
        # Listing a WebDAV folder does not establish that it accepts uploads.
        # Check each existing target parent before creating folders or changing files.
        checked = set()
        targets = [(path, side) for path, side in folders]
        targets += [(path, 1-direction) for path, direction, *_ in actions]
        for path, side in targets:
            endpoint = endpoints[side]
            if not endpoint.remote or endpoint.remote.c["protocol"] != "webdav":
                continue
            parent = posixpath.dirname(path)
            while parent and parent not in trees[side]:
                parent = posixpath.dirname(parent)
            if (side, parent) in checked:
                continue
            if cancel.is_set():
                raise InterruptedError()
            probe = posixpath.join(parent, ".cink-upload-check-" + uuid.uuid4().hex)
            progress.update(phase="Checking WebDAV write access")
            try:
                endpoint.upload(probe, io.BytesIO(b"C"), 1)
            except remote_write.RemoteSyncError:
                raise
            except Exception:
                logs.append(f"Check for an incomplete staging file: {probe}")
                raise
            try:
                endpoint.remove(probe)
            except Exception:
                logs.append(f"Remove the temporary write probe manually: {probe}")
                raise remote_write.RemoteSyncError("WebDAV could not remove its temporary write probe. Sync stopped.")
            checked.add((side, parent))
        for path, side in folders:
            endpoints[side].mkdir(path)
            counts["created_folders"] += 1
        for path, value in equal:
            save(path, value)
        for path, direction, entries, hashes, conflict in actions:
            if cancel.is_set():
                raise InterruptedError()
            src, dst = endpoints[direction], endpoints[1-direction]
            se, de = entries[direction], entries[1-direction]
            parent = posixpath.dirname(path)
            stage = posixpath.join(parent, ".cink-upload-" + uuid.uuid4().hex)
            backup = None
            owned = False
            try:
                progress.update(phase="Transferring")
                progress.item(path, "Transferring", se.size)
                with tempfile.TemporaryFile() as temp:
                    reserve = job["reserve_mib"] * 1024 * 1024
                    if se.size is not None and shutil.disk_usage(tempfile.gettempdir()).free < se.size + reserve:
                        raise remote_write.RemoteSyncError("Insufficient temporary storage space.")
                    with track(progress, path, se.size, "Preparing source", "Preparing") as report:
                        h, size = digest(src, path, se, cancel, temp, on_bytes=report)
                    if h != hashes[direction]:
                        raise remote_write.RemoteSyncError("Source changed after planning.")
                    if dst.root and shutil.disk_usage(dst.root).free < size + reserve:
                        raise remote_write.RemoteSyncError("Insufficient destination storage space.")
                    temp.seek(0)
                    stream = remote_sync.UploadStream(temp, size, cancel, progress, limiter)
                    try:
                        with transfer_window(progress):
                            dst.upload(stage, stream, size)
                        owned = True
                    except Exception:
                        logs.append(f"Check for an incomplete staging file: {stage}")
                        raise
                staged = dst.info(stage)
                if not staged or (staged.size is not None and staged.size != size):
                    raise remote_write.RemoteSyncError("Staged file size check failed.")
                if job.get("verify_transfers", True):
                    with track(progress, path, size, "Verifying staged file") as report:
                        if digest(dst, stage, staged, cancel, on_bytes=report)[0] != h:
                            raise remote_write.RemoteSyncError("Staged file verification failed.")
                if src.info(path) != se or dst.info(path) != de:
                    raise remote_write.RemoteSyncError("A file changed during transfer.")
                if de:
                    with track(progress, path, de.size, "Checking target before replacement") as report:
                        if digest(dst, path, de, cancel, on_bytes=report)[0] != hashes[1-direction]:
                            raise remote_write.RemoteSyncError("Target changed during transfer.")
                    backup = posixpath.join(parent, ".cink-" + ("conflict-" if conflict else "version-") + uuid.uuid4().hex)
                    dst.move(path, backup)
                try:
                    if backup:
                        saved = dst.info(backup)
                        if not saved:
                            raise remote_write.RemoteSyncError("Target changed before publication.")
                        with track(progress, path, saved.size, "Checking preserved version") as report:
                            if digest(dst, backup, saved, cancel, on_bytes=report)[0] != hashes[1-direction]:
                                raise remote_write.RemoteSyncError("Target changed before publication.")
                    if cancel.is_set():
                        raise InterruptedError()
                    dst.move(stage, path)
                    owned = False
                except Exception:
                    if backup:
                        dst.move(backup, path)
                    raise
                if backup:
                    label = ("Preserved conflict at location A" if conflict and direction == 1
                             else "Preserved conflict" if conflict else "Preserved previous version")
                    logs.append(f"{label}: {path} → {backup}")
                final = dst.info(path)
                if not final:
                    raise remote_write.RemoteSyncError("Published file is missing.")
                if job.get("verify_transfers", True):
                    with track(progress, path, size, "Verifying published file") as report:
                        if digest(dst, path, final, cancel, on_bytes=report)[0] != h:
                            raise remote_write.RemoteSyncError("Published file verification failed.")
                current = (se, final) if direction == 0 else (final, se)
                save(path, (h, *current))
                counts["downloaded"] += 1
                progress.finish_file(path, "Transferred")
            except InterruptedError:
                raise
            except Exception as exc:
                counts["errors"] += 1
                reason = api.transfer_failure_reason(exc)
                logs.append(f"Transfer failed: {path} ({reason})")
                progress.finish_file(path, "Failed")
                with api.db() as c:
                    c.execute("INSERT OR REPLACE INTO failed_files VALUES(?,?,?)", (job["id"], path, reason))
            finally:
                if owned:
                    try:
                        dst.remove(stage)
                    except Exception:
                        logs.append(f"Staging cleanup may be needed: {stage}")
        if not retry_path:
            for path in baselines.keys() - paths:
                save(path, None)
    finally:
        for endpoint in reversed(endpoints):
            endpoint.close()
