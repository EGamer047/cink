# Staging deployment

## 1.0.7.4 deployment record

- GitHub release [workflow](https://github.com/EGamer047/cink/actions/runs/51425060567) passed for tag `v1.0.7.4`, commit `39e826b9307fd4bb6d1cd93503a4e477a5a6db6e`.
- Signed metadata verified `ghcr.io/egamer047/cink@sha256:a276600a2e0b98b302cf8a74a0cf1609d4a2833e1d966d75cd2eca612de5345b`. GHCR rejected the staging pull for insufficient package scope.
- A checksum-verified archive of the published commit was built on staging. The deployed local image is `sha256:92db02465cafe57381f168e0fe922f9be0f99d8db89ba41863dfe68648aeb097`, tagged `cink-staging-local:1.0.7.4-39e826b`. It is distinct from the signed registry image.
- Health and version checks passed. SQLite integrity was `ok`, with 3 jobs, 4 connections and 4 directories preserved. All seven React routes are enabled.
- Verified database backup `pre-deploy-1.0.7.4-20261223T200120Z.sqlite3` and private configuration backup `.deploy-backup-1.0.7.4-20261223T200120Z` remain on staging. The previous image was retained for rollback. No real sync was run.

## Previous staging state

Cink **1.0.7.3** was deployed on the Debian laptop at
[192.168.1.116:8080](http://192.168.1.116:8080/). The app container reported
healthy, SQLite integrity passed, and the React rollout endpoint listed
dashboard, sync, directories, sources, files, settings and users. Visual acceptance remains tracked in
[the parity matrix](React-Parity-Matrix.md).

The Compose project is `cink-staging` in
`/home/armory-user-account/docker/cink-staging`. The current deployment uses
a locally built image in `compose.override.yaml`. The old
`cink-staging-updater-1` container is stopped and remains available for
rollback. The new Compose file no longer defines the updater.

## 1.0.7.3 deployment record

- [Release workflow](https://github.com/EGamer047/cink/actions/runs/51145050999)
  passed test, browser and publish jobs for commit
  `1eedbe10d396157fd1d691e0a787d2b5050fb120`.
- Signed registry metadata verified, but GHCR rejected the staging pull.
  A clean archive of the release commit was verified in transit and built
  on staging. The local image ID is
  `sha256:12b4ab0b627ee0c008e5a203659b603c8d054077dbef95c50f3497c92a92795f`.
  This image is distinct from the signed registry image.
- Three jobs, four connections and four directories were preserved. The
  verified database backup is `pre-deploy-1.0.7.3.sqlite3` in the app volume.
  The private configuration backup is `.deploy-backup-20261222T194349Z`.
  The previous image was retained for rollback. No real syncs were run.

## Release selection

1. Check the private repository's tags and the matching
   [release workflow](https://github.com/EGamer047/cink/actions/workflows/release.yml).
   Require a successful run for the intended tag and commit. A tag alone
   does not establish that an image was published.
2. Fetch `latest.json` from the private `release-metadata` branch using
   authorized GitHub access. Verify its Ed25519 signature with
   `release-public.pub` and the expected repository
   `ghcr.io/egamer047/cink` using `app.releases.verify_release`.
   Confirm the version and use the returned immutable image digest.
3. Pull that digest with an authorized read-only GHCR configuration.
   Never print tokens, private keys or the contents of `.env`.

## Deploy to the laptop

Connect from the authorized Windows desktop using the existing SSH key.

```powershell
ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -i "$HOME/.ssh/cink-debian-ssh" armory-user-account@192.168.1.116
```

On the laptop, work in the existing project directory and retain the
project name `cink-staging`. Check container health, running syncs, active
file operations and updater status before replacing the app. Wait for
active work to finish. Keep the existing volumes, mounts, credential key
and environment settings.

1. Create and verify a SQLite backup using `app.maintenance.copy_database`
   inside the running app container. The credential key must remain
   protected and available for recovery. Copy the current Compose files
   and `.env` to a private directory with mode 700. Record the previous
   image digest.
2. Copy the Compose file from the verified release tag into the project.
   Preserve host-specific settings in `.env` and any required overrides.
   Use an atomic rename when an existing file is owned by another user.
3. Set `sync-app.image` in `compose.override.yaml` to the verified digest.
   For releases using GitHub tag checks, clear the old signed-feed
   `CINK_RELEASE_URL` in the app environment. Private GitHub checks also
   require a suitably scoped `CINK_GITHUB_TOKEN` in the app environment.
   Configure that separately through the host's protected configuration
   if authorized. Do not expose updater credentials to the app by default.
4. Validate and recreate only the app.

```sh
docker compose -p cink-staging -f compose.yaml -f compose.override.yaml config -q
docker compose -p cink-staging -f compose.yaml -f compose.override.yaml up -d --no-build --no-deps --wait --wait-timeout 120 sync-app
docker compose -p cink-staging -f compose.yaml -f compose.override.yaml ps
```

5. Check `/health`, the version in `/openapi.json` and `/ui-config.json`.
   Confirm the expected database records remain. Stop the obsolete
   updater if moving from the older updater-based Compose configuration.
   Leave the stopped container and previous configuration backup until
   rollback is no longer needed.
6. If health fails, restore the backed-up Compose files and previous
   image digest and recreate the app. A database migration may require
   restoring the verified database backup and matching credential key.
   Stop the app before restoring data.

## 1.0.7.02 deployment record

- GitHub workflow [51028029706](https://github.com/EGamer047/cink/actions/runs/51028029706)
  succeeded for commit `2ea43c0`.
- The signed metadata verified for
  `ghcr.io/egamer047/cink@sha256:c0cb6fef0a6feb0407f6733db4ddfd31eef38816073fd3e0973d14a95f078923`.
- The app is healthy and reports 1.0.7.02 with all six React routes enabled.
  SQLite integrity passed and the three jobs, four connections and four
  directories were preserved.
- The verified database backup is `pre-deploy-20261222T100747Z.sqlite3`
  in the app data volume. The private Compose backup is
  `.deploy-backup-20261222T100747Z` in the project directory.
- The stopped updater was retained for rollback.

## 1.0.7.01 deployment record

- GitHub workflow [50898798919](https://github.com/EGamer047/cink/actions/runs/50898798919)
  succeeded. The signature verified for
  `ghcr.io/egamer047/cink@sha256:7e2aa9e5a199a735b7679fd8dd550bc4075a69458d8fe6ba4c51f03fc6ef7caa`.
- Upgraded staging from 1.0.6. The verified pre-update database backup
  remains in the app data volume. The private configuration backup is
  `.deploy-backup-20261221T215223Z` in the project directory.
- The app reported healthy, version 1.0.7.01, database integrity `ok`,
  three existing jobs and React enabled for dashboard, sync, directories,
  sources, files and settings.
- The private GitHub update check needs a read-only token configured in
  the app. No token was copied into the app during this deployment.
- Follow [the visual QA checklist](UI-Visual-QA-1.0.7.01.md) with disposable
  data. No real syncs or destructive UI tests were run during deployment.
