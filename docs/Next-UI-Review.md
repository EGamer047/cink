# UI feedback and verification

For the consolidated completion record and remaining hands-on checks, see [Completed work and next UI checks](Completed-Work-and-Next-UI-Checks.md).

The following annotations were implemented in the subsequent change batch. Verification of remaining states is tracked below.

## Job notifications

- Remove the separate Save notifications action.
- Save when the override toggle changes.
- Show the existing holding experience while saving and prevent repeat submissions until it finishes.
- Preserve the previous value and show an error if saving fails.

## Configuration history

- Make the actual changes prominent and easy to scan.
- Format structured values, including schedules, as readable descriptions instead of raw JSON.
- Use the application's existing visual styles.

## Analysis actions and run log

- Move the detailed action/log view out of the crowded run details.
- Add a log-icon action beside the relevant action in Sync operations.
- Open a separate popup for the formatted action and log information.
- Explain outcomes clearly, including the distinction between a proposed removal and an actual removal when a Mirror safety guard blocks changes.

The notification toggle uses the shared holding dialog during saves. The log action opens a separate dialog from the job actions and run details. Configuration changes are displayed as readable values.
