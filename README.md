<p align="center">
  <img src="./docs/banner.svg" alt="ReelPick — Self-Hosted Movie Night Picker &amp; 1v1 Knockout" width="100%" />
</p>

<p align="center">
  <strong>Self-hosted Swipe &amp; 1v1 Knockout movie picker for your personal media library.</strong><br />
  Stop scrolling menus for 40 minutes. Pick what to watch <strong>Solo</strong>, <strong>Pass-the-Phone</strong> on the couch, or across <strong>everyone&apos;s phone via QR code</strong> — then launch the winning film straight into your native media app or web player.
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-F5F7FA?style=for-the-badge" alt="MIT License" /></a>
  <a href="#-100-ai--vibe-coded-transparency"><img src="https://img.shields.io/badge/Built_With-100%25_AI_%2F_Vibe--Coded-181B22?style=for-the-badge" alt="100% AI / Vibe-Coded" /></a>
  <a href="https://github.com/martion289/reelpick/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/martion289/reelpick/ci.yml?branch=main&style=for-the-badge&label=CI" alt="CI Status" /></a>
  <a href="https://github.com/martion289/reelpick/releases"><img src="https://img.shields.io/github/v/release/martion289/reelpick?style=for-the-badge&color=F5F7FA" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Multi-Arch" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript Strict" />
</p>

> [!NOTE]
> **Compatibility & Non-Affiliation:** ReelPick is an independent, open-source, self-hosted project designed to connect to personal **Plex Media Server** instances via their standard API. ReelPick does **not** proxy video streams and is **not** affiliated with, endorsed by, or sponsored by Plex Inc., carrying an original Silver Screen Minimal UI.

> [!NOTE]
> **Full Transparency — 100% AI / Vibe-Coded:** ReelPick was built from scratch as a **100% AI-generated ("vibe-coded")** open-source project, steered by human product direction, live homelab testing, and automated TypeScript + Vitest verification. See [100% AI / Vibe-Coded Transparency](#-100-ai--vibe-coded-transparency) below.

---

## Why ReelPick?

Media servers excel at streaming once you know what you want to watch, but choosing a movie alone or with friends still means endless grid scrolling. **ReelPick** turns deciding into a 60-second game:

1. **Swipe** full-bleed poster cards drawn straight from your personal library.
2. **Shortlist** unanimous likes (or top combined likes if everyone disagrees).
3. **1v1 Knockout** your shortlist head-to-head round by round until one **Champion** remains.
4. **Launch** the winner straight in your mobile media app (`plex://libraries/...`) or web player (or start your client's native Watch Together session).

---

## Features

- **Instant Swipe Canvas**: Opens directly onto a **Solo** *Unwatched Gems* deck right after sign-in — no wall of setup forms first. Tap the slim 52px pill bar anytime to adjust **Mode** or **Deck** filters in a slide-up sheet.
- **Pick by Category OR by Genre**: Choose from 7 curated discovery presets (*Unwatched Gems*, *Award-Worthy `7.8+ ★`*, *Popular Right Now*, *Short & Sweet `<100m`*, *Throwback Classics Pre-2010*, *Comfort Rewatch*, *Wildcard*) or filter cleanly by genre, library section, unwatched status, and deck size (`15 / 20 / 25 / 40`).
- **3 Couch & Remote Modes**:
  - **Solo**: Swipe at your own pace and trigger the **1v1 Knockout Bracket** anytime from `2+` likes (or finish the deck).
  - **Pass the Phone**: 2–4 local players take turns secretly swiping the same shuffled deck on 1 phone with privacy handoff screens before entering the 1v1 bracket.
  - **Multi-Phone QR Sessions**: Spin up a dedicated full-screen WebSocket session with scannable QR invite and optional PIN. Everyone swipes independently on their own phone with **zero guest accounts needed**, then votes live on every **1v1 Knockout** matchup with automatic majority advance and a 1-tap **50/50 Flip a Coin** tie-breaker.
- **Shared Library Friend & Couple Support**: Shared library friends can sign in with their own permissions to host picker sessions, and two partners signed into the **same account** on separate phones automatically join Multi-Phone sessions as distinct participants.
- **Seamless Same-Tab OAuth Sign-In (`forwardUrl`)**: Signing in redirects straight back into your ReelPick deck with zero leftover auth tabs, plus an automatic 3-step **Setup Wizard** for first-time Docker installs.
- **Native Mobile App Deep Links**: Tapping **Open in Media App** on Tonight's Winner jumps straight into the item details page on mobile apps (or opens the web player cleanly on desktop).
- **Installable PWA**: Silver Screen Minimal dark UI built for mobile touch gestures (`←` / `→` / drag physics) and keyboard navigation.

---

## Architecture

```mermaid
flowchart LR
    H["Host Browser / Phone PWA"] <-->|"REST Discovery + WebSocket Voting"| RP
    G["Friend Phones<br/>(Zero Accounts Needed)"] <-->|"WebSocket Swipe & 1v1 Voting + Poster Proxy"| RP
    subgraph RP["ReelPick Container (Fastify + React 19 PWA)"]
        SM["Session & 1v1 Knockout Engine"]
        OA["OAuth PIN Flow (Same-Tab forwardUrl)"]
        ST["Encrypted State Store<br/>(AES-256-GCM /data/state.json)"]
    end
    RP <-->|"Metadata, Genres & Posters<br/>(Server-Side Token Only)"| MS["Personal Media Server"]
```

---

## 60-Second Quick Start (Docker Compose)

1. Save this minimal `docker-compose.yml` (or clone this repo):

   ```yaml
   services:
     reelpick:
       image: ghcr.io/martion289/reelpick:latest
       # Or build locally from source:
       # build: .
       container_name: reelpick
       restart: unless-stopped
       environment:
         NODE_ENV: production
         PORT: 3000
         DATA_DIR: /data
       ports:
         - "3000:3000"
       volumes:
         - reelpick_data:/data
       # Uncomment on Linux if your media server runs natively on the Docker host:
       # extra_hosts:
       #   - "host.docker.internal:host-gateway"

   volumes:
     reelpick_data:
   ```

2. Start ReelPick:

   ```bash
   docker compose up -d
   ```

3. Place ReelPick behind an **HTTPS reverse proxy** (Caddy, Nginx, Traefik, or Cloudflare Tunnel) — see [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) and [`deploy/`](./deploy).

4. Open `https://your-domain.example` and complete the 3-step **Setup Wizard**.

---

## Configuration & Environment Variables

All environment variables in [`.env.example`](./.env.example) are optional — ReelPick boots with zero configuration and persists auth/settings in encrypted storage.

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP port inside the container or dev server. |
| `PUBLIC_URL` | `""` | Public `https://...` origin used for `Secure` cookies and WebSocket origin verification. |
| `PLEX_URL` | `""` | Optional media server URL fallback (normally configured via the Setup Wizard). |
| `APP_SECRET` | Auto-generated | 64-char hex secret for AES-256-GCM state encryption & HMAC session cookies. Persisted to `DATA_DIR/secret.key` if omitted. |
| `DATA_DIR` | `./data` (`/data` in Docker) | Persistent directory for `secret.key` and `state.json`. |
| `CLIENT_IDENTIFIER` | `reelpick-01` | Client identifier reported to your media server API. |
| `CLOUDFLARE_API_TOKEN` | `""` | Optional Cloudflare token (Zone → DNS → Edit) for the optional `--profile ddns` service in `docker-compose.yml`. |

---

## Controls & Shortcuts

| Key / Gesture | Action |
|---|---|
| Drag Left / `ArrowLeft` | Pass (`PASS`) or vote for Option A in 1v1 |
| Drag Right / `ArrowRight` | Like (`WATCH`) or vote for Option B in 1v1 |
| `i` / Info button | Toggle synopsis sheet |

---

## Local Development & Verification

```bash
npm install
npm run build --workspace=@reelpick/shared
npm run dev
```

- **Web UI (Vite)**: `http://localhost:5173` (proxies `/api` and `/ws` to `:3000`)
- **API & WebSocket Server (Fastify)**: `http://localhost:3000`

### Quality & Test Suite

```bash
npm run typecheck   # Type-checks @reelpick/shared, @reelpick/server, and @reelpick/web
npm test            # Runs Vitest unit & security integration tests across server and web
npm run build       # Compiles shared library, Fastify server, and Vite PWA bundle
```

---

## 🤖 100% AI / Vibe-Coded Transparency

ReelPick was conceived, architected, debugged, and polished **100% through AI-assisted / vibe coding** under human product direction and live homelab testing.

- **Automated Checks Built In**: Every commit runs strict TypeScript checks across `@reelpick/shared`, `@reelpick/server`, and `@reelpick/web`, plus Vitest unit and integration tests covering 1v1 knockout bracket progression, swipe card physics, Multi-Phone session voting & coin-flip tie-breaking, same-origin OAuth `forwardUrl` sanitization, guest artwork scoping, and couple seat isolation.
- **Community Review Welcome**: See [SECURITY.md](./SECURITY.md) — security reviews, bug reports, and pull requests are always welcome.

---

## Contributing, Security & License

- **Deployment & Reverse Proxy Guide**: [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)
- **Contributing Guide**: [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Security Policy**: [SECURITY.md](./SECURITY.md)
- **Changelog**: [CHANGELOG.md](./CHANGELOG.md)
- **License**: [MIT](./LICENSE)
