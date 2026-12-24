# Shortcut and access-control visual QA

The following annotations correspond to the latest browser review. Verify using desktop and tablet layouts in both themes with disposable data.

| Annotation | Change to verify |
| --- | --- |
| 1Ã¢â‚¬â€œ2 | Remote source Test connection uses a connection icon. |
| 3 | Directory File Manager explanation appears in an informational card. |
| 4Ã¢â‚¬â€œ5 | All access dialogs show the protected-account explanation in an informational card, including the reason for retaining access. |
| 6 | Divider and heading spacing is consistent in access dialogs. |
| 7 | The current account displays a themed, non-interactive shield. |
| 8 | Compare local file contents appears at the bottom of Destinations. |
| 9 | Shortcut keycaps and separators align. |
| 10Ã¢â‚¬â€œ11 | Shortcut editor captures a single readable combination and keeps its controls aligned. |
| 12 | Held modifier and letter prefixes can trigger multiple actions without being released. |
| 13 | Two helper concepts are available in both themes for selection. The helper is awaiting design approval. |
| 14 | Capturing another combination replaces the previous one. |

The mockups are in [HTML](mockups/shortcut-helper.html) and [PNG](mockups/shortcut-helper.png).

## Verification

- Isolated React and legacy checks passed in light and dark themes at 900 px. Checks covered access cards, shield, resource action ordering, settings confirmation and reset, profile image, and held-key capture and reuse. The React wizard was checked for destination-step placement and advanced-form propagation.
- React and legacy browser smoke checks passed. Legacy held-prefix playback and capture replacement were checked separately.
- Python passed 193 tests with 7 skipped. TypeScript, ESLint, 78 Vitest tests and the production build passed.
- The latest revision has no measured 99% pixel similarity score. Latest visual review did not repeat the full responsive-width matrix.


## Follow-up annotations

| Annotation | Change |
| --- | --- |
| 1 | Reduced the space below the access dialog header and divider. |
| 2 | Restored the local file comparison explanation below the Destinations switch. |
| 3Ã¢â‚¬â€œ4 | Aligned shortcut keycaps and separators on the same row. |
| 5 | Captured shifted number-row keys by physical key, including Ctrl+Shift+3. |
| 6 | Corrected shifted number capture so custom shortcuts pass server validation. |
| Option A | Added the delayed inline contextual shortcut hint with commas between action labels. |

## Follow-up verification

- React and legacy were checked on disposable instances in light and dark themes at 900 px for the annotated controls. The React sync wizard showed the comparison explanation on Destinations.
- Held-prefix hints and shifted number capture were tested in both interfaces and themes. Ctrl+Shift+3 saved successfully. The inline hint wraps without overlapping its prefix at approximately 780 px.
- The active form supplies the hint actions. Commas separate the action labels. The full responsive matrix and 99% pixel similarity remain unmeasured for this revision.
- TypeScript, ESLint, 78 Vitest tests, the production build, five targeted Python shortcut tests and React/legacy browser smoke passed.

## Held-prefix navigation follow-up

- React shortcut navigation keeps the workspace mounted across routes, allowing a held letter prefix to trigger successive actions.
- The hint lists all matching actions and wraps after three items per row. Modifier prefixes can also show the remaining key combination.
- Independent isolated React checks passed 12 helper combinations across light/dark, 1440/900 px and 1/3/6 matches. Held S+1, S+2 and S+3 navigation passed in all four theme/width combinations. Browser back/forward and onboarding after key release passed.
- TypeScript, ESLint, 78 Vitest tests, production build and React/legacy browser smoke passed. No 99% pixel similarity score was measured.


## Compact, page-specific hints

- Prefixes display a plus separator. React hints show global actions and actions for the current route, with focused-item actions restricted to available controls.
- Form actions retain their existing behavior and use compact, aligned key and label groups.
- Independent React visual QA passed 18 combinations across light/dark, 1440/900/768 px and Sync/Sources/Settings, plus four explicit cross-page binding checks. Pixel similarity was not measured.

- Full React/legacy browser smoke passed with keyboard focus diagnostics enabled. Earlier runs intermittently timed out during simulated shortcut capture; a focused reproduction passed.
