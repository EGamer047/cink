"""Bound application history while preserving lifetime usage counters."""
import json
import time

RETENTION_DAYS = 30
MAX_EVENTS = 2000
MAX_RUNS = 2000


def prune(connection, now=None):
    cutoff = (time.time() if now is None else now) - RETENTION_DAYS * 86400
    connection.execute("DELETE FROM app_events WHERE ts < ? OR id NOT IN "
                       "(SELECT id FROM app_events ORDER BY id DESC LIMIT ?)", (cutoff, MAX_EVENTS))
    rows = connection.execute("""SELECT id,summary,status FROM runs
        WHERE status != 'running' AND (start < ? OR id NOT IN
        (SELECT id FROM runs WHERE status != 'running' ORDER BY start DESC LIMIT ?))""",
        (cutoff, MAX_RUNS)).fetchall()
    if not rows:
        return
    saved = connection.execute("SELECT value FROM preferences WHERE key='archived_usage'").fetchone()
    totals = json.loads(saved[0]) if saved else {"runs": 0, "bytes": 0, "files": 0}
    for row in rows:
        if row["status"] not in ("success", "error", "cancelled", "interrupted"):
            continue
        try:
            summary = json.loads(row["summary"] or "{}")
        except (ValueError, TypeError):
            summary = {}
        totals["runs"] += 1
        if isinstance(summary, dict):
            totals["files"] += int(summary.get("downloaded") or 0)
            totals["bytes"] += int((summary.get("progress") or {}).get("bytes_done") or 0)
    connection.execute("INSERT OR REPLACE INTO preferences(key,value) VALUES('archived_usage',?)",
                       (json.dumps(totals),))
    connection.executemany("DELETE FROM runs WHERE id=?", ((row["id"],) for row in rows))
