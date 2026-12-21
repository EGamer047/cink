# Docker updates

Cink checks the highest numeric version tag in `EGamer047/cink` when you select **Settings → App Details → Check for updates**. The application never updates or restarts its own container. Use your Docker management application or Compose to pull and recreate the container when a newer version is available.

For a private repository, set `CINK_GITHUB_TOKEN` to a token with read access to repository contents. Set `CINK_GITHUB_REPOSITORY` to override the default `owner/repository`. GitHub API failures are reported as errors. A version tag alone does not confirm that its container image was published successfully.

Alternatively, set `CINK_RELEASE_URL` to a trusted HTTPS endpoint returning JSON like `{"version":"1.0.5.17"}`. The feed must be directly accessible without authentication or redirects and takes precedence over GitHub.

Back up the application data and credential key before upgrading. Finish active syncs, then use your Docker manager to pull the desired image and recreate the existing container with the same volumes and settings.
