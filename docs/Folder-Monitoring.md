# Local folder monitoring

When a job enables local folder monitoring, Cink Stor uses Watchdog filesystem events
to detect changes and the existing quiet-period setting to debounce syncs. A
full metadata scan establishes the initial baseline and reconciles it every
five minutes. Cink Stor refreshes the baseline when a debounced sync is requested.
Changes during a sync remain eligible for a subsequent run.

If Watchdog is unavailable or its observer cannot start, Cink Stor falls back to
scanning every 15 seconds. Network filesystems may not deliver native events.
On those mounts, reconciliation can delay detection by up to five minutes,
followed by the configured quiet period. Scheduled syncs remain available.
Recursive native watches consume operating-system resources, particularly on
Linux. If watch limits are reached, polling remains available as a fallback.

The watcher uses metadata and configured path patterns. Changes that preserve
both size and modification time may require a manual sync with content checking.
Native events can also cause a sync for changes that ultimately need no copy.
