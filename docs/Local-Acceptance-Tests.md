# Local acceptance tests

Use the existing [Cink instance](http://127.0.0.1:8080/) and your existing account. These checks use local folders only. Do not change credentials, existing jobs, sources, schedules, mounts or application settings. Do not use SFTP, WebDAV, SMB, FTP or any remote connection.

Before testing, confirm the deployed build includes the current changes. The running server does not automatically reload Python changes. A restart must preserve the original process environment, database, credential key and mounts and should wait for active jobs to finish. See `scripts/restart_desktop_when_idle.py` for the existing restart procedure. Do not launch the disposable acceptance server for these checks.

## Prepare isolated local files

1. Choose an existing writable local mount in Files. Create a new uniquely named folder such as `cink-qa-<date>-<unique-id>` within it. Create `source` and `destination` subfolders inside it. Keep all test operations inside this new folder.
2. Put a sample text file in `source` and three different test files in `destination`. Create a new disabled one-way Mirror job targeting only these subfolders. Leave existing jobs untouched.
3. Record the test job name and folder location. Check paths carefully before each action.

## Mirror safeguards

1. Analyze the new job. Review the planned removals. Analysis must not move files.
2. Remove only the sample file in the new test source. Run the new job manually. Expect the empty-source warning and the three destination test files to remain.
3. For the count threshold, the default is 100. In a fresh test folder, create one source file and 101 destination-only disposable files. Analyze and run the new Mirror job. Expect a limit warning and all destination-only files to remain. The source file may be copied before the safeguard triggers. Do not change the server limit for testing.

## Folder monitoring

1. Create a separate disabled local Copy job for the new source and destination. Enable its folder monitoring with a 10-second quiet period. Monitoring may trigger independently of the schedule.
2. After the initial baseline, create or edit a test file. Wait for the quiet period and monitor tick, then check run history and the destination. Make several rapid edits and confirm they are coalesced. See Folder-Monitoring.md for fallback and reconciliation timing.

## Security audit

1. Sign out and sign in using your existing account. Perform a harmless file operation inside the new test folder.
2. While signed in, open [the audit API](http://127.0.0.1:8080/api/security-audit). Confirm action names and status codes appear without passwords, tokens or filenames.
3. Sign out and request the audit API again. Expect HTTP 401. Sign back in normally.

## Encrypted recovery archives

1. In Settings, open Backups. Configure a dedicated backup password distinct from your login password. Keep it securely available for restoration. Legacy SQLite backups require their original credential key.
2. Use Download recovery archive after entering your current password and MFA code if requested. Keep the downloaded `.cink` file private. Confirm the download succeeds and does not open as a plain ZIP.
3. Review the automated backup schedule and retention controls. Change them only if you explicitly want those settings changed. A manual backup creates an archive in the configured backup directory. Scheduled backups use the password configured when enabled.
4. Do not restore on this instance. For restore verification, use a separate disposable fresh installation, configure its backup password, and enter the original backup password from the time the archive was made. Try an incorrect archive password first and confirm rejection, then verify a correct restore and sign-in with the backup account.
5. Password rotation and legacy restore are covered by isolated automated tests. Older archives keep the password used when they were created. Avoid changing the live account password for testing.

## Critical verification for backups

Use `python -m unittest discover -s tests -p test_backup_verification_flag.py -v` to check both flag values and MFA in an isolated database. The test checks password and MFA challenges, one-time recovery codes, encrypted creation and downloads.

On the existing instance, inspect the current setting without changing it. When verification is enabled, backup actions should request the current password and an MFA code if configured. When disabled, creation and download should proceed without a verification dialog. If encrypted backup setup is missing after upgrading, sign out and sign in once to provision it. Keep any downloaded archives private. Avoid restoring on the existing instance.

## Cleanup

Disable the newly created test jobs first. Remove only the new test jobs and uniquely named test folder after verifying their paths. Leave all pre-existing data and settings untouched.

## Automated checks

Run `python -m unittest discover -s tests -v` for isolated backend tests. In `frontend`, run `pnpm run typecheck`, `pnpm run lint`, `pnpm run test` and `pnpm run build`. On Windows, follow [browser smoke tests](../tests/browser-smoke.md) for isolated regression coverage. Automated tests use disposable databases and should never be redirected to the live instance.
