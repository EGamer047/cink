# FolderSync-Inspired Self-Hosted Sync App

## Project handoff and feature documentation

**Purpose:** Give a new AI or developer enough context to continue planning and building this project without relying on the original conversation.

**Handover updated 17 December 2026. Batches 01–08 passed their automated checks with recovery limitations. Batch 09 (Scheduling) is next.** See the [backend roadmap](Backend-Development-Roadmap.md) for provider-specific results and limits.

## Current handoff for the backend agent

### Start with Batch 09 — Scheduling

Batch 07 added pre-transfer verification and timestamp preservation. Batch 08 added bounded remote retries, cancellation checks and interrupted-run history. See the roadmap for limitations.

Batch 09 covers cron, intervals, next runs, timezone changes, overlap and restart behavior.

### What the next agent inherits

- **Foundation and deployment.** FastAPI, SQLite schema 2, a separate credential key and single-worker Docker Compose deployment. The Batch 03 suite passed all 18 tests in Linux AMD64 Docker and emulated Linux ARM64. Physical Pi validation remains open. See the [README](../../../README.md) for build and test commands.
- **One-way jobs.** Copy is the default for new and migrated jobs. Opt-in Mirror (`delete_extras`) moves eligible destination-only files into `.cink-trash/<run-id>/` under the destination. Analyze previews removals. Hidden paths, conflict copies and excluded files are retained. Two-way sync is future work.
- **Latest live fix.** The local UI showed Mirror while an older backend on port 8080 silently ignored it. The backend was restarted and the editor now checks server support before saving Mirror. Temporary paused jobs verified persistence on create and edit through the live API. All three existing job IDs were preserved. Browser interaction was not retested end to end.
- **Windows development instance.** The active database for the local server at `http://localhost:8080` is `data/cink-state/sync.sqlite3`. Use `data/cink-state` for its `APP_DATA_DIR`. The original database remains at `data/sync.sqlite3`. Docker uses its own `app_data` volume. Use isolated storage for development tests.

The interface inventory below and the later planning sections provide background. Use the dated handover above and the backend roadmap for current batch status.

### Scope and ownership

The next agent owns backend logic, persistence, scheduling, providers, security, application behavior, and API contracts. Preserve the existing frontend layout and navigation in `app/static/`. Make minimal coordinated changes to frontend API calls only when necessary to integrate a backend capability. Do not redesign the UI. Review `app/main.py`, `app/static/app.js`, `forms.js`, `files.js`, `settings.js`, and `Architecture-and-Threat-Model.md` first.

### Current interface and integration points

| Area | Current behavior and API | Backend work |
| --- | --- | --- |
| Dashboard | `GET /api/status`, `/api/jobs`, `/api/runs`, `/api/mounts`, `/api/connections`. Daily and seven day charts aggregate the latest 100 runs. Download graph uses 60 one second payload byte samples. | Supply bounded date range aggregates, per job progress and durable history. Add accurate next run times and distinguish analysis from sync. Speed samples currently cover remote file payloads, excluding protocol overhead and local copies. |
| Cink | Create, edit, run, analyze, cancel, duplicate, reset, delete and schedule toggle use job endpoints. `POST /api/jobs`, `PUT/DELETE /api/jobs/{id}`, `POST /api/jobs/{id}/run?analyze=true`, `/cancel`, `/duplicate`, `/reset`. | Validate all references, paths, schedules and overlap on the server. Expose explicit running and paused states and safe conflict handling. Ensure duplicate scheduling is refreshed consistently. |
| Scheduling | UI supports manual, daily, weekly, monthly, minute/hour intervals and advanced cron. Most selections are translated to five field cron expressions. Time zone comes from settings. | Validate cron with the same parser used by APScheduler. Review interval semantics, allowed weekdays, DST and restart behavior. The current cron conversion does not support an arbitrary first run date or dependencies between jobs. |
| Cink Source | Remote connections use `GET/POST /api/connections`, `PUT/DELETE /api/connections/{id}` and `POST /api/connections/{id}/test`. Capabilities are available at `GET /api/providers`. Local source is built into the UI and uses mounts from `GET /api/mounts`. | In-place editing, credential rotation, SSH identity and TLS verification passed isolated checks. Local roots come from host configuration and must remain restricted to approved mounts. |
| Cink Directories | Named shortcuts currently live in browser localStorage under `cinkDirs`. Jobs store their own source and destination paths. Folder picker uses `GET /api/files`. | Add durable directory records with IDs and CRUD, references to reusable sources or mounts, path validation and availability. Plan migration of browser shortcuts. Add remote directory listing where supported. |
| File manager | Mounted local file listing and properties use `GET /api/files` and `/api/properties`. `POST /api/files/{copy,move,rename,delete,mkdir}` handles actions. Confirmation dialogs are in the app. | Enforce root protection, traversal and symlink safety for every action, including nested destination names. Handle collisions and cross mount operations safely. |
| General and profile | `GET /api/settings`, `PUT /api/settings/general` and `/profile`. Time zone and display name/email persist in SQLite. Profile shortcut opens the profile tab. | Authentication and MFA are planned. Define secure enrollment, recovery, session handling, authorization and first owner setup before exposing login. Existing profile data does not authenticate a user. |
| Notifications | `PUT /api/settings/notifications/{telegram,gotify}` saves encrypted tokens. `POST /api/settings/notifications/{provider}/test` sends a test. Successful and failed syncs trigger configured integrations. | Harden URL validation, secret redaction, retries, timeout behavior and delivery logging. Add event preferences and provider extensibility. |
| Logs | `GET /api/logs` returns recent application events. `GET /api/runs` supplies run logs. | Expand structured logging, retention, filtering, pagination and safe diagnostics. Current application log is limited to selected events and 2,000 stored entries. |
| Theme | Dark and light accent palettes are stored in browser localStorage. | Decide whether preferences should become per user when authentication arrives. Preserve immediate local theme switching. |
| App Details | `GET /api/settings/details` returns version. `POST /api/settings/check-updates` reads an HTTPS JSON feed configured with `CINK_RELEASE_URL` and a numeric dotted `version` field. | Define an official release feed, version comparison rules, caching and failure handling. No automatic installation is implemented. |

### Backend priorities

1. Review the threat model and fix unsafe file operations, credentials handling and remote connection verification. Protect mounted roots from deletion and prevent sync source/destination overlap.
2. Implement durable directory records and connect the existing directory picker and Cink forms to them. Keep local mounts managed by the host and remote sources reusable.
3. Harden the sync engine for large files, partial transfers, cancellation, retries, conflict preservation and restart recovery. Copy keeps destination-only files by default. Per-job Mirror moves matching destination-only files into .cink-trash after a successful scan and transfer phase.
4. Expose live progress, reliable transfer speed and scheduled run metadata. Provide paginated history and aggregate dashboard endpoints.
5. Design and implement authentication and MFA with secure recovery and session lifecycle. Protect every management endpoint once authentication is enabled.
6. Harden notification delivery and logging, then complete backup/restore and update discovery. Preserve encrypted credentials and document key recovery.
7. Add automated backend tests covering API contracts, provider failures, scheduling, permissions, sync semantics and persistence. Document migrations and deployment changes.

### Acceptance and handoff notes

- Preserve existing jobs, connection credentials and sync state during migrations. Keep the encryption key stable across restarts.
- Keep all secrets out of API responses, logs and browser storage. Browser storage currently contains directory shortcuts and theme preferences only.
- Verify local and remote sync, dry runs, cancellation, scheduled runs and file actions against isolated temporary storage.
- The existing UI is responsive and uses native dialogs, shared dark/light tokens and inline SVG icons. Avoid external frontend dependencies unless needed.
- The local development server has been used on `http://localhost:8080`. Docker Compose remains the target deployment on Raspberry Pi.
- Check actual implementation against this inventory. Some controls have limited backend support and several planned capabilities remain open.

### Prompt for a backend agent

> Read this handoff section, the original product requirements, the threat model and the current implementation. Own backend functionality and API integration. Start with security and persistence, then implement the priorities above in small compatible changes. Preserve the existing UI and coordinate any necessary API changes with its current forms. Verify behavior with isolated test data and report implemented capabilities, migrations, tests and remaining limitations.

## 1. Project goal

Build a self-hosted file synchronization application inspired by FolderSync, with a web UI, that runs in Docker on a Raspberry Pi 4. The owner's primary use case is automatically copying files from their Seedr storage to local storage mounted into the container.

The owner clarified that “same behaviour as FolderSync” means FolderSync-style feature parity and available behavior, rather than only matching the narrow Seedr-to-Pi use case. FolderSync is a product reference; this project is an independent application and should not assume access to FolderSync source code or proprietary internals.

## 2. Target environment and operating assumptions

- Host: Raspberry Pi 4.
- Deployment: Docker; Docker Compose should be the primary setup path.
- The app container will have outbound internet access to connect to remote storage services.
- The owner accesses the web UI on the internal network by IP address and port.
- Local storage locations are supplied as configurable Docker volume mounts. Users must be able to select among mounted locations in the UI.
- Optimize for Raspberry Pi resources and ARM64 compatibility; avoid requiring a desktop/mobile runtime.
- Persist app configuration, credentials, sync state, job history, and logs in a durable Docker volume.

## 3. Product scope

Aim for broad FolderSync-inspired capability, delivered incrementally. Do not imply that every FolderSync provider or platform-specific feature will exist in the first release. Maintain a provider and feature roadmap, and design the core so additional backends can be added.

### 3.1 Core sync model

- **Accounts/connections:** Configure and test remote storage connections. Keep connection settings reusable by multiple sync jobs.
- **Folder pairs/jobs:** Give each sync configuration a name, source endpoint and folder, destination endpoint and folder, direction, schedule, filters, and behavior options.
- **One-way sync:** Copy from source to destination; initial priority is remote Seedr to mounted local folder. Launch protocols are local folders, SFTP, FTP/FTPS, and WebDAV.
- **Two-way sync:** Plan for bidirectional synchronization between supported endpoints.
- **Remote-to-remote and local-to-remote:** The architecture should allow sync between any compatible supported endpoints, not hard-code Seedr as the only source.
- **Manual operation:** Start, cancel, enable/disable, copy/duplicate, edit, reset state, analyze, and delete a job from the UI.
- **Progress:** Show current job state, files being transferred, progress where available, and errors.
- **Comparison:** Detect new and changed files using modification time and size where reliable; optionally use hashes for stronger comparison. Provider capabilities differ, so comparisons must account for that.
- **Conflict behavior:** One-way jobs treat the source as authoritative. If a destination file changed independently, preserve it as a conflict copy before replacing it with the source version; if preservation fails, skip and report. Copy keeps destination-only files.
- **Deletion behavior:** Copy keeps destination-only files by default. Per-job Mirror moves matching destination-only files into .cink-trash after a successful scan and transfer phase.
- **Filters:** Include/exclude rules for paths, names, and file patterns; plan for configurable handling of hidden files and empty directories.
- **Analysis/dry run:** Show the planned creates, updates, skips, conflicts, and deletions before applying changes.
- **State database:** Persist enough per-job file state to detect changes, support two-way logic, and recover sensibly after restart. Provide a user-visible reset-state action with clear consequences.

### 3.2 Scheduling and automation

- Per-job scheduling, with enable/disable controls.
- Use the timezone configured for the Docker container; show it in schedule views.
- Manual runs regardless of schedule.
- Support common intervals (minutes/hourly/daily/weekly/monthly) and advanced schedules such as cron, with timezone clarity and validation.
- Prevent accidental concurrent runs of the same job; define behavior when a scheduled run overlaps an active run.
- Show next run, last run, and last result.
- Consider file-change-triggered sync and externally triggered runs (webhook/CLI) as later features, after secure design.
- Phone-only controls from FolderSync (charging state, Wi-Fi state) do not directly apply to a stationary Pi service; do not treat them as required parity.

### 3.3 UI and administration

#### Information architecture and navigation

The owner wants the app organized around a left-side hamburger navigation with these sections, in this order:

1. **Dashboard** — overall view of configured syncs and current/recent sync activity.
2. **Cink** — configure and manage sync operations (the jobs/folder-pair layer), including run controls and schedules.
3. **Cink Directories** — configure and manage the directories/folders that jobs use as their source and destination locations. Provide clear folder selection and show which mounts or source locations are available.
4. **Cink Source** — configure source endpoints and their authentication, such as local, SFTP, FTP/FTPS, WebDAV, and future providers. Include connection testing and clear credential status.
5. **Settings** — intentionally blank placeholder for now. Future settings may include notification channels and other app-wide preferences. Do not invent settings functionality in the initial redesign.

The names “Cink”, “Cink Directories”, and “Cink Source” are intentional product labels. Preserve their spelling and capitalization in the UI.

#### Visual and interaction requirements

- Modern, clean, uncluttered interface with a strong visual hierarchy and readable typography.
- **Dark mode is a primary requirement**, not a minor optional polish item. The first view should use a polished dark theme. Keep contrast and text readability high, including disabled, selected, and status states.
- Mobile-friendly at phone widths and usable on tablet/desktop. The hamburger menu should open a compact navigation drawer/overlay on small screens, close after a section is selected, and not obscure page content when closed. On wide screens, navigation may remain expanded as a sidebar.
- Responsive cards/tables/forms: avoid horizontal overflow on phones; convert dense tables into stacked cards or another readable mobile layout.
- Consistent spacing, controls, icon treatment, focus states, hover/pressed states, and status colors across all sections.
- Support keyboard navigation and semantic labels; make drawer open/close and status messages accessible.
- Keep common actions easy to find on mobile and desktop. Use confirmation for destructive actions.
- Settings remains a deliberately empty-state page with a short note that app settings and notification channels will be added later.

#### Existing app capabilities to expose

The owner requests a full UI for actions available in the app, with no login for the initial trusted home-LAN deployment. Anyone who can reach the UI can manage mounted files and app settings, so the port must not be exposed publicly. At minimum, provide:

- Dashboard with active jobs, status, recent activity, failures, and upcoming schedules.
- Job list and create/edit wizard.
- Connection/account management with test-connection action and credential update/removal.
- Remote and mounted-local folder browser/picker.
- Job detail with sync now, analyze, cancel, schedule toggle, duplicate, reset, and delete actions.
- Live or refreshed progress, run history, and detailed logs/errors.
- Settings for app behavior, storage mounts, logging, and backup/restore of configuration.
- Clear validation, confirmation for destructive operations, and accessible responsive layout.
- File manager launch actions: browse, move, copy, rename, paste, delete, and view properties. Limit local operations to Compose-mounted roots; require confirmation for deletion.

Keep the UI's domain concepts distinct: **Sources** are reusable endpoint/authentication configurations; **Directories** are selected paths within a source or mounted local storage; **Cink** jobs connect directories and apply sync direction, filters, schedule, and behavior. If backend APIs do not yet expose these concepts independently, create the UI structure and empty/coming-soon states without pretending unsupported backend functionality is live. Preserve current working API behavior during visual redesign.

### 3.4 Observability and reliability

- Per-run result summary and timestamped logs.
- Useful errors for authentication, network, permissions, quota, unsupported operation, and disk space.
- Retry policy for transient errors, with bounded retries and visible status.
- Resume or safely restart interrupted transfers where backend permits.
- Handle process/container restart without corrupting job state or treating partial files as complete.
- Log rotation and configurable retention.
- Optional notifications are a future decision; the web dashboard is required.

### 3.5 Security and privacy

- Store remote credentials securely; avoid exposing secrets in logs or API responses.
- Restrict local file browsing and writes to explicitly mounted/allowed paths. Do not let UI input escape mount roots through traversal or symlinks.
- UI login is disabled for the initial trusted home-LAN deployment. Anyone who can reach it can manage jobs and mounted files; do not expose its port publicly.
- Use encrypted protocols when available and make insecure FTP's limitations clear.
- Provide a safe configuration backup/restore flow that handles secrets deliberately.

## 4. Storage providers and Seedr

### Initial provider priority

1. Local mounted folders.
2. SFTP, FTP/FTPS, and WebDAV, including Seedr when enabled on the account.
3. Additional standard protocols based on architecture and demand (candidate set: SFTP, FTP/FTPS, WebDAV, SMB, S3-compatible storage).
4. Consumer cloud providers only after their authentication, API, and maintenance costs are assessed.

All protocols above are required for the first usable release if practical. Add other providers when they can be implemented and maintained safely.

Seedr's published support documentation lists FTP, FTPS, SFTP, and WebDAV. Its current guide gives SFTP host `sftp.seedr.cc` on port `2222`, FTP `ftp.seedr.cc`, and WebDAV at `https://dav.seedr.cc`; credentials are Seedr email and password or a dedicated transfer password. Availability depends on the Seedr subscription tier. Confirm current requirements with Seedr before implementation or user-facing setup guidance.

Prefer SFTP as the suggested initial Seedr connection where supported; provide alternatives, including WebDAV when the account plan allows. Do not bake Seedr hostnames or plan assumptions into core sync logic.

## 5. Docker deployment requirements

- Provide a Docker Compose example, image/build instructions, environment configuration, and health check.
- Support ARM64 on Raspberry Pi 4 and document memory/storage expectations.
- Mount host paths into explicit container paths in Compose; the UI selects folders within those mounts, but cannot access unmounted host locations.
- Persist application data separately from user file mounts.
- Document UID/GID and filesystem permissions so the container can read/write intended folders.
- Bind the web UI port to the host in a configurable way. The owner plans internal IP-and-port access.
- Include backup, upgrade, and restore instructions.

## 6. Suggested staged delivery

**Stage 0 — Specification:** Record initial provider list, UI access/authentication, sync semantics, and deletion/conflict defaults. Architecture and threat model are in `Architecture-and-Threat-Model.md`.

**Stage 1 — Useful first release:** Compose deployment on Pi 4; local mounted folders; SFTP, FTP/FTPS, and WebDAV (including Seedr); one-way source-to-destination jobs; reusable connections; manual and scheduled sync; filters; analyze/dry run; progress, history, logs; responsive web UI and basic local file manager.

**Stage 2 — Robust sync engine:** Resume/retry, stronger change detection, source-authoritative conflict copies, restart safety, state reset/backup. Copy keeps destination-only files by default. Per-job Mirror moves matching destination-only files into .cink-trash after a successful scan and transfer phase.

**Stage 3 — Broader FolderSync-inspired behavior:** Two-way sync; additional protocol providers; remote file manager actions; webhooks/CLI; notifications; richer automation. Prioritize based on owner feedback.

This staging is a proposal, not a reduction of the requested overall ambition. Keep a parity checklist and mark each item as planned, in progress, supported, or out of scope with owner agreement.

## 7. Recorded decisions and remaining work

- Required launch protocols: local folders, SFTP, FTP/FTPS, and WebDAV.
- First release sync: one-way source-to-destination; two-way sync may follow later.
- Conflict default: source authoritative; preserve a changed destination file as a conflict copy before replacement, or skip/report if preservation fails.
- Copy keeps destination-only files by default. Per-job Mirror moves matching destination-only files into .cink-trash after a successful scan and transfer phase. File manager deletion is explicit and confirmed.
- UI login: none for now on the trusted home LAN. Do not expose the app publicly.
- File manager: browse, move, copy, rename, paste, delete, and properties.
- Local paths: Compose defines accessible mounts; the UI selects folders within those mounts.
- Schedule timezone: configure through the Docker container timezone.
- Scale: design for large files/libraries using streaming and bounded resource use; measure actual limits on the Pi 4.
- Credentials: use a Docker secret or read-only host secret file for the encryption key. The UI may guide key generation/provisioning, but unattended runs require the key to survive restart and it must be backed up separately from app data.
- UI navigation: hamburger menu with Dashboard, Cink, Cink Directories, Cink Source, and Settings sections.
- UI style: modern and clean, responsive across mobile/tablet/desktop, with a polished dark mode as a high-priority requirement.
- Settings now includes General, User Profile, Notifications, Logs, Theme, and App Details. Authentication and MFA remain planned.
- The next agent owns backend integration and application behavior. Preserve the current UI and coordinate API changes with its existing forms.

Remaining decisions are implementation details for first-run key setup/backup and representative performance targets. Losing the key makes saved credentials unrecoverable, so setup must explain this clearly.

## 8. Reference material

- [FolderSync features](https://foldersync.io/features/) — overview of one-way/two-way sync, conflicts, filters, schedules, providers, logs, file manager, CLI, and webhooks.
- [FolderSync folder-pair actions and configuration](https://foldersync.io/docs/help/v2/folderpairs/) — sync, history, schedule toggle, copy, reset, delete, analyze, filters, webhooks, and related settings.
- [FolderSync syncing behavior](https://foldersync.io/docs/help/syncing/) — comparison and progress concepts.
- [FolderSync scheduling](https://foldersync.io/docs/help/v2/scheduling/) — intervals, advanced schedules, and per-schedule settings.
- [Seedr mount guide](https://support.seedr.cc/pulse/articles/696e1d99ad10377819a5d7f6-how-to-mount-seedr-ftp-sftp-webdav/) — Seedr transfer protocols and connection details; recheck current plan requirements during implementation.

## 9. Prompt for a future AI

> Continue this project from the feature handoff document. The goal is an independent, FolderSync-inspired self-hosted file sync application with a full web UI, running in Docker Compose on a Raspberry Pi 4. The primary use case is scheduled downloads from Seedr to user-selected host folders mounted into the container. The owner wants broad FolderSync feature parity over time, not only a narrow downloader. First inspect the workspace and this document, preserve existing work, identify unresolved decisions, and propose the next concrete implementation step. Do not claim feature parity with FolderSync until each feature is actually implemented and verified.

### 9.1 Prompt for a UI-only agent

> Work only on the frontend UI for this project, following section 3.3 of `FolderSync-Inspired-App-Feature-Documentation.md`. Redesign the existing interface as a modern, clean, mobile-friendly app with a prominent dark mode and a left hamburger navigation for Dashboard, Cink, Cink Directories, Cink Source, and Settings. Settings must be a blank/future-settings placeholder. Keep Sources (reusable endpoint/authentication configurations), Directories (selected paths), and Cink jobs (sync operations) conceptually distinct. Inspect the existing UI and APIs before editing. Preserve current working API-backed actions wherever possible, and use clear empty or coming-soon states where a distinct backend capability is not yet available. Limit changes to frontend files; do not modify backend, database, scheduler, sync behavior, providers, or Docker configuration. When done, report the files changed, the sections/actions implemented, and any backend limitations that constrain the UI.
