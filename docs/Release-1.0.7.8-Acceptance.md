# 1.0.7.8 acceptance and remaining checks

## Scope

1.0.7.8 includes the container update work and account-scoped notification history. The header history, unread state and observed run IDs are scoped to the signed-in account in this browser. Old history without an account ID is not shown. Browser storage remains local to the browser.

1.0.7.7 is the recorded staging and production release. No 1.0.7.8 release, image publication or deployment has been performed. Publishing requires owner authorization.

## Verification

- Backend suite completed with 201 tests run and 7 skipped.
- Frontend 80 tests, TypeScript, lint and production build passed.
- Version check passed with RELEASE_TAG=v1.0.7.8.
- Isolated SFTP, FTP, FTPS and WebDAV fixture checks passed.
- Isolated React browser smoke passed, including account notification separation, read-state isolation, responsive widths, themes, keyboard and role checks.

## Remaining owner acceptance

Use an isolated disposable instance and folders for all write, restore and sync checks. Never run these against the local working data.

| Priority | Area | Remaining checks |
| --- | --- | --- |
| High | Recovery and conflicts | Browse nested Trash and conflict copies, cancel and confirm restore, verify the current file is preserved and check collisions, empty and scan-limit states. |
| High | Dependencies | Save a predecessor, reject a cycle and run an enabled dependent job after a disposable successful run. |
| High | File filters | Check included and excluded paths, size and age limits, invalid values and explanations in the tester. |
| High | Folder monitoring | Change a disposable source and inspect pending, reconciliation and error states. |
| Medium | Scheduling and transfers | Check priority, parallel transfers, verification, bandwidth windows, retention warnings and cancellation. |
| Medium | Failure guidance | Inspect suggested checks and the unknown-error fallback in failed run details. |
| Medium | Automation tokens | Check one-time reveal, scopes, job restrictions, expiry, revocation and MFA-required flows. |
| Medium | Notification delivery | Check populated delivery, retry, failure and redaction using a local test provider. Confirm each account sees only its own header notifications. |
| Medium | Diagnostics and storage | Check multiple mounts, unavailable storage, long names and redacted exports in All Settings and individual tabs. |
| Medium | Search and directory selection | Check empty/error states, keyboard navigation, long paths and remote protocol badges. |
| Medium | Backup and account security | Restore into a fresh disposable installation, check wrong passwords, focus return, MFA recovery and restricted accounts. |
| Medium | Mobile Settings | Review populated delivery and archive rows, wrapping and contrast in light and dark themes. |
| Lower | Dashboard, files and sources | Review populated charts, preview/edit/cancel, remote browsing and SSH trust. |
| Lower | Accessibility | Check other dialog and menu focus, screen-reader announcements, zoom, measured contrast, small chart labels and wrapped directory actions. |

Review applicable routes at desktop, tablet and mobile widths in both themes. Record evidence and move NexTask cards through Testing, Accepted, Ready for release and Shipped only when the corresponding acceptance or publication has occurred.

## Future scope

NexTask #53 proposes managing multiple sync instances from one application. Requirements and acceptance criteria need owner direction before implementation. It is outside 1.0.7.8.
