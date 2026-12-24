# Cink 1.0.7.01 frontend migration

## Scope and baseline

- Target release 1.0.7.01. Keep the existing backend, sync engines, database, authentication and API contracts.
- Desktop baseline is Cink 1.0.6, `c49f450030defb1599d2773cd3cdef7915c2cc76` on `main`. Both the local tracking reference and a live `git ls-remote origin refs/heads/main` check matched this SHA.
- Work on `codex/react-redux-migration`. Preserve the untracked handoff and the two existing scripts. No staging or production deployment is authorized.
- Retain the existing visual identity and themes. Improve accessibility and responsive behavior where useful.

## Work and review

1. Foundation owns the Vite, TypeScript, Chakra, Redux and API infrastructure.
2. Workspace owns navigation, dashboard and sync operations.
3. File workflows own directories, sources and the file manager.
4. Settings owns identity, settings, logs, themes, notifications and recovery.
5. Integration owns serving, packaging, tests, parity review and rollback rehearsal.

## Desktop rollback

React is now the default for all pages when the build is available. The legacy files remain available. `CINK_UI=legacy` selects the legacy UI everywhere. With `CINK_UI=react`, `CINK_UI_PAGES` accepts a comma-separated list of `dashboard,sync,directories,sources,files,settings` or `all`. Remove a page from the list to restore its legacy implementation, then restart the app. `/?ui=legacy#<page>` opens the legacy page directly. A missing React build also falls back to legacy.

The baseline SHA identifies the original desktop code. Preserve runtime data and secrets separately. A UI rollback requires no database restore. Full code rollback can use a separate worktree at the baseline SHA. No live data is to be replaced during testing.

## Gates

Record the feature parity matrix, Python and frontend test results, browser checks at desktop, tablet and mobile sizes, container build and health checks, and a disposable rollback rehearsal. The user has selected legacy retirement as the next major change. Follow the [retirement plan](Legacy-UI-Retirement-Plan.md) and verify each phase before removing code.

## Local verification record

- Frontend implementation commit `4ffbda7`.
- Python discovery passed 123 tests with 7 skips for unavailable protocol fixtures and Windows filename limitations. The added rollout tests passed separately after the navigation bridge change.
- Frontend production build, TypeScript, ESLint and Vitest passed. Vite reports a roughly 552 kB main JavaScript chunk and an intentional external same-origin PWA script.
- The isolated Edge smoke test passed at 1440, 900 and 390 pixels. It covered initial sign-in, password change, sync creation, MFA enrollment and recovery-code sign-in, session expiry, and legacy fallback.
- The local Docker runtime image built successfully. Network-isolated containers passed health and UI configuration checks in both modes.
- No image was pushed and no staging or production deployment was performed. Detailed workflow acceptance remains listed in [the parity matrix](React-Parity-Matrix.md).

## Visual parity review workflow

Follow the repository guidance in [AGENTS.md](../AGENTS.md) for implementation and tester feedback. Each migrated workflow remains subject to full-page, interaction and responsive comparison against the running legacy UI. Record unresolved differences in the parity matrix and repeat verification after each correction.
