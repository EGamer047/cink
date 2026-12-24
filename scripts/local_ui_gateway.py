"""Loopback-only React gateway to the existing Cink backend on port 8080.

No application database, credentials, scheduler or mounts are opened here.
Run with `python scripts/local_ui_gateway.py` after the React build.
"""
import asyncio
from pathlib import Path
from urllib.parse import urlsplit

from aiohttp import ClientConnectorError, ClientSession, ClientTimeout, TCPConnector, ThreadedResolver, WSServerHandshakeError, WSMsgType, web
from multidict import CIMultiDict

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "app" / "react-static"
UPSTREAM = "http://127.0.0.1:8080"
PAGES = ("dashboard", "sync", "directories", "sources", "files", "settings", "users")
HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"}
SECURITY = {
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer", "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
}


def allowed_request(request):
    if request.host.lower() not in {"127.0.0.1:8081", "localhost:8081"}:
        return False
    origin = request.headers.get("Origin")
    if origin and origin != "http://" + request.host:
        return False
    return request.headers.get("Sec-Fetch-Site") != "cross-site"


def forwarded_headers(request):
    excluded = HOP | {"host", "content-length"} | {x.strip().lower() for x in request.headers.get("Connection", "").split(",")}
    headers = CIMultiDict((k, v) for k, v in request.headers.items() if k.lower() not in excluded)
    # The original origin was checked at the gateway. Match the backend's same-origin check.
    if "Origin" in headers:
        headers["Origin"] = UPSTREAM
    return headers


async def relay_ws(request):
    headers = forwarded_headers(request)
    for name in ("Sec-WebSocket-Key", "Sec-WebSocket-Version", "Sec-WebSocket-Extensions", "Sec-WebSocket-Protocol"):
        headers.popall(name, None)
    protocols = tuple(x.strip() for x in request.headers.get("Sec-WebSocket-Protocol", "").split(",") if x.strip())
    try:
        upstream = await request.app["client"].ws_connect(UPSTREAM.replace("http:", "ws:", 1) + request.raw_path,
                                                         headers=headers, protocols=protocols)
    except WSServerHandshakeError as error:
        raise _web_error(error.status)
    except (ClientConnectorError, OSError):
        raise web.HTTPBadGateway(text="Upstream WebSocket unavailable")
    async with upstream:
        downstream = web.WebSocketResponse(protocols=(upstream.protocol,) if upstream.protocol else ())
        await downstream.prepare(request)

        async def copy_messages(source, destination):
            async for msg in source:
                if msg.type == WSMsgType.TEXT:
                    await destination.send_str(msg.data)
                elif msg.type == WSMsgType.BINARY:
                    await destination.send_bytes(msg.data)
                elif msg.type == WSMsgType.ERROR:
                    break
        tasks = [asyncio.create_task(copy_messages(upstream, downstream)),
                 asyncio.create_task(copy_messages(downstream, upstream))]
        _, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await downstream.close()
        return downstream


def _web_error(status):
    errors = {400: web.HTTPBadRequest, 401: web.HTTPUnauthorized, 403: web.HTTPForbidden,
              404: web.HTTPNotFound, 405: web.HTTPMethodNotAllowed, 429: web.HTTPTooManyRequests}
    if status == 405:
        return web.HTTPMethodNotAllowed("GET", ())
    return errors.get(status, web.HTTPBadGateway)(text="Upstream WebSocket handshake rejected")


async def handle(request):
    if not allowed_request(request):
        raise web.HTTPForbidden(text="Untrusted local request")
    path = request.path
    if request.method in {"GET", "HEAD"}:
        if path == "/ui-config.json":
            return web.json_response({"mode": "react", "pages": PAGES}, headers={"Cache-Control": "no-store", **SECURITY})
        if path == "/":
            raise web.HTTPTemporaryRedirect("/ui/dashboard")
        if path.startswith("/ui/"):
            if path[4:] not in PAGES:
                raise web.HTTPNotFound()
            if not (BUILD / "index.html").is_file():
                raise web.HTTPServiceUnavailable(text="Build the React workspace before starting the gateway.")
            return web.FileResponse(BUILD / "index.html", headers={"Cache-Control": "no-store", **SECURITY})
        if path.startswith("/ui-assets/"):
            target = (BUILD / path.removeprefix("/ui-assets/")).resolve()
            if not target.is_relative_to(BUILD.resolve()) or not target.is_file():
                raise web.HTTPNotFound()
            return web.FileResponse(target, headers=SECURITY)
    if request.headers.get("Upgrade", "").lower() == "websocket":
        if not path.startswith("/api/"):
            raise web.HTTPNotFound()
        return await relay_ws(request)
    # Stream uploads and downloads without buffering. Do not follow upstream redirects.
    headers = forwarded_headers(request)
    body = request.content.iter_chunked(65536) if request.can_read_body else None
    async with request.app["client"].request(request.method, UPSTREAM + request.raw_path,
                                            headers=headers, data=body, allow_redirects=False) as upstream:
        excluded = HOP | {x.strip().lower() for x in upstream.headers.get("Connection", "").split(",")}
        result_headers = CIMultiDict((k, v) for k, v in upstream.headers.items() if k.lower() not in excluded)
        location = result_headers.get("Location")
        if location and location.startswith(UPSTREAM + "/"):
            result_headers["Location"] = location[len(UPSTREAM):]
        response = web.StreamResponse(status=upstream.status, headers=result_headers)
        await response.prepare(request)
        async for chunk in upstream.content.iter_chunked(65536):
            await response.write(chunk)
        await response.write_eof()
        return response


async def client_context(app):
    async with ClientSession(connector=TCPConnector(resolver=ThreadedResolver()),
                             timeout=ClientTimeout(total=None, sock_connect=10), auto_decompress=False,
                             cookie_jar=__import__("aiohttp").DummyCookieJar(), trust_env=False) as client:
        app["client"] = client
        yield


def create_app():
    app = web.Application(client_max_size=0)
    app.cleanup_ctx.append(client_context)
    app.router.add_route("*", "/{path:.*}", handle)
    return app


if __name__ == "__main__":
    if not (BUILD / "index.html").is_file():
        raise SystemExit("Build the React UI before starting the gateway.")
    web.run_app(create_app(), host="127.0.0.1", port=8081, access_log=None)
