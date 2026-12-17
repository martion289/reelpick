# Deployment Guide

ReelPick is packaged as a single lightweight Node.js 22 container serving both the Fastify API/WebSocket backend and the built React 19 PWA frontend on port `3000`.

---

## 1. Docker Compose + Personal Media Server

### Standard Compose

```bash
cp .env.example .env
# Edit PUBLIC_URL if needed (or leave defaults and proxy via HTTPS)
docker compose up -d
```

### Reaching a Media Server Running on the Same Host
If your media server runs natively on the Docker host (port `32400`) instead of inside another container on the same Docker network:

- **Windows / macOS Docker Desktop**: `http://host.docker.internal:32400` works out of the box.
- **Linux Docker Engine**: Uncomment `extra_hosts` in `docker-compose.yml` or create a gitignored `docker-compose.override.yml`:

  ```yaml
  services:
    reelpick:
      extra_hosts:
        - "host.docker.internal:host-gateway"
  ```

---

## 2. Reverse Proxy Setup (Required for Production HTTPS)

HTTPS is required for:
- `Secure` HTTP-only host/guest session cookies (when `PUBLIC_URL` starts with `https://`)
- Installable Progressive Web App (PWA) service worker registration

### Option A — Caddy (Recommended)

See [`deploy/Caddyfile.example`](../deploy/Caddyfile.example):

```caddyfile
swipe.example.com {
    encode zstd gzip
    reverse_proxy reelpick:3000
}
```

### Option B — Nginx

See [`deploy/nginx.conf.example`](../deploy/nginx.conf.example) for WebSocket `/ws` upgrade headers and timeouts.

### Option C — Cloudflare Tunnel (No Router Port Forwarding)

1. Bind ReelPick only to localhost or an internal Docker network (e.g., `127.0.0.1:3000:3000` or via your reverse proxy container).
2. In Cloudflare Zero Trust → Tunnels, add a Published Application Route:
   - Hostname: `swipe.example.com`
   - Service: `http://reelpick:3000` (or through your internal reverse proxy)
3. Set `PUBLIC_URL=https://swipe.example.com` in `.env` so invite links and `Secure` cookies use HTTPS cleanly.

---

## 3. Data Persistence & Upgrades

ReelPick stores runtime secrets and encrypted configuration inside `DATA_DIR` (`/data` inside Docker):
- `/data/secret.key` — auto-generated 64-character hex master secret (mode `0600`).
- `/data/state.json` — atomic AES-256-GCM encrypted file holding owner/friend account tokens and server permissions.

> [!NOTE]
> Upgrading from earlier `SyncReel` v1.x/v2.x containers preserves existing `/data/state.json` authentication automatically as long as `/data` stays mounted to the same Docker volume.

To upgrade:

```bash
docker compose pull   # or docker compose up -d --build
docker compose up -d
```

> [!WARNING]
> Do not delete the `reelpick_data` Docker volume (or `/data/secret.key`) without re-running the Setup Wizard — `state.json` is encrypted using that key.

---

## 4. Troubleshooting

| Symptom | Likely Cause & Fix |
|---|---|
| Host login works in Setup Wizard, then disappears on reload | Accessing via plain HTTP while `PUBLIC_URL=https://...` is set (`Secure` cookie won't be sent over HTTP), or missing `X-Forwarded-Proto` in reverse proxy. |
| "Reachable server URL not found" in Setup Wizard | Container cannot reach `localhost:32400`. Use `http://host.docker.internal:32400` or your host LAN IP (e.g. `http://192.168.1.50:32400`). |
