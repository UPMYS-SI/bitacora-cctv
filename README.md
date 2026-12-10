# Camera Review Logbook (Bitácora de cámaras)

Web application for daily CCTV camera inspection logs built with **React 19**, **Vite 6**, **Tailwind CSS v4**, **Cloudflare Workers**, and **Cloudflare D1**. The operational interface is in neutral Spanish.

Reviews start visually OK for fast daily capture but stay **unconfirmed until explicit validation**. Each local calendar date allows **one immutable validated review**, storing a full snapshot of camera names, IPs, locations, statuses, and observations for A4 printing and audit history.

## Quick start

Requires **Node.js 24+** and `npm`.

```sh
npm install
cp .dev.vars.example .dev.vars
npm run build
npm run db:local
npm run preview
```

Copy [`.dev.vars.example`](.dev.vars.example) to `.dev.vars` (git-ignored) **before** `npm run preview`: it enables the loopback-only development bypass (`ALLOW_UNAUTHENTICATED_LOCAL=true` plus `LOCAL_DEV_USER_EMAIL=desarrollo@local`), so `http://127.0.0.1:8787` and `http://localhost:8787` open without a Cloudflare Access login. Production stays fail-closed — without `TEAM_DOMAIN` and `POLICY_AUD`, every request on a non-loopback host returns `503`.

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

Authentication is enforced by the Worker itself through **Cloudflare Access (Zero Trust)**, as a defense-in-depth layer in front of D1. Every request is verified **before** any route is matched, so an unauthenticated call can never read or write inventory or reviews.

- The Worker validates the `Cf-Access-Jwt-Assertion` header issued by Cloudflare Access: **RS256** signature against the keys published at `${TEAM_DOMAIN}/cdn-cgi/access/certs` (looked up by `kid`, cached for 5 minutes, refreshed on key rotation), `iss` exactly equal to `TEAM_DOMAIN`, `aud` containing `POLICY_AUD`, plus `exp` and `nbf` (5-second tolerance).
- **Fail-closed:** if `TEAM_DOMAIN` or `POLICY_AUD` is missing or invalid, every non-loopback request returns `503` and D1 is never queried.
- `ALLOW_UNAUTHENTICATED_LOCAL=true` bypasses Access **only** for plain `http://` loopback hosts (`localhost`, `127.0.0.1`, `[::1]`, optional port). HTTPS, public hostnames, and every other origin always require a valid Access JWT.
- Status codes: `401` for a missing, malformed, forged, or expired token; `403` for a valid token issued for a different application; `503` for missing configuration or unreadable Access signing keys. Every API response carries `Cache-Control: no-store` and `Vary: Cf-Access-Jwt-Assertion`.
- `GET /api/auth/me` returns the authenticated identity (`{ authenticated, mode, email, logoutUrl }`). Signing out goes through `/cdn-cgi/access/logout`, which Cloudflare serves for Access-protected hostnames.

### Cloudflare Zero Trust setup

1. In the Cloudflare dashboard open **Zero Trust → Access → Applications** and add a **Self-hosted** application for the Worker hostname (for example `bitacora.example.com`).
2. Add an **Allow** policy and choose who may enter: specific emails, email domains, or an identity provider group.
3. Save the application and copy its **Application Audience (AUD) Tag** from the application overview.
4. Store `TEAM_DOMAIN` (`https://<your-team-name>.cloudflareaccess.com`) and `POLICY_AUD` as Worker secrets, or define them as `vars` in [`wrangler.jsonc`](wrangler.jsonc):

```sh
npx wrangler secret put TEAM_DOMAIN
npx wrangler secret put POLICY_AUD
```

5. Deploy with `npm run deploy`. Access now serves the login page and the Worker rejects any request that arrives without a valid Access JWT.

Camera passwords and credentials still never belong in names, observations, or IP fields. The remembered responsible name is a browser convenience field (`localStorage`), not identity.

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
npm test                       # Full suite (auth, API, SQLite, domain, control, UI SSR, Worker/D1 integration)
npm run test:integration       # Real Worker + ephemeral Miniflare D1 integration tests only
npm run build                  # Production frontend bundle
npx wrangler deploy --dry-run  # Local Worker packaging check without deploying
```

`npm test` uses the built-in Node test runner (`node:test`) and `node:sqlite`, plus an isolated ephemeral Miniflare/workerd D1 runtime. It requires no Cloudflare account, remote resources, or running dev server.

## Project structure

| Path | Responsibility |
| --- | --- |
| [`src/`](src/) | React UI (`App`, `Capture`, `Calendar`, `Inventory`, `Report`), pure domain & control logic, API client, and stylesheet |
| [`worker/index.js`](worker/index.js) | Validated JSON API (`/api/auth/me`, `/api/inventory`, `/api/reviews`, `/api/reviews/:id`) and D1 persistence |
| [`worker/access.js`](worker/access.js) | Cloudflare Access JWT verification (Web Crypto RS256, JWKS cache) and fail-closed guard |
| [`migrations/`](migrations/) | Additive initial D1 SQLite schema |
| [`tests/`](tests/) | API, SQLite, domain, operational control, SSR/UX, and Miniflare Worker/D1 integration tests |
| [`docs/`](docs/) | [API reference](docs/api.md) and [interface behavior guide](docs/interface.md) (in Spanish) |
| [`.dev.vars.example`](.dev.vars.example) | Template for local `.dev.vars` (loopback dev mode, commented Access variables) |
| [`wrangler.jsonc`](wrangler.jsonc) | Cloudflare Worker, static assets, and D1 binding configuration |

## License

[MIT](LICENSE)
