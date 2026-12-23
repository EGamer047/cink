# Sync UI test results — 23 December 2026

Tests ran through the desktop in-app browser against Cink 1.0.7.3 using disposable fixtures. Scores are the UI evaluator's visual assessments of the captured desktop views on a 100-point scale. They do not establish full legacy parity across themes, screen sizes or keyboard interactions.

| Case | Result | UI score | Findings |
| --- | --- | ---: | --- |
| 01 Copy | Passed | 95 | Nested files copied and destination-only file remained. |
| 02 Mirror | Passed | 94 | Analysis proposed two removals and the run moved them to Cink Trash. Run selection could show stale status. |
| 03 Empty-source guard | Analysis passed | 95 | Guard blocked removal. A conflicting “would remove” entry was corrected in the UI. No destructive run was started. |
| 04 Two-way | Passed | 95 | Different changes on both sides produced a preserved conflict copy. |
| 05 Filters | Analysis passed | 92 | Included and excluded files were explained. Filter summary alignment and reasons were improved. |
| 06–07 Dependency | Passed | 93 | The dependent job needed to be enabled. After enabling it, the upstream run triggered it. Schedule was paused afterward. Dependency status guidance was improved. |
| 08 Monitoring | Passed | 95 | Renaming a fixture file triggered a successful copy. Monitoring was disabled afterward. |
| 09 Conflict browser | Scan and review passed | 88 initially, 95 after fix | The browser found the preserved copy. Confirmation now identifies the original file and preserved copy separately. Restore was cancelled. |
| 10 SFTP | Passed | 95 initially, 97 after review fix | Verified the loopback SSH fingerprint, tested file access and copied top-level and nested files into Downloads. Review cards now show protocol and path. |
| 11 HTTPS WebDAV | Passed | 95 review, 96 output | Verified TLS and file access, then copied and checked top-level and nested files in Downloads. The same review card improvement applies. |

## Changes and limits

The feedback cycle also improved the wizard steps, run-log status refresh, conflict outcome cards, dependency guidance, and visibility of internal transfer folders. The production frontend build, TypeScript and lint passed. Desktop screenshot scores do not certify 99% parity. Mobile, keyboard, light theme and full side-by-side legacy comparisons remain open.

The SFTP and WebDAV servers were loopback-only and read-only. They were stopped, temporary private keys and credential files removed, and Cink's original certificate configuration restored. The manual QA jobs and source entries remain as test history; their remote endpoints are unavailable. Recreate the provider fixture and update the source settings before rerunning remote cases. No real remote sources were tested.

## Remaining hands-on checks

Use the checklist in [Completed work and next UI checks](Completed-Work-and-Next-UI-Checks.md) for recovery restore/collision, dependency cycle rejection, failure guidance, scheduling and cancellation, token/MFA variants, notification delivery failures, and exceptional diagnostics states. Exercise destructive paths only in an isolated installation or disposable folders.
