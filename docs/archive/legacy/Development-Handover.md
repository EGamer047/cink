# Cink development handover

## Current baseline

Cink is a self-hosted file synchronization and file management application.
The React and Chakra UI migration is complete from the project owner's
perspective. Release **1.0.7.02** contains the sync-page rendering fix.
The owner is continuing acceptance testing. Keep the legacy interface and
rollback controls available until the owner explicitly approves cleanup.

- Release tag `v1.0.7.02`, commit `2ea43c01b631afbe8d207c88205836a7cd5235fd`.
- Working branch `codex/react-redux-migration`. Verify the current branch,
  remote and working tree before starting. The release was pushed to this
  branch and tag; do not assume it has been merged into `main`.
- [Staging deployment record](../../Staging-Deployment.md) documents the signed
  image digest, verification and private backups. Staging is a separate
  machine. Check live state before any deployment.
- [Deferred cleanup handover](Deferred-Cleanup-Handover.md) is a separate,
  gated task. Do not execute it as part of routine feature work.

## Architecture and ownership

| Area | Location and responsibilities |
| --- | --- |
| Browser | `frontend/src` uses React, TypeScript, Chakra UI, Redux Toolkit and RTK Query. `main.tsx` gates authentication and routes. `workspace/` contains the shell, dashboard, sync operations and editor. `files/`, `settings/` and `auth/` own their workflows. |
| Shared frontend | `api.ts` handles same-origin requests and cache invalidation, `store.ts` holds shared state, `theme.ts` and CSS files provide theme and layout rules. Keep transient forms local and use shared controls where practical. |
| Server | `app/main.py` exposes FastAPI routes and coordinates jobs, scheduling and storage. `app/database.py` owns SQLite migrations; `app/config.py` loads mounts and the credential key. |
| Sync and files | `remote_sync.py`, `remote_write.py`, `two_way.py`, `verification.py`, `checkpoints.py`, `job_queue.py`, `folder_monitor.py`, `file_manager.py` and `storage.py` cover provider operations, state and safety. Review related tests before changing transfer behavior. |
| Security and recovery | `auth.py`, `auth_routes.py`, `security.py`, `maintenance.py`, `backups.py` and `update_client.py` protect sessions, credentials, recovery and updates. Preserve these contracts. |
| Legacy and rollout | `app/static/` holds the legacy UI. `app/ui_rollout.py` controls React routes with `CINK_UI` and `CINK_UI_PAGES`. Shared static assets and PWA behavior may still be used by React. |
| Releases | `app/release_notes.json` supplies dated in-app changelog entries. `.github/workflows/release.yml` tests tagged releases, publishes multi-architecture images and signs metadata. `app/releases.py` verifies metadata. |

## Working on features

1. Inspect the relevant backend schema, routes, security rules, frontend
   components and tests. Inspect legacy behavior when changing an existing
   workflow. Keep the API and database compatible unless the feature requires
   a deliberate, tested migration.
2. Preserve one-to-one UI behavior where applicable. Check empty, loading,
   error, success, cancellation and permission states, dialogs, focus,
   keyboard navigation, responsive layouts, themes and accent colors.
   Settings must work consistently in individual tabs and All Settings.
3. Use disposable data for interactive tests. Never run real syncs,
   destructive file operations or restore tests against live data for QA.
   Keep provider passwords, tokens, MFA secrets and recovery keys out of
   logs, commits, screenshots and browser storage.
4. Add focused tests for regressions and update changelog entries for
   user-visible changes. Record limitations and exact verification steps.
   Follow `AGENTS.md` and the visual QA checklist in
   [UI-Visual-QA-1.0.7.01.md](../../UI-Visual-QA-1.0.7.01.md).

## Build and verify

From the repository root, install Python dependencies with
`python -m pip install -r requirements.txt -r scripts/requirements-local-gateway.txt`
and run `python -m unittest discover -s tests -v`.
In `frontend`, run `pnpm install --frozen-lockfile --ignore-scripts`,
`pnpm run typecheck`, `pnpm run lint`, `pnpm run test` and
`pnpm run build`. The build writes `app/react-static`, which is generated
and ignored by Git. Docker builds it independently.

Use `tests/react_ui_smoke.mjs` with an isolated fixture and Edge for browser
checks. See [React-Parity-Matrix.md](../../React-Parity-Matrix.md) for local
setup and known verification limits. Compare complete pages and dialogs at
desktop, tablet and mobile sizes. Test error handling and real interactions
only in disposable environments. Record untested states honestly.

The 1.0.7.02 release passed frontend type checking, lint, build and 51 tests.
The Python suite ran 139 tests with 7 skipped, including environment-dependent
provider and Windows filesystem cases. Staging health, version, routes,
database integrity and record counts were checked after deployment.
Live visual acceptance of the sync fix remains with the owner.

## Deployment and rollback

Follow [Staging-Deployment.md](../../Staging-Deployment.md). Push the intended
version tag only after tests pass, verify the matching successful workflow
and signed metadata, and deploy the immutable digest. Back up the database,
matching key and Compose configuration securely. Check active work before
recreating only the app. Preserve volumes, mounts and host configuration.
Never delete volumes as part of deployment.

The legacy UI can be selected with `CINK_UI=legacy` and a compatible image.
Recreate the app and verify health and authentication. Restore data only
when necessary, using the matching protected key and verified backup.
