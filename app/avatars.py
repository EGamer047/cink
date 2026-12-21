"""Normalize uploaded profile pictures to a small, metadata-free PNG."""
import base64
import binascii
import struct
import zlib

SIGNATURE = b"\x89PNG\r\n\x1a\n"


def normalize(data):
    if not isinstance(data, str) or len(data) > 350000:
        raise ValueError("Image is too large.")
    try:
        raw = base64.b64decode(data, validate=True)
    except (ValueError, binascii.Error):
        raise ValueError("Invalid image encoding.") from None
    if not raw.startswith(SIGNATURE):
        raise ValueError("Upload a PNG image.")
    pos, header, compressed, ended = 8, None, bytearray(), False
    while pos + 12 <= len(raw):
        size = struct.unpack_from(">I", raw, pos)[0]
        kind = raw[pos+4:pos+8]
        end = pos + 12 + size
        if end > len(raw):
            raise ValueError("Invalid PNG.")
        block = raw[pos+8:pos+8+size]
        crc = struct.unpack_from(">I", raw, pos+8+size)[0]
        if zlib.crc32(kind + block) & 0xffffffff != crc:
            raise ValueError("Invalid PNG checksum.")
        if kind == b"IHDR":
            if header or size != 13:
                raise ValueError("Invalid PNG header.")
            header = block
        elif kind == b"IDAT":
            compressed.extend(block)
        elif kind == b"IEND":
            ended = True
            break
        pos = end
    if not header or not ended or not compressed:
        raise ValueError("Incomplete PNG.")
    width, height, depth, color, comp, filt, interlace = struct.unpack(">IIBBBBB", header)
    if not (1 <= width <= 256 and 1 <= height <= 256 and depth == 8 and color in (2, 6)
            and comp == filt == interlace == 0):
        raise ValueError("Use a non-interlaced RGB or RGBA PNG up to 256 pixels.")
    expected = height * (1 + width * (3 if color == 2 else 4))
    decoder = zlib.decompressobj()
    try:
        pixels = decoder.decompress(bytes(compressed), expected + 1)
    except zlib.error:
        raise ValueError("Invalid PNG data.") from None
    stride = 1 + width * (3 if color == 2 else 4)
    if len(pixels) != expected or not decoder.eof or decoder.unused_data or any(pixels[i] > 4 for i in range(0, expected, stride)):
        raise ValueError("Invalid PNG pixels.")
    def chunk(kind, value):
        return struct.pack(">I", len(value)) + kind + value + struct.pack(">I", zlib.crc32(kind + value) & 0xffffffff)
    clean = SIGNATURE + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b"")
    return base64.b64encode(clean).decode("ascii")
