"""Admin-only view of bounded process-local request timings."""
from time import perf_counter

from fastapi import HTTPException, Request

from .request_metrics import RequestMetrics


def install(app, scheduler_snapshot=None, queue_snapshot=None):
    metrics = RequestMetrics()

    @app.middleware("http")
    async def measure_api(request: Request, call_next):
        path = request.url.path
        if not path.startswith("/api/") or path == "/api/performance":
            return await call_next(request)
        start = perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            return response
        finally:
            # Only sample authenticated requests. Labels come from the registered
            # route, never the actual path, query string, headers or body.
            if getattr(request.state, "user", None):
                route = getattr(request.scope.get("route"), "path", None)
                label = route if route and route.startswith("/api/") else "unmatched"
                method = request.method if request.method in {
                    "GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"
                } else "OTHER"
                metrics.record(label, method, status, (perf_counter() - start) * 1000)

    @app.get("/api/performance")
    def performance(request: Request):
        user = getattr(request.state, "user", None)
        if not user or user["role"] != "admin":
            raise HTTPException(403, "Administrator access required.")
        result = metrics.snapshot()
        result["scheduler"] = scheduler_snapshot() if scheduler_snapshot else None
        result["filesystem_queue"] = queue_snapshot() if queue_snapshot else None
        return result
