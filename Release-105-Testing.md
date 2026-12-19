# Cink 1.0.5 acceptance tests

Use an isolated Cink instance, disposable source and destination folders, and test credentials. Back up the database and its matching credential key before upgrading. Keep production and unrelated containers untouched.

| Test | How to run | Expected result |
| --- | --- | --- |
| Normal copy | Create a Copy job with several files, including a nested folder. Analyze, then Sync now. Run again. | Analyze changes nothing. The first run copies files; the second skips unchanged files. |
| Retry policy | Edit a job and set maximum attempts to 2 and delay to 2 seconds. Use a disposable remote source and briefly interrupt its connection during a large transfer. | Transient failures retry within the configured limit. Permanent authentication errors fail without repeated attempts. |
| SFTP resume | Start a large SFTP download. Interrupt the test SFTP connection long enough to exhaust retries. Restore it, then retry the failed file from job Details. | The transfer resumes from the saved checkpoint if size and modification time are unchanged. The completed file matches the source. Observe transferred bytes or server traffic to confirm resumption. |
| Changed source | Repeat the previous test, then change the remote file size or modification time before retrying. | The old partial is discarded and the file downloads afresh. Compare the final contents. |
| Cancellation | Cancel an active large sync using the UI. | No incomplete file is published. Existing destination files remain intact. Cancellation removes that transfer's partial. |
| Free space | Set the job's minimum free space above the destination's available space, within the supported range. Start a copy job. | The file is not published, the run fails and Failed files shows a space message. Lower the reserve and retry the file. |
| Individual retry | Cause one file transfer to fail, fix the cause, then open Details → Failed files → Retry file. | Only that file is retried. Successful files and destination-only files are untouched. The failure entry disappears after success. |
| Conflict protection | Copy a file, edit its destination independently, then update its source and sync again. | The source is published and the prior destination version is preserved as a conflict copy. |
| Mirror protection | Enable Mirror on a disposable job with a destination-only file. First cause a transfer failure, then fix it and run again. | The failed run leaves the extra file alone. The successful run moves it into .cink-trash for that run. Recover it manually if desired. |
| Notification history | Perform actions that show success and error toasts. Open the bell, inspect timestamps, mark all read, reload, and clear history. | Toasts still appear normally. The bell shows unread messages, history survives reload in the same browser, and clearing removes entries. |
| Backup and restore | Create a backup and restore it into an isolated instance with the matching key. | Restore succeeds and job settings and failed-file records remain available. An incorrect key is rejected. |

## Try each transfer protocol

1. Prepare a disposable destination and a source containing a small file, a nested folder and a large file (at least 32 MiB). Keep an original copy of the large file for comparison.
2. In **Sync sources**, add the test connection and select **Test connection**. For SFTP verify the host fingerprint. For FTPS and WebDAV use a trusted certificate. SMB requires encryption and signing. For local storage select a mounted source directory instead.
3. In **Sync operations**, create a Copy job from that source to the disposable destination. Leave scheduling off, set simultaneous connections to 1, and set maximum attempts to 1 for the interruption test. Run **Analyze**, then **Sync now**. Compare the destination contents with the originals.
4. For a resume test, use an isolated test connection and interrupt only that provider's network connection during the large transfer. Restore connectivity after the run fails. Open the job's **Details → Failed files → Retry file**. Use the provider's request logs to verify the resumed offset where available. Compare the completed file with the original.
5. Repeat after changing the source file's size or modification time before retrying. The previous partial should be discarded. Cancel a separate active run to verify that the existing destination remains intact and its partial is removed. Cancellation intentionally discards the partial.

| Source | What to check during the retry |
| --- | --- |
| Local mount | Use a disposable removable test mount or simulated I/O failure. A retained partial is read from its saved offset if the source still has the same size and modification time. |
| SFTP | Check server read offsets. A changed host, path, size or modification time invalidates the checkpoint. |
| FTP / explicit FTPS | Check for a `REST` command before `RETR`. If the server rejects restart, Cink starts from zero. The server must provide size and modification time. Plain FTP exposes traffic in transit. |
| SMB | Check the test server's read offsets. Encrypted, signed SMB sessions remain required. |
| WebDAV | Check for a `Range: bytes=…-` request and a matching HTTP 206 response. If the server returns HTTP 200 or 416, Cink starts from zero. The server must supply content length and last-modified metadata. Test a Seedr delivery redirect with the existing approved-host rules. |

If a provider cannot supply the required metadata, the transfer still stages and verifies the file, and retries from zero. A source changed without a detectable size or timestamp change can evade metadata checks. Staged checksums verify the bytes written locally. Partial files live in hidden `.cink-partials` folders beside their destinations. Remove abandoned partials manually only when no transfer is active. These resume tests apply to sync jobs. File Manager operations retain staged verification.

For notification styling, click the bell and confirm the menu stays anchored to it, scrolls with many entries, closes on Escape or an outside click, and works at a narrow window width. Toasts should continue appearing normally.
