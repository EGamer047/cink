# New sync job user guide

Open **Sync operations → New sync job**. The full form lets you choose directories, configure transfers and schedule the job. If your installation opens the guided form, follow **Job details**, **Destinations** and **Review**. Choose **Advanced setting** to open the full form. Saving a job creates its configuration. Check the job and use **Analyze** before running it, especially when using Mirror or changing existing files.

## Direction and directories

| Setting | What it does |
| --- | --- |
| One-way sync | Copies changes from the source to the destination. By default, destination-only files are kept. This is the default direction. |
| Two-way sync | Shares changes between Location A and Location B. A missing file is restored from the other side, so deletions do not propagate. If both versions change, the selected conflict policy chooses the winner and preserves the other version as a hidden conflict copy. Transfers are sequential. |
| Sync job name | Enter a descriptive name, such as `Weekly media backup`. Names may contain up to 100 characters. |
| Source directory / Location A | Choose the saved directory or available local mount to read. The picker shows names, paths and storage types. Search by name or path, then select a result. |
| Destination directory / Location B | Choose where files are written. Local storage, SFTP, SMB and WebDAV can be destinations. Two-way mode requires writable storage on both sides. Other remote connections can be sources for one-way jobs. |
| Add directory | Administrators and network users can add a saved directory from the form. Choose its storage and path in the directory dialog, save it, then check that it appears in the picker. Other users can choose directories available to their account. |

Choose separate locations that do not contain each other. Access depends on your account permissions and the availability of the storage. If a directory is missing, check its connection or mount and ask an administrator about access. Use Tab to move between controls, arrow keys to move through directory results, Enter to select and Escape to close the picker.

One-way sync can replace a destination file when the source changes. For a local destination, Cink Stor preserves a detected destination edit as a conflict copy before replacing it. Review the run details and conflict browser if a conflict is reported. Keep independent backups of important files.

## Sync settings and transfer safety

| Setting | What it does |
| --- | --- |
| Queue priority | Low, Normal (default) or High. Higher priority runs first among waiting jobs. An already running job finishes before the next begins. |
| Simultaneous file transfers | One-way jobs can use 1–4 workers. The default is 1. More workers can increase disk and network load. Mirror removals wait until transfers succeed. Two-way jobs transfer sequentially. |
| Conflict policy | For two-way jobs, choose Prefer Location A, Prefer Location B or Prefer newest file. A is the default. Newest compares modification times and falls back to A when times match or are unavailable. The losing version remains available in Conflict browser. Remote copies require the connection to be available and their recorded conflict history to be retained. |
| Compare local file contents | Off by default. Reads equal-size local files to detect differences even when timestamps match. This adds disk reads. |
| Monitor local source directory | Off by default. Watches a local source for changes and starts a sync after the quiet period. The application checks local directories every 15 seconds. Monitoring works independently of the schedule and is unavailable for two-way jobs. |
| Quiet period in seconds | How long changes should settle before monitoring starts a sync. Default 60 seconds; range 10–86,400. |
| Verify transferred files | On by default. Reads back staged files and compares checksums before publishing them. This adds disk or network reads. Two-way conflict detection also compares existing files. |
| Maximum attempts | One-way transfer attempts before reporting failure. Default 3; range 1–8. |
| Retry delay in seconds | Delay used for retrying a failed one-way transfer. Default 1 second; range 1–60. |
| Minimum free space (MiB) | Reserves space when checking whether a transfer fits. Default 0; range 0–1,048,576. A transfer stops if the file and reserve cannot fit. One MiB is 1,048,576 bytes. |
| Cink Stor Trash retention in days | Zero (default) keeps recovery folders indefinitely. A positive value, up to 3,650 days, allows hourly cleanup to permanently delete expired run folders, including files added to them. Available with one-way jobs and a local destination. |
| Mirror · Remove destination-only files | Off by default. Moves matching destination-only files into `.cink-trash` on a local destination. An empty source can move all matching files. Hidden files, conflict copies and folders stay in place. Analyze first and review the confirmation when saving. Mirror cannot use a remote destination or two-way mode. |

Enabling Trash cleanup prompts for confirmation. Keep retention at zero if you need recovery folders preserved until you review them. Two-way mode has no Mirror, Trash cleanup or monitoring controls.

## Schedule

Leave **Run sync automatically** off for a manual job. Turn it on to display the repeat options. Times use the application time zone shown in the form.

| Repeat | What to enter |
| --- | --- |
| Daily | A time and the weekdays allowed to run. |
| Weekly | A time and the selected weekdays. Select at least one day. |
| Monthly | A day of the month from 1 to 28 and a time. |
| Every few minutes | An interval from 1 to 59 minutes and allowed weekdays. Repeats start at minute 00 each hour. For example, 45 means :00 and :45 each hour. |
| Every few hours | An interval from 1 to 24 hours, a start time and allowed weekdays. Repeats start at the chosen time on each selected day. |
| Advanced cron | Enter five fields in order: minute, hour, day of month, month and day of week. `0 2 * * mon-fri` means 02:00 on weekdays. Check the schedule summary before saving. |

The schedule summary describes the configured timing. An invalid cron expression or interval prevents saving.

## Bandwidth control

Expand **Bandwidth control** to set a normal rate or a scheduled rate. Limits use KiB/s and are shared by the job's parallel transfers. Zero means unlimited. The normal rate applies outside scheduled periods. Both limits are off by default.

Turn on **Scheduled rate** to enter a rate and daily From/Until periods. Add or remove periods using the buttons. You can define up to five periods in the application time zone. Periods cannot overlap or have identical start and end times; a period can cross midnight. Review the timeline and any validation message before saving.

## File filters

Expand **File filters** to narrow the files processed. Filters also apply to destination-only files during Mirror, so review them before enabling removal.

| Setting | What it does |
| --- | --- |
| Include | One relative name or directory pattern per line. A file must match an include pattern when the list is nonempty. For example, `media/*.mkv` matches a relative path under `media`. |
| Exclude | One relative pattern per line. Matching paths are skipped. For example, `*/temporary/*` excludes matching paths. Use forward slashes and avoid absolute paths or `..`. |
| Extensions | Comma-separated extensions such as `mp4, mkv`. Matching ignores case and an initial dot. |
| Minimum / Maximum size | Inclusive size limits in MiB. Leave blank for no limit. |
| Minimum / Maximum age | Inclusive age limits in minutes based on the file's modification time. Leave blank for no limit. A file with missing metadata needed by a rule is skipped. |

Set each minimum at or below its maximum.

## Save, templates and review

**Save sync job** validates the form and saves the configuration. Correct any message shown in the form before trying again. Saving Mirror or enabling Trash cleanup can show a confirmation explaining the effect. **Cancel** closes the form without saving the job.

**Save as template** opens a naming dialog for reusing selected settings and directory references. Enter a template name and choose **Save template**. Templates are available from **Start from template** in the guided form when saved. Review the loaded directories and settings, especially if storage is unavailable. The template stores a subset of settings, so review scheduling, bandwidth, filters and transfer safety in the full form for each new job. Authorized users can delete a selected template in the guided form after confirmation.

The guided form's **Save job** creates a manual job. To schedule it or adjust advanced controls, use **Advanced setting** from Review or edit the saved job. Mirror requires acknowledgement in Review. Inspect the paths and mode, then use **Analyze** to review proposed actions before **Run**. Review the run details for skipped files, errors and conflicts.

## Settings after saving

Open the saved job in **Sync operations** to see its details and actions.

- **Run after another job** lets you select a preceding job and save the dependency. The selected job must succeed before this enabled job runs. Analyses and individual file retries do not trigger it. A disabled job will not run through its dependency, and its own schedule still applies. Choose **None** to remove the dependency.
- **Job notifications** lets you override global event preferences for this job. Turn on the override and select Success, Error, Analyzed or Cancelled. Turn the override off to use the global preferences.
- **Access controls** is available to users who can manage job access. Review the permitted accounts before changing access.
- **Configuration history** shows saved changes where available. **Run log** and recent runs help you inspect results. **Failed files** lists failures and can request a retry for an individual file.

See [Sync job access](Sync-Job-Access.md) for permission details and [Mirror safety](Mirror-Safety.md) for recovery guidance.

## Example setups

**Weekly media copy:** Select One-way sync, choose a media source and a separate backup destination, leave Mirror off, and keep transfer verification on. Enable automatic runs, select Weekly, choose the weekday and time, and review the summary. Add `mp4, mkv` under Extensions if only those types should be copied.

**Local mirror with recovery:** Choose separate local folders, enable Mirror, and leave retention at zero until you decide how long recovery copies should remain. Analyze an example with disposable files before running it. Destination-only matching files move to Cink Stor Trash; setting retention later can permanently remove expired recovery folders.

**Shared folders:** Select Two-way sync and two writable directories. Review the Location A and Location B paths and select the conflict policy for simultaneous changes. Begin with disposable copies and inspect the conflict result before using important files.
## Finding sync jobs

Open **Sync operations** and enter a job name, path, location or destination in **Search sync jobs**. Restricted locations are excluded from search. Clear the search to show all accessible jobs.

Use the pagination controls below the job list to change pages or choose 20, 50 or 100 records per page. Changing the search or page size returns the list to the first page.
