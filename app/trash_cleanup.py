"""Remove expired mirror recovery folders belonging to recorded Cink runs."""
import re
import shutil

from .security import contained, validate_tree
from .storage import directory


def remove_run(root, run_id):
    if not re.fullmatch(r"[0-9a-f]{32}", run_id):
        return False
    trash = contained(root, ".cink-trash", must=False)
    if not trash.is_dir():
        return False
    run = contained(root, ".cink-trash/" + run_id, must=False, allow_colon=True)
    if not run.is_dir():
        return False
    validate_tree(run, allow_colon=True)
    with directory(root, ".cink-trash") as parent:
        shutil.rmtree(parent / run_id)
    return True
