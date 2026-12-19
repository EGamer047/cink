"""Shared per-job transfer rate limiting."""
import threading
import time
from datetime import datetime
from zoneinfo import ZoneInfo


class BandwidthLimiter:
    def __init__(self, rate_kib=0, scheduled_kib=None, start=None, end=None, zone="UTC"):
        self.rate = rate_kib
        self.scheduled = scheduled_kib
        self.start = start
        self.end = end
        self.zone = ZoneInfo(zone)
        self.lock = threading.Lock()
        self.next_slot = 0

    def current_rate(self):
        if self.scheduled is None or not self.start or not self.end:
            return self.rate
        now = datetime.now(self.zone).strftime("%H:%M")
        active = self.start <= now < self.end if self.start < self.end else now >= self.start or now < self.end
        return self.scheduled if active else self.rate

    def wait(self, size, cancel):
        rate = self.current_rate()
        if not rate:
            return
        with self.lock:
            now = time.monotonic()
            self.next_slot = max(now, self.next_slot) + size / (rate * 1024)
            delay = self.next_slot - now
        if cancel:
            if cancel.wait(delay):
                raise InterruptedError("Transfer cancelled")
        else:
            time.sleep(delay)
