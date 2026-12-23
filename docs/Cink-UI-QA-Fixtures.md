# Cink sync UI test fixtures

The disposable fixture set is `Cink-UI-QA-20261223-171517-b34923` under both `data/media` and `data/downloads`. Select the individual case folders as saved directories in Cink. Do not select the entire media or downloads mount for a test job. Existing files outside these new folders were untouched.

| Case | Test |
| --- | --- |
| `01-Copy` | Copy from media to downloads. `destination-only.txt` should remain and nested source files should arrive. |
| `02-Mirror` | Analyze first. Mirror should propose moving the two obsolete destination files to Cink Trash. A disposable run can populate Recovery browser for restore testing. |
| `03-Empty-Source-Guard` | Analyze the empty media source against the populated downloads destination. Check the empty-source safety warning before attempting any Mirror run. |
| `04-Two-Way` | Run an initial two-way sync, then edit the same file differently on both sides and run again. Inspect the preserved conflict copy. |
| `05-Filters` | In Advanced form → File filters, test `include/keep.txt`, `exclude/skip.txt`, extensions, minimum size and age. `large.bin` is 2 MiB and `old.txt` has an older modification time. The `.mkv` and `.jpg` files are synthetic extension samples. |
| `06-Dependency-Stage1` / `07-Dependency-Stage2` | Create job 1 from media `06-Dependency-Stage1` to downloads `06-Dependency-Stage1`. Create job 2 from downloads `06-Dependency-Stage1` to downloads `07-Dependency-Stage2`. In job 2 details, select job 1 under Run after another job. Run job 1 and inspect both histories. |
| `08-Monitoring` | Enable local source monitoring in Advanced form. Edit `watched.txt` in media and check pending changes and the resulting run. |
| `09-Conflicts` | Open Dashboard → Conflict browser and scan a local job whose destination is downloads `09-Conflicts`. Review the seeded conflict copy and cancel or restore it. |

The cases above were subsequently exercised in the in-app browser. The fixtures now contain the results of those runs. See [UI QA results](Cink-UI-QA-Results-20261223.md) for outcomes and limitations. Use Analyze first and verify both paths before running Mirror or restore actions.

Cases 10 and 11 used temporary loopback SFTP and HTTPS WebDAV sources. The services were stopped and the original certificate configuration restored after testing. The saved QA jobs are manual and their remote endpoints are no longer available.
