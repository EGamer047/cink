# Operations improvements

This development batch adds operational tools to the React workspace and the existing Python backend. The legacy UI remains available. These changes are local and require a build and acceptance review before deployment.

The database migrates to schema 23 on startup. Take a verified backup and retain the matching credential key before upgrading. Older application builds reject the newer schema.

## Verify in a disposable installation

Build the frontend with `pnpm run build` in `frontend`. Follow [the isolated server instructions](React-Parity-Matrix.md) and use temporary mounts and credentials.

* On Dashboard, open Activity center and filter run history. Open a run and expand its execution timeline. Job health highlights consecutive failures.
* Open workspace search with Ctrl+K or the search button. Search for a job, saved directory, source or run status. Directory and source results follow the current role permissions. Search covers saved metadata, without contacting remote file servers.
* In Sync operations, choose New sync job and follow the guide. The advanced editor can save a personal template with sync settings and selected saved-directory or local-mount references. Credentials and raw paths are excluded. Applying a template preselects available folders; missing references require a new selection. Older settings-only templates remain usable.
* Open job details to configure a preceding job, notification preferences and review configuration changes. A successful full sync triggers enabled dependent jobs. Analysis and individual retries do not trigger dependencies. Cycles are rejected. Existing schedules continue to apply independently.
* Test sample paths in the editor’s file filter tester. Analyze a disposable job and filter the retained per-file decisions in run details.
* Recovery browser lists recent local Mirror runs with available Trash folders. Restoration requires confirmation and rejects collisions. Conflict browser scans a selected local destination on request. Restoring a preserved version retains the current file as a new conflict copy.
* In Settings → App details, run diagnostics and export the redacted report. Create an automation token only when needed. The token is shown once and expires on the selected date.
* In Settings → Notifications, review delivery history. Network failures receive one retry. Job details can override the global event selection.

## Verification

The local production build produced `index-DU9V-E2T.js`. Type checking, lint, 58 frontend tests and the isolated React/legacy browser smoke test passed. The Python suite passed 167 tests with 7 skips before the additional dependency and analysis integration test, which also passed separately.

The browser smoke covers the guided creation flow, search and activity center. Paired visual reviews for the new controls at desktop, tablet and mobile widths remain open.

## Automation API

Administrator-created bearer tokens are accepted only by the integration routes. Send `Authorization: Bearer <token>` over HTTPS. Available scopes are `status:read`, `runs:read` and `jobs:trigger`. Trigger tokens are limited to explicitly selected jobs.

| Method | Route |
| --- | --- |
| GET | `/api/integrations/status` |
| GET | `/api/integrations/runs?limit=20` |
| POST | `/api/integrations/jobs/{id}/trigger` |

Revoke tokens in App details. Token values are stored as hashes. Restoring a database also restores its token records, so review and revoke tokens after recovery if needed.

## Limits

* Analysis retains up to 2,000 decisions per run. Older runs use their retained log entries.
* Recovery browsing covers the latest 100 qualifying local runs and uses the job’s current destination. Remote recovery and conflicts without a recognizable local filename are outside this batch.
* Conflict scans stop after 20,000 files or 200 results. Review the truncation warning before assuming the list is complete.
* Notification delivery currently supports Telegram and Gotify. Email and webhooks remain future work.
* Full visual acceptance of the new controls across themes and viewport sizes remains to be recorded.
