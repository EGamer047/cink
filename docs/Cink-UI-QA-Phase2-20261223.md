# Additional UI verification — 23 December 2026

The in-app browser was used with disposable fixtures. Security and notification tests used a separate local Cink installation. Scores are the evaluator's desktop visual assessments, not a certification of 99% parity.

| Check | Outcome | UI assessment |
| --- | --- | --- |
| Recovery restore and collision | Nested restore succeeded; existing destination was protected. | 89/100 collision before fix. Row alignment and repeated restore action improved. |
| Dependency cycle | Cycle rejected; previous dependency preserved. | 89/100 before clearer error styling. |
| Schedule, bandwidth and cancellation | Schedule saved then paused. Observed bandwidth limit; cancellation completed. | 95/100 schedule, 96/100 bandwidth. |
| Queue priority | High priority ran before low priority after the active job stopped. All test runs cancelled. | 90/100 before queued status and wrapping fixes. |
| Missing source | Run failed safely; source restored. | 86/100 failure view before improved guidance. |
| Automation tokens | Isolated token created, shown once and revoked. Required fields and expiry validated. | 96/100 validation, 90/100 empty scope before fix. |
| Account security | Forced password change, MFA enrollment, recovery code single use and authenticator login passed. Restricted navigation and settings verified. | 95/100 role, 98/100 navigation, 96/100 settings. |
| Notification delivery | Local test provider returned failure, then succeeded on retry. History recorded attempts without exposing the token. | 96/100 settings, 92/100 history before semantic icon fix. |

The frontend production build, lint and TypeScript passed. The desktop listener restarted after idle with a database backup and reported healthy version 1.0.7.3. Updated history styling is in the build. A light-theme settings screenshot scored 96/100, but the final history row was below the captured viewport.

## Remaining verification

Recheck the updated failure, recovery, queue, token and notification screens against the legacy UI with matching data, theme and viewport. Mobile, tablet, keyboard focus, full legacy comparisons, and actual time-based schedule triggering remain unverified. Do not treat the scores as full parity. Test schedules were paused and no test runs remained active.
