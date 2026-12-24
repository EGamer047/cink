# Shortcut navigation visual QA

## Follow-up layout and defaults review

The editor now uses a wider two-pane layout, with the action list beside the capture instructions and controls. The pane stacks at narrow tablet widths. Notifications and tutorial panels replace the Workspace tools menu when opened. The header trigger now uses an ellipsis.

The independent disposable browser review checked desktop, tablet and mobile layouts, focus restoration, conflicts, menu dismissal, role restrictions and preference upgrades. Focused sync-job shortcuts were checked in React and legacy without executing a sync or deletion. File selection, properties and rename shortcuts passed in both interfaces without modifying files. [Before](mockups/shortcut-qa-followup/edit-before-1440.png), [updated editor](mockups/shortcut-qa-followup/edit-after-1440.png), [legacy tablet editor](mockups/shortcut-qa-followup/legacy-edit-900.png).

The expanded set has 54 default bindings. [Keyboard shortcuts](Keyboard-Shortcuts.md) lists them and explains contextual actions. Existing custom bindings are preserved, with conflicting newly introduced defaults left unassigned.

## Scope and environment

Independent review of the compact header menu and keyboard configuration dialog against the supplied light and dark reference images. A fresh SQLite database, credential key, storage mount, account and headless Edge profile were created for each run. No live sync or production data was used.

The review used 1440 × 900, 900 × 900 and 390 × 900 viewports. The React menu and dialog were captured in both themes at desktop and tablet widths. Mobile was checked in both themes for the menu and absence of configuration. The legacy fallback was checked at the same widths in the light theme.

## Findings and verification

| Control and reproduction | Result |
| --- | --- |
| Open Workspace tools on Dashboard at 1440 and 900 | Pass. Seven actions appear in the compact list, with search shortcut hint, account actions and separator. [Dark](mockups/shortcut-qa/menu-1440-dark.png), [light](mockups/shortcut-qa/menu-1440-light.png), [tablet](mockups/shortcut-qa/menu-900-light.png). |
| Open the menu at 390 | Pass. Configure shortcuts is hidden, and the remaining actions fit within the viewport. [Dark](mockups/shortcut-qa/menu-390-dark.png), [light](mockups/shortcut-qa/menu-390-light.png). |
| Open Configure shortcuts at desktop and tablet | Pass for the reviewed layout. Dialog title, description, search, category tabs, grouped rows, keycaps, Edit and footer are present. Widths measured 720px dark and 640px light. [Dark](mockups/shortcut-qa/dialog-1440-dark.png), [light](mockups/shortcut-qa/dialog-1440-light.png), [tablet dark](mockups/shortcut-qa/dialog-900-dark.png), [tablet light](mockups/shortcut-qa/dialog-900-light.png). |
| Compare dialog styling to reference | Initial 960px dialog, blurred backdrop, lowercase keycaps and wrapped footer were corrected and recaptured. Final buttons fit one row and backdrop remains sharp. Cink theme tokens and actual available actions are retained. Reference includes manual sync and pause actions that are not bound in this implementation. |
| Open menu using keyboard, press Down and Escape | Pass. Opening focuses search, Down moves to tutorial, and Escape closes. Dialog Escape closes after leaving any key capture. |
| Edit Dashboard and enter N | Pass. Conflict warning identifies the existing Add new sync job binding. The full smoke test separately verifies duplicate G D rejection, saving Ctrl+Shift+J, reload, invoking search and resetting defaults. |
| Open notifications and tutorial from the React menu | Pass. Nested panels open and Escape dismisses them. Theme switch updates the theme and User profile opens Settings Profile. |
| Repeat menu and dialog in legacy | Pass for opening, closing and layout at desktop/tablet. Configuration hidden at mobile. Nested notifications and help, theme switching and profile navigation passed. [Menu](mockups/shortcut-qa/legacy-menu-1440.png), [dialog](mockups/shortcut-qa/legacy-dialog-1440.png), [tablet dialog](mockups/shortcut-qa/legacy-dialog-900.png), [mobile menu](mockups/shortcut-qa/legacy-menu-390.png). |

## Reproduction

Run `node tests/shortcut_ui_review.mjs` from the repository root with Python, Node and Microsoft Edge available. The script creates a disposable installation and writes screenshots to `docs/mockups/shortcut-qa/`. Run `node tests/react_ui_smoke.mjs` for the wider regression suite. Build the frontend first.

## Limits

No pixel-based 99% similarity score was measured. Reference images have different viewport dimensions and example actions. Legacy dark-theme screenshots and exhaustive role-specific visual comparisons remain unverified. The focused review covers menu opening and selected interactions, with broader regression coverage supplied by the smoke suite.
