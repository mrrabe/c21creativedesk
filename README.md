# C21 Masters — Creative Desk (React + Vite + Cloudflare Workers + D1)

## Architecture
- React 19 + Vite app shell and build pipeline.
- Cloudflare Worker API in `src/worker/index.js`.
- Cloudflare D1 binding: `env.DB`.
- D1 database: `d1creativedesk` (ID configured in `wrangler.jsonc`).
- Static production assets are built into `dist/` and served by the Worker Assets binding.

## Important migration note
This is a React/Vite-hosted compatibility migration. The existing C21 screen markup and its established interaction controller are retained under `public/` and mounted by the React root so the existing task register, dashboard, reports, settings, login, and other interactions are not discarded during the infrastructure conversion. The screen/controller has **not yet been refactored into individual React components/hooks**. That should be a separate staged UI refactor after the D1-backed app is verified.

## Install
```bash
npm install
```

## Local development
Terminal 1 (Worker + D1 local/remote binding):
```bash
npm run dev:worker
```
Terminal 2 (Vite):
```bash
npm run dev
```
Open `http://localhost:5173`. Vite proxies `/api` to the Worker at port 8787.

## Build and deploy
```bash
npm run build
npx wrangler login
npm run deploy
```

## D1 commands
```bash
npm run db:info
npm run db:tables
```
Only apply `database/schema.sql` to an empty database or after taking a backup and reviewing existing tables. Do not blindly re-run schema setup on production data.

## API health check
The Worker supports `/api?action=health`. After deploy, open:
`https://creativedeskc21.<your-subdomain>.workers.dev/api?action=health`

A successful health response confirms the Worker route responds; use the app login and create/edit/delete workflow plus D1 queries to verify actual persistence.
