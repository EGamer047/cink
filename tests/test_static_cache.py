import unittest
import asyncio

from app.static_cache import asset_cache_control


class StaticCachePolicy(unittest.TestCase):
    def test_only_successful_fingerprinted_assets_are_immutable(self):
        for path in ("/ui-assets/assets/index-C7ZkDE3K.js", "/ui-assets/assets/files-D8qgOPsK.css"):
            for status in (200, 304):
                self.assertEqual(asset_cache_control(path, status), "public, max-age=31536000, immutable")
        for path, status in (("/ui-assets/index.html", 200), ("/api/settings", 200),
                             ("/static/style.css", 200), ("/ui-assets/assets/index.js", 200),
                             ("/ui-assets/assets/index-C7ZkDE3K.js", 404)):
            self.assertIsNone(asset_cache_control(path, status))

    def test_browser_middleware_applies_policy_to_responses(self):
        from fastapi import Request
        from starlette.responses import Response
        from app.main import protect_browser

        async def check(path, status):
            request = Request({"type": "http", "method": "GET", "path": path,
                               "headers": [(b"host", b"localhost")], "scheme": "http",
                               "query_string": b"", "server": ("localhost", 80)})

            async def respond(_):
                return Response(status_code=status)

            return await protect_browser(request, respond)

        cached = asyncio.run(check("/ui-assets/assets/index-C7ZkDE3K.js", 200))
        self.assertIn("immutable", cached.headers["cache-control"])
        self.assertEqual(cached.headers["x-content-type-options"], "nosniff")
        for path, status in (("/ui/dashboard", 200), ("/ui-assets/assets/index-C7ZkDE3K.js", 404)):
            self.assertNotIn("cache-control", asyncio.run(check(path, status)).headers)
