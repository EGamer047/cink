# Cink 1.0.7.4 handover

## Release scope

This release builds on 1.0.7.3. It adds guided, role-aware onboarding and improves synchronization workflows, workspace controls and administrative settings.

## User-facing changes

- Guided tours cover the dashboard, sync operations, directories, sources, file manager, settings and user management where permitted. Users can skip sections or all tours, replay from guided help, and administrators can reset progress.
- Tours use the applicationâ€™s actual components with non-interactive examples when data is absent. Directory navigation waits for page content before assembling steps.
- Sync workflows include a guided wizard, job management actions, dependency and filter controls, conflict review and configuration history.
- File browsing, responsive selection controls, notification panels, settings tabs, pagination and light/dark readability were refined.
- Administrative tools include diagnostics, notification delivery history and scoped automation tokens.

## Verification

Python verification passed 176 tests with 7 skips. Frontend lint, typecheck, 58 unit tests and the production build passed. The complete isolated Edge smoke suite passed. Repeat these checks through the release workflow. Directory and settings tours were checked at desktop and mobile widths, including backward navigation. Use disposable data for sync and destructive checks.

## Deployment and rollback

See [Staging deployment](Staging-Deployment.md). Verify signed release metadata and the immutable image digest. Before updating, wait for active work to finish, back up SQLite and private configuration, retain the matching credential key and previous image, then recreate only the app service. Verify health, version, database integrity and record counts. Restore the previous image and configuration if health fails. Database restoration requires a stopped app and matching key.

## Operational notes

Keep backup passwords for encrypted archives. Do not commit credentials, local data or private configuration. Review the parity matrix for remaining visual checks. No real sync or destructive operation is required for deployment validation.


## Published and deployed

GitHub `main` and tag `v1.0.7.4` contain release commit `39e826b`. The [release workflow](https://github.com/EGamer047/cink/actions/runs/51425060567) succeeded. Staging reports 1.0.7.4 and healthy, with database integrity and record counts verified. Staging uses a local build of the published commit because GHCR access lacked package scope. See the staging deployment record for image and backup identifiers.
