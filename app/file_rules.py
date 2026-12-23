"""File filters shared by source scanning and mirror previews."""
from pathlib import PurePosixPath


def exclusion_reason(rules, relative, size, mtime, now):
    extensions = {part.strip().lower().lstrip(".") for part in rules.get("extensions", "").split(",") if part.strip()}
    if extensions and PurePosixPath(relative).suffix.lower().lstrip(".") not in extensions:
        return "File extension is not in the allowed list."
    for key, value, minimum in (
        ("min_size_mib", size, True), ("max_size_mib", size, False),
        ("min_age_minutes", None if mtime is None else max(0, now - mtime) / 60, True),
        ("max_age_minutes", None if mtime is None else max(0, now - mtime) / 60, False),
    ):
        limit = rules.get(key)
        if limit is None:
            continue
        if value is None:
            return "File size or age was not provided."
        if key.endswith("_mib"):
            limit *= 1024 * 1024
        if (minimum and value < limit) or (not minimum and value > limit):
            return {"min_size_mib": "File is smaller than the minimum size.",
                    "max_size_mib": "File is larger than the maximum size.",
                    "min_age_minutes": "File is newer than the minimum age.",
                    "max_age_minutes": "File is older than the maximum age."}[key]
    return None


def matches_rules(rules, relative, size, mtime, now):
    return exclusion_reason(rules, relative, size, mtime, now) is None
