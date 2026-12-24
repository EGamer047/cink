# Shortcut and access-control visual QA

The following annotations correspond to the latest browser review. Verify using desktop and tablet layouts in both themes with disposable data.

| Annotation | Change to verify |
| --- | --- |
| 1–2 | Remote source Test connection uses a connection icon. |
| 3 | Directory File Manager explanation appears in an informational card. |
| 4–5 | All access dialogs show the protected-account explanation in an informational card, including the reason for retaining access. |
| 6 | Divider and heading spacing is consistent in access dialogs. |
| 7 | The current account displays a themed, non-interactive shield. |
| 8 | Compare local file contents appears at the bottom of Destinations. |
| 9 | Shortcut keycaps and separators align. |
| 10–11 | Shortcut editor captures a single readable combination and keeps its controls aligned. |
| 12 | Held modifier and letter prefixes can trigger multiple actions without being released. |
| 13 | Two helper concepts are available in both themes for selection. The helper is awaiting design approval. |
| 14 | Capturing another combination replaces the previous one. |

The mockups are in [HTML](mockups/shortcut-helper.html) and [PNG](mockups/shortcut-helper.png).

## Verification

- Isolated React and legacy checks passed in light and dark themes at 900 px. Checks covered access cards, shield, resource action ordering, settings confirmation and reset, profile image, and held-key capture and reuse. The React wizard was checked for destination-step placement and advanced-form propagation.
- React and legacy browser smoke checks passed. Legacy held-prefix playback and capture replacement were checked separately.
- Python passed 193 tests with 7 skipped. TypeScript, ESLint, 78 Vitest tests and the production build passed.
- The latest revision has no measured 99% pixel similarity score. Latest visual review did not repeat the full responsive-width matrix.
