# Bandwidth control concepts

Open [bandwidth-control.html](bandwidth-control.html) in a browser. The page contains four independent interactive proposals with a light/dark theme switch, keyboard-operable controls and live API payload previews.

1. **Inline control** follows the supplied reference with a speed slider, limit switch and compact schedule selector.
2. **Speed presets** provides quick choices, a capacity meter and custom numeric entry.
3. **Daily timeline** highlights the daily scheduled window across a 24-hour scale, including overnight windows.
4. **Rate profiles** separates normal and scheduled limits into two cards with a combined status summary.

## Integration notes

The existing API is per sync job. “Job speed limit” and “Transfer speed” refer to the shared job limit. Unlimited maps to rate_kib=0. An off schedule maps to scheduled_kib=null and empty start/end. A schedule can apply while the normal rate is unlimited. Scheduled zero means unlimited. The time window may cross midnight. The real editor should display the configured application time zone in place of the example UTC.

Slider presets and quick-choice values are illustrative design choices. Custom numeric entry supports the API range of 0–10,485,760 KiB/s. The mockups are static and do not connect to Cink or save changes. No application code is changed.
