"""Poll configured local folders and debounce changes before requesting a sync."""
import hashlib
import os
import stat
import threading
import time

from .security import component, contained, linked
from .storage import selected
from pathlib import Path

try:
    from watchdog.events import FileSystemEventHandler
    from watchdog.observers import Observer
except ImportError:
    Observer = None
    FileSystemEventHandler = object


class ChangeHandler(FileSystemEventHandler):
    def __init__(self, callback):
        self.callback = callback

    def on_any_event(self, event):
        # Reads performed by sync and reconciliation must not trigger jobs.
        if event.event_type in ('created', 'deleted', 'modified', 'moved', 'closed'):
            if event.is_directory and event.event_type == 'modified':
                return
            self.callback(event)


class EventMonitor:
    """Use filesystem events when available, with periodic full reconciliation.

    Network mounts may not deliver events. Reconciliation detects missed changes;
    if the observer cannot start, each tick falls back to the original polling.
    """
    RECONCILE_SECONDS = 300

    def __init__(self):
        self.lock = threading.Lock()
        self.entries = {}

    def _changed(self, state):
        with self.lock:
            state['generation'] += 1
            state['event_since_scan'] = True

    def _event(self, state, root, job, event):
        for name in (event.src_path, getattr(event, 'dest_path', '')):
            if not name:
                continue
            try:
                relative = Path(name).relative_to(root)
            except ValueError:
                continue
            parts = relative.parts
            if parts and all(selected(job, '/'.join(parts[:i]), i < len(parts) or event.is_directory)
                             for i in range(1, len(parts) + 1)):
                self._changed(state)
                return

    def signature(self, key, root, job, now=None):
        now = time.monotonic() if now is None else now
        state = self.entries.get(key)
        if state is None:
            # Establish a baseline before starting the observer.
            digest = fingerprint(root, job)
            state = dict(digest=digest, generation=0, event_since_scan=False,
                         last_scan=now, observer=None)
            self.entries[key] = state
            if Observer is not None:
                observer = None
                try:
                    observer = Observer()
                    observer.schedule(ChangeHandler(lambda event: self._event(state, root, job, event)), str(root), recursive=True)
                    observer.start()
                    state['observer'] = observer
                except (OSError, RuntimeError):
                    if observer is not None:
                        observer.stop()
            return state['generation']
        observer = state['observer']
        if observer is not None and not observer.is_alive():
            observer.stop()
            state['observer'] = observer = None
        if observer is None or now - state['last_scan'] >= self.RECONCILE_SECONDS:
            # Lock only around state changes, never filesystem traversal.
            with self.lock:
                generation = state['generation']
            digest = fingerprint(root, job)
            with self.lock:
                if digest != state['digest'] and generation == state['generation']:
                    state['generation'] += 1
                state['digest'] = digest
                state['last_scan'] = now
                state['event_since_scan'] = generation != state['generation']
        with self.lock:
            return state['generation']

    def retain(self, keys):
        for key in list(self.entries):
            if key not in keys:
                observer = self.entries.pop(key)['observer']
                if observer is not None:
                    observer.stop()
                    observer.join(timeout=5)

    def checkpoint(self, key, root, job):
        """Refresh the reconciliation baseline after a debounced change."""
        state = self.entries[key]
        with self.lock:
            generation = state['generation']
        digest = fingerprint(root, job)
        with self.lock:
            if state['generation'] == generation:
                state['digest'] = digest
                state['event_since_scan'] = False


def fingerprint(root, job):
    digest = hashlib.sha256()

    def visit(relative):
        folder = contained(root, relative)
        # DirEntry reuses metadata returned by the filesystem. Revalidate
        # directories on descent and skip links and special files.
        with os.scandir(folder) as entries:
            for entry in sorted(entries, key=lambda item: item.name):
                component(entry.name)
                rel = "/".join(filter(None, (relative, entry.name)))
                if linked(folder / entry.name):
                    continue
                info = entry.stat(follow_symlinks=False)
                directory = stat.S_ISDIR(info.st_mode)
                if not directory and not stat.S_ISREG(info.st_mode):
                    continue
                if not selected(job, rel, directory):
                    continue
                digest.update(repr((rel, directory, 0 if directory else info.st_size,
                                    0 if directory else info.st_mtime_ns)).encode("utf8"))
                if directory:
                    visit(rel)

    visit("")
    return digest.digest()


class Debouncer:
    def __init__(self):
        self.states = {}

    def observe(self, key, signature, delay, now=None):
        now = time.monotonic() if now is None else now
        previous = self.states.get(key)
        if previous is None:
            self.states[key] = [signature, None]
            return False
        if previous[0] != signature:
            self.states[key] = [signature, now]
            return False
        if previous[1] is not None and now - previous[1] >= delay:
            return True
        return False

    def acknowledge(self, key):
        if key in self.states:
            self.states[key][1] = None

    def retain(self, keys):
        for key in list(self.states):
            if key not in keys:
                del self.states[key]
