# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| `3.0.x` | Yes |
| `< 3.0` | No |

---

## Security Architecture

ReelPick is designed so you can invite friends to swipe and pick movies without sharing media server credentials or broad library access:

1. **Zero Client-Side Token Exposure**: Account tokens stay strictly on the ReelPick backend. Guest session artwork requests go through session-scoped server endpoints verified strictly against the active swipe deck's thumbnails.
2. **AES-256-GCM Encrypted Persistence**: `state.json` encrypts owner and shared friend tokens using a key derived via `scrypt` from `APP_SECRET` (or auto-generated `/data/secret.key`).
3. **Session-Scoped Guest Tokens**: QR guests receive HMAC-signed session tokens scoped strictly to the specific session code they joined. Guests cannot browse libraries, change admin settings, or access other sessions.
4. **Strict Same-Origin OAuth Returns**: `forwardUrl` callbacks sanitize paths and pin strictly to the verified request origin.
5. **WebSocket & HTTP Hardening**: WebSocket upgrades validate the `Origin` header against `PUBLIC_URL` / request `Host`, HTTP routes apply rate limiting (`@fastify/rate-limit`), and responses set `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and a strict `Content-Security-Policy`.

---

## AI / Vibe-Coded Audit Disclosure

ReelPick was generated **100% with AI / vibe coding** alongside automated TypeScript checks and Vitest security tests. While core invariants (guest scope, artwork guards, origin checks, `forwardUrl` validation) are tested in CI, we strongly encourage independent review before exposing any instance to untrusted public traffic.

---

## Reporting a Vulnerability

Please **do not open a public GitHub issue** for security vulnerabilities.

Instead, report findings privately using **GitHub Security Advisories** ("Security" → "Advisories" → "Report a vulnerability" in this repository) with:
- A clear description of the vulnerability and affected endpoint/component
- Steps to reproduce or proof-of-concept request/payload
- Any suggested remediation if known
