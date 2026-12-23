# Deferred cleanup handover

## Status and authorization

**Deferred.** The owner intends to finish testing the React frontend before
deciding whether to remove legacy migration material. This document is a
handover for a future agent. Do not remove anything until the owner approves
the cleanup and confirms the stabilization period is complete.

Release 1.0.7.02 is the starting point. Verify the actual current release,
branch, deployment and acceptance status before planning changes. Read
[Development-Handover.md](Development-Handover.md),
[Staging-Deployment.md](../../Staging-Deployment.md), `AGENTS.md` and the migration
and parity documents. The legacy fallback remains intentional until approval.

## Preconditions

1. Obtain explicit approval for the cleanup scope and rollback plan.
2. Complete React acceptance across authentication, dashboard, sync operations,
   directories, sources, file manager and settings. Include themes, mobile,
   errors, empty states, keyboard controls, PWA and safe disposable workflows.
3. Record outstanding issues and owner decisions. Verify a known-good legacy
   image digest, matching source commit, protected database backup and
   matching credential key. Rehearse rollback in an isolated deployment.
4. Check for users, deployment scripts, tests and external links that still
   depend on legacy routes or assets. Record the inventory before editing.

## Candidate cleanup work

- Inventory `app/static/` and its HTML, JavaScript and CSS entry points.
  Separate legacy-only files from shared branding, icons, manifest,
  service-worker and installation resources still used by React. Remove only
  files proven unused after dependency and browser checks.
- Review `app/ui_rollout.py`, FastAPI UI routes, `CINK_UI`,
  `CINK_UI_PAGES`, the legacy link and fallback/error-boundary behavior.
  Decide how old links and bookmarks should resolve. Remove rollout switches
  only after the owner accepts losing immediate legacy rollback.
- Review legacy-only tests, smoke fixtures, demo routes, scripts and
  documentation. Preserve useful regression coverage and replace tests that
  currently assert legacy availability with tests for the approved behavior.
  Keep the real backend, authentication, security, recovery and sync tests.
- Review Docker, Compose, PWA caching and build packaging for obsolete
  references. Confirm fresh installs and upgrades serve the React assets
  without relying on generated local files. Preserve shared static assets.
- Review obsolete updater references and old migration guidance separately.
  The stopped staging updater, private configuration backups and old images
  are rollback assets. Their deletion requires a separate retention decision.
  Never delete Docker volumes, credentials, user files or database backups
  as part of source cleanup.

## Verification and delivery

Work on a separate branch. Make small, reviewable changes with an inventory
of removed files and the evidence that each is unused. Run frontend type
checking, lint, tests and build, the full Python suite, isolated browser
smoke tests and a clean Docker build. Verify direct links, refresh, login,
logout, session expiry, service-worker upgrades and recovery behavior.
Exercise representative file and sync operations with disposable data.

Test upgrade and rollback using a compatible prior image and preserved
configuration. If a schema migration is involved, verify restoration on an
isolated copy with its matching key. Obtain approval before deploying
cleanup to staging or production. Record the resulting commit, image digest,
test results, remaining risks and rollback procedure.
