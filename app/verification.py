"""Report checksum reads separately from transfer bytes."""
from contextlib import contextmanager


@contextmanager
def track(progress, path, size, phase, status="Verifying"):
    # Some callers use lightweight progress observers.
    if not hasattr(progress, "verification_started"):
        progress.update(phase=phase)
        yield lambda amount: None
        return
    state = progress.verification_started(path, size, phase, status)
    try:
        yield progress.verification_read
    finally:
        progress.verification_ended(state)


@contextmanager
def transfer_window(progress):
    """Measure payload transfer time independently of staging and verification."""
    if not hasattr(progress, "transfer_started"):
        yield
        return
    progress.transfer_started()
    try:
        yield
    finally:
        progress.transfer_ended()
