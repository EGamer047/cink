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
| React-only serving | All routes | `/ui-config.json`, `/ui/{page}` | Routing tests cover old query links, missing builds and unknown routes. |

React-only retirement follows the [retirement plan](Legacy-UI-Retirement-Plan.md).

## Historical keyboard navigation and workspace tools

[Access controls and shortcut review](Access-Controls-Visual-QA.md) records the latest annotated React and legacy checks, including the global setting, mount access and profile preview.

React and legacy implement the compact workspace tools menu, per-user shortcut configuration and keyboard navigation. [Visual QA](Shortcut-Visual-QA.md) records desktop, tablet and mobile checks, evidence and remaining limits. React and legacy smoke tests passed with disposable data. Legacy dark-theme screenshots and exhaustive role-specific visual comparisons remain unverified. No 99% pixel similarity score has been measured.

[Shortcut refinements](Shortcut-Refinements-Visual-QA.md) records the the latest annotations and helper implementation.

## Local verification

From the repository root, run `python -m unittest discover -s tests -v`. In `frontend`, run `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm run build`, `pnpm run lint` and `pnpm run test`. The build writes `app/react-static`.

On Windows, run `node tests/react_ui_smoke.mjs` from the repository root. It creates a temporary database, credential key, media folder and Edge profile and removes them on completion. Set `CINK_SMOKE_EVIDENCE_DIR` to retain screenshots in a chosen directory. Set `CINK_TEST_PYTHON` or `CINK_TEST_EDGE` to override executable paths.

For an isolated local server, configure a disposable `APP_DATA_DIR`, `CREDENTIAL_KEY` and `SYNC_MOUNTS`, build the frontend, then start `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`. React is served at `/ui/dashboard`. Keep the generated key for the lifetime of the disposable data. Application rollback uses the previous artifact and recovery procedure.

## React-only retirement verification

- Python discovery passed 193 tests with 7 skipped. TypeScript, ESLint, 78 Vitest tests and the production build passed.
- A local Docker runtime build passed network-isolated health, React route and shared CSS checks.
- `node tests/react_retirement_ui_smoke.mjs` passed 42 route/theme/viewport combinations with persisted light/dark preferences, keyboard navigation and restricted-role checks.
- [Dashboard screenshots](screenshots/retirement-qa/) use disposable data. The evaluator visually reviewed dark desktop and light tablet/mobile layouts. Full-page and dialog screenshot review remains incomplete.
- `node tests/react_retirement_picker_smoke.mjs` passed source and destination selection. The full React browser smoke passed after a transient tutorial-menu race was handled in the test harness.

## 1.0.7.8 update channel

Settings → App Details and All Settings use the same Updates card. The card
shows checking, failure, current release and available release states.
Signed public GHCR releases include the immutable image reference and Docker
manager guidance. Custom feeds retain update guidance without a verified
image reference. Automated API tests cover registry access failures, invalid
repositories, tampered blobs and signature validation. The isolated browser
smoke test exercises available and current release states. Public package
visibility and a real published release still require owner verification.
