# Cink

**Self-hosted file synchronization and file management with a responsive web workspace.**

> Cink is developed with AI-assisted tools, with human direction and review.

Cink brings scheduled file transfers, remote sources, and mounted storage into one responsive interface. Manage one-way and two-way sync jobs, browse files, review activity, and administer accounts from your browser. Run it with Docker Compose on a Raspberry Pi or a Linux server.

For development and deployment context, start with the [project handover](docs/Project-Handover.md). Superseded documents are preserved in the [documentation archive](docs/archive/README.md).

The current local development batch is described in [Operations improvements](docs/Operations-Improvement-Work.md).

## Interface

The React workspace is shown below using isolated fictional demonstration data.

![React dashboard](docs/screenshots/react-dashboard.png)

| Sync operations | Directories |
| --- | --- |
| [![React sync operations](docs/screenshots/react-sync.png)](docs/screenshots/react-sync.png) | [![React directories](docs/screenshots/react-directories.png)](docs/screenshots/react-directories.png) |
| Sync sources | File manager |
| [![React sync sources](docs/screenshots/react-sources.png)](docs/screenshots/react-sources.png) | [![React file manager](docs/screenshots/react-files.png)](docs/screenshots/react-files.png) |
| Settings | User management |
| [![React settings](docs/screenshots/react-settings.png)](docs/screenshots/react-settings.png) | [![React user management](docs/screenshots/react-users.png)](docs/screenshots/react-users.png) |

### Legacy interface

![Cink dashboard showing sync activity, transfer speed and run outcomes](docs/screenshots/dashboard.png)

The screenshots use fictional demonstration data.

| Sync operations | Sync sources |
| --- | --- |
| [![Sync operations](docs/screenshots/jobs.png)](docs/screenshots/jobs.png) | [![Sync sources](docs/screenshots/sources.png)](docs/screenshots/sources.png) |

<details>
<summary>Settings and system details</summary>

![Cink settings](docs/screenshots/settings.png)

</details>

## Main features

- **Dashboard** — daily and weekly activity, run outcomes, transfer speed, and upcoming schedules.
- **Sync operations** — copy or opt into Mirror, preview with Analyze, run or cancel jobs, and inspect progress and history.
- **Two-way sync** — synchronize compatible local, SFTP, SMB and WebDAV folders with conflict preservation.
- **Scheduling** — manual runs, intervals, and cron schedules with a configurable time zone.
- **Sources** — local mounts, SFTP, FTP, explicit FTPS, WebDAV, and encrypted SMB. Test connections and reuse them across jobs.
- **Directories and file manager** — save reusable paths, browse mounted folders, and copy, move, rename, or delete local items.
- **Recovery** — Mirror moves destination-only files to a per-run recovery folder. Database backups and recovery archives are available in Settings.
- **Security** — owner sign-in, optional authenticator MFA, encrypted stored credentials, and SSH host fingerprint approval.
- **User management** — administer general, network and admin accounts, access permissions, password resets and MFA.
- **Appearance and administration** — light and dark themes, custom accents, settings search, paginated logs, system resources, notifications through Telegram or Gotify, and application update checks.

## Quick start

Configure your mounts and credential key, then start Cink with `docker compose up --build -d`. Open [http://127.0.0.1:8080](http://127.0.0.1:8080) on the host.

See [Run on Docker](#run-on-docker) below for the required setup, first sign-in, and trusted LAN configuration. Review [Docker updates](Docker-Updates.md) for update-check configuration.

<details>
<summary>Regenerate the demo screenshots</summary>

On Windows with Node.js, Python, the Python dependencies in `requirements.txt`, and Microsoft Edge installed, build the React frontend and run `node scripts/readme-demo.mjs` from the repository root. Set `EDGE_PATH` or `PYTHON_PATH` if needed. The script serves the built React workspace with fictional API responses on loopback and writes the seven React images to `docs/screenshots/`.

</details>

---

Self-hosted, ARM64-friendly file transfer manager with a web UI, aimed at Raspberry Pi and Docker Compose. It supports one-way and two-way sync between compatible local and remote directories, including SFTP, FTP/FTPS, WebDAV and SMB.

## Run on Docker

1. Copy `.env.example` to `.env` and set the host folders and port. Use disposable folders and test credentials during development. The default `APP_BIND=127.0.0.1` restricts access to the Docker host. For trusted LAN access set `APP_BIND` to the Pi's LAN IPv4 address and recreate the container. This also applies to upgrades from the previous all-interface binding.
2. Generate the credential key using Python on a trusted computer:

   ```sh
   python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
   ```

   Save the output as `secrets/credential_key` (create the `secrets` directory first). Back this file up separately and keep it private. If it is lost, saved passwords cannot be recovered. Do not commit or share it.
3. Start the service with `docker compose up --build -d`.
4. Open `http://127.0.0.1:8080` on the host or `http://<pi-lan-ip>:8080` with LAN binding (or the configured `APP_PORT`). Sign in with `admin` / `admin` on first use and change the password when prompted.

Compose mounts `MEDIA_HOST_PATH` and `DOWNLOADS_HOST_PATH` as `/mnt/media` and `/mnt/downloads`. Only mounted paths can be browsed or written. Add mounts in `compose.yaml` and add their container paths to `SYNC_MOUNTS` if you need more. Ensure Docker has read/write permission to the host folders. `TZ` controls schedule timezone.

## Provider security

- SFTP uses password authentication. In Cink Source, enter the server, port, folder, username and password, then select Test connection. Review the server's SHA256 fingerprint with your provider before approving it. Cink saves the approved fingerprint for subsequent connections and rejects changed keys until approved again. Administrators can also supply verified OpenSSH entries through CINK_KNOWN_HOSTS. Cink does not generate client authentication keys or install keys on remote servers.
- WebDAV requires HTTPS on every port. Use the final server URL's hostname, port and path separately. Folder listings require the final WebDAV URL. File reads follow same-origin HTTPS redirects and support Seedr delivery redirects from dav.seedr.cc to its numbered nw hosts over HTTPS on port 443. Delivery requests use a separate session without account credentials or cookies. WebDAV and explicit FTPS require valid certificates. Previously saved connections with verification disabled must be reconfigured.
- FTPS uses explicit TLS on port 21 by default. Existing port settings remain unchanged. Implicit FTPS on 990 is unsupported. Plain FTP remains available and exposes credentials and content in transit.
- Keep all mounted paths separate and avoid exposing the same host directories via aliases. Only mount trusted storage. Path checks cannot eliminate every race with external writers. Restrict the UI to trusted clients and use HTTPS for network access.

## First use

1. In **Cink Source**, add Seedr (SFTP default: `sftp.seedr.cc`, port `2222`; FTP: `ftp.seedr.cc`, port `21`; WebDAV: `dav.seedr.cc`, port `443`). Use your Seedr email and transfer password. Protocol availability depends on your Seedr plan.
2. Test the connection.
3. Create a job with source path (remote path, generally `/`) and a destination mount/folder.
4. Use **Analyze** to review planned changes, then **Sync** or set an interval/cron schedule.

Copy keeps destination-only files by default. Per-job Mirror moves matching destination-only files into .cink-trash after a successful scan and transfer phase. If a destination file changed since the last successful sync, the app first saves it beside the file with a `.conflict-<unique-id>` suffix, then replaces it with the source. If the conflict copy cannot be preserved, the transfer fails safely. Filters are glob patterns, one per line; an empty include list means include all non-hidden files. Interrupted transfers use a unique temporary `.cink-` file and are discarded on failure.

Cron schedules use the timezone in General settings. Intervals use elapsed time and retain their original cadence across restarts and unrelated edits. Changing the schedule resets the interval anchor. The job list shows the next scheduled run. Downtime is not replayed on restart. A job cannot overlap itself, and delayed executions have a 60-second grace period. Cron times near daylight saving transitions can be skipped or repeated.

## Copy or Mirror

In **Cink → New Cink** or **Details → Edit**, select **Mirror · Remove destination-only files** to opt in. The API field is `delete_extras` (boolean, default false). Leave scheduling off for a first preview. Save, choose **Details → Analyze**, then open the analysis in run history. Each real run scans again. Pause schedules separately if you want time to review.

Mirror applies to manual and scheduled runs, including files never copied by Cink. A successful empty listing can remove every matching file. Use a dedicated destination and verify that the source storage is mounted. A provider that silently omits files can look like a successful listing. Hidden paths, conflict copies, excluded files and folders are retained. Mirror never removes files from the source.

Removed files retain their relative paths under `.cink-trash/<run-id>/` inside the destination. They continue using disk space until manually purged. To recover, pause the schedule, open the destination in the file manager, browse to the run folder in .cink-trash and move the file back. Restore it on the source or disable Mirror before the next run. Cancellation stops further removals and leaves previously moved files recoverable.

## Current capabilities and limits

- Dashboard, account management, connection testing, jobs, manual and scheduled runs, cancellation, analyze, duplicate/reset/delete, filters, progress status, run logs/history, and local file browsing/actions.
- SFTP, FTP/FTPS, WebDAV, and SMB source adapters; local folder source; local mounted destination.
- SQLite state and encrypted stored passwords, with key supplied from a read-only mounted secret file.
- One-way Mirror and two-way sync. Two-way sync supports local, SFTP, SMB and WebDAV folders.
- The UI and management APIs require an owner session. Use HTTPS and secure cookies when accessing over a network.
- Current implementation has no resumable transfers or authentication-key rotation workflow. Back up the database and credential key separately, and retain the key securely.

For SMB, choose **SMB / Windows share** in Cink Source. Enter the server hostname, port (445 by default), share name, folder path and account. Domain accounts can use `DOMAIN\username`. Cink requires SMB encryption and signing. The server must support encrypted SMB 3. Test connection lists the folder and reads one byte from a nonempty file when available. FTP and WebDAV tests also perform this sample read.

Cink Directories stores reusable folder definitions in SQLite. Browser shortcuts are imported on the next visit. Referenced directories can be renamed and require changing their jobs before moving or deleting them. Remote browsing is read-only.

Run details retain measurements for up to 100 recent items. File totals grow as folders are discovered. Historical runs created before these measurements retain their original summaries.

## API and operations

The API schema is at `/openapi.json`. Health is `/health`. Persistent app data is the `app_data` volume. Back up the SQLite database and credential key before upgrades; stop the service for a consistent simple backup. The saved timezone overrides the container timezone.

In **Cink Source → Edit**, leave the password blank to retain the saved credential. Enter a password to replace it. Changing the protocol, host, port or username requires entering the credential for that endpoint. Jobs use the edited settings on their next run. An edit applies to every job using that source, including Mirror jobs.

API clients can send the connection settings to `PUT /api/connections/{id}`. Omit the password or send null to retain it, or send a nonempty string to replace it. `GET /api/connections` omits passwords. `GET /api/providers` describes listing, reading, destination support, timestamp comparison and default ports. Use Test connection inside the source editor to try the current settings before saving. The result reports the number of entries at the configured root. For WebDAV, Cink also tries reading one byte when a root file has a nonzero or unknown size. A root containing only folders or empty files receives a listing-only result. For private certificate authorities, set the host-managed `CINK_CA_BUNDLE` to a readable PEM bundle containing the trusted issuers for WebDAV and FTPS.

WebDAV cross-origin file redirects are blocked unless explicitly approved. Seedr numbered `nwNN.seedr.cc` and `rdNN.seedr.cc` hosts are built in. For another verified CDN, set `CINK_WEBDAV_DELIVERY_HOSTS=dav.example.com=cdn.example.com` in .env. Separate multiple origins with semicolons and multiple delivery hosts with commas. Only HTTPS port 443 is accepted. Redirected requests never receive the WebDAV credentials or cookies. Verify the hostname with your provider before approving it.

## Additional Docker storage

Create a `compose.override.yaml` alongside `compose.yaml` with an additional bind mount.

```yaml
services:
  sync-app:
    volumes:
      - /srv/my-storage:/mnt/archive:rw
```

Set `CINK_SYNC_MOUNTS=/mnt/media,/mnt/downloads,/mnt/archive` in .env. The container paths must match the volume targets. Each mount needs a unique final folder name and permissions for the container UID. Stop active runs before recreating the container with `docker compose up -d`.

Linux servers can already be used as SFTP sources over SSH. Alternatively mount an authorized network share on the Debian host and bind its directory into Cink. SMB sources are also supported.

## Development

Python 3.12+: `pip install -r requirements.txt`, then set `APP_DATA_DIR`, `CREDENTIAL_KEY` (a Fernet key), and `SYNC_MOUNTS`, and run `uvicorn app.main:app --reload --port 8080`.

## Testing and upgrades

Run the isolated suite with `python -m unittest discover -s tests -v` or build the Python 3.12 test stage with `docker build --target test --no-cache -t cink-test .`. The test stage uses temporary directories and keys. Compose builds the runtime stage. Validate deployment settings with `docker compose config --quiet` and check health after startup with `docker compose ps`.

To include real protocol tests, install the test dependencies in a development virtual environment with `python -m pip install -r requirements.txt -r tests/requirements-live.txt`. Set `CINK_LIVE_TESTS=1` (PowerShell: `$env:CINK_LIVE_TESTS='1'`) and run the same unittest command. The fixtures bind ephemeral loopback ports and generate temporary keys, certificates and passwords.

Keep one container and one Uvicorn worker per database. Scheduling and active run locks are process-local. Stop active transfers before upgrading. Stop the service and snapshot the app_data volume before changing images. Retain the original credential key separately. Startup migrates older databases to schema 17 in a transaction and checks stored secrets before scheduling. A mismatched key or newer schema blocks startup. Restore the matching key or use the matching image. To roll back an upgrade, stop the service and restore the pre-upgrade volume snapshot with its previous image and key.

## Maintenance

In Settings → App Details, download a consistent SQLite backup. Store the matching credential key separately and protect both files. The backup contains encrypted credentials and other private metadata.

To restore into a new, isolated database, run the following from the application directory with the matching key file. The command verifies the database and credentials and refuses to overwrite an existing file.

```sh
python -m app.maintenance restore --source cink-backup.sqlite3 --output restored.sqlite3 --key-file credential_key
```

An offline backup can also be created with `python -m app.maintenance backup --source sync.sqlite3 --output backup.sqlite3`. Review the restored database before switching the service to it. Stop the service before replacing its active database.

Telegram and Gotify tests use the saved configuration. Prefer HTTPS for Gotify to protect its token. App Details can check a configured HTTPS release feed. Update the container using your Docker manager. See [Docker updates](Docker-Updates.md) for setup and security requirements.

## Owner access and recovery

### Web recovery

In Settings → App Details → Database recovery, download the recovery archive after confirming your password and, when enabled, an authenticator or recovery code. The ZIP contains a SQLite snapshot and `credential-key.txt` in plain text. Store the archive in a secure location. Anyone with the database and key can decrypt saved connection credentials.

On a fresh installation, complete the initial sign-in and password change, then open Database recovery. Extract the archive, select `cink-backup.sqlite3`, enter the key from `credential-key.txt` and confirm with the current installation's credentials. Backups up to 64 MiB are supported. After restoration, sign in using the account and MFA from the backup. Existing sessions and trusted devices are revoked.

The web restore requires an installation without jobs, runs, connections or saved directories. It stages and verifies the database and key before activating them. The recovered key and database are stored together in the persistent application data volume under `recovery/`. Keep that volume protected and retain the original recovery archive. Sync files and Docker mount configuration are outside the database and must be restored separately. Legacy backups without a key verification record require at least one encrypted credential for web key verification. Otherwise use the offline recovery procedure below.

The initial account is `admin` with password `admin`. The first sign-in requires a new password of at least 12 characters. Change the username and password later in Settings → User Profile. Authenticator MFA is optional and uses TOTP. Scan the enrollment QR code or enter its setup key in an authenticator app. Save the one-time recovery codes when enrolling.

General settings controls automatic sign out after five minutes of inactivity by default. Background syncs continue. Background polling does not extend the session. The owner can change the timeout or disable inactivity sign out. Sessions still expire after 12 hours.

App Details reports container network counters on Docker and host network counters on a direct Windows installation. Resource counters require operating-system access to the relevant interfaces.

For network access, put Cink behind HTTPS and set `CINK_SECURE_COOKIE=true` in the Compose environment. Keep the initial setup port restricted until the default password has been changed. The default HTTP binding is intended for local access.

Run these commands from the Compose project directory. Password reset prompts for a temporary password and requires a change on the next login.

```sh
docker compose exec sync-app python -m app.admin status
docker compose exec sync-app python -m app.admin reset-password
docker compose exec sync-app python -m app.admin reset-password --username owner
docker compose exec sync-app python -m app.admin reset-password --disable-mfa
docker compose exec sync-app python -m app.admin revoke-sessions
```

Use `--disable-mfa` only for owner recovery when the authenticator and recovery codes are lost. Password resets revoke all sessions. The backup and restore commands above can also be run inside the container with paths accessible to it.

Transfers stage files in the destination directory, flush them to disk, and verify their SHA-256 against the received stream before publishing. Existing conflicting files are copied and verified before replacement. This detects staging corruption and protects observed conflicts. Remote providers do not all supply source checksums, and external writers can still race filesystem checks. Keep independent backups of important data.

## Automated recovery backups

Settings → General includes **Require verification for critical actions**. It is enabled by default. When enabled, backup and recovery actions require the password and an MFA code if MFA is configured. Changing this protection always requires password and configured MFA verification. Account password and MFA management retain their own verification requirements.

Disabling critical-action verification allows anyone with an active signed-in session to export credential keys and perform recovery actions. Enable it on shared or network-accessible installations.

Open Settings → Backups to enable daily, weekly or monthly recovery archives. Times use the application time zone. Choose how many archives to retain, or use **Back up now** for an immediate snapshot. Cink removes older files matching its own archive naming pattern after a successful backup. Scheduled backups run while Cink is running, with a one-hour grace period for missed executions.

Each ZIP contains the SQLite database and the credential key in plain text. Restrict folder access and protect copies in transit and at rest. The archive includes application settings, jobs, connection credentials and account/MFA data. Sync payload files, Docker configuration and host mount contents require separate backups.

Docker uses the persistent `backup_data` volume at `/app/backups`. To access archives directly on the host, use the optional bind-mount override. Create a private host directory writable by the container's configured UID/GID, then set `CINK_BACKUP_HOST_PATH` to its absolute path in your Compose environment.

```sh
docker compose -f compose.yaml -f compose.backups.example.yaml up -d
```

Use the same override for subsequent Compose commands. For a direct installation, backups default to `APP_DATA_DIR/backups`. Set `CINK_BACKUP_DIR` to an absolute directory outside all sync mounts to change it. Existing archives remain in their original location when changing the mount.

Settings → Notifications provides separate Backup completed and Backup failed switches. Manual and scheduled backup runs send the selected notifications to enabled integrations.

## File manager

Open File manager from the navigation menu and select a mounted local storage source or configured SFTP, FTP, FTPS, SMB or WebDAV connection. The browser starts at that source's configured root.

Use the breadcrumbs to navigate, search the current folder, switch between list and grid views, and select multiple items for copy, cut or confirmed deletion. Paste into another folder or source. New folder, rename, download, properties, multi-file upload and drag-and-drop upload are also available. Files with supported image, audio and video extensions can be previewed up to 256 MiB. Other files can be opened in the UTF-8 text editor up to 2 MB. Uploads are limited to 1 GiB per file.

Copy and upload operations verify file contents before publishing them. Cross-source moves verify the copied source before removing it. Text saves check for concurrent changes and keep a recovery copy until the replacement succeeds. Remote server permissions and protocol capabilities still apply. Remote text replacement may use the server's default permissions.

Copy and move transfers run on the Cink server and appear under File transfers in File manager. Closing the browser leaves the transfer running. Reopening File manager reconnects to its status while the server process remains up. Server restarts interrupt in-flight transfers, and transfer history is held in memory. Only one storage-changing operation can run at a time.

PDF previews are available alongside supported image, audio and video previews, up to 256 MiB per file. The browser's PDF viewer must be enabled.

## Release notes

Settings → Changelog shows the release history from `app/release_notes.json`. Add an entry with the exact application version, a summary and categorized changes when preparing a release. An optional `date` can be set to the release date.

The first authenticated session after a version change shows the current release summary. Viewing the changelog or dismissing the popup records the version as seen for the owner. App Details also links to the changelog.

## Historical planning

See [backend batches](docs/archive/legacy/Backend-Development-Roadmap.md) and [feature documentation](docs/archive/legacy/FolderSync-Inspired-App-Feature-Documentation.md).
For deployment checks, see [local acceptance tests](docs/Local-Acceptance-Tests.md) and [visual QA](docs/UI-Visual-QA-1.0.7.01.md).

## Two-way sync behavior

Select **Two-way sync** when creating or editing a sync job. Choose separate source and destination folders. Analyze previews changes without writing files. The first run copies files missing on either side. If matching paths have different contents before a baseline exists, or both sides changed since the last successful sync, the source wins and the destination version is preserved in a hidden .cink-conflict-* file. Ordinary replacements retain a hidden .cink-version-* copy. Run logs record their locations.

Deleting a file on one side restores it from the other on the next run. Deletions and renames are not propagated. Remove a file from both sides to remove it permanently from the synchronized folders. Hidden files and folders are excluded. Two-way mode does not support Mirror, Trash cleanup or folder monitoring. FTP and FTPS remain available for one-way sources. Two-way verification reads file contents on both sides, which can take time and consume network bandwidth. Transfers use temporary local disk space and verify staged content before publishing. Remote free space may be unavailable.
