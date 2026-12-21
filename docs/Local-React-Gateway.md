# Local React gateway

The local gateway serves the React build on `127.0.0.1:8081` and forwards application requests to the existing backend on `127.0.0.1:8080`. It does not open a database, start a scheduler, or configure mounts. The backend remains responsible for authentication, authorization and CSRF protection. Changes made through the UI affect the actual local application.

## Start

With the existing backend running on 8080, build the frontend using the repository's normal build command. From the repository root, install the local gateway dependency and start it.

```powershell
python -m pip install -r scripts/requirements-local-gateway.txt
python scripts/local_ui_gateway.py
```

Open [the React dashboard](http://127.0.0.1:8081/ui/dashboard). The [legacy UI](http://127.0.0.1:8081/?ui=legacy) remains available. Stop the gateway with Ctrl+C. The gateway is intended for local development only and binds to IPv4 loopback. Do not expose it to a network or use it as a deployment server.

The browser uses the existing backend's cookies. Ports on the same hostname share cookies, so signing out or changing credentials can affect sessions on 8080 too. Avoid real syncs or destructive actions during visual checks. The gateway validates the local host and browser origin before forwarding, and the backend retains its normal request checks.
