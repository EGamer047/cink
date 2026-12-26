# Remote destinations

The first release supports one-way copies to SFTP, SMB and HTTPS WebDAV. Local and configured remote sources can be used. FTP/FTPS remain available as sources.

## Try it with disposable folders

1. Save a connection with write permission and create an empty destination folder on its server.
2. Add source and destination directories in Cink Stor. Create a sync job using them.
3. Run Analyze, then Sync. Confirm the destination files match the source.
4. Run Sync again. Identical files should be skipped.
5. Edit a destination file independently, then change the source. Sync again. Check the new destination and the preserved `.cink-conflict-*` file in the same folder. The run log maps the original path to the backup.
6. Interrupt or cancel a test upload. The existing destination should remain intact. Check the run log for any remote staging files that need manual cleanup.

## Current limits

- Remote destinations use temporary local staging and a verified remote upload. Allow enough local temporary space for the largest file.
- Remote free space cannot be reliably queried across these protocols. The configured reserve applies to local staging.
- Remote upload resumption, automatic upload retries, Mirror and Trash retention are unavailable. Interrupted uploads can be retried as individual files.
- Existing files are compared by reading their contents. Updates preserve the prior destination in a hidden conflict file.
- For WebDAV connections using the same host, port and account, Cink Stor can use server-side COPY when no bandwidth limit or schedule is configured. It verifies the source and staged copy by reading both. Servers that decline COPY fall back to local staging and upload.
- Server-side COPY may take time to return. Cancellation is checked when the server responds and during verification.
- SFTP and SMB require testing against your own servers and permissions. WebDAV requires PUT, MKCOL, MOVE with overwrite disabled, GET and DELETE permissions.
