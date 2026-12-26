# Cink project handover

## Current project direction

React is the active interface. Legacy feature work is frozen pending the separately scoped retirement plan in [Legacy UI retirement](Legacy-UI-Retirement-Plan.md). Review [React migration status](React-Parity-Matrix.md) and record remaining dependencies before removal.

Shortcut hints support held prefixes and show actions relevant to the current page and available controls. Verify keyboard behavior, compact layout, theme parity and responsive sizing using isolated data. Record results in the shortcut visual QA document.

Update the orchestrator handover when specific owner instructions are not being followed. Update application handovers when finalizing or completing a feature. Notify the user in chat when a GitHub account-selection wait is detected. Releases and staging deployment require separate authorization.

## Start here

This is the operating handover for the next orchestrator. The current release is **1.0.7.4**. See [the release handover](Release-Handover-1.0.7.4.md) and [staging deployment record](Staging-Deployment.md) for current verification and deployment details. The environment notes below describe the previous release. Confirm the current branch, working tree and remote state before changing anything. Historical documents in the archive describe earlier decisions and may be outdated.

## Current environments

* Repository: [EGamer047/cink](https://github.com/EGamer047/cink), private. Release tag `v1.0.7.3` identifies commit `1eedbe10d396157fd1d691e0a787d2b5050fb120`. Release PR #1 merged into `main`; documentation cleanup PR #2 followed. Inspect current `main` before starting work.
* [Release workflow](https://github.com/EGamer047/cink/actions/runs/51145050999) passed test, browser and publish jobs. Signed metadata is on `release-metadata/latest.json`; verify with `release-public.pub` and `app.releases.verify_release` for the expected image repository.
* Windows workspace is `G:\Shenanigan Studios\My Folder Cink`. Local Cink was started at [127.0.0.1:8080](http://127.0.0.1:8080/) with version 1.0.7.3, data in `data/cink-state`, key in `secrets/credential_key` and local media/downloads mounts. Confirm the listener and environment before any restart. Preserve existing data and credentials.
* [Staging](http://192.168.1.116:8080/) on Debian reported healthy at 1.0.7.3 after deployment. Compose project `cink-staging` lives at `/home/armory-user-account/docker/cink-staging`. Three jobs, four connections and four directories were preserved; SQLite integrity passed. The signed GHCR pull was unauthorized, so the deployed image was built locally from the verified release source commit. Local image ID `sha256:12b4ab0b627ee0c008e5a203659b603c8d054077dbef95c50f3497c92a92795f` is not the signed GHCR digest. Backup `pre-deploy-1.0.7.3.sqlite3` and configuration directory `.deploy-backup-20261222T194349Z` were retained. Recheck live state before future deployment.

## Application map

Cink is a self-hosted file synchronization and file management application. FastAPI and SQLite live in `app/`; `app/main.py` wires routes and services, `app/database.py` manages schema, `app/auth*` handles identity and MFA, and `app/backup_crypto.py`, `app/backups.py` and `app/maintenance.py` implement recovery. Local and remote sync, scheduling, safeguards and file operations have separate modules under `app/`. React, TypeScript, Chakra, Redux and Vite live in `frontend/`; the build is served from `app/react-static`. React is the only served UI. Shared styles, scripts and PWA assets remain under `app/static/`. Old UI query links redirect into the React workspace.

The application includes dashboard, sync operations, directories, sources, file manager, settings and role-based user management. General users access dashboard, sync operations, file manager and their own profile. Network users additionally manage directories and sources. Administrators manage all areas and users. Enforce permissions on the server as well as in navigation. Dedicated backup passwords protect recovery archives; retain the password used for each archive.

## Orchestrator working agreement

1. Act as the orchestrator. Delegate implementation, security review, UI work and verification to appropriate sub-agents. Perform work directly when the user specifically asks you to. Give each agent a narrow scope, acceptance criteria, shared-file boundaries and a request to report results. Coordinate overlapping changes and review evidence before integration.
2. Read the user’s request and `AGENTS.md` first. Inspect the repository and live state. Preserve untracked user files, credentials, existing accounts and configured jobs. Do not change staging or publish without authorization for the specific work.
3. Assign a UI implementation agent and an independent UI reviewer for visual changes. Compare React against the corresponding legacy HTML, CSS and JavaScript unless the user approved a change. Review full pages, dialogs, menus, empty/loading/error and permission states, keyboard focus, light/dark themes, and desktop/tablet/mobile sizes. Use identical disposable data, viewport, theme, preferences and scroll position for paired screenshots.
4. Have the reviewer record each annotation separately with route, reproduction steps, expected and actual behavior, screenshots and relevant legacy source. Send findings to the implementation agent. Repeat build, comparison and review until resolved or record remaining gaps in `docs/React-Parity-Matrix.md`. Follow `docs/UI-Visual-QA-1.0.7.01.md`, including every Settings section in All Settings and individual tabs.
5. Review backend authorization and test coverage independently for sensitive changes. Never run real syncs, destructive file operations or restores for visual checks. Use uniquely named disposable local folders and accounts. Do not use existing remote connections for routine tests.
6. Report completed changes, unresolved issues, exact tests and instructions for the user. When publishing is authorized, commit only reviewed files, push the branch, merge the PR into `main` when requested, and verify GitHub’s default page and workflow. Deploy only when authorized.

### UI feedback cycle

1. Give the UI expert the route, feature, user annotations and acceptance criteria. Ask them to inspect the legacy source and capture matched screenshots of both interfaces using disposable data.
2. Have the expert log each discrepancy separately, including viewport, theme, state, reproduction steps and evidence. Send the findings to the implementation agent with ownership of the affected components.
3. Rebuild and repeat the same comparison. Ask the expert to verify each finding and return remaining differences to the implementation agent. Record accepted changes and unresolved gaps in the parity matrix.
4. Provide the user with the build identifier, screenshots when available, and precise manual test steps. Incorporate new feedback into the next review cycle.

## Verification

From the repository root run `python -m unittest discover -s tests -v`. In `frontend/` run `pnpm run typecheck`, `pnpm run lint`, `pnpm run test` and `pnpm run build`. For isolated browser checks follow [browser smoke](../tests/browser-smoke.md). Record results and skips. Follow [local acceptance tests](Local-Acceptance-Tests.md) for disposable manual checks. Avoid resource-heavy concurrent browser profiles on the Windows desktop.

Test role-specific routes and direct URL redirects, MFA enrollment, password reset and disabled-account login behavior, modal backdrop clicks, navigation flicker and avatar persistence. For backups verify encryption and wrong-password rejection; restore only on a separate disposable installation. Preview syncs with Analyze before any disposable run.

## Staging and rollback

See [staging deployment](Staging-Deployment.md) for SSH, Compose and recovery procedure. Before updating, check active runs and file operations, wait for idle, back up SQLite and protected configuration, retain the matching credential key and previous image, and preserve mounts and volumes. Verify the signed release metadata and use an authorized read-only registry login when available. Never print tokens, keys or `.env` contents. If a locally built source image is explicitly chosen, record the source commit and image ID and clearly distinguish it from the signed registry image.

After recreation, verify container health, `/health`, `/openapi.json`, `/ui-config.json`, database integrity and existing record counts. If health fails, restore prior Compose configuration and image; restore database and matching key only if needed with the app stopped. Retain rollback artifacts until acceptance is complete.

## Documentation maintenance

Keep active operational instructions current and link to them from the README. Move superseded material into the archive with a note identifying the replacement and historical context. Preserve files and repair relative links. Record future releases and staging results with dates, provenance and verification status.

## Versioning and changelog for major pull requests

For each substantial feature or cleanup PR, increment the current application version by one in the final numeric component. For example, 1.0.7.6 becomes 1.0.7.7. Check the latest version on main before choosing the next number.

Update the FastAPI version, frontend package version, version-specific smoke assertions and the newest entry in `app/release_notes.json` in the same PR. Describe user-visible changes and relevant compatibility or security behavior. Verify the changelog appears for the new installed version and run `scripts/check_version.py` with the intended release tag in `RELEASE_TAG`.

A version bump and changelog do not publish a release. Obtain separate authorization before creating a release tag, publishing an image or deploying to staging.

## 1.0.7.8 container distribution

The update checker reads signed metadata from the public GHCR package.
The release workflow publishes the versioned image, latest tag and signed
release-metadata artifact. See [Docker updates](../Docker-Updates.md) for
package visibility, signing and upgrade instructions. Publishing a release
and changing package visibility require separate authorization.

## 1.0.7.8 notification history

Header notifications, unread state and observed run tracking now use the signed-in account ID in browser storage. Unattributed legacy history is not displayed. Isolated account-switch and read-state browser checks passed. History remains local to the browser. See [acceptance and remaining checks](Release-1.0.7.8-Acceptance.md). Publication and deployment remain subject to owner authorization.
