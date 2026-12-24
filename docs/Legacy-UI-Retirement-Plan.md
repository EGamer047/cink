# Legacy UI retirement plan

## Decision and scope

The React workspace is the primary interface. Stop adding features or visual changes to the legacy interface. The next major change retires the legacy interface in stages after verifying React coverage. Keep the backend APIs, database, authentication, sync engine and backup compatibility intact.

This plan authorizes planning only. Removing code, publishing a release and deploying require their own decisions. Historical backup formats called “legacy” are outside the UI retirement scope.

## Phase 1 — Inventory and freeze

- Record the current React routes, roles, settings sections, dialogs, keyboard actions, themes and responsive states. Identify any remaining gaps in the [parity matrix](React-Parity-Matrix.md).
- Freeze legacy-only UI changes except critical security or availability fixes. Develop new features in React and shared backend services.
- Inventory dependencies before deleting files. `app/static/index.html`, `app.js`, `forms.js`, `files.js`, `file-manager.js`, `settings.js`, `users.js`, `auth-ui.js`, `shortcuts.js`, `shortcuts.css` and `ui-bridge.js` are retirement candidates. Confirm their consumers first.
- Preserve or migrate shared assets used by React, including `style.css`, `settings.css`, `file-manager.css`, `users.css`, `pills.css`, `job-access.js/css`, `form-shortcuts.js`, `shortcut-helper.js/css`, theme initialization, icons and PWA assets. Follow actual imports and HTML references.

## Phase 2 — React acceptance

- Exercise dashboard, sync operations, directories, sources, files, settings and user management with admin, network and general accounts on disposable data.
- Verify sign-in, MFA, session expiry, password change, profile, access controls, scheduling, file operations, backup/recovery, notifications, keyboard navigation and shortcut persistence.
- Review light/dark themes and supported desktop, tablet and mobile widths, including empty, loading, error and permission states. Compare against documented behavior and approved designs. Record remaining gaps and obtain acceptance.
- Run Python, TypeScript, lint, unit, browser smoke and container health checks. Use isolated protocol fixtures and disposable storage. Record results and build identifiers.

## Phase 3 — Make React the only served UI

- Remove the legacy selection and fallback paths in `app/ui_rollout.py`, root and `/ui/{page}` handlers, and `/ui-config.json` once consumers have been migrated.
- Replace React error-screen legacy links and `/?ui=legacy` navigation with safe reload/retry and a useful error state. Preserve authenticated API behavior.
- Preserve bookmarks for supported routes and settings sections, including old hash links. Test redirects and unknown paths. Keep a time-limited compatibility redirect for old legacy URLs if needed.
- Require a React build in packaging and startup checks. Test a missing build and stale browser chunks with explicit errors. Remove the rollout environment switches after checking deployment configuration.

## Phase 4 — Remove unused legacy code

- Delete only files proven unused after Phase 3. Move shared scripts and styles into clearly owned React/shared modules as appropriate.
- Remove legacy-only smoke tests, bridge logic and rollout tests after replacing coverage with React routing and regression tests. Keep API and security tests.
- Audit Docker build contexts, packaged assets, service-worker behavior, documentation and CI for stale references. Verify a clean container build and startup.

## Phase 5 — Release readiness

- Run the full isolated test matrix and review screenshots for critical workflows. Confirm navigation, permissions, saved preferences and data compatibility on an upgrade fixture.
- Prepare a release candidate and record known issues. Retain the previous signed application artifact and verified backups for operational recovery. Recovery can restore the previous application version if necessary.
- Obtain separate authorization for release, deployment or merge. Remove temporary compatibility redirects after the agreed observation period.

## Completion criteria

React covers all supported workflows, all active assets have identified owners, no runtime route selects legacy HTML, and the clean build and regression suites pass. Documentation and deployment configuration no longer advertise legacy UI switching. No database migration is expected solely for UI removal.
