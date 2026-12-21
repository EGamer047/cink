# Two-way sync testing · 1.0.5.11

Use two disposable folders with sample files. Keep automatic scheduling off during testing. Create a sync job, select Two-way sync, and choose the folders as source and destination. Use Analyze before Sync now to preview changes.

| Test | Steps | Expected result |
| --- | --- | --- |
| Initial copy | Put a.txt in source and b.txt in destination. Analyze, then sync. | Analyze changes nothing. Both folders contain both files after sync. |
| Source edit | Edit a.txt in source and sync. | Destination receives the edit. |
| Destination edit | Edit b.txt in destination and sync. | Source receives the edit. |
| Conflict | Edit the same file differently on both sides before syncing. | Source version appears on both sides. The destination version is retained as a hidden .cink-conflict-* file. Check run logs for its location. |
| Missing file | Delete a file on one side and sync. | It is restored from the other side. |
| No changes | Run sync again. | Files are skipped and no new copies are made. |
| Folder creation | Add a nested folder and file on either side and sync. | The other side receives the folder and file. |
| Cancel | Start a large transfer and cancel during transfer. | Existing files remain intact. Check the log for any incomplete remote staging file. |
| Remote | Repeat the edit and conflict tests with a writable WebDAV, SFTP or SMB folder. | Changes flow both ways and conflicts are preserved. |
| One-way | Switch to One-way sync and use disposable folders. | Changes copy from source to destination only. |

Two-way sync does not propagate deletions or renames. Hidden files and folders are excluded. Remote verification reads file contents over the network, so large files may take time. FTP and FTPS are supported as one-way sources only. Use separate folders and retain backups while testing.
