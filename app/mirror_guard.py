"""Conservative limits on automatic Mirror removals."""
import os


def limit():
    count = int(os.getenv("CINK_MIRROR_MAX_REMOVALS", "100"))
    if count < 1:
        raise ValueError("Invalid Mirror safety limits.")
    return count


def blocked(removals):
    return removals > limit()


def empty_source_blocked(source_files, removals):
    return (source_files == 0 and removals > 0 and
            os.getenv("CINK_MIRROR_ALLOW_EMPTY_SOURCE", "").lower() not in ("1", "true"))
