"""Bounded, process-local API latency samples. Never retain request data."""
from collections import deque
from math import ceil
from threading import Lock
from time import monotonic


class RequestMetrics:
    def __init__(self, capacity=4096, window_seconds=900, clock=monotonic):
        if capacity < 1 or window_seconds <= 0:
            raise ValueError("Invalid metrics bounds")
        self.capacity = capacity
        self.window_seconds = window_seconds
        self.clock = clock
        self.samples = deque(maxlen=capacity)
        self.lock = Lock()

    def _expire(self, now):
        cutoff = now - self.window_seconds
        while self.samples and self.samples[0][0] <= cutoff:
            self.samples.popleft()

    def record(self, route, method, status, duration_ms):
        # Callers must supply a registered route template or the fixed unmatched label.
        with self.lock:
            now = self.clock()
            self._expire(now)
            self.samples.append((now, route, method, int(status), max(0, duration_ms)))

    def snapshot(self):
        with self.lock:
            self._expire(self.clock())
            samples = list(self.samples)
        groups = {}
        for _, route, method, status, duration in samples:
            values, errors = groups.setdefault((route, method), ([], [0]))
            values.append(duration)
            if status >= 500:
                errors[0] += 1
        rows = []
        for (route, method), (values, errors) in sorted(groups.items()):
            values.sort()
            rows.append({"route": route, "method": method, "count": len(values),
                         "errors": errors[0], "p50_ms": round(values[ceil(len(values) * .5) - 1], 2),
                         "p95_ms": round(values[ceil(len(values) * .95) - 1], 2),
                         "max_ms": round(values[-1], 2)})
        return {"window_seconds": self.window_seconds, "capacity": self.capacity,
                "sample_count": len(samples), "routes": rows}
