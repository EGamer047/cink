"""No-overwrite remote operations for supported destination protocols."""
import posixpath
from urllib.parse import quote

SUPPORTED = ("sftp", "webdav", "smb")


class RemoteSyncError(ValueError):
    """A safe remote destination diagnostic."""


class RemoteWriter:
    def __init__(self, remote):
        self.remote = remote
        self.protocol = remote.c["protocol"]
        if self.protocol not in SUPPORTED:
            raise RemoteSyncError("This protocol cannot safely publish remote files.")

    def path(self, relative):
        return posixpath.join(self.remote.base, relative.lstrip("/"))

    def url(self, relative):
        return self.remote.base.rstrip("/") + "/" + quote(relative.strip("/"), safe="/")

    def can_copy_from(self, source):
        return (self.protocol == "webdav" and source is not None and source.c["protocol"] == "webdav"
                and all(source.c[key] == self.remote.c[key] for key in ("host", "port", "username", "password")))

    def copy_from(self, source, source_path, stage):
        url = source.base.rstrip("/") + "/" + quote(source_path.strip("/"), safe="/")
        with self.remote.session.request("COPY", url,
                headers={"Destination": self.url(stage), "Overwrite": "F", "Depth": "0"},
                timeout=(30, 180), allow_redirects=False) as response:
            if response.status_code == 201:
                return True
            if response.status_code in (400, 403, 405, 501):
                return False
            raise RemoteSyncError(f"WebDAV server-side copy failed (HTTP {response.status_code}).")

    def mkdir(self, relative):
        if self.protocol == "sftp":
            self.remote.ftp.mkdir(self.path(relative))
        elif self.protocol == "smb":
            import smbclient
            smbclient.mkdir(self.remote.smb_path(relative), **self.remote.smb_options())
        else:
            with self.remote.session.request("MKCOL", self.url(relative), timeout=45, allow_redirects=False) as response:
                if response.status_code != 201:
                    raise RemoteSyncError(f"WebDAV folder creation failed (HTTP {response.status_code}).")

    def upload(self, relative, stream, size):
        if self.protocol == "sftp":
            with self.remote.ftp.open(self.path(relative), "wx") as target:
                self.copy(stream, target)
        elif self.protocol == "smb":
            import smbclient
            with smbclient.open_file(self.remote.smb_path(relative), mode="xb", **self.remote.smb_options()) as target:
                self.copy(stream, target)
        else:
            with self.remote.session.put(self.url(relative), data=stream,
                    headers={"If-None-Match": "*", "Content-Length": str(size)},
                    timeout=(30, 180), allow_redirects=False) as response:
                if response.status_code not in (200, 201, 204):
                    raise RemoteSyncError(f"WebDAV upload failed (HTTP {response.status_code}).")

    @staticmethod
    def copy(source, target):
        while block := source.read(1024 * 1024):
            target.write(block)

    def move_new(self, source, destination):
        if self.protocol == "sftp":
            # Standard SFTP rename fails when the destination already exists.
            self.remote.ftp.rename(self.path(source), self.path(destination))
        elif self.protocol == "smb":
            import smbclient
            smbclient.rename(self.remote.smb_path(source), self.remote.smb_path(destination), **self.remote.smb_options())
        else:
            with self.remote.session.request("MOVE", self.url(source),
                    headers={"Destination": self.url(destination), "Overwrite": "F"},
                    timeout=60, allow_redirects=False) as response:
                if response.status_code not in (201, 204):
                    raise RemoteSyncError(f"WebDAV move failed (HTTP {response.status_code}).")

    def remove_stage(self, relative):
        if self.protocol == "sftp":
            self.remote.ftp.remove(self.path(relative))
        elif self.protocol == "smb":
            import smbclient
            smbclient.remove(self.remote.smb_path(relative), **self.remote.smb_options())
        else:
            with self.remote.session.delete(self.url(relative), timeout=45, allow_redirects=False) as response:
                if response.status_code not in (200, 204, 404):
                    raise RemoteSyncError("WebDAV stage cleanup failed.")
