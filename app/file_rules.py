"""File filters shared by source scanning and mirror previews."""
from pathlib import PurePosixPath


def matches_rules(rules, relative, size, mtime, now):
    extensions = {part.strip().lower().lstrip(".") for part in rules.get("extensions", "").split(",") if part.strip()}
    if extensions and PurePosixPath(relative).suffix.lower().lstrip(".") not in extensions:
        return False
    for key, value, minimum in (
        ("min_size_mib", size, True), ("max_size_mib", size, False),
        ("min_age_minutes", None if mtime is None else max(0, now - mtime) / 60, True),
        ("max_age_minutes", None if mtime is None else max(0, now - mtime) / 60, False),
    ):
        limit = rules.get(key)
        if limit is None:
            continue
        if value is None:
            return False
        if key.endswith("_mib"):
            limit *= 1024 * 1024
        if (minimum and value < limit) or (not minimum and value > limit):
            return False
    return True
