"""Read-only runtime metrics for the container or application process."""
import os
import platform
import threading
import time
from pathlib import Path
import psutil

START = time.monotonic()
LOCK = threading.Lock()
PREVIOUS = None


def number(path):
    try:
        value = Path(path).read_text().strip()
        return int(value) if value != "max" else None
    except (OSError, ValueError):
        return None


def container_memory():
    """Report the cgroup working set separately from reclaimable filesystem cache."""
    current = number("/sys/fs/cgroup/memory.current")
    try:
        stats = dict(line.split() for line in Path("/sys/fs/cgroup/memory.stat").read_text().splitlines())
        inactive = int(stats.get("inactive_file", 0))
        file_cache = int(stats.get("file", 0))
    except (OSError, ValueError):
        inactive = file_cache = None
    working = max(0, current - inactive) if current is not None and inactive is not None else current
    return working, current, file_cache


def windows_memory():
    import ctypes
    from ctypes import wintypes
    class Counters(ctypes.Structure):
        _fields_ = [("cb", wintypes.DWORD), ("faults", wintypes.DWORD)] + [
            (name, ctypes.c_size_t) for name in
            ("peak_work", "work", "peak_paged", "paged", "peak_nonpaged", "nonpaged",
             "pagefile", "peak_pagefile")]
    counters = Counters()
    counters.cb = ctypes.sizeof(counters)
    kernel = ctypes.windll.kernel32
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    get_memory = ctypes.windll.psapi.GetProcessMemoryInfo
    get_memory.argtypes = [wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD]
    get_memory.restype = wintypes.BOOL
    if get_memory(kernel.GetCurrentProcess(), ctypes.byref(counters), counters.cb):
        return counters.work
    return None


def sample():
    global PREVIOUS
    now = time.monotonic()
    cpu, memory, limit, cores, scope = None, None, None, os.cpu_count() or 1, "process"
    raw_memory = file_cache = None
    try:
        process_memory = psutil.Process().memory_info().rss
    except psutil.Error:
        process_memory = None
    try:
        stats = dict(line.split() for line in Path("/sys/fs/cgroup/cpu.stat").read_text().splitlines())
        cpu = int(stats["usage_usec"]) / 1_000_000
        memory, raw_memory, file_cache = container_memory()
        limit = number("/sys/fs/cgroup/memory.max")
        quota, period = Path("/sys/fs/cgroup/cpu.max").read_text().split()
        if quota != "max":
            cores = min(cores, int(quota) / int(period))
        scope = "container"
    except (OSError, ValueError, KeyError, ZeroDivisionError):
        cpu = time.process_time()
        try:
            lines = Path("/proc/self/status").read_text().splitlines()
            memory = next(int(x.split()[1]) * 1024 for x in lines if x.startswith("VmRSS:"))
        except (OSError, ValueError, StopIteration):
            pass
        if os.name == "nt":
            try:
                memory = windows_memory()
            except (OSError, AttributeError):
                pass
    rx = tx = None
    network_scope = "container" if os.path.exists("/.dockerenv") else "host"
    try:
        counters = psutil.net_io_counters(pernic=True, nowrap=True)
        stats = psutil.net_if_stats()
        interfaces = [v for name, v in counters.items()
                      if name.lower() not in ("lo", "lo0") and "loopback" not in name.lower()
                      and (name not in stats or "loopback" not in (stats[name].flags or ""))]
        if interfaces:
            rx = sum(v.bytes_recv for v in interfaces)
            tx = sum(v.bytes_sent for v in interfaces)
    except (OSError, ValueError, AttributeError, psutil.Error):
        rx = tx = None
    with LOCK:
        previous = PREVIOUS
        PREVIOUS = (now, cpu, rx, tx, scope)
    cpu_pct = receive = transmit = None
    if previous and now > previous[0] and previous[4] == scope:
        elapsed = now - previous[0]
        cpu_pct = max(0, (cpu - previous[1]) / elapsed * 100 / max(cores, .01))
        if rx is not None and previous[2] is not None:
            receive = max(0, (rx - previous[2]) / elapsed)
            transmit = max(0, (tx - previous[3]) / elapsed)
    return {"scope": scope, "cpu_percent": cpu_pct, "cpu_cores": cores, "memory_bytes": memory,
            "memory_limit": limit, "memory_raw_bytes": raw_memory,
            "memory_file_cache_bytes": file_cache, "process_memory_bytes": process_memory,
            "network_received_per_second": receive,
            "network_sent_per_second": transmit, "network_scope": network_scope, "uptime_seconds": now - START,
            "platform": platform.system(), "architecture": platform.machine(),
            "python": platform.python_version()}
