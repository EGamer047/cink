# Access controls and shortcut review

The UI reviewer compared React and legacy using isolated data in light and dark themes at 900 px. The following results refer to the annotated routes.

| Comment | Route and state | Result |
| --- | --- | --- |
| 1 | Sources, populated | Edit, Remove, Test connection and Access controls use named icon buttons in that order. |
| 2 | Access dialog, populated users | Names, avatars and role badges align in compact rows. |
| 3 | Directories, populated | Edit, Remove and Access controls use matching icon buttons. |
| 4 | Settings, General | Resource access switch appears above critical-action verification. Disabling asks for confirmation and removes stored rules. |
| 5 | Access dialog | The note explains automatic inclusion of the saving account. |
| 6 | Access dialog | The current account is checked and disabled. Other authorized managers can remove it. |
| 7 | Access dialog | Reduced spacing below the header divider. |
| 8 | Job, directory, source and mount access | Shared editor and styling apply throughout. |
| 9, 14 | Sync run history | Isolated login tests verify new runs created after restriction are hidden from excluded users. Orphan history is limited to eligible administrators while controls are enabled. |
| 10 | Settings, Profile | Profile preview has a fixed square size and remains visible. |
| 11 | Directory access | Explains that general users access directories through File Manager. |
| 12 | Directories, mounted storage | Access controls apply to the entire mount and its descendants. |
| 13 | New sync job, Review | Compare local file contents is available and carries through to the advanced form. Legacy uses the full form. |

Keyboard shortcuts support sequential modifier taps and held chords. The editor displays `+` for held keys and `then` for successive steps. Browser and operating-system reserved shortcuts may be intercepted.

The full React/legacy Edge smoke test and the focused legacy shortcut smoke test passed using disposable databases. The focused check covered a tapped modifier sequence in a text field, a held chord and two-step navigation.
