# Contributing to ReelPick

Thanks for helping improve ReelPick!

## Local Development

```bash
npm install
npm run build --workspace=@reelpick/shared
npm run dev
```

- Web UI runs on `http://localhost:5173` (proxying `/api` and `/ws` to `:3000`).
- Fastify server runs on `http://localhost:3000`.

## Quality Checks
Before opening a pull request, make sure all checks pass:

```bash
npm run typecheck
npm test
npm run build
```

## Guidelines
- Keep `packages/shared` and `apps/server` strictly ESM-compatible (`import ... from './file.js'`).
- Keep guest routes (`/api/rooms/:code/*` and `/ws`) strictly scoped to the active session's swipe deck artwork and state.
- Preserve zero `"Plex"` branding and zero amber trade dress across the live UI.
