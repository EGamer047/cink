# Docker updates

## Published images

The release workflow tests the tagged commit, publishes multi-platform images to GHCR under the version tag, signs the image digest in the private `release-metadata` branch, then updates `ghcr.io/egamer047/cink:latest`. Version tags and signed digests identify releases. The mutable `latest` tag supports Docker managers that check a container's configured image tag for changes.

## Dockhand and other Docker managers

1. Authenticate the Docker host or manager to GHCR with a token authorized to read this private package. Configure credentials in the manager's protected registry settings or the host's Docker credential store. Keep tokens out of Compose files and Git.
2. Configure the existing service to use `ghcr.io/egamer047/cink:latest` if you want update notifications from the manager's image check. Alternatively pin a version or digest and select new releases manually.
3. Run the manager's check-update action. After reviewing the available update, finish active syncs and file operations, back up the database, credential key and private configuration, and retain the previous image. Pull and recreate the service with the same volumes, mounts and environment.
4. Verify health, version, database integrity and record counts. Restore the previous image and configuration if health fails. Restore a pre-upgrade database and matching key only with the app stopped if migration prevents rollback.

A locally built staging image has no GHCR tag to check. Switch staging to a verified published image only after registry access and deployment authorization are in place. The new `latest` tag is published on the next successful release workflow run containing this change.

## In-app update check

Settings → App Details → Check for updates reads the signed GitHub release metadata and verifies its Ed25519 signature and expected GHCR repository. For this private repository, configure `CINK_GITHUB_TOKEN` with read-only repository contents access in the protected environment. Set `CINK_GITHUB_REPOSITORY` to override the default `EGamer047/cink`; a public repository can be checked without a token. The app needs outbound HTTPS access to `api.github.com`. This token is separate from the Docker host's GHCR credentials.

The app reports availability and never pulls images or restarts itself. A custom HTTPS JSON version feed can be configured with `CINK_RELEASE_URL` for existing installations. It takes precedence and must be trusted by the operator. The custom feed is a version check and does not verify a signed image.
