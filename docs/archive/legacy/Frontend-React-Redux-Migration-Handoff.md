# React + Redux migration — orchestrator handoff

## Mandate

Migrate the Cink browser UI to React with TypeScript, Redux Toolkit and Chakra UI. Keep FastAPI, SQLite, sync engines, authentication, deployment and public API contracts intact. Rust is outside this phase. Deliver feature parity and a reversible rollout before removing any legacy code.

The future orchestrator should read this document, create a task plan, delegate bounded work to subagents, review and integrate their changes, and run the gates below. If asked to remove this handoff, first preserve its requirements in the orchestrator's task plan and remove only this document once it has been consumed. Do not delete application files as part of that cleanup.

## Baseline and safety

At handoff creation, HEAD was `e707def355f211bfe063c1673101e9bc2b80326d` on main and the working tree contained modified and untracked files. This is NOT proof that the current working application is committed or pushed. The user has assigned a separate agent to publish the baseline. Verify its result before implementation.

1. Run `git status --short --branch`, `git log -5 --oneline`, `git rev-parse HEAD`, and `git branch -vv`. Confirm the intended baseline commit exists on the configured remote using `git ls-remote origin refs/heads/main` when network access permits. Record the exact SHA and branch in the migration plan. If uncommitted work remains, identify its owner and preserve it. Do not stash, commit, discard or publish someone else's changes automatically.
2. Record the baseline test results and UI screenshots using disposable data. Identify any pre-existing failures. Never use production credentials or real sync destinations for tests.
3. Work on a dedicated `codex/react-redux-migration` branch or isolated worktree from the verified baseline. Record the baseline SHA and optional local tag. Do not force-push or rewrite shared history.
4. Protect runtime data independently of Git. Take and verify a Cink recovery archive containing the SQLite database and credential key, store it securely outside Git, and record its location. Preserve Compose project name, volumes, host mounts and secret files. Record the currently deployed image digest and configuration securely. A frontend rollback should require no database restore.

## Architecture

Create a separate `frontend/` package using Vite, React, TypeScript, Redux Toolkit, React Redux and Chakra UI. Pin compatible versions in a lockfile and use the corresponding official documentation. Build static assets for same-origin serving without runtime CDN dependencies.

Use RTK Query for API requests, caching and invalidation. Use Redux slices for shared UI state such as navigation, theme preferences and cross-view notifications. Keep transient form state local. Treat server state as authoritative. Avoid storing credentials, session tokens, MFA secrets or recovery keys in Redux persistence or browser storage. Retain cookie authentication, CSRF protection and existing request headers.

Keep `app/static/` usable and unchanged where possible. Build the new UI into a separate directory and add a small FastAPI serving switch, proposed as `CINK_UI=legacy|react`, defaulting to legacy until parity is approved. The switch must work in Docker and local development. Preserve API, health, manifest and service-worker routes, avoid intercepting API requests with SPA fallback, and support direct links and refresh. Use distinct asset/cache versions and handle service-worker upgrades and rollback without stale bundles or caching authenticated data. Document exact startup commands after implementation.

Use Chakra tokens and components for responsive layout, accessible dialogs, focus management, forms and themes. Preserve dark/light palettes, custom accents and the hidden Windows 95 unlock and styling. Charts must remain readable in all themes. Use existing icons and branding where appropriate.

## Work packages

The orchestrator owns the integration branch, contracts and final gates. Assign disjoint files and agree on interfaces before parallel work.

1. **Discovery and foundation agent** — inventory routes, payloads, legacy screens, browser behavior and dependencies. Create the frontend scaffold, typed API client, Redux store, routing, theme tokens and build scripts. Produce a parity matrix. Coordinate the FastAPI serving switch and Docker build with the integration owner.
2. **Workspace and dashboard agent** — implement navigation, responsive shell, dashboard, charts, resource metrics, network throughput, sync operations and run details. Cover pause, resume, analyze, run and cancellation where supported. Own dashboard and operations components.
3. **File workflows agent** — implement directories, remote sources, local mounted storage, file manager, folder picker and create/edit dialogs. Preserve nested directory creation from sync and source creation from directory workflows, with permission boundaries and confirmation dialogs. Own file and source components.
4. **Settings and identity agent** — implement settings tabs and search, profile, authentication and MFA flows, notification integrations and history, logs and pagination, theme customization and unlock, backups, recovery and app details. Own settings and identity components.
5. **Integration and verification owner** — reconcile shared components and API types, implement serving and container packaging, run security and parity tests, inspect responsive screenshots and exercise rollback. This may be the orchestrator when agent slots are limited.

Start foundation first. After the API and component contracts are agreed, run independent packages in parallel within available slots. Integrate small reviewed commits sequentially. Never let multiple agents edit the same shared store, theme or API files without an assigned owner.

## Parity and verification

Maintain a matrix mapping each legacy feature to its React route, API endpoints, tests and status. Include at least

- Sign-in, sign-out, session expiry, profile, MFA enrollment and recovery flows.
- Dashboard daily and weekly success/failure/in-progress charts, sync speeds and resource metrics.
- Sync creation and editing, scheduling intervals, allowed days, dependencies, pause and resume, two-way sync and verification where supported.
- Local and remote sources, directory browsing, creation, file operations, confirmations and error states.
- Settings, notification tests and history, log filtering and 20/50/100 pagination, backup scheduling, recovery downloads and restore warnings.
- Light/dark/custom themes, Windows 95 unlock, keyboard navigation, mobile and tablet layouts, and PWA installation behavior.

Run existing Python tests with `python -m unittest discover -s tests -v`. Add frontend type checks, lint, unit tests and browser smoke tests. Reuse or adapt `tests/ui_smoke.mjs` as appropriate. Test both UI modes with isolated data, including expired sessions, API failures, invalid form inputs and destructive-action confirmations. Verify Docker build, health checks and same-origin behavior. Compare desktop, tablet and mobile screenshots against legacy. Record commands, results and outstanding gaps. Do not claim parity based solely on a successful build.

## Rollout gates

1. Foundation builds reproducibly and legacy mode still works.
2. Each package passes review and its parity tests. Resolve integration regressions.
3. Run the full test suite and browser checks in both modes. Perform a rollback rehearsal on a disposable deployment.
4. Obtain user approval before making React the default or deploying it. Keep the legacy UI and switch through the agreed stabilization period. Removing legacy code requires a separate decision and a fresh rollback plan.

## Critical failure and complete rollback

Stop rollout immediately for authentication or authorization failures, data loss risk, broken sync/file operations, persistent crashes or unusable core workflows. Capture sanitized logs and the failing build identifier. Avoid starting new syncs and allow active transfers to stop safely before replacing a running instance.

### A. Immediate UI rollback

Once implemented, set `CINK_UI=legacy` in the deployment environment and ensure Compose passes it to the app container. Recreate the app with the last known good compatible image. Verify `/health`, sign-in, the legacy dashboard, directories, settings and a disposable sync. Test a fresh browser session and service-worker cache replacement. Keep the existing data and secret mounts.

### B. Full code and deployment rollback

If the switch or new image is faulty, use the recorded baseline SHA and image digest.

1. Preserve the failing image identifier, logs and current data backup. Do not delete volumes.
2. Prefer redeploying the recorded known-good image digest with the same Compose project, environment, secrets and mounts. Account for any managed Compose override used by the updater. Confirm the resolved image with `docker compose config --images` before recreating the app. Run `docker compose up -d --no-build --force-recreate sync-app`, then inspect `docker compose ps` and `docker compose logs --tail 100 sync-app`. Ensure the selected image is locally available or pull the recorded digest first.
3. If the image is unavailable, create a separate worktree with `git worktree add --detach ../cink-legacy <BASELINE_SHA>` and build the baseline Dockerfile there with a unique tag, for example `docker build -t cink-legacy:baseline ../cink-legacy`. Point the deployment's `CINK_IMAGE` at that tag and verify the resolved Compose configuration and mounts before recreating. Use the actual deployment's Compose files and project name.
4. For source-control rollback, create a rollback branch and revert only migration commits in reverse dependency order with `git revert <COMMIT_SHA>`. For a merge commit inspect its parents and use the appropriate `git revert -m 1 <MERGE_SHA>` only when parent 1 is the intended mainline. Review and test the revert before merging. Do not use `git reset --hard`, force-push, or overwrite unrelated work.
5. Confirm legacy UI, API compatibility, health, authentication and representative safe workflows. Record the rollback SHA, image digest and test results.

### C. Data recovery only if independently necessary

A UI migration should not alter the database schema. If data was damaged or an incompatible schema was introduced, stop the app and preserve the current database, credential key and logs securely before recovery. Verify the pre-migration recovery archive and its matching key. Follow the documented Cink restore procedure on an isolated copy first, then obtain authorization before replacing live data. Never run `docker compose down -v` or delete mounted folders. Validate restored credentials and database integrity before resuming syncs.

## Completion record

Report the parity matrix, test results, known limitations, baseline SHA, migration commits, build and run instructions, deployment switch, and demonstrated rollback results. Keep secrets and user data out of reports and Git.
