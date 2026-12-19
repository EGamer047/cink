# Batch 12 release testing

## Cink 1.0.1 memory investigation

The reported 4.5 GB reading came from the previous container total metric. Linux
can retain file cache after transfers. This can explain a high reading, but the
original observation alone cannot establish whether a leak occurred. Version
1.0.1 shows the container working set, total, file cache and Python process RSS
separately. Run logs are capped at 2,000 entries plus an omitted-count notice.

On the Debian staging laptop, use a separate test volume and disposable sync
directories. Record the image version and collect a baseline after startup.
Run a large copy, repeat it to exercise skips, then leave the container idle
overnight. Record App Details and `docker stats --no-stream` before, during and
after each run. Repeat several times and check whether process RSS or working
set grows continuously after runs finish. File cache can remain elevated.
Avoid restarting until the readings have been recorded.

For additional Linux cgroup v2 diagnostics, run
`docker compose exec cink sh -c 'cat /sys/fs/cgroup/memory.current; cat /sys/fs/cgroup/memory.stat'`
using the actual Compose service name if it differs. Record anon, file and
inactive_file. If memory keeps growing, retain timestamps, run IDs and readings
for investigation. Staging acceptance remains open until measured on the laptop.

## Security and deployment

The runtime image runs as UID/GID 10001. Compose drops Linux capabilities, prevents privilege escalation and makes the container root filesystem read-only. App state and temporary sync plans use the writable app_data volume. Grant the selected UID/GID access to the intended media and downloads directories and read access to the separate credential key. Set CINK_UID and CINK_GID in .env when using a dedicated host account. Avoid world-writable permissions.

Existing volumes created by the older root image may need their ownership corrected. Stop Cink and back up the volume and matching key first. Change ownership of the app_data volume to the selected UID/GID using an administrator-controlled offline helper. Ensure its tmp directory exists and is writable by that UID. Do not change ownership of the media mounts recursively. Verify the key is readable by the container UID. For new test installations use a separate project and fresh volume.

The default bind is loopback. Use an SSH tunnel for Debian testing. For production network access configure a trusted HTTPS reverse proxy, secure cookies and an explicit CINK_ALLOWED_HOSTS hostname list. IP literals and localhost are accepted. Configure forwarded headers only for the trusted proxy address, and verify login and origin checks through the proxy. Keep the initial admin account restricted until its password has been changed. Enable MFA and save recovery codes separately. Plain FTP exposes credentials and data in transit.

## Debian acceptance

1. Install Docker Engine and Compose using the host administrator's approved method. Copy the project without live secrets, databases or media. Create separate test directories and a fresh Fernet credential key, readable by the container UID only.
2. Copy .env.example to .env and point MEDIA_HOST_PATH, DOWNLOADS_HOST_PATH and CREDENTIAL_KEY_HOST_PATH at the test paths. Keep APP_BIND=127.0.0.1.
3. Run `docker compose config --quiet`, `docker build --target test -t cink-test .`, then `docker compose up -d --build` and `docker compose ps`. Check logs if unhealthy.
4. Open the local port through an SSH tunnel if needed. Change the initial password, enroll MFA and test recovery codes. Check idle sign-out, trusted devices and password reset through the console.
5. Use disposable files to test Analyze, Copy, repeat sync, modified files, Mirror and recovery. Verify hashes, skipped counts, transfer speed, cancellation and restart recovery. Test each configured remote provider and Telegram with test credentials.
6. Confirm that paths outside mounts, symlinks, untrusted hosts and cross-origin mutations are rejected. Check resource metrics and volume permissions under the non-root UID.
7. Download a backup and restore it to a new isolated database using the matching key. Record results and failures before approving the release.

Generate a fresh test key with Python's standard library. Run this only in the new test project, where the key does not already exist.

```sh
mkdir -p secrets data/media data/downloads
python3 -c 'import base64,os; f=open("secrets/credential_key","x"); f.write(base64.urlsafe_b64encode(os.urandom(32)).decode()); f.close()'
sudo chown 10001:10001 secrets/credential_key data/media data/downloads
sudo chmod 600 secrets/credential_key
```

From your workstation, forward the Debian port with `ssh -N -L 8080:127.0.0.1:8080 user@debian-host`, then open `http://127.0.0.1:8080`.

## Raspberry Pi acceptance

Build on the Pi or build and publish a linux/arm64 image with Buildx. Verify the actual OS architecture with `uname -m`. The image must match the host architecture. Repeat the Debian checks on the physical Pi, including a representative large transfer, disk space, memory, temperature, scheduling and power-loss recovery using disposable storage.

Before production cutover, finish all active runs, stop the old service, back up its volume and key, and retain the previous image. Restore into a separate volume with the matching key and verify mounts before enabling schedules. Roll back with the previous image, volume snapshot and key if acceptance fails.

## Release gate

Debian Docker and physical Pi acceptance remain open until recorded on those devices. Do not mark the release production-ready based solely on Windows tests.
