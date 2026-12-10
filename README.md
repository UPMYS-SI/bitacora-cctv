# Camera Review Logbook (Bitácora de cámaras)

Web application for daily CCTV camera inspection logs built with **React 19**, **Vite 6**, **Tailwind CSS v4**, **Cloudflare Workers**, and **Cloudflare D1**. The operational interface is in neutral Spanish.

Reviews start visually OK for fast daily capture but stay **unconfirmed until explicit validation**. Each local calendar date allows **one immutable validated review**, storing a full snapshot of camera names, IPs, locations, statuses, and observations for A4 printing and audit history.

## Quick start

Requires **Node.js 24+** and `npm`.

```sh
npm install
npm run build
npm run db:local
npm run preview
```

Open the local URL printed by Wrangler (default `http://127.0.0.1:8787`). Local D1 state lives inside `.wrangler/` and never touches remote Cloudflare resources. The all-zero `database_id` in [`wrangler.jsonc`](wrangler.jsonc) is a local-development placeholder.

For frontend hot reload, keep `npm run preview` running in one terminal and start `npm run dev` in another (Vite proxies `/api` to `127.0.0.1:8787`).

## Core capabilities

| Module | What it does |
| --- | --- |
| **Daily Capture (`Revisión del día`)** | Groups active cameras by building and NVR (collapsible buildings, 2-column desktop grid), 1-click **OK / Falla** toggle, quick failure reason chips, latest-review recurrence alerts, bulk NVR failure/restore, search by camera/IP/location/NVR/building, per-date local draft recovery, and confirmation before irreversible validation. |
| **Monthly Calendar (`Calendario`)** | Monday-first Mon–Wed–Fri compliance view showing scheduled completed, missed days, extraordinary reviews, monthly incidents, and direct click-through to any validated report. |
| **History (`Historial`)** | Searchable, filterable list (by responsible, month, or failures-only) with 1-click report printing and UTF-8 BOM CSV export. |
| **Inventory (`Inventario`)** | Tabular **Edificios y NVRs** and **Cámaras** views with optional IP (1-click copy) and location fields, per-row inline edit mode, batch quick-add (`+ Alta rápida`), active/inactive toggles, and dirty-state navigation guards. |
| **A4 Print Report (`Reporte validado`)** | Native `window.print()` monochrome A4 layout grouped by building and NVR with IP/location metadata, totals, incident summary, CSV export, and two signature lines. No external PDF service or library. |

## Security & Cloudflare deployment

> **Important:** This application intentionally has **no built-in authentication or roles**. Anyone who can reach `/api/*` can read/edit inventory and submit reviews. The remembered responsible name is a browser convenience field (`localStorage`), not verified identity. Protect any public hostname with **Cloudflare Access** or restrict it to a trusted internal network, and never store camera passwords or credentials in names or observations.

Manual deployment steps:

```sh
npx wrangler login
npx wrangler d1 create camera-logbook
```

Paste the returned `database_id` into [`wrangler.jsonc`](wrangler.jsonc) (keeping binding `DB`), then apply the schema and deploy:

```sh
npm run db:remote
npm run deploy
```

[`migrations/0001_initial.sql`](migrations/0001_initial.sql) is additive (`CREATE TABLE IF NOT EXISTS` + `INSERT OR IGNORE`). Always back up D1 before applying schema changes to an existing deployment.

## Verification

```sh
npm test                       # Full suite (API, SQLite, domain, control, UI SSR, Worker/D1 integration)
npm run test:integration       # Real Worker + ephemeral Miniflare D1 integration tests only
npm run build                  # Production frontend bundle
npx wrangler deploy --dry-run  # Local Worker packaging check without deploying
```

`npm test` uses the built-in Node test runner (`node:test`) and `node:sqlite`, plus an isolated ephemeral Miniflare/workerd D1 runtime. It requires no Cloudflare account, remote resources, or running dev server.

## Project structure

| Path | Responsibility |
| --- | --- |
| [`src/`](src/) | React UI (`App`, `Capture`, `Calendar`, `Inventory`, `Report`), pure domain & control logic, API client, and stylesheet |
| [`worker/index.js`](worker/index.js) | Validated JSON API (`/api/inventory`, `/api/reviews`, `/api/reviews/:id`) and D1 persistence |
| [`migrations/`](migrations/) | Additive initial D1 SQLite schema |
| [`tests/`](tests/) | API, SQLite, domain, operational control, SSR/UX, and Miniflare Worker/D1 integration tests |
| [`docs/`](docs/) | [API reference](docs/api.md) and [interface behavior guide](docs/interface.md) (in Spanish) |
| [`wrangler.jsonc`](wrangler.jsonc) | Cloudflare Worker, static assets, and D1 binding configuration |

## License

[MIT](LICENSE)
