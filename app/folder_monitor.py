"""Poll configured local folders and debounce changes before requesting a sync."""
import hashlib
import threading
import time

from .security import contained, linked
from .storage import selected


def fingerprint(root, job):
    digest = hashlib.sha256()

    def visit(relative):
        folder = contained(root, relative)
        for entry in sorted(folder.iterdir(), key=lambda item: item.name):
            rel = "/".join(filter(None, (relative, entry.name)))
            if linked(entry):
                continue
            item = contained(root, rel)
            directory = item.is_dir()
            if not selected(job, rel, directory):
                continue
            info = item.stat()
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
