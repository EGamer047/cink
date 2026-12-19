# Architecture and Threat Model

**Project:** FolderSync-inspired self-hosted sync app  
**Status:** Stage 0 decisions recorded; implementation starting  
**Scope:** Independent service for Docker Compose on Raspberry Pi 4, with a web UI and pluggable storage providers

## Design goals

- Run as a small ARM64-compatible service with durable state outside the container filesystem.
- Keep sync policy independent from provider-specific APIs and credentials.
- Make every write, overwrite, and deletion understandable before it happens.
- Recover safely from restarts, network failures, and interrupted transfers.
- Add providers and sync modes incrementally without claiming parity before features exist.

## Proposed service layout

Use a single deployable application initially, divided into modules. This keeps deployment simple on a Pi while preserving boundaries that can be tested and extended.

**Implementation choice:** Python 3.12, FastAPI, the standard-library `sqlite3` module for durable state, and a small browser UI served by the same app. This avoids a separate frontend runtime/build service and keeps the deployment footprint modest. The container builds from the official Python image, following FastAPI's container guidance ([FastAPI Docker deployment](https://fastapi.tiangolo.com/deployment/docker/)).

| Module | Responsibility |
| --- | --- |
| Web UI and API | Dashboard, connection and job setup, folder browsing, run controls, progress, history, settings |
| Application service | Validates requests and coordinates jobs, analysis, scheduling, and connection tests |
| Scheduler and run coordinator | Claims due jobs, prevents duplicate concurrent runs, records run state, handles cancellation and bounded retries |
| Sync engine | Lists and compares entries, applies filters and policies, plans actions, executes transfers, updates state |
| Provider interface | Common operations and capability reporting for local mounts and remote backends |
| State and configuration store | Jobs, connection references, schedules, file comparison state, runs, events, and migrations |
| Secret store | Protects credentials at rest and supplies them only to provider operations |

Keep the web process and scheduler in the same service at first. Use a persistent database and a single-runner lease/lock so future multiple replicas cannot silently run the same job at once. Initial database technology is intentionally undecided until the implementation stack and expected library scale are confirmed.

## Provider contract

Each provider should expose a normalized endpoint API for:

- Listing a folder and retrieving entry metadata (path, type, size, modification time, and optional hash).
- Reading and writing streams, creating directories, and checking or removing entries only when supported.
- Reporting capabilities such as stable modification times, hashes, atomic rename, resumable transfers, and deletion support.
- Testing a connection and returning actionable, secret-free errors.

The sync engine must not assume that every provider supports hashes, atomic replacement, resume, or reliable timestamps. It should select comparison and transfer behavior from reported capabilities and record when a weaker comparison is used. Initial adapters: local mounted folders, SFTP, FTP/FTPS, and WebDAV. Keep Seedr host details inside its connection profile or setup defaults, not in sync rules; the same protocols should work with non-Seedr services.

## Core records

- **Connection:** provider type, non-secret settings, secret reference, test status, timestamps.
- **Job:** source and destination connection/path, direction, enabled state, schedule, filters, conflict policy, deletion policy, and behavior settings.
- **Run:** job, trigger, start/end, status, counters, and safe error summary.
- **Run event:** timestamped progress or diagnostic event with secrets and sensitive headers removed.
- **File state:** per-job relative path and last observed metadata for each side, plus the last common/successful state needed by the selected sync mode.
- **Planned action:** analysis result such as create, update, skip, conflict, or deletion candidate; analysis alone performs no destination mutation.

Persist state transitions and run summaries transactionally. Treat a transfer as incomplete until the staged write is flushed and finalized; where atomic rename is unavailable, use a recoverable temporary-file convention and reconcile it on restart.

## Run lifecycle

1. Validate that the job is enabled or explicitly manually triggered, paths remain within allowed roots, and no active run owns the job.
2. Create a run record and snapshot the job settings used for that run.
3. Enumerate both sides as required by direction, normalize paths, apply filters, and compare using available metadata/state.
4. For analyze, save and display the proposed actions without changing files or advancing the successful baseline.
5. For sync, apply only actions permitted by the configured conflict and deletion policy. Keep destructive actions disabled unless explicitly enabled by the owner.
6. Record per-action results and progress; retry only classified transient errors within a bounded policy.
7. Commit the new comparison baseline only for successfully completed actions. Finish with a summary and retain enough detail for diagnosis.

For a first release, constrain execution to one active run per job and serialize mutations within a job. A scheduled overlap should be recorded as skipped/coalesced with a visible reason, rather than queued invisibly.

## Recorded product defaults

- Launch providers: local mounted folders, SFTP, FTP/FTPS, and WebDAV. Add other providers when they are practical to maintain.
- Launch sync direction: one-way source-to-destination copying. Two-way sync is later work.
- Copy keeps destination-only files by default. Per-job Mirror moves matching destination-only files into .cink-trash after a successful scan and transfer phase. Deletion through the file manager is an explicit user action with confirmation.
- Conflict default: source is authoritative. When the destination has independently changed a file since the last successful sync, first preserve that destination version as a clearly named conflict copy, then copy the source version into the normal destination path. Copy keeps destination-only files. If preserving the old version fails, skip the overwrite and report the conflict.
- UI authentication: a single owner account protects management APIs. First login requires a password change. Optional TOTP and one-time recovery codes are supported. Use HTTPS and secure cookies for network access.
- File manager at launch: browse, move, copy, rename, paste, delete, and view properties. Operations are confined to configured mount roots; deletes require confirmation.
- Local locations: the UI selects among mounted roots. Docker Compose still defines which host locations are mounted and their container paths; the UI cannot grant access to host paths that Compose did not mount.
- Scheduling timezone: container timezone configured at deployment (for example with `TZ` and the matching `/etc/localtime` mount when desired). Display the active timezone in settings and schedule views.
- Scale: design for large libraries and files using streaming transfers, bounded concurrency, pagination, and resumable provider capabilities; validate performance on the target Pi instead of promising a specific maximum.

### Credential encryption recommendation

Use an application-generated data-encryption key protected by a Docker secret or a host-managed secret file mounted read-only into the container. A first-run setup flow may generate the key and help the owner save it to that secret location, then require a restart/configuration step before enabling stored remote credentials. The key must not live beside the encrypted database or be included in ordinary exports. Explain that losing the key makes saved credentials unrecoverable; back it up separately. This supports unattended scheduled jobs after restart. A key typed into the UI and held only in process memory would break unattended operation, so do not use that as the default.

## Security and threat model

### Assets

- Remote provider credentials and tokens.
- Files under explicitly mounted local roots.
- Sync job definitions, schedules, and file-state database.
- Web UI/API access and run controls.
- Logs, exports, and configuration backups.

### Trust boundaries and threats

| Boundary or threat | Likely failure | Required control |
| --- | --- | --- |
| LAN client to web UI | Unauthorized user starts jobs, reads file listings, or changes credentials | Use owner authentication, HTTP-only strict cookies, request-origin checks, mutation headers and login throttling. Configure HTTPS and secure cookies for network access. |
| Browser/API input to local filesystem | Traversal or symlink escape reads/writes outside mounts | Expose only administrator-configured mount roots; canonicalize paths, reject traversal, and enforce containment after resolving symlinks at operation time |
| App storage to remote providers | Credential theft from database, logs, or API responses | Encrypt secrets at rest using a master key supplied outside the database; redact secrets from logs/errors; never return secret values from APIs |
| Remote server to app | Malicious names, oversized metadata, interrupted transfers, or hostile content | Normalize and validate paths, stream with resource limits, use temporary writes, bound retries, and never execute or render downloaded content |
| Sync policy to user data | Wrong direction, conflict overwrite, or propagated deletion causes data loss | Clear source/destination labels, dry run, explicit deletion opt-in, conflict policy, confirmation for destructive changes, and recoverable action history |
| Container/deployment configuration | Excessive host access or exposed service | Mount only intended data roots and a separate app-data volume; configurable bind/port; least-privilege UID/GID; document firewall and backup expectations |
| Logs and backups | Secrets or private paths leak to anyone with access | Redaction, retention/rotation, restrictive file permissions, and an explicit secret-handling/export policy |

### Security decisions still required

1. Review deployment HTTPS, trusted proxy configuration and owner recovery procedures before network exposure.
2. Secret encryption: master-key source, unlock behavior after restart, and how key loss/recovery works.
3. Backup/export: whether encrypted secrets may be included and how a restore receives the key.
4. Local-root administration: fixed Compose mounts only, or an admin-managed allowlist of roots.

## Deployment shape

Compose should define the app service, health check, configurable host port, app-data volume, and explicit read/write data mounts. Do not bake the owner's host paths into the image. Document UID/GID, mount permissions, ARM64 image/build support, upgrade procedure, and backup/restore. The app should report mount availability and free-space errors before or during runs.

## Proposed implementation sequence

1. Choose implementation language/framework and database based on ARM64 support, streaming needs, and maintainability.
2. Build Compose skeleton, health endpoint, persistent store, secret-key loading, and mount-root validation.
3. Implement local provider and a one-way local-to-local vertical slice with analysis mode and conflict-copy behavior.
4. Add SFTP, FTP/FTPS, and WebDAV adapters, connection testing, and remote-to-local transfers.
5. Add reusable connections, job and file-manager UI, manual/scheduled runs, filters, progress, history, and logs.
6. Add restart recovery, bounded retries, backups, and operational documentation; then consider broader providers and two-way sync.

The local-to-local slice is a development foundation, not a change to the first-release requirement for remote-to-local jobs.

## Remaining implementation choices

- Select the application language, web UI approach, and database.
- Finalize first-run secret provisioning UX and backup/export format.
- Validate performance targets against representative file counts and file sizes on Raspberry Pi 4 hardware.

The recorded defaults above guide implementation unless the owner changes them.
