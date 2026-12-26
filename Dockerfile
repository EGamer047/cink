FROM node:24-slim AS frontend-build
WORKDIR /frontend
RUN npm install --global pnpm@11.25.0
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY frontend/ ./
COPY app/shortcut-actions.json /app/shortcut-actions.json
RUN pnpm build && test -s /app/react-static/index.html

FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_DATA_DIR=/app/data \
    SYNC_MOUNTS=/mnt/media,/mnt/downloads

WORKDIR /app
COPY requirements.txt ./requirements.txt
RUN python -m pip install --no-cache-dir --upgrade 'pip>=26.2,<27' \
    && python -m pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY release-public.pub ./release-public.pub
COPY --from=frontend-build /app/react-static ./app/react-static

FROM base AS test
COPY scripts/requirements-local-gateway.txt ./scripts/
RUN pip install --no-cache-dir -r scripts/requirements-local-gateway.txt
COPY scripts/cink_demo.py scripts/local_ui_gateway.py ./scripts/
COPY tests ./tests
RUN python -m unittest discover -s tests -v

FROM base AS runtime
RUN groupadd --gid 10001 cink && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin cink \
    && mkdir -p /app/data/tmp /app/backups && chown -R 10001:10001 /app/data /app/backups && chmod 700 /app/data /app/data/tmp /app/backups
ENV TMPDIR=/app/data/tmp
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/health', timeout=2)"

CMD ["uvicorn", "app.main:app", "--workers", "1", "--host", "0.0.0.0", "--port", "8080"]

