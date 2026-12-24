"""Global switch for optional resource access restrictions."""
from fastapi import HTTPException


def enabled(c):
    row = c.execute("SELECT value FROM preferences WHERE key='resource_access_enabled'").fetchone()
    return bool(row and row[0] == "true")


def require(c):
    if not enabled(c):
        raise HTTPException(403, "Access controls are disabled.")
