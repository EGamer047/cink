# Docker updates

## Release distribution

Cink Stor's source repository may remain private. The published GHCR container
package must be public for credential-free installation and update checks.
Public images expose their contents, including the application code. Review
the Docker build context before publishing.

The release workflow tests the tagged commit, builds Linux amd64
images, signs the immutable image digest using the release signing key, and
publishes the version tag and `latest`. It also publishes the signed envelope
as the `release-metadata` OCI artifact in the same package. Keep the signing
key in the Actions secret with a protected offline backup. The public key
ships with Cink Stor.

After the first authorized publication, open the package settings on GitHub.
Disable inherited repository permissions if necessary and set the package
visibility to Public. Preserve the repository's Actions write access to the
package. Verify an anonymous pull on a clean Docker client and check the
release from Cink Stor before announcing availability. Changing package visibility
and publishing a release require owner authorization.

## Dockhand and other Docker managers

Configure the service image as `ghcr.io/egamer047/cink:latest` for manager
update checks. The manager can pull the public image without a registry login.
In Dockhand, check the container for updates and use its update action after
reviewing the release. A version tag or verified digest can be used to pin a
specific release.

Before recreating the container, finish active syncs and file operations,
back up the database and credential key, and retain the previous image and
configuration for rollback. Preserve volumes, mounts, environment and the
credential key. Verify health, version and database integrity after updating.

## In-app update check

Settings → App Details → Check for updates reads the public GHCR metadata
artifact and verifies its Ed25519 signature and expected image repository.
No GitHub token or Docker socket is required. Outbound HTTPS access to GHCR
and its blob delivery hosts is required. Set `CINK_GITHUB_REPOSITORY` to
override the default repository name. A custom HTTPS version feed configured
with `CINK_RELEASE_URL` takes precedence and does not verify an image.

Cink Stor reports availability and the verified image reference. Container
replacement is performed by the Docker manager or deployment process.
