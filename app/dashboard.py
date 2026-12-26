"""Dashboard aggregates over the complete selected calendar period."""
import json
from datetime import datetime, time, timedelta
from itertools import islice
from zoneinfo import ZoneInfo

STATUSES = ("success", "error", "analyzed", "cancelled", "interrupted")


def empty_counts():
    return dict.fromkeys(STATUSES, 0)


def overview(connection, zone_name, period, now=None, visible=None):
    zone = ZoneInfo(zone_name)
    now = now or datetime.now(zone)
    today = now.astimezone(zone).date()
    first = today - timedelta(days=6 if period == "week" else 0)
    start = datetime.combine(first, time.min, zone).timestamp()
    end = datetime.combine(today + timedelta(days=1), time.min, zone).timestamp()
    buckets = [
        {"label": (first + timedelta(days=i)).strftime("%a") if period == "week"
         else f"{i * 3:02}:00", **empty_counts()}
        for i in range(7 if period == "week" else 8)
    ]
    totals = empty_counts()
    files = skipped = 0
    visibility = {}

    def can_view(job_id):
        if not visible:
            return True
        if job_id not in visibility:
            visibility[job_id] = visible(connection, job_id)
        return visibility[job_id]

    rows = connection.execute(
        "SELECT job_id,start,status,summary FROM runs WHERE start>=? AND start<?",
        (start, end))
    for row in rows:
        if not can_view(row["job_id"]):
            continue
        status = row["status"]
        if status not in totals:
            continue
        local = datetime.fromtimestamp(row["start"], zone)
        index = (local.date() - first).days if period == "week" else local.hour // 3
        buckets[index][status] += 1
        totals[status] += 1
        try:
            summary = json.loads(row["summary"] or "{}")
            if not isinstance(summary, dict):
                continue
            # Analyses report planned files in downloaded. Exclude those from transfer totals.
            progress = summary.get("progress") or {}
            analysis = status == "analyzed" or isinstance(progress, dict) and progress.get("mode") == "analysis"
            if not analysis:
                files += max(0, int(summary.get("downloaded") or 0))
                skipped += max(0, int(summary.get("skipped") or 0))
        except (ValueError, TypeError, OverflowError):
            continue
    recent = list(islice((r for r in connection.execute(
        "SELECT id,job_id,start,end,status FROM runs ORDER BY start DESC")
        if can_view(r["job_id"])), 5))
    return {"buckets": buckets, "totals": totals, "files": files, "skipped": skipped,
            "recent": [dict(row) for row in recent], "timezone": zone_name}
