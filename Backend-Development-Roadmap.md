# Cink backend delivery

Update each row after testing. Record the environment, failures, migrations and remaining work. Preserve the existing UI and keep test data separate from live mounts.

| Batch | Status | Acceptance check |
| --- | --- | --- |
| 01 Foundation | Passed in Docker | Upgrade and reopen SQLite, reject wrong key, restart HTTP and scheduler with existing records. |
| 02 Security | Automated checks passed | Protect roots and nested paths, enforce SSH and TLS verification, redact errors and check browser origins. |
| 03 Local files + one-way Mirror | Automated checks passed | Exercise confirmed delete, browse, properties, copy, move, rename and mkdir with collisions and cross-mount failures. |
| 04 Cink Source | Passed on Windows with live loopback servers | Test local, SFTP, FTP, FTPS and WebDAV adapters, update credentials without changing IDs. |
| 05 Cink Directories | Automated checks passed | Import browser shortcuts, persist references, browse remote paths and protect referenced directories. |
| 06 Cink jobs | Automated checks passed | Validate references, overlap, filters and schedules on create and edit. Test duplicate, reset and run controls. |
| 07 Sync engine | Automated checks passed | Verify read-only analysis, staged one-way transfers, conflict preservation and opt-in mirror recovery. |
| 08 Recovery | Automated checks passed with limits | Interrupt transfers, cancel, retry transient errors and prevent concurrent runs. |
| 09 Scheduling | Automated checks passed on Windows | Test cron, intervals, next runs, timezone changes, overlap and restart. |
| 10 Dashboard | Automated and headless Edge checks passed on Windows | Reconcile progress, speed, aggregates, history and retained logs with actual transfers. |
| 11 Maintenance | Automated checks passed on Windows | Test settings, notifications, update checks and isolated restore with a separate key. |
| 12 Release | Preparation in progress | Verify hardened Compose on Debian and Pi ARM64, permissions, resource usage, backup and end-to-end transfer. See docs/Local-Acceptance-Tests.md. |

## Batch 01 handoff

Six foundation tests passed on Windows and in Linux Docker. Schema version 1 adopts the existing tables and adds source_mount when absent. Configuration, persistence and request models have separate modules. Extract routes and services incrementally with their feature batches.

## Batch 02 handoff

The Linux Docker suite passed 11 tests, including nested symlink handling, read-only analysis, local transfers, root protection, origin checks, remote names, provider configuration and error redaction. Windows passed 10 with the symlink test skipped due to OS permissions. Compose configuration validated. A temporary network-isolated runtime container reported healthy. No database migration in this batch.

See README for the SFTP trust file, TLS requirements and explicit FTPS port change. Provider identity tests use mocks. Real server integration belongs to Batch 04. Authentication and MFA remain planned. Continue using isolated files.

## Batch 03 handoff

The 18-test suite passed in Docker on Linux AMD64 and emulated ARM64. Windows passed 17 and skipped the symlink test. Tests cover file actions, collisions, staging cleanup, simulated cross-device moves, concurrent edits, Copy, Mirror, analysis, recovery and simulated provider failures. The UI scripts passed syntax checks. Live provider and physical Pi checks remain open.

SQLite schema 2 adds jobs.delete_extras with a default of 0. The editor and history support opt-in Mirror. See README for recovery. File manager writes return 409 while the storage lock is busy. Linux file manager operations use pinned parent directories and no-replace renames. External writers can still race filesystem checks. Keep host mounts separate and trusted. Mirror retains an in-memory source index and removal plan. Revisit memory use in Batch 07 and coordination in Batch 08.

## Batch 04 handoff

Windows and Python 3.14 passed the connection API and live protocol checks using temporary credentials, a separate SQLite database and disposable mounts. Each remote adapter listed its root, downloaded a file, rejected an expired password and transferred updated contents after password rotation through the original job. Headless Edge verified source creation, rename with a blank password field, and explicit password replacement.

| Provider | Additional evidence | Current limit |
| --- | --- | --- |
| Local | Existing local Copy, Analyze, Mirror and configured-mount tests passed. | Hosts manage the roots. |
| SFTP | AsyncSSH verified a pinned key. Substituting a different key failed the connection test. A missing root prevented Mirror removals. | Password authentication with administrator-managed known_hosts. |
| FTP | pyftpdlib served MLSD and RETR. A missing root prevented Mirror removals. | Cleartext transport. Listing requires MLSD. |
| Explicit FTPS | pyftpdlib required TLS for both control and data. An untrusted issuer failed verification. A missing root prevented Mirror removals. | Explicit TLS and MLSD. |
| HTTPS WebDAV | WsgiDAV served PROPFIND and GET. An untrusted issuer failed verification. A partial nested multistatus produced a listing error and preserved the destination-only file. | Basic authentication over HTTPS. File reads support same-origin redirects and credential-free redirects to numbered Seedr delivery hosts. |

The tests cover observable listing failures. A server can return a valid success response that silently omits a file. FTP, FTPS and WebDAV currently compare by size, so same-size edits can be missed. Physical Pi, Linux container interoperability for these fixtures, remain unverified. A read-only Seedr probe confirmed the file GET returned HTTP 307 to a numbered delivery host. The redirect fix passed isolated tests. A complete transfer from Seedr remains unverified. The Windows symlink test requires privileges unavailable in this run.

SQLite remains at schema 2. Credential updates keep both the connection and job IDs. See the README for API semantics and the opt-in fixture suite. Batch 05 is next.


## Primary source providers

The supported source set is local mounts, SFTP, FTP/explicit FTPS, WebDAV over HTTPS and SMB. SMB uses smbprotocol with encrypted, signed sessions isolated per connection. The editor accepts a share name and folder path. SMB adapter tests cover configuration, listing, reads and session cleanup with a simulated client. Live SMB server interoperability remains to be verified. FTP, FTPS and HTTPS WebDAV passed loopback server tests including credential rotation and failure handling.


## Batch 05 handoff

SQLite schema 3 adds reusable directory records and optional job references. Existing job paths remain intact. The browser imports legacy directory shortcuts on connection and retains them locally if import fails. Referenced directories cannot be removed or moved. Remote folder browsing is read-only.

The dashboard places active runs immediately below the statistics. The Cink grid exposes actions with accessible labels. Live and historical run details show file counts, folder counts, transfer speed, recent items and sizes. Progress totals grow during discovery. Folder sizes reflect discovered descendants within the retained recent items. Runs predating this change retain their original summaries.

Windows automated checks and isolated Edge verification cover the grid, live progress and history. Batch 06 Cink jobs is next.


## Batch 06 handoff

Job creation and editing validate names, paths, directory references, filters and cron schedules. Active jobs reject edits, resets and deletion. The job list exposes the next scheduled run. Grid columns share widths, schedule controls use calendar icons, and common schedules display readable descriptions.

Windows automated checks and isolated Edge checks passed. Complex cron expressions display Advanced schedule, with the expression available in Details. Physical Pi and Linux container checks remain open. Batch 07, Sync engine, is next.


## Batch 07 and 08 handoff

The last two recorded local Mirror runs each transferred nine files. Local copies previously received new modification times, which caused repeated transfers. The engine now verifies the source tree before applying a disk-backed plan. Equal-size local files with different timestamps receive a content comparison. Successful copies preserve source timestamps. Identical legacy copies can have their timestamps aligned during sync. Analysis remains read-only.

Remote transfers retry transient connection failures up to three attempts. Cancellation is checked during streamed writes and retry waits. Runs are recorded when they start. Startup marks unfinished runs as interrupted. Completed transfers remain in place and the next run verifies them again.

Windows tests cover repeat Mirror, legacy timestamps, changed content, read-only analysis, failed listings, cancellation, retry and restart status. Linux container and physical Pi verification remain open. Interrupted processes can leave temporary .cink- files in destination folders. Partial transfers are not resumed.

## Batch 09 handoff

SQLite schema 4 stores the interval schedule anchor. Editing a job or changing the timezone preserves its interval cadence. Changing its schedule establishes a new anchor. Cron schedules use the configured timezone and are recalculated when it changes. Interval schedules use elapsed UTC time.

The scheduler coalesces delayed executions, allows a 60-second misfire window and prevents overlapping executions of the same job. On restart it calculates the next future occurrence and does not replay downtime. Daylight saving transitions follow APScheduler's wall-clock cron behavior, which can skip or repeat times near a transition.

Windows tests passed for cron, timezone changes, interval edits, next runs, restart and overlap. The full suite passed with live loopback providers enabled, with one Windows symlink test skipped. Linux container and physical Pi scheduling checks remain open. Batch 10 Dashboard is next.

## Batch 11 handoff

Dashboard charts now use smooth SVG curves, gradient fills and rounded outcome segments that follow the selected theme palette. Headless Edge verified the local dashboard.

Settings includes consistent SQLite backup downloads. The maintenance CLI restores into a new file with a separately supplied credential key and refuses to overwrite existing files. Notification configuration and update feed validation have additional checks. Update checks require an administrator-configured HTTPS feed.

Windows passed 39 tests with live loopback providers enabled and one symlink test skipped. Maintenance notification delivery and release feeds were verified with mocks. External Telegram and Gotify delivery, Linux container and physical Pi verification remain open. Batch 12 Release is next.

## Batch 10 handoff

Dashboard activity and outcomes now aggregate all runs in the selected local calendar period. Analysis plans are excluded from transferred and skipped file totals. Recent activity opens the stored run details and logs. Network traffic is aggregated per second and the chart refreshes during polling. Run completion is committed before the active indicator is removed.

Windows passed 36 tests with live loopback providers enabled and one symlink test skipped. Headless Edge rendered the dashboard against the restarted local service. Linux container and physical Pi verification remain open. Batch 11 Maintenance is next.

## Release paused for owner-requested improvements

Schema 5 adds the owner account, sessions, login throttling and optional TOTP. Initial credentials are admin/admin and require a password change. Console recovery commands, resource monitoring, graphical theme settings, searchable logs, source folder selection and chart tooltips are available. Transfers verify staged SHA-256 checksums before publishing. See the README for deployment and recovery guidance.

Windows tests and isolated Edge login/settings checks passed. Container resource metrics and ARM64 deployment still require Linux/Pi verification before release.
