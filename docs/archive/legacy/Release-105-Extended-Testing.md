# Cink 1.0.5 extended testing

Use an isolated instance and disposable source and destination folders. Back up the database and matching credential key before upgrading. These checks assume the new build is running.

| Area | How to test | Expected result |
| --- | --- | --- |
| Destination space | Create a Copy job with files to transfer. Set minimum free space above the destination's available space, within the field limit. Run Analyze, then Sync. | Analysis shows the estimate and warning. Sync stops before creating files or removing mirror extras. Restore the reserve afterward. |
| File rules | Add MP4 and TXT files of different sizes and ages. Set extension to mp4 and a minimum size or age. Analyze and sync. | Only matching files transfer. Clear the fields and rerun to include the rest. Unknown required metadata is skipped. |
| Mirror rules | In disposable folders, add a filtered source file and an identically named destination file, plus matching and nonmatching destination-only files. Enable Mirror and Analyze first. | Only matching destination-only files are proposed for removal. The file with a matching source path stays. Sync moves eligible extras into Cink Trash. |
| Bandwidth | Set a low normal KiB/s limit and transfer a large file with parallel transfers enabled. Try a daily scheduled limit covering the current time. | Parallel transfers share the job's limit. A scheduled value of zero is unlimited during that window. Cancel remains available. |
| Priority | Start a slow job, then start low- and high-priority jobs while it runs. | The active job finishes first. High runs before low when both are waiting. Cancelling a waiting job prevents its transfer. |
| Local monitoring | Enable monitoring on a local source. Wait at least 15 seconds for the initial scan. Copy a file in several writes, then stop writing. | Sync starts after the configured quiet period and a subsequent poll. Initial startup establishes a baseline without syncing existing files. Monitoring operates independently of the schedule. |
| Local content comparison | Create equal-size source and destination files with different contents and matching modification times. Enable comparison and Analyze. | The file is planned for transfer. The option adds disk reads. |
| Trash retention | Leave retention at zero for normal use. In a disposable instance, enable retention and mirror a destination-only file. | Recovery folders remain until the retention period expires. The hourly cleanup permanently removes expired recorded run folders, including any manually added contents. |
| Settings persistence | Edit and duplicate a job with rules, bandwidth, priority and monitoring settings, then restart the isolated instance. | Settings survive and the duplicate retains them. |

For network interruption and cancellation tests across providers, see [Release 1.0.5 testing](Release-105-Testing.md).
