# Private source and public container deployment

The source repository can remain private while the GHCR container package
is public. Set the package visibility to Public in GitHub package settings
and retain Actions publishing access. Public pulls and Cink Stor update checks
require no user credentials. See [Docker updates](Docker-Updates.md).

For a private package, the Docker host still needs package read access.
Back up the database and credential key before upgrading, finish active
operations and preserve existing volumes and configuration.
