# Cink 1.0.7.8.1 stabilization

This update improves request handling, sync reliability and operational visibility while preserving existing workflows.

## Changes

- Reduce repeated work in dashboard, job and run queries while retaining permission filtering.
- Search sync jobs by name and permitted location or path. Navigate results using the shared pagination controls below the list.
- Cancel obsolete refresh requests and pause background polling when the page is hidden.
- Show bounded, administrator-only API, scheduler and filesystem queue metrics in Settings logs.
- Isolate scheduled sync workers from maintenance work and improve cleanup after failed starts and shutdown.
- Guard Linux filesystem metadata reads and reject concurrent backup restores before buffering their bodies.
- Update cryptography and SFTP dependencies, remove an unused frontend dependency and improve container test tooling.
- Recognize five-part version numbers in signed release metadata.

## Verification and limits

Matched Windows loopback tests with 1,000 synthetic jobs and 70,000 runs showed median jobs latency falling from 498 to 151 ms and weekly dashboard latency from 718 to 372 ms. These results used 12 requests per route after warmup and synthetic history beyond normal retention. They do not predict production latency. Mixed-load results and small empty-instance overhead warrant continued monitoring.

The frontend regression suite, type checking, lint and production build passed. Backend suites passed on Windows and Linux with platform-specific skips. Focused checks covered encrypted recovery, timed local sync, loopback SFTP, WebDAV, FTP, FTPS and SMB3 interoperability. External provider configurations may behave differently.

Metrics reset on service restart and exclude request payloads and actual URLs. Monitor errors, latency percentiles and scheduler delays under representative workloads. Back up the database and credential key before upgrading and finish active transfers first.
