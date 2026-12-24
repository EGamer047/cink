# Sync job access controls

Open a sync job’s **Details → Access controls** as an administrator or network user. New and existing jobs are available to everyone by default. Select roles, individual accounts, or both to restrict a job. Membership in either list grants access.

Network users can restrict general and network accounts. Administrators always retain access to network-managed rules. An administrator can replace any rule and can restrict other administrators. The account saving a restriction retains access to prevent self-lockout. Administrators can restore **Everyone** at any time. Network users cannot change administrator-managed restrictions.

Restrictions apply to job listings, job operations, related run history, search, dashboard results and job-specific recovery controls. Scheduled jobs continue to run. Automation tokens use their explicitly selected job IDs for status and run access as well as triggers.

The database stores restrictions in `job_access`. Deleting a job retains its restriction for historical runs. When access controls are enabled, orphaned run history is limited to administrators who also satisfy the retained policy. Legacy application log messages lack job IDs, so the application log is withheld from a user who has any hidden job. Job run logs remain available for visible jobs.

## Global setting

Access controls default to off on new installations. Enable them in **Settings → General**. Existing installations with restrictions are upgraded with the setting enabled to preserve their rules. Turning the setting off requires confirmation and permanently deletes all job and resource restrictions. Re-enabling starts with unrestricted resources.

The account saving a restriction is always included individually and cannot remove itself. Another authorized manager can remove that account. Selecting a role grants access to every account with that role.

## Directories and sync sources

Open **Access controls** on a saved directory, mounted storage or remote sync source. The same role and account rules apply. General users use File Manager to access directories, so directory restrictions also apply there. Existing and newly created resources are available to everyone until restricted.

Directory restrictions cover the folder and its descendants. Local mount aliases and remote connections to the same protocol, host, port and account are checked against the underlying path. File listings hide restricted entries, direct file operations are denied, and jobs using a restricted path or a parent containing it are unavailable to excluded users. Both source and destination are checked when creating or changing jobs.

The `resource_access` table stores directory, source and mount rules in schema version 28. Remote identities with different hostnames or accounts cannot be reliably identified as the same underlying storage. Use consistent connection identities for shared storage and enforce access at the storage server as well. Transfers already started and scheduled jobs continue after a rule changes.
