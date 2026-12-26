# HTTPS and mobile installation

Cink Stor supports installation as a standalone web app from a trusted HTTPS origin. The reverse proxy terminates TLS and forwards requests to Cink Stor on its private HTTP port.

## Configure your own proxy

1. Create an internal DNS record such as `cink.home.example.com` pointing to the reverse proxy. Pi-hole can provide DNS resolution.
2. Configure the proxy to serve that hostname with a certificate trusted by your phone. Use a publicly trusted certificate for a domain you control or install and trust your own CA on the phone. Avoid bypassing certificate warnings.
3. Forward to Cink Stor on port 8080. Preserve the original `Host` header and send `X-Forwarded-Proto: https`. Restrict direct access to the backend.
4. Set `CINK_ALLOWED_HOSTS` to the hostname, `CINK_SECURE_COOKIE=true`, and `CINK_TRUSTED_PROXIES` to the immediate proxy IP or trusted IP range as seen by the Cink Stor container. Recreate the app container after changing Compose environment values. Do not use `*` for trusted proxies.

For example, an Nginx location can contain

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

Adjust the upstream address for your network. If the proxy is in Docker, use a reachable private service address and configure the proxy's actual container-side source address. Secure cookies require HTTPS for login.

## Install on a phone

Open the HTTPS address in Chrome, sign in, then use **Install app** in Cink Stor's App Details or Chrome's install menu when available. On iPhone or iPad, use Safari's **Share → Add to Home Screen**.

The installed app requires a connection to your Cink Stor server. The service worker deliberately leaves authenticated pages and API responses on the network.
