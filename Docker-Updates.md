# Docker updates

Cink checks an optional HTTPS version feed when you select **Settings → App Details → Check for updates**. The application never updates or restarts its own container. Use your Docker management application or Compose to pull and recreate the container when a newer version is available.

Set `CINK_RELEASE_URL` to a trusted HTTPS endpoint returning JSON like `{"version":"1.0.5.17"}`. The feed must be directly accessible without authentication or redirects. If no feed is configured, the check explains that configuration is required.

Back up the application data and credential key before upgrading. Finish active syncs, then use your Docker manager to pull the desired image and recreate the existing container with the same volumes and settings.
