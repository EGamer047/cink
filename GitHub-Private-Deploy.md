# Private GitHub deployment

The release workflow publishes container images to GHCR and signed release metadata on the release-metadata branch. Keep the signing key in the Actions secret and retain a protected offline copy.

Authenticate your Docker host to GHCR with a token scoped to package read access. Set `CINK_IMAGE` to the desired published image tag in the existing Compose project. Back up the application data and credential key, finish active syncs, then pull and recreate the service using your Docker manager or Compose.

The app checks signed release metadata through the GitHub API. Configure a read-only contents token for the private repository using `CINK_GITHUB_TOKEN`. Configure GHCR package read access separately on the Docker host or manager. See [Docker updates](Docker-Updates.md).
