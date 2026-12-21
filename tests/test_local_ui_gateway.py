import unittest
from unittest.mock import patch

from aiohttp import TCPConnector, ThreadedResolver, web
from aiohttp.test_utils import TestClient, TestServer

from scripts import local_ui_gateway as gateway


class LocalGatewayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        async def echo(request):
            if request.path == "/api/denied":
                raise web.HTTPUnauthorized()
            if request.headers.get("Upgrade", "").lower() == "websocket":
                ws = web.WebSocketResponse()
                await ws.prepare(request)
                async for message in ws:
                    await ws.send_str(message.data)
                return ws
            response = web.json_response({"origin": request.headers.get("Origin"),
                                          "cookie": request.cookies.get("session"),
                                          "request": request.headers.get("X-Cink-Request"),
                                          "body": await request.text(), "query": request.query_string})
            response.set_cookie("session", "test-session", httponly=True)
            return response

        upstream = web.Application()
        upstream.router.add_route("*", "/{path:.*}", echo)
        self.upstream = TestServer(upstream)
        await self.upstream.start_server()
        self.patch = patch.object(gateway, "UPSTREAM", str(self.upstream.make_url("")).rstrip("/"))
        self.patch.start()
        self.client = TestClient(TestServer(gateway.create_app()), connector=TCPConnector(resolver=ThreadedResolver()))
        await self.client.start_server()
        self.host = {"Host": "127.0.0.1:8081"}

    async def asyncTearDown(self):
        await self.client.close()
        self.patch.stop()
        await self.upstream.close()

    async def test_forward_auth_and_request_without_losing_cookie(self):
        headers = {**self.host, "Origin": "http://127.0.0.1:8081", "Cookie": "session=original",
                   "X-Cink-Request": "1"}
        response = await self.client.post("/api/example?q=one", headers=headers, data="sample")
        self.assertEqual(response.status, 200)
        self.assertEqual(await response.json(), {"origin": gateway.UPSTREAM, "cookie": "original",
                         "request": "1", "body": "sample", "query": "q=one"})
        self.assertIn("HttpOnly", response.headers["Set-Cookie"])

    async def test_reject_untrusted_host_and_origin(self):
        for headers in ({"Host": "evil.example"}, {**self.host, "Origin": "http://evil.example"},
                        {**self.host, "Sec-Fetch-Site": "cross-site"}):
            response = await self.client.get("/api/auth/session", headers=headers)
            self.assertEqual(response.status, 403)

    async def test_ui_and_websocket(self):
        response = await self.client.get("/ui-config.json", headers=self.host)
        self.assertIn("dashboard", (await response.json())["pages"])
        self.assertIn("Content-Security-Policy", response.headers)
        async with self.client.ws_connect("/api/socket", headers=self.host) as ws:
            await ws.send_str("hello")
            self.assertEqual((await ws.receive()).data, "hello")

    async def test_websocket_rejections(self):
        for path, status in (("/api/denied", 401), ("/not-api", 404)):
            response = await self.client.get(path, headers={**self.host, "Upgrade": "websocket",
                "Connection": "Upgrade", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
                "Sec-WebSocket-Version": "13"})
            self.assertEqual(response.status, status)
