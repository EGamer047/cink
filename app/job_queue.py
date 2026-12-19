"""Priority ordering for syncs waiting for exclusive filesystem access."""
import threading


class JobQueue:
    def __init__(self, filesystem):
        self.filesystem = filesystem
        self.condition = threading.Condition()
        self.waiting = []
        self.sequence = 0

    def acquire(self, job_id, priority, cancel, report):
        with self.condition:
            self.sequence += 1
            entry = (-priority, self.sequence, job_id)
            self.waiting.append(entry)
            try:
                while not cancel.is_set():
                    self.waiting.sort()
                    position = self.waiting.index(entry) + 1
                    report(position)
                    if position == 1 and self.filesystem.acquire(blocking=False):
                        return True
                    self.condition.wait(0.1)
                return False
            finally:
                self.waiting.remove(entry)
                self.condition.notify_all()

    def release(self):
        with self.condition:
            self.filesystem.release()
            self.condition.notify_all()
