# Private GitHub deployment

The release workflow publishes container images to GHCR and signed release metadata on the release-metadata branch. Keep the signing key in the Actions secret and retain a protected offline copy.

Authenticate your Docker host to GHCR with a token scoped to package read access. Set `CINK_IMAGE` to the desired published image tag in the existing Compose project. Back up the application data and credential key, finish active syncs, then pull and recreate the service using your Docker manager or Compose.

The app's optional update check accepts a directly accessible HTTPS JSON version feed. Private GitHub metadata requires authentication and cannot be read directly by this check. See [Docker updates](Docker-Updates.md) for feed configuration.
