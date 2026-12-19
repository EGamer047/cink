"""Generate Cink PNG icons using only the Python standard library."""
import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "app" / "static"


def png(path, size, pixels):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    raw = b"".join(b"\0" + pixels[y * size * 4:(y + 1) * size * 4] for y in range(size))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
                     + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def arc(radius, start, stop):
    return [(21 + radius * math.cos(a), 25 + radius * math.sin(a))
            for a in (start + (stop - start) * i / 24 for i in range(25))]


def render(size, maskable=False):
    scale = 2
    n = size * scale
    pixels = bytearray(n * n * 4)
    for y in range(n):
        for x in range(n):
            px, py = (x + .5) * 48 / n, (y + .5) * 48 / n
            dx, dy = max(14 - px, 0, px - 34), max(14 - py, 0, py - 34)
            alpha = 255 if maskable or dx * dx + dy * dy <= 196 else 0
            i = (y * n + x) * 4
            pixels[i:i + 4] = bytes((24, 37, 63, alpha))
    # The C mark follows the paths in cink.svg.
    mark = [(35, 13)] + arc(12, -math.pi / 2, -3 * math.pi / 2) + [(31, 37), (36, 31)]
    mark += arc(6, math.pi / 2, 3 * math.pi / 2) + [(30, 19)]
    arrow = [(29, 20), (37, 15), (37, 23), (29, 28)]
    def fill(points, arrow=False):
        # Keep the mark inside the adaptive icon's central safe area.
        factor = .78 if maskable else 1
        points = [((24 + (x - 24) * factor) * n / 48, (24 + (y - 24) * factor) * n / 48) for x, y in points]
        for y in range(n):
            scan = y + .5
            hits = []
            for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1]):
                if min(y1, y2) <= scan < max(y1, y2):
                    hits.append(x1 + (scan - y1) * (x2 - x1) / (y2 - y1))
            hits.sort()
            for left, right in zip(hits[::2], hits[1::2]):
                for x in range(max(0, math.ceil(left - .5)), min(n, math.ceil(right - .5))):
                    t = min(1, (x + y) / (2 * n))
                    color = (121, 237, 206) if arrow else tuple(round(a + (b - a) * t)
                            for a, b in zip((94, 232, 203), (98, 121, 255)))
                    i = (y * n + x) * 4
                    pixels[i:i + 4] = bytes((*color, 255))
    fill(mark)
    fill(arrow, True)
    result = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            for c in range(4):
                result[(y * size + x) * 4 + c] = sum(pixels[((y * scale + dy) * n + x * scale + dx) * 4 + c]
                                                    for dy in range(scale) for dx in range(scale)) // 4
    return result


if __name__ == "__main__":
    for size, masked, filename in [(192, False, "cink-192.png"), (512, False, "cink-512.png"),
                                   (512, True, "cink-maskable-512.png"), (180, True, "cink-apple-180.png")]:
        png(OUT / filename, size, render(size, masked))
