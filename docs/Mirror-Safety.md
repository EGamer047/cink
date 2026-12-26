# Mirror removal safeguard

Mirror stops before moving destination-only files to Cink Stor Trash when the planned removal count exceeds 100. Analyze still reports the plan and the warning. Review the source mount and connection before changing the limit.

Set `CINK_MIRROR_MAX_REMOVALS` in the application container environment to a positive integer to adjust the limit. Recreate the application container after changing the environment. Invalid values fail closed. Raising the limit permits larger automatic removals on subsequent runs.

An empty source, or a source with no eligible files after filters, also blocks removals. This protects against unavailable mounts and incorrect filters. Set `CINK_MIRROR_ALLOW_EMPTY_SOURCE=true` only when intentional empty-source mirroring is required. The removal count limit still applies.

The safeguard applies to Mirror removals, after the transfer phase. It does not prevent ordinary source-to-destination copies or explicit file-manager actions.
