# Completed work and next UI checks

## Completed locally

The latest annotation round was accepted by the user. The changes are in the local build and have not been deployed to staging or production.

| Area | Completed |
| --- | --- |
| Restricted settings | Separate User Profile and Theme tabs. Theme and accent choices are saved per user. |
| Shared controls | Smaller sidebar corner radius, matching header search icon size, responsive search visibility and centered directory selector arrows. |
| Job details | Compact notification labels and autosave with a blocking wait dialog and rollback on failure. Compact configuration history cards show formatted changes and respect General date/time settings. |
| Dashboard and search | Activity center includes run history without a duplicate History action. Compact responsive history table, grouped search with independently scrolling results. |
| Sync wizard and editor | Rich directory selectors with protocol icons, paths, badges and sorting; responsive steps; review and validation improvements. Template save dialog, toast, prefilled directories and role-restricted delete confirmation. |
| Run details | Separate run-log popup and formatted analysis actions distinguish proposed removals from completed actions. Destination space metrics are grouped. |
| Settings | Shared recovery holding dialog, compact token action, aligned diagnostic cards and formatted app details. |

Latest verification included frontend lint, TypeScript and production build, isolated React/legacy browser smoke, and 171 backend tests with 7 skipped. The user accepted the latest visible annotations. Acceptance does not cover every state or theme. See [profile and controls review](UI-Review-Profile-and-Controls.md) and [operations UI review](UI-Parity-Review-Templates.md) for evidence and limits.

## Implemented features still worth testing

These are suggested hands-on checks. Some have automated coverage, and some surrounding screens were annotated. The specific states below still need acceptance evidence.

| Priority | Feature and location | Suggested check | Existing evidence |
| --- | --- | --- | --- |
| High | Conflict browser, Dashboard | Scan a local destination with a disposable conflict copy. Review and cancel restore, then restore and verify the current file is preserved. Check empty and scan-limit states. | Backend tests and source review; populated browser acceptance open. |
| High | Recovery browser, Dashboard | Use a disposable Mirror run with Trash contents. Browse nested folders, cancel and confirm restore, and check collision errors. | Recovery API tested; populated restore UI needs review. |
| High | Job dependencies, Sync operations → job details → Run after another job | Save a preceding job, check cycle rejection, and verify an enabled dependent job after a disposable successful run. | Backend dependency tests; full UI flow open. |
| High | File filter tester, Advanced form → File filters | Test included and excluded paths, size/age limits and invalid values. Confirm the explanation matches the rules. | Backend filter tests; interactive acceptance open. |
| High | Folder monitoring, Advanced form and job details | Enable local monitoring on a disposable source. Change a file and inspect pending, reconciliation and error states. | Monitoring backend tests; populated UI open. |
| Medium | Failure guidance, failed run details | Open a failed disposable run and check suggested checks and fallback for an unknown failure. | Source and backend coverage; visual states open. |
| Medium | Scheduling and transfer controls, Advanced form | Check queue priority, parallel transfers, verification, scheduled bandwidth limits, retention warnings and cancellation using disposable jobs. | Backend tests exist; combined UI acceptance open. |
| Medium | Automation tokens, Settings → App details | Verify one-time reveal, scope and job restrictions, expiry, revoke and MFA-required variants. | Create/revoke smoke passed; scope and MFA variants remain. |
| Medium | Notification delivery history, Settings → Notifications | Use a local test provider to check delivery, retry, failure and redaction. | Backend retry tests; populated UI remains open. |
| Medium | Diagnostics and storage | Test multiple mounts, unavailable storage, long names, redacted export and narrow layouts in both Settings contexts. | Diagnostics smoke passed; exceptional states remain. |
| Medium | Search and directory selection | Check empty/error states, keyboard navigation, long paths and remote protocol badges with isolated fixtures. | Populated search, scrolling and selector geometry tested. |
| Medium | Backup recovery and account security | Restore into a fresh disposable installation. Check wrong password, focus return, MFA recovery and restricted-account behavior. | Backup setup/dialog and MFA smoke passed; full restore acceptance remains. |
| Lower | Dashboard charts, file manager and remote sources | Check populated charts, file preview/edit/cancel, remote browsing and SSH trust with disposable fixtures. | Existing smoke covers selected paths; full browser acceptance remains. |

Use disposable databases and folders for write, restore, sync and failure tests. Remote provider checks need isolated provider fixtures. Review applicable screens at desktop, tablet and mobile widths and in both light and dark themes.

Additional browser results and remaining verification are recorded in [Phase 2 UI QA](Cink-UI-QA-Phase2-20261223.md).

[Responsive and accessibility review](Cink-Responsive-Accessibility-QA-20261223.md) records the latest light/dark and mobile checks. Full legacy comparison is excluded from this review at the user's request.
