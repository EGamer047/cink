"""Shared input checks for API requests and untrusted directory listings."""
import os
import re
import stat
from pathlib import PurePosixPath, PureWindowsPath

from fastapi import HTTPException


def component(name, allow_colon=False):
    if (not name or name in (".", "..") or any(c in name for c in ("/\\" if allow_colon else "/\\:"))
            or any(ord(c) < 32 or ord(c) == 127 for c in name)
            or (os.name == "nt" and not allow_colon and (name.endswith((" ", ".")) or getattr(os.path, "isreserved", lambda n: PureWindowsPath(n).is_reserved())(name)))):
        raise HTTPException(400, "Invalid file name")
    return name


def validate_path(value, remote=False, allow_colon=False):
    path = PurePosixPath(value or ".")
    if path.is_absolute() and not remote:
        raise HTTPException(400, "Use a relative path")
    for part in path.parts:
        if part != path.anchor:
            component(part, allow_colon=allow_colon and (remote or os.name != "nt"))
    return path


def linked(path):
    return path.is_symlink() or path.is_junction()


def contained(root, relative="", must=True, allow_colon=False):
    if root is None:
        raise HTTPException(404, "Mount not found")
    if linked(root) or not root.is_dir() or root.resolve() != root:
        raise HTTPException(409, "Mount unavailable")
    target = root
    for name in validate_path(relative, allow_colon=allow_colon).parts:
        target /= name
        if linked(target):
            raise HTTPException(403, "Links are disabled")
        if target.exists():
            mode = target.lstat().st_mode
            if not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                raise HTTPException(403, "Unsupported file type")
    if not target.resolve().is_relative_to(root):
        raise HTTPException(403, "Outside mount")
    if must and not target.exists():
        raise HTTPException(404, "Path not found")
    return target


def validate_tree(root, allow_colon=False):
    if root.is_dir():
        for child in root.iterdir():
            validate_tree(contained(root, child.name, allow_colon=allow_colon), allow_colon=allow_colon)


def check_provider(c):
    if not re.fullmatch(r"[a-zA-Z0-9._-]+", c["host"]):
        raise HTTPException(400, "Enter a hostname or IPv4 address without a URL or port")
    validate_path(c["path"], remote=True, allow_colon=c["protocol"] == "webdav")
    if c["protocol"] == "smb" and not any(p != "/" for p in validate_path(c["path"], remote=True).parts):
        raise HTTPException(400, "Enter the SMB share name as the first folder path component")
    if c["protocol"] in ("webdav", "ftps") and not c["verify_tls"]:
        raise HTTPException(400, "TLS verification is required")
    if c["protocol"] in ("ftp", "ftps") and any(
        char in (c[field] or "") for field in ("username", "password") for char in "\r\n"
    ):
        raise HTTPException(400, "Invalid FTP credentials")
