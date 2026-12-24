# Cink 1.0.7.6 quality audit

This register tracks reproducible application defects, fixes and verification against disposable data. The baseline is 1.0.7.5. Tests must use isolated databases, keys and storage mounts.

| ID | Area | Reproduction and expected result | Status |
| --- | --- | --- | --- |
| QA-001 | User management | Enter an incorrect password, then sign in successfully and open User management. The failed-login count returned to zero. Password failure totals now persist across successful logins. | Fixed, targeted tests passed. Existing totals backfill from retained history. |
| QA-002 | Browser test cleanup | Run the React smoke or parity capture repeatedly. Temporary Edge profiles and test data accumulate, and browser child processes can remain after the test exits. Each run should close its own processes and remove its temporary directory. | Fixed. Windows onboarding retest passed and left no matching profiles or headless processes. Full smoke also passed. |
| QA-003 | Login throttling | A successful login cleared the global failure window for other clients. Retain their failures until expiry. | Fixed, targeted regression passed. |
| QA-004 | Directories API | Creating a local directory definition without `path` returned 400. Omitted paths should select the root. | Fixed, independently retested. Traversal still rejected. |
| QA-005 | Provider capabilities | `/api/providers` reported SFTP, SMB and WebDAV as unable to act as destinations despite supported job validation. | Fixed, independently retested. |
| QA-006 | Scheduling | Hourly schedules allowed steps of 24–59, which APScheduler rejects, and ignored the selected hour. | Fixed in both interfaces. All 576 start-hour and step combinations passed independent scheduler retesting. |
| QA-007 | User management | Leave Users open, attempt a bad login from another session, then return. The displayed failure count remained stale until reload. | Fixed. Browser retest passed for focus and manual refresh. |
| QA-008 | Dialog accessibility | Open an Add directory, Add source or Add user dialog with a screen reader. React dialogs lacked an accessible name. | Shared and direct dialogs passed browser checks for accessible names. |
| QA-009 | Protected account actions | Users showed Delete for the original administrator although the API rejects deletion. | Fixed. Browser retest confirmed the protected account has no Delete action. |
| QA-010 | Minute schedules | A 45-minute cron step runs at minutes 00 and 45 each hour, while the summary implied a uniform 45-minute interval. | Fixed. Editors and summaries explain hourly alignment. |
| QA-011 | Settings | Change critical-action verification in All Settings, then open Backups. The backup password dialog retained the previous verification requirement until navigation. | Fixed. Browser retest passed in both directions and matched individual tabs. |
| QA-012 | Settings performance | Open All Settings, then collapse App Details and Logs. Previously opened sections continued polling while collapsed. | Fixed. Browser network retest confirmed polling stops when collapsed and resumes when opened. Unsaved form state is retained. |
| QA-013 | Settings visual parity | Compare General in legacy and React with the same dark theme and preferences. Tab height, divider position, panel width and header wrapping differed. | Fixed and retested at 1440, 900, 390 and 320 px. The 320 px layout retains an extra header row to keep all controls accessible. |
| QA-014 | First-login dialogs | Start a first-login guided tour with an unread release. The What's New dialog can appear while the tour blocks pointer interaction. | Fixed. Release dismissal now precedes the tour. Independent browser retest and full smoke suite passed, including mouse, Escape, refresh and replay. |
| QA-015 | Guided help on mobile | Scroll the workspace while a tutorial is open. The highlighted target and popover can move over the header, and the arrow lacks a border. | Fixed. The workspace stays locked during the tour, while long descriptions can scroll. Arrow borders follow the panel border color. Mobile browser smoke passed. |

Record the route, state, steps, expected and actual behavior, and verification result for each additional defect. Record untested areas and fixture limitations alongside the results.

## Verification coverage

- Checked all seven routes at desktop, tablet and mobile widths using disposable data. Compared Settings section control inventories between All Settings and individual tabs, with paired legacy/React checks of General.
- The Python suite passed 182 tests with 7 skipped. Frontend typecheck, lint and 72 unit tests passed. The full React/legacy browser smoke suite passed, including account actions, dialogs and responsive checks.
- Remote-provider integration tests requiring live services were skipped. Exhaustive side-by-side review of every dialog, populated state, light theme and Windows 95 theme remains outstanding. No live syncs were run.
