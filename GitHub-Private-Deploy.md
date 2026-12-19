# Private GitHub deployment

Release tags matching `v<app-version>` run the private GitHub Actions workflow.
The workflow tests, publishes AMD64 and ARM64 images to GHCR and signs
`latest.json` on the `release-metadata` branch. Keep the package private.
The Actions secret `CINK_RELEASE_SIGNING_KEY` holds the signing key.
Keep a protected offline copy of the key. The public verification key is
`release-public.pub`.

On the Debian host, create a fine-grained GitHub token restricted to this
repository with Contents read permission. Create a separate classic token with
`read:packages` for GHCR. Grant only the required access, set expirations and
rotate tokens when needed.

From the Cink project directory run `python3 scripts/configure_updater.py`
in your own interactive terminal. Enter the tokens at the hidden prompts.
The script creates `secrets/updater` with restricted permissions. Docker
credentials in its config are encoded, so protect the directory and backups.
The updater alone mounts this directory read-only.

Set these values in the host's existing `.env` and preserve its other settings
and Compose project name.

```dotenv
CINK_IMAGE=ghcr.io/egamer047/cink:v1.0.3
CINK_IMAGE_REPOSITORY=ghcr.io/egamer047/cink
CINK_RELEASE_URL=https://api.github.com/repos/EGamer047/cink/contents/latest.json?ref=release-metadata
CINK_RELEASE_KEY_PATH=/absolute/path/to/cink/release-public.pub
CINK_UPDATER_CREDENTIALS_DIR=/absolute/path/to/cink/secrets/updater
CINK_PROJECT_DIR=/absolute/path/to/cink
CINK_COMPOSE_PROJECT=existing-project-name
```

Finish active syncs and back up the app volume and credential key first.
Pull the app image with Docker authenticated to GHCR. The updater also needs
its own read-only registry credentials from the configuration script.
Build the updater once with `docker compose --profile updates build updater`.
Then start the app and updater under the existing project name. Future
releases can be installed from App Details.

The updater has Docker socket access and therefore host administrator
capabilities. Restrict access to the host, project directory and credentials.
