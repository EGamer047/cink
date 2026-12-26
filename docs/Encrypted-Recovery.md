# Encrypted recovery archives

Configure a dedicated backup password in Settings before creating, downloading
or scheduling backups. It is independent of the owner login password. The
password must contain at least 12 characters and differ from the login password.
When critical-action verification is enabled, setup and changes require the
owner password and MFA when enabled.

New recovery exports and automated backups use the `.cink` format. Restore
with the backup password in effect when the archive was created. The current
installation's owner password and MFA also authorize a restore. Keep historical
backup passwords available after changing or resetting them.

The format encrypts the recovery ZIP with a random AES-256-GCM key. RSA-3072
OAEP wraps that key. The RSA private key is protected by a salted scrypt-derived
key and AES-GCM. Cink Stor stores only the public key and encrypted private key for
scheduled backups. The backup password is never stored. Changing it requires
the old backup password and rotates the RSA key pair. Existing archives still
require their original password, and cannot be recovered if that password is lost.
The configured backup password cannot be reset without the old password.

Backup creation, downloads and backup-password setup and changes respect
the critical-action verification setting. Changing the backup password requires
the old backup password. Restore and changes to the verification setting always
require owner verification.
Login password changes and offline login resets leave the backup password and
scheduled backups unchanged.

Older ZIP recovery archives contain an unencrypted credential key. Downloading
one from Cink Stor wraps it in a new encrypted `.cink` archive using the configured
backup password. The original file on the server remains unchanged and must be
protected separately. Plaintext database-only exports are disabled.

Older installations with a login-password-based envelope must configure the
dedicated backup password before backups can run. Previously created encrypted
archives remain readable using the password originally used to create them.

## Restore on a fresh installation

1. Start a fresh Cink Stor installation and complete the initial owner sign-in and
   mandatory password change. Leave jobs, sources and saved directories empty.
2. Configure a dedicated backup password in Settings. This enables recovery
   controls on the fresh installation. It can differ from the password used
   for the archive you are restoring.
3. Open Settings → Database recovery. Select the `.cink` file and enter the
   original password used to encrypt that archive.
4. Confirm with the fresh installation's owner password and MFA if enabled.
   Restoring replaces the fresh installation's account and settings.
5. Sign in using the owner account and MFA from the restored database. The
   archive password can differ from the restored login password.

Restore also replaces the fresh installation's backup configuration with the
configuration in the snapshot. Keep the snapshot's backup password available
and review the schedule after signing in.

For an older unencrypted ZIP, extract `cink-backup.sqlite3` and
`credential-key.txt` securely and use the legacy SQLite and key restore
fields. A legacy ZIP downloaded through Cink Stor can instead be restored directly
after it has been wrapped as `.cink`. Sync files, mount definitions and host
configuration must be restored separately.

Changing the backup password affects future archives. It does not rewrite
historical archives. Keep each historical password with your recovery records
in a secure location.
