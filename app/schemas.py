from typing import Literal

from pydantic import BaseModel, Field


class SSHHost(BaseModel):
    host: str = Field(pattern=r"^[a-zA-Z0-9._-]+$", max_length=253)
    port: int = Field(default=22, ge=1, le=65535)


class SSHApproval(SSHHost):
    fingerprint: str = Field(max_length=100)
    previous: str | None = Field(default=None, max_length=100)


class ConnectionSettings(BaseModel):
    name: str
    protocol: Literal["sftp", "ftp", "ftps", "webdav", "smb"]
    host: str
    port: int | None = Field(default=None, ge=1, le=65535)
    username: str
    path: str = "/"
    verify_tls: bool = True


class Connection(ConnectionSettings):
    password: str


class ConnectionUpdate(ConnectionSettings):
    password: str | None = Field(default=None, min_length=1)


class Job(BaseModel):
    name: str
    source_type: Literal["connection", "local"] = "connection"
    source_connection: str | None = None
    source_mount: str | None = None
    source_directory: str | None = None
    dest_directory: str | None = None
    source_path: str = "/"
    dest_mount: str
    dest_path: str = ""
    enabled: bool = True
    automatic: bool | None = None
    interval: int = Field(default=0, ge=0)
    cron: str = ""
    schedule_ui: dict | None = None
    delete_extras: bool = False
    parallel_transfers: int = Field(default=1, ge=1, le=4)
    include_patterns: str = ""
    exclude_patterns: str = ""


class Directory(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    mount: str | None = None
    connection_id: str | None = None
    path: str = "/"


class Action(BaseModel):
    source_mount: str
    source_path: str = ""
    destination_mount: str | None = None
    destination_path: str | None = None
    name: str | None = None
    confirm: bool = False


class GeneralSettings(BaseModel):
    timezone: str
    idle_minutes: int | None = Field(default=None, ge=0, le=1440)
    dashboard_show_manual: bool | None = None
    clock_hours: Literal["auto", "12", "24"] | None = None
    clock_date: Literal["short", "long", "iso"] | None = None


class ProfileSettings(BaseModel):
    display_name: str = Field(min_length=1, max_length=80)
    email: str = Field(default="", max_length=254)


class NoticeSettings(BaseModel):
    enabled: bool = False
    token: str = ""
    target: str = ""
    url: str = ""


class NoticeTypes(BaseModel):
    types: list[Literal["success", "error", "analyzed", "cancelled", "backup_success", "backup_error"]] = Field(default_factory=list, max_length=6)
