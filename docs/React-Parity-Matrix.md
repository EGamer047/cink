# React migration parity review

Pages remain disabled by default. “Implemented” means a React implementation exists. Workflow acceptance still requires testing with disposable data and review of the listed gaps.

| Legacy feature | React route | API | Status and verification |
| --- | --- | --- | --- |
| Sign-in, MFA, password change, sign-out and expiry | All routes, authentication gate | `auth/*` | Implemented. Browser smoke covers first sign-in and password change. MFA and expiry browser tests remain. |
| Dashboard periods, activity, speed and resources | `/ui/dashboard` | `dashboard`, `status`, `settings/resources` | Implemented. Chart detail and populated data comparison remain. |
| Sync jobs, analysis, cancellation, scheduling and verification | `/ui/sync` | `jobs`, `jobs/{id}/*`, `runs/{id}` | Implemented. Test create/edit, paused schedules, filters and two-way conflicts on disposable folders. |
| Directories and nested source creation | `/ui/directories`, sync editor | `directories`, `connections`, `file-manager/list` | Implemented. Check nested creation and permissions in browser. |
| Remote sources and SSH trust | `/ui/sources` | `connections`, `ssh/*` | Implemented. Remote provider testing requires isolated fixtures. |
| File browsing, operations, transfers, preview and text editing | `/ui/files` | `file-manager/*` | Implemented, including multi-selection and transfer cancellation. Browser acceptance remains. |
| Settings, profile, account and MFA | `/ui/settings` | `settings/*`, `auth/*` | Implemented, including profile images. Complete MFA browser acceptance remains. |
| Notifications and history | `/ui/settings`, workspace header | `settings/notifications/*`, `settings/notification-types` | Implemented. Verify delivery using isolated fixtures. |
| Logs and pagination | `/ui/settings` | `logs`, `logs/runs` | Application and run logs, filtering and 20/50/100 pagination implemented. Browser acceptance remains. |
| Themes and Windows 95 unlock | `/ui/settings` | Browser preferences | Implemented. Visual comparison and keyboard acceptance remain. |
| Backups and recovery | `/ui/settings` | `settings/backups`, `settings/backup`, `settings/recovery-export`, `settings/restore` | Implemented. Restore only on a fresh disposable installation; full UI acceptance remains. |
| App details, release notes and PWA | `/ui/settings` | `settings/details`, `changelog`, `/sw.js`, `/manifest.webmanifest` | Implemented. Installation and upgrade testing remain. |
| Page rollback and legacy UI | All routes | `/ui-config.json`, `/ui/{page}` | Automated routing tests and isolated browser smoke. |

The next major change is planned in the [legacy UI retirement plan](Legacy-UI-Retirement-Plan.md). React is the primary interface.

## Keyboard navigation and workspace tools

[Access controls and shortcut review](Access-Controls-Visual-QA.md) records the latest annotated React and legacy checks, including the global setting, mount access and profile preview.

React and legacy implement the compact workspace tools menu, per-user shortcut configuration and keyboard navigation. [Visual QA](Shortcut-Visual-QA.md) records desktop, tablet and mobile checks, evidence and remaining limits. React and legacy smoke tests passed with disposable data. Legacy dark-theme screenshots and exhaustive role-specific visual comparisons remain unverified. No 99% pixel similarity score has been measured.

[Shortcut refinements](Shortcut-Refinements-Visual-QA.md) records the the latest annotations and helper implementation.

## Local verification

From the repository root, run `python -m unittest discover -s tests -v`. In `frontend`, run `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm run build`, `pnpm run lint` and `pnpm run test`. The build writes `app/react-static`.

On Windows, run `node tests/react_ui_smoke.mjs` from the repository root. It creates a temporary database, credential key, media folder and Edge profile and removes them on completion. Set `CINK_SMOKE_EVIDENCE_DIR` to retain screenshots in a chosen directory. Set `CINK_TEST_PYTHON` or `CINK_TEST_EDGE` to override executable paths.

For an isolated local server, configure a disposable `APP_DATA_DIR`, `CREDENTIAL_KEY_FILE` and `SYNC_MOUNTS`, then start `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`. Use `CINK_UI=react` and `CINK_UI_PAGES=dashboard` to test one page. Use `CINK_UI=legacy` for full UI rollback. The legacy page link remains available in the React shell. Restart after changing environment variables.

### Windows desktop example

Run from the repository root after building the frontend. This creates a new disposable data directory and a process-local credential key.

```powershell
$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("cink-test-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path "$testRoot/media", "$testRoot/data", "$testRoot/backups" | Out-Null
$env:APP_DATA_DIR = "$testRoot/data"
$env:CINK_BACKUP_DIR = "$testRoot/backups"
$env:SYNC_MOUNTS = "$testRoot/media"
$env:CREDENTIAL_KEY = python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
$env:CREDENTIAL_KEY_FILE = ""
$env:CINK_UI = "react"
$env:CINK_UI_PAGES = "dashboard"
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000/`. Stop the server and set `$env:CINK_UI = "legacy"` to test full rollback against the same disposable data. Keep the generated key for as long as that data is needed.
