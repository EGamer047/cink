"""Estimate destination space before a sync changes the filesystem."""
from pathlib import Path
import shutil


class SpacePlan:
    def __init__(self, reserve):
        self.reserve = reserve
        self.volumes = {}

    def add(self, destination, size):
        parent = Path(destination).parent
        while not parent.exists():
            parent = parent.parent
        device = parent.stat().st_dev
        if device not in self.volumes:
            self.volumes[device] = dict(path=str(parent), available_bytes=shutil.disk_usage(parent).free,
                                        required_bytes=0, reserve_bytes=self.reserve, unknown_files=0)
        volume = self.volumes[device]
        if size is None:
            volume['unknown_files'] += 1
        else:
            volume['required_bytes'] += max(0, size)
        # A replacement may require a preserved copy of the destination.
        if destination.exists():
            volume['required_bytes'] += destination.stat().st_size

    def snapshot(self):
        volumes = []
        for volume in self.volumes.values():
            enough = volume['required_bytes'] + self.reserve <= volume['available_bytes']
            volumes.append(dict(volume, sufficient=False if not enough else None if volume['unknown_files'] else True))
        return dict(volumes=volumes, sufficient=False if any(v['sufficient'] is False for v in volumes)
                    else None if any(v['sufficient'] is None for v in volumes) else True)
