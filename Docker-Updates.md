# Docker updates

Cink 1.0.2 adds an optional Compose updater. Settings → App Details →
Check for updates verifies a signed release feed. Install update restarts the
app after saving a SQLite backup in the app_data volume. Active syncs and file
operations prevent installation. Keep separate backups of the volume and
credential key before upgrading.

## Trust and hosting

Publish multi-architecture images to a Docker registry. The feed can be served
from any direct HTTPS URL, including suitable static hosting. A Seedr download
link that redirects or requires login will not work. The updater verifies an
Ed25519 signature and accepts only a digest in the configured image repository.
The signing private key stays on the release owner's machine. Distribute the
public key to the laptop and Pi through a trusted channel.

The optional updater has Docker socket access, which effectively grants host
administrator control. It also needs write access to the Compose project to
persist the selected image in compose.override.yaml. Only enable it on a
trusted host. The Cink application itself has no Docker socket access.

## Publish a release

Generate a key once on the release owner's machine. Store it outside the
project and protect it.

```sh
openssl genpkey -algorithm ED25519 -out /secure/cink-release-private.pem
openssl pkey -in /secure/cink-release-private.pem -pubout -out release-public.pem
```

After updating the app version and testing, publish the image. Replace the
example repository with your own. Use the digest printed by Buildx.

```sh
docker buildx build --platform linux/amd64,linux/arm64 --push \
  --metadata-file build-metadata.json -t registry.example/owner/cink:1.0.3 .
python -m app.sign_release --version 1.0.3 \
  --image registry.example/owner/cink@sha256:REPLACE_WITH_64_HEX_DIGEST \
  --key /secure/cink-release-private.pem --output release-1.0.3.json
```

Upload the signed JSON to the configured HTTPS feed URL. Publish the image
first. The example version is for a future release. Registry authentication
must be available to the updater for private repositories. Configure a
read-only Docker client config mount for the updater if needed.

## Enable on Debian or Pi

The first upgrade from 1.0.1 requires installing 1.0.2 and its Compose files
once. Publish 1.0.2 first using the procedure above. Back up the existing
volume and key and finish active runs. Keep the same Compose project name and
volume. Set these values in the project .env, replacing the examples.

```dotenv
CINK_IMAGE=registry.example/owner/cink:1.0.2
CINK_PROJECT_DIR=/absolute/host/path/to/cink
CINK_COMPOSE_PROJECT=existing-project-name
CINK_IMAGE_REPOSITORY=registry.example/owner/cink
CINK_RELEASE_URL=https://releases.example/cink/latest.json
CINK_RELEASE_KEY_PATH=/absolute/host/path/to/release-public.pem
```

The project directory must match its absolute host path inside the updater.
The project name must match the existing deployment (`docker compose ls`).
The public key file must exist. The registry must be accessible from the
updater. From the project directory run

```sh
docker compose -p existing-project-name pull sync-app
docker compose -p existing-project-name up -d --no-build sync-app
docker compose -p existing-project-name --profile updates up -d --build updater
docker compose -p existing-project-name ps
```

The updater image is built once on the host. Future app releases use the
published image. Use Settings → App Details → Check for updates → Install update.
The updater persists the image digest in compose.override.yaml. An existing
unmanaged override file prevents automatic installation.

## Recovery

Check `docker compose --profile updates logs updater` and
`docker compose ps` if an update fails. The updater attempts to restore the
previous image on a failed health check. Database migrations may require
restoring the pre-update SQLite backup or volume snapshot with the matching
credential key. Stop Cink before restoring data. Image rollback alone cannot
undo database migrations. Keep independent backups.
