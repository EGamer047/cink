# Cink handover — 1.0.6

## Scope

Cink is a self-hosted file synchronization application. This release is the baseline for a future React and Chakra UI migration. The current UI remains plain HTML, CSS and JavaScript. No staging deployment is part of this handover.

## Architecture

- `app/main.py` hosts FastAPI routes, browser security middleware, job execution, scheduling and connection handling.
- `app/database.py` owns SQLite schema and migrations. `app/config.py` loads mount configuration and the credential encryption key.
- `app/remote_sync.py` and `app/remote_write.py` implement remote access and writes for SFTP, FTP/FTPS, WebDAV and SMB. Local paths are restricted to configured mounts.
- `app/two_way.py` handles two-way state and conflicts. `app/verification.py` handles optional verification and progress. Review persistent sync state and interrupted transfers before changing execution logic.
- `app/auth.py`, `app/auth_routes.py` and `app/security.py` cover sessions, MFA and browser request protection. `app/maintenance.py` and `app/backups.py` cover recovery and backups.
- `app/static/index.html` loads the current UI. `app.js` handles navigation, dashboard and run views, `forms.js` handles job and connection forms, and `settings.js` handles settings. Additional modules cover authentication, files, avatars and PWA behavior.
- `app/log_retention.py` limits log growth. `app/release_notes.json` supplies the in-app changelog.

## Migration guidance

Inventory existing API calls and UI states before replacing views. Introduce a React build alongside the existing static UI, using Chakra components and a shared theme for light, dark and accent settings. Start with the shell and navigation, then dashboard, sync forms, directories, sources, file manager and settings. Preserve hash navigation on refresh, responsive layouts, keyboard access, notification dismissal and progress polling. Keep the existing backend API and security behavior stable while migrating.

Preserve cookie-based authentication, MFA and CSRF protection. Never expose stored provider credentials in responses or browser storage. Keep restore warnings clear because restoring replaces the current account with the backup account. Profile uploads require the existing validation.

## Validation

Install Python dependencies with `pip install -r requirements.txt` and run `python -m unittest discover -s tests -v`. Run `node tests/ui_smoke.mjs` for the existing UI checks. Live provider tests require explicit configuration and are normally skipped. Use disposable directories and test accounts for manual sync tests. See `Two-Way-Sync-Testing.md` and `Remote-Destinations-Testing.md`.

## Release and operations

Docker Compose is documented in `README.md`. Keep data, mounts and credential keys outside the repository. A version tag triggers the GitHub release workflow, which tests, builds multi-architecture images in GitHub Container Registry and publishes signed release metadata when its signing secret is configured. Container updates are managed by the operator or container manager. Review `Docker-Updates.md` for the configured update-check options.

The backup time selector mockup in `docs/backup-time-selector-mockup.html` is a design reference. The existing UI smoke test exercises the current vanilla interface and will need replacement or adaptation as React views land.
