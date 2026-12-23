"""Per-user job templates. Store references, never credentials or raw paths."""
import json
import re
from pydantic import BaseModel, Field, field_validator


class TemplateSettings(BaseModel):
    source_ref: str | None = Field(default=None, max_length=200)
    dest_ref: str | None = Field(default=None, max_length=200)
    sync_mode: str = "one_way"
    delete_extras: bool = False
    priority: int = Field(default=1, ge=0, le=2)
    parallel_transfers: int = Field(default=1, ge=1, le=4)
    retry_attempts: int = Field(default=3, ge=1, le=8)
    retry_delay: int = Field(default=1, ge=1, le=60)
    verify_transfers: bool = True
    verify_contents: bool = False
    reserve_mib: int = Field(default=0, ge=0, le=1048576)
    include_patterns: str = Field(default="", max_length=8192)
    exclude_patterns: str = Field(default="", max_length=8192)

    @field_validator("source_ref", "dest_ref")
    @classmethod
    def validate_reference(cls, value):
        if value is None:
            return value
        if not re.fullmatch(r"(?:dir:[0-9a-f]{32}|local:[^:/\\\x00-\x1f]+)", value):
            raise ValueError("Use a saved directory or local mount reference.")
        if value in ("local:.", "local:.."):
            raise ValueError("Invalid mount reference.")
        return value


class TemplateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    settings: TemplateSettings


def load(connection, user_id):
    row = connection.execute("SELECT value FROM preferences WHERE key=?", (f"job-templates:{user_id}",)).fetchone()
    return json.loads(row[0]) if row else []


def save(connection, user_id, templates):
    connection.execute("INSERT OR REPLACE INTO preferences(key,value) VALUES(?,?)",
                       (f"job-templates:{user_id}", json.dumps(templates)))
