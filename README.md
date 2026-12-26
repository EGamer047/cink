# Cink Stor

**Self-hosted file synchronization and file management.** Run Cink Stor on a Raspberry Pi, Linux server or Docker host to manage local and remote transfers from a responsive React workspace.

Cink Stor combines scheduled jobs, a file manager, access controls, encrypted recovery archives and operational monitoring in one service.

## Quick start

Install Docker with the Compose plugin, then clone the repository using an account with access:

```sh
git clone https://github.com/EGamer047/cink-stor.git
cd cink-stor
cp .env.example .env
mkdir -p secrets data/media data/downloads
```

Generate a Fernet credential key on a trusted machine with Python and the `cryptography` package installed:

```sh
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())" > secrets/credential_key
chmod 600 secrets/credential_key
```

Keep the key private and back it up separately. The container user must be able to read it. Set the host paths and UID/GID in `.env` to match your installation, and grant that user access to the mounted folders. See [Run with Docker](#run-with-docker).

```sh
docker compose up --build -d
docker compose ps
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080) on the Docker host. Sign in with `admin` / `admin` and change the password when prompted. Keep the service local until setup is complete.

## Workspace

The page images use fictional demonstration data.

### Dashboard

Review job health, transfer speed, activity, outcomes and upcoming work. Open the activity center to inspect run history and execution timelines.

![Dashboard](docs/screenshots/react-dashboard.png)

### Sync operations

Create jobs with the guided wizard or advanced editor. Choose Copy, Mirror or Two-way, select directories, configure schedules and review the plan. Analyze before running; inspect progress, logs and per-file decisions from job details.

![Sync operations](docs/screenshots/react-sync.png)

| Create a job | Review a job | Analyze results |
| --- | --- | --- |
| ![Sync wizard](docs/screenshots/guide/sync-wizard.png) | ![Sync review](docs/screenshots/guide/sync-review.png) | ![Analysis log](docs/screenshots/guide/analysis-log.png) |
| Select destinations | Test filters | Review dependencies |
| ![Destinations](docs/screenshots/guide/sync-destinations.png) | ![Filter tester](docs/screenshots/guide/filter-test-control.png) | ![Dependency](docs/screenshots/guide/dependency.png) |

### Directories

Save reusable folder definitions for job setup. Browse local mounts and remote connections, and manage directory access with roles and individual accounts.

![Directories](docs/screenshots/react-directories.png)

### Sync sources

Configure and test local, SFTP, FTP, explicit FTPS, WebDAV and SMB connections. Reuse a connection across jobs and file browsing. Review SSH fingerprints before approving a new SFTP host.

![Sync sources](docs/screenshots/react-sources.png)

### File manager

Browse permitted local and remote folders. Upload, download, create folders, rename, inspect properties, copy, move and delete with confirmation. Use list or grid view, search the current folder, and preview supported media, PDFs and text. Transfers appear in the file transfer view.

![File manager](docs/screenshots/react-files.png)

### Settings

Configure general behavior, profile and MFA, notifications, encrypted backups, logs, theme, app details and changelog. App Details includes diagnostics, update checks and automation tokens.

![Settings](docs/screenshots/react-settings.png)

| General | Appearance | Notifications |
| --- | --- | --- |
| ![General settings](docs/screenshots/guide/general.png) | ![Theme](docs/screenshots/guide/theme.png) | ![Notification types](docs/screenshots/guide/notification-types.png) |
| Backups | Recovery | App details |
| ![Backup schedule](docs/screenshots/guide/backup-schedule.png) | ![Restore](docs/screenshots/guide/restore.png) | ![App details](docs/screenshots/guide/app-details.png) |

### User management

Administrators manage general, network and admin accounts, permissions, account status and MFA requirements. Users can manage their own profile and security settings.

![User management](docs/screenshots/react-users.png)

![Role permissions](docs/screenshots/guide/role-permissions.png)


### More workspace actions

The workflow illustrations below show individual controls and dialogs. Layouts can vary with the installed version and account role.

| Browse folders | Review transfer settings | Inspect conflicts |
| --- | --- | --- |
| ![Directory picker](docs/screenshots/guide/directory-picker.png) | ![Transfer settings](docs/screenshots/guide/transfer-settings.png) | ![Conflict browser](docs/screenshots/guide/conflict-browser.png) |
| Manage profile | Change password | Configure notifications |
| ![Profile](docs/screenshots/guide/profile.png) | ![Change password](docs/screenshots/guide/change-password.png) | ![Notifications](docs/screenshots/guide/integrations.png) |
| Configure backup password | Confirm recovery | Review logs |
| ![Backup password](docs/screenshots/guide/backup-password-settings.png) | ![Recovery confirmation](docs/screenshots/guide/recovery-confirm.png) | ![Logs](docs/screenshots/guide/logs.png) |
| Automation tokens | Diagnostics | Settings navigation |
| ![Tokens](docs/screenshots/guide/tokens.png) | ![Diagnostics](docs/screenshots/guide/diagnostics.png) | ![Settings navigation](docs/screenshots/guide/settings-navigation.png) |

## Synchronization

| Mode | Behavior |
| --- | --- |
| Copy | Copies new or changed files to the destination and keeps destination-only files. |
| Mirror | Copies changes and moves matching destination-only files to local Cink Stor Trash. Opt in per job and review Analyze first. |
| Two-way | Shares changes across compatible local, SFTP, SMB and WebDAV folders. Conflicts preserve a version for recovery. |

- Run manually, on an interval or cron schedule, or use a preceding job to trigger dependent jobs after a successful full sync.
- Set include/exclude glob filters, test sample paths, save personal templates and configure content verification.
- Set normal bandwidth limits and up to five scheduled daily rate windows in Advanced settings.
- Monitor local source folders with a configurable quiet period. See [folder monitoring](docs/Folder-Monitoring.md) for event and polling behavior.
- Cancel active runs, inspect run history, review configuration changes and use the local recovery and conflict browsers where available.

**Review destructive behavior carefully.** Mirror can move files that Cink Stor never copied. Confirm the source is mounted and use a dedicated destination. Trash is stored under `.cink-trash/<run-id>/` and consumes disk space until removed. Two-way mode restores a file deleted on one side from the other; it does not propagate deletions or renames. FTP/FTPS are available for one-way sources.

## Access control

Cink Stor has three account roles:

| Role | Workspace access |
| --- | --- |
| General | Dashboard, permitted sync jobs, file manager and personal settings |
| Network | General workspace plus directory and sync-source management |
| Admin | Full workspace, user management and system settings |

Enable access controls in **Settings → General**. Open **Details → Access controls** on a job, or **Access controls** on a saved directory, mounted storage or sync source. Select roles, individual accounts or both. Either selection grants access. Resources start available to everyone.

Network users can manage eligible restrictions for general and network accounts. Administrators can manage all restrictions and restore **Everyone**. The account saving a restriction retains access to prevent self-lockout.

**Strict resource control** optionally hides jobs when either underlying directory or mounted-storage location is restricted. Source restrictions govern source management. Scheduled jobs continue running when access rules change. Disabling access controls deletes the saved restrictions after confirmation. See [Sync job access](docs/Sync-Job-Access.md) for resource matching, history and permission details.

## Run with Docker

The Compose service runs as UID/GID `10001` by default, with a read-only root filesystem, dropped capabilities and a persistent application-data volume. It mounts only the storage you configure.

| Setting in `.env` | Purpose |
| --- | --- |
| `APP_BIND`, `APP_PORT` | Host address and port; defaults to loopback and 8080 |
| `MEDIA_HOST_PATH`, `DOWNLOADS_HOST_PATH` | Host directories mounted at `/mnt/media` and `/mnt/downloads` |
| `CINK_SYNC_MOUNTS` | Comma-separated container paths available to Cink Stor |
| `CREDENTIAL_KEY_HOST_PATH` | Host file containing the Fernet credential key |
| `CINK_UID`, `CINK_GID` | Container identity; match host filesystem permissions |
| `TZ` | Container timezone; the saved application timezone controls schedules |
| `CINK_IMAGE` | Image tag, such as `ghcr.io/egamer047/cink:latest` |
| `CINK_ALLOWED_HOSTS`, `CINK_TRUSTED_PROXIES`, `CINK_SECURE_COOKIE` | Host allowlist, trusted reverse proxies and HTTPS cookies |

For additional storage, create `compose.override.yaml`:

```yaml
services:
  sync-app:
    volumes:
      - /srv/archive:/mnt/archive:rw
```

Add `/mnt/archive` to `CINK_SYNC_MOUNTS` in `.env`, ensure permissions are correct, then recreate the service after active transfers finish. Avoid exposing the same directory through multiple mount aliases.

For trusted LAN access, set `APP_BIND` to the host's LAN address and restrict access with a firewall. For network use, configure a trusted HTTPS reverse proxy, set `CINK_SECURE_COOKIE=true`, set the hostname allowlist and trust only the immediate proxy addresses. See [HTTPS and mobile installation](HTTPS-and-Mobile-Install.md) for proxy configuration and installing Cink Stor as a web app.

### Published images and updates

Authenticate the Docker host to GHCR with a package-read token if required. Set `CINK_IMAGE` to the desired published version or `latest`. Finish active operations and back up the database, credential key and configuration before updating.

```sh
docker compose pull
docker compose up -d
docker compose ps
```

Check `/health` and the displayed version after recreation. Retain the previous image and backup for rollback. The in-app update check verifies signed metadata from the public GHCR package without user credentials. Update the container through your Docker manager. See [Docker updates](Docker-Updates.md) and [private deployment](GitHub-Private-Deploy.md).

## Security and recovery

- Change the default owner password immediately. Optional TOTP MFA supports authenticator enrollment and recovery codes. Keep recovery codes private.
- Remote credentials are encrypted with the separately supplied credential key. Never commit the key, tokens or `.env`. Losing the key can make stored credentials unrecoverable.
- SFTP checks approved SSH host fingerprints. SMB requires encryption and signing. WebDAV and explicit FTPS verify TLS certificates. Plain FTP exposes credentials and file contents in transit.
- Filesystem access is limited to configured mounts and authorized resources. Use separate trusted storage roots and enforce permissions at the remote server as well.
- Critical-action verification is enabled by default. Keep it enabled on shared installations. Sessions expire and inactivity sign-out is configurable.
- Configure a dedicated backup password under **Settings → Backups**. Create or schedule encrypted `.cink` recovery archives and retain the password used for each archive. Backup passwords cannot be recovered if lost. Restore replaces application state and requires owner verification and MFA when enabled.

Archives cover application state and credentials. Back up synchronized files, host mounts and deployment configuration separately. See [encrypted recovery](docs/Encrypted-Recovery.md) for fresh-install restoration and password rotation.

For owner recovery from the Compose host:

```sh
docker compose exec sync-app python -m app.admin status
docker compose exec sync-app python -m app.admin reset-password
```

Use `--disable-mfa` with the reset command only when the authenticator and recovery codes are lost.

## Administration and integrations

- Send selected events through Telegram or Gotify and review delivery history. Per-job notification preferences can override global selections.
- Use workspace search, contextual keyboard shortcuts and guided tours. Customize shortcuts per account; see [keyboard shortcuts](docs/Keyboard-Shortcuts.md).
- Run diagnostics and export a redacted report from App Details.
- Create expiring automation tokens in App Details with `status:read`, `runs:read` or `jobs:trigger` scopes. Trigger access is limited to selected jobs. Send the token as a bearer credential over HTTPS and revoke it when no longer needed.

| Method | Integration route |
| --- | --- |
| GET | `/api/integrations/status` |
| GET | `/api/integrations/runs?limit=20` |
| POST | `/api/integrations/jobs/{id}/trigger` |

The API schema is available at `/openapi.json`; the health endpoint is `/health`.

## Development

The backend uses Python 3.12, FastAPI and SQLite. The frontend uses React, TypeScript, Chakra UI and Vite. Docker builds the frontend into the application image.

```sh
python -m venv .venv
# Activate the environment for your shell
python -m pip install -r requirements.txt
cd frontend
pnpm install --frozen-lockfile
pnpm run build
cd ..
python -m unittest discover -s tests -v
```

For a direct development server, configure a disposable `APP_DATA_DIR`, a Fernet `CREDENTIAL_KEY` and `SYNC_MOUNTS` pointing to disposable folders, then run `uvicorn app.main:app --reload --port 8080`. Do not point tests at production storage.

In `frontend`, run `pnpm run typecheck`, `pnpm run lint` and `pnpm run test`. See [local acceptance tests](docs/Local-Acceptance-Tests.md) and [browser smoke tests](tests/browser-smoke.md) for isolated verification.

## Further reading

- [New sync job user guide](docs/Sync-Job-User-Guide.md)

- [Mirror safety](docs/Mirror-Safety.md)
- [Remote destination testing](Remote-Destinations-Testing.md)
- [Two-way sync testing](Two-Way-Sync-Testing.md)
- [Project handover](docs/Project-Handover.md)
- [Security and architecture](Architecture-and-Threat-Model.md)

Cink Stor is developed with AI-assisted tools, with human direction and review.
