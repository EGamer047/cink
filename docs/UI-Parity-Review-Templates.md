# Operations UI parity review

This report includes historical scores and gaps. Later annotation fixes and smoke checks are recorded in [Completed work and next UI checks](Completed-Work-and-Next-UI-Checks.md) and [Profile and control review](UI-Review-Profile-and-Controls.md). Earlier scores do not certify the latest build.

## Latest annotation review

Build index-DUSzMmYE, dark/mint, 1440 × 900 and 390 × 844. Captured React and legacy surfaces using the same disposable instance. A read-only analysis populated history. No actual sync or destructive operation was run. The scores below are provisional judgments of the evidence available, not pixel-match percentages. Consider structure/spacing 30, icons and controls 25, color/contrast 20, responsive layout 15, and interaction 10. Source-only checks are capped at 85. Different controls with no legacy equivalent are compared with adjacent application controls.

| Annotation | Score | Finding |
| --- | ---: | --- |
| 1. Dashboard History action | 98 | Recent activity has Activity center without a duplicate History action. See dashboard bottom. |
| 2. Compact activity header and filter | 97 | Wide dialog shows compact summary and aligned status filter. Filter interaction and failure states need additional review. |
| 3. Activity table and summary | 96 | Desktop columns align and mobile rows stack. Large histories and populated summary cards remain unverified. |
| 4. Search grouping and padding | 96 | Category colors, icons and counts are distinct. Result border and spacing are consistent. Long lists and expanded/collapsed keyboard states remain open. |
| 5. Mobile history | 96 | At 390px, status, time and action remain readable. Long names and pagination need verification. |
| 6. Mobile header search | 97 | Search remains visible alongside other header controls at 390px. Narrower widths and keyboard focus remain open. |
| 7. Directory selector surface | 96 | Selected rows have distinct surfaces, icon, name, path and badge. Remote and long lists remain open. |
| 8. Mobile wizard steps | 96 | Step labels and arrows do not overlap at 390px. Smaller widths and full keyboard traversal remain open. |
| 9. Delete icon alignment | 98 | Final mobile capture shows the delete button aligned with the select. |
| 10. Delete icon styling | 96 | Recognizable trash icon uses the destructive color and matches the action shape. Confirmation and keyboard state remain open. |
| 11. Protocol badges | 93 | Local badge is legible and differentiated. Remote protocol colors are source-reviewed only. |
| 12. Directory sorting | 85 | Natural sorting is source-reviewed. Mixed-case and numeric names need a populated visual check. |
| 13. Selector chevron | 96 | Mobile selected and empty triggers have an aligned chevron in the captured wizard. Expanded state and advanced form need further checks. |
| 14. Space check density | 85 | Source uses tighter spacing and labeled metrics. No live transfer was started, so the rendered preflight card remains unverified. |

Evidence: [dashboard bottom](../.ui-audit/template-review/audit-dashboard-bottom.png), [activity](../.ui-audit/template-review/audit-activity.png), [mobile activity](../.ui-audit/template-review/audit-mobile-activity.png), [search](../.ui-audit/template-review/audit-search.png), [mobile header](../.ui-audit/template-review/audit-mobile-header.png), [mobile wizard](../.ui-audit/template-review/audit-mobile-wizard.png), [template](../.ui-audit/template-review/audit-mobile-template.png), [directories](../.ui-audit/template-review/audit-mobile-directories.png), [React job](../.ui-audit/template-review/audit-job-details.png) and [legacy job](../.ui-audit/template-review/audit-legacy-job.png).

### Previously deferred requests

These have been implemented in the current build. They remain unscored by the visual evaluator pending matched visual review. Functional smoke tests cover notification saving and the log popup.

1. Job notifications should save on toggle with the existing holding UI, suppress duplicate submissions and preserve the previous value on failure.
2. Configuration history should emphasize changes and render structured schedules as readable descriptions.
3. Analysis actions and the run log should move to a separate popup reached by a log icon in Sync operations. Explain proposed versus actual removals when the Mirror safety guard blocks changes.

## Method and limits

Reviewed React source, shared styles and legacy UI references. Captured real React and legacy applications in headless Edge using an isolated temporary data directory and mounted fixture folders. No live sync was run. Desktop captures use 1440 × 900, with additional wizard captures at 900 × 900 and 390 × 844. Screenshots are under `.ui-audit/template-review/`. Settings comparisons use light amber and matching sections in both the individual tab and All Settings. Legacy and React have distinct live resource readings. The wizard is a new workflow compared with the legacy advanced form.

Scores are provisional visual assessments out of 100, weighted typography/spacing 25, controls/icons 25, theme/contrast 20, responsive layout 15 and interaction/focus 15. Unobserved behavior reduces confidence. A score of 99 requires matched legacy/React screenshots and interaction checks across relevant states and themes. New features without a legacy counterpart are compared to analogous controls.

| Screen or control | Score | Evidence and remaining work |
| --- | ---: | --- |
| Sync wizard, details | 99 | Rebuilt dark, gold, light-gold and narrow captures show clearly visible numbered circles and arrows. Tab focused a button and Escape closed the mobile dialog. Mobile dialog has no horizontal overflow. Primary buttons now use the legacy pill shape. Score applies to observed layouts. Full keyboard traversal remains open. |
| Sync wizard, folders | 94 | Source and destination selectors were exercised in the isolated capture flow. Permission-dependent add-directory and missing-folder states need visual review. |
| Sync wizard, review | 97 | Gold/dark/light captures show labeled icon rows and clear Save job action. Mirror warning and narrow review layout need comparison. |
| Save template dialog | 95 | Dark/light capture shows a compact dialog with aligned actions. Toast, validation, keyboard return and unavailable saved folders need visual review. |
| App details | 98 | Latest paired light-amber tab and All Settings captures show corrected card gaps and resource accents. React adds heading icons and larger resource values. |
| Diagnostics | 96 | Dark before/after screenshots show aligned category cards and a separate storage detail row. Multiple mounts, long paths and narrow layouts remain unverified. |
| Global search | 97 | Populated dark screenshot shows distinct kind icons and readable labels after feedback. Empty, loading, error, keyboard navigation and permission-filtered results need visual checks. |
| Activity center / run history | 91 | Source uses wide dialog, responsive table and status colors. Populated screenshots and status pagination need matched capture. |
| Recovery browser | 89 | Source uses shared icon/list/action styles. Populated directory, confirmation and error states remain unverified visually. |
| Conflict browser | 87 | Source uses standard selectors and actions. Results, truncated scan and restore confirmation remain unverified visually. |
| Dashboard job health | 92 | Source uses existing dashboard cards and job actions. Verify attention and empty states with matched screenshots. |
| Job details / dependencies / notifications / revisions | 97 | Populated job detail and legacy screenshots show aligned actions after Failed files correction. Expandable controls share detail surfaces. Verify expanded, permission and save/error states at matching scroll positions. |
| Filter tester | 89 | Source review only. Check include/exclude result and invalid input in advanced form. |
| Automation tokens | 90 | Source uses shared form and compact actions. Verify token reveal, revoke and MFA variants visually. |
| Notification delivery | 98 | Latest empty history captured in both Settings contexts. Source now includes status icons and error reset. Populated and failure states remain unverified visually. |
| Monitoring status | 86 | Source uses plain inline status. Compare active, pending, error and baseline states with existing job details. |
| Backup waiting | 98 | Isolated backup capture confirms existing shared Working dialog. Restore, failure and focus return remain unverified. |

## Annotation review

| Annotation | Result |
| --- | --- |
| Wizard step numbers blend in | Rebuilt dark, gold, light-gold and mobile screenshots show clear accent borders and active fill. Passed observed states. |
| Arrows between steps | Rebuilt screenshots show clear arrows at desktop, tablet and mobile. Passed observed states. |
| Template name appears inline | Dialog captured in dark and light. |
| Save notification appears inside form | Source uses toast. Visual toast capture pending. |
| Template mode and folders | Isolated flow and parent smoke cover selection. Missing-folder warning needs visual check. |
| Backup holding UI differs | Shared wait operation adopted. Visual comparison pending. |
| App details card styling | Dark capture shows shared surfaces and icons. All Settings and full-scroll comparison pending. |

## Evidence

- [Dark wizard](../.ui-audit/template-review/dark-wizard.png)
- [Light wizard](../.ui-audit/template-review/light-wizard.png)
- [Dark review](../.ui-audit/template-review/dark-review.png)
- [Light review](../.ui-audit/template-review/light-review.png)
- [Dark template dialog](../.ui-audit/template-review/dark-template.png)
- [Light template dialog](../.ui-audit/template-review/light-template.png)
- [Dark app details](../.ui-audit/template-review/dark-settings.png)
- [Dark search](../.ui-audit/template-review/dark-search.png)
- [Gold wizard](../.ui-audit/template-review/gold-wizard.png)
- [Light gold wizard](../.ui-audit/template-review/light-gold-wizard.png)
- [Mobile wizard](../.ui-audit/template-review/mobile-light-gold-wizard.png)
- [Tablet wizard](../.ui-audit/template-review/tablet-light-gold-wizard.png)
- [Legacy job form](../.ui-audit/template-review/legacy-job-form.png)
- [Legacy app tab](../.ui-audit/template-review/legacy-settings-app-tab.png) and [React app tab](../.ui-audit/template-review/react-settings-app-tab.png)
- [Legacy All Settings](../.ui-audit/template-review/legacy-settings-all.png) and [React All Settings](../.ui-audit/template-review/react-settings-all.png)
- [Diagnostics before](../.ui-audit/template-review/dark-settings.png) and [after](../.ui-audit/template-review/dark-diagnostics.png)
- [React search](../.ui-audit/template-review/react-search-result.png)
- [React job details](../.ui-audit/template-review/react-job-details.png) and [legacy job details](../.ui-audit/template-review/legacy-job-details.png)
- [React history](../.ui-audit/template-review/react-history.png)
- [Delivery history](../.ui-audit/template-review/react-delivery-history.png) and [All Settings](../.ui-audit/template-review/react-delivery-history-all.png)
- [Backup setup](../.ui-audit/template-review/react-backup-setup.png)

## Feedback loop

## Follow-up verification inventory

This inventory distinguishes earlier captures from outstanding checks. The directory selector mockups are in [Directory selector designs](directory-selector-mockups.html). The newer grouped search, storage metrics and directory selector require a fresh integrated review.

| Area | Previously checked | Still to verify |
| --- | --- | --- |
| Directory selector | Earlier wizard folder selection and template selection smoke | New protocol icons, long paths and tooltips, many results, search, empty results, keyboard selection and Escape, narrow layouts, permission restrictions |
| Global search | Populated results and kind icons | Group expansion and collapse, counts, empty/loading/error states, keyboard and narrow layout |
| Storage | Earlier system resource cards in both Settings contexts | New volume metrics, warning/unknown states, long names, multiple volumes and mobile |
| Wizard | Step indicators, arrows, review and mobile layout | Mirror confirmation, unavailable template folders, full keyboard traversal |
| App details | Paired light-amber tab and All Settings captures | Other themes, full page scroll and permission variants |
| Diagnostics | Category layout and populated desktop screenshot | Multiple mounts, narrow widths, loading and failure |
| Job details | Populated actions and legacy comparison | Expanded dependency, notification and revision states, save/error and permission variants |
| Activity and recovery | History capture and source review | Populated active jobs, recovery and conflict results, confirmation, error and pagination |
| Tokens and delivery | Token source review and empty delivery in both Settings contexts | Token reveal/revoke, MFA, populated delivery and failure states |
| Backup | Shared wait dialog captured with isolated backup | Restore, failure and focus return |
| Monitoring and filter tester | Source review | Populated monitoring states and valid/invalid filter results |

## Directory selector and grouped search review

The integrated build was captured in a disposable instance at 1440 × 900 and 390 × 844. Local directory rows show the icon, name, ellipsized full path and protocol badge. The open list scrolls. The mobile badge stacks below the path.

| Area | Score | Result |
| --- | ---: | --- |
| Directory selector, desktop | 99 | Wizard and advanced form captures show the requested hierarchy and readable path. The advanced form's redundant outer border was flattened and rechecked. Remote protocol icons and long lists remain unverified. |
| Directory selector, mobile | 99 | Final 390px capture shows the empty placeholder on one line, aligned chevron, wrapped paths and stacked badges. Arrow/Enter selection passed in the isolated browser. Remote protocol states remain unverified. |
| Grouped search | 97 | Captured category color, icon, count and result. Multi-group collapse and keyboard checks remain open. |
| Destination space metrics | Pending visual | Source shows labeled metric cards and status colors. The view requires running a transfer, which was not performed. Warning, unknown and mobile states remain open. |

Evidence [desktop list](../.ui-audit/template-review/selector-desktop-open.png), [selected directories](../.ui-audit/template-review/selector-desktop-selected.png), [advanced form](../.ui-audit/template-review/selector-advanced-selected.png), [mobile list](../.ui-audit/template-review/selector-mobile-open.png) and [grouped search](../.ui-audit/template-review/selector-grouped-search.png).

All scores above describe the observed evidence. Outstanding checks remain open until the corresponding states have been reviewed.

The wizard owner received the connector visibility finding. The style owner adjusted the number circles and arrows. Rebuild, capture the same screen with the same data, viewport, theme and preferences, then compare against the matching legacy control. Repeat at desktop, tablet and mobile widths. Review every Settings section in both All Settings and its individual tab. Scores remain provisional until these checks are complete.
