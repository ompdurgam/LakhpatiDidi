React 19 + Vite (PWA) frontend, Node/Express 5 API (TypeScript), MySQL 8+ database.

```
src/
  api/          typed fetch client, React Query hooks, query keys, notifications & broadcasts API
  app/          router, providers, AppShell (sidebar + header), RoleGuard, route errors, query persistence
  components/   ui/ (Icon, Button, Card, Drawer, Modal, Table, StatusBadge, ErrorBoundary, ...) and charts/
  data/         static master data (departments)
  features/     admin, applications, auth, blcc, block, department, didi, dpr,
                geo, households, monitoring, recommendations, reports, survey
  i18n/         i18next setup, Hindi-keyed tr() helper, en/ feature translations (hi is default)
  lib/          photoCapture, csv, lakhpatiMeter, money, push, pwaInstall, print, screenFit, timeAgo
  stores/       zustand: session (token, user, role) and ui (toast, search, drawer)
  styles/       tokens.css, base.css, per-area stylesheets, and styles/survey/
server/
  index.ts      bootstrap (listen, notification worker, graceful shutdown)
  app.ts        builds Express app, security headers, gzip compression, static dist/ serving
  routes.ts     mounts /api routers (public health, auth, notifications, media; protected staff routes)
  config.ts     environment settings (API_PORT, OTP_DEV_MODE, DB_POOL_LIMIT, PHOTO_STORAGE_DIR, DB_*)
  db/           pool.ts, migrate.ts, backfillGaps.ts, geo/ (LGD & boundaries), pld/ (PLD importer)
  middleware/   auth (bearer session + role guard), errorHandler, rateLimit
  shared/       ai, errors, format, i18n, otp, types, validation
  modules/      admin, applications, audit, auth, didi, dpr, geo, households,
                meta, monitoring, notifications, recommendations, surveys, users
database/       migrations/ (001–021), data/, README.md
e2e/            Playwright UI + API tests and e2e/fixtures/ (run against real API + MySQL)
scripts/        e2e-server.mjs, boundaries/, and refactor helper scripts
```

## Setup

Requires Node 22.18+ (runs the server's `.ts` files directly) and MySQL 8+ or MariaDB 10.4+.

```bash
npm install
cp .env.example .env                        # edit DB_* if MySQL differs from localhost root
npm run db:migrate                          # create database and run migrations 001–021
npm run db:admin -- 9XXXXXXXXX "Your Name"  # create first admin login
npm run geo:lgd                             # Chhattisgarh districts, blocks, GPs, villages
npm run dev                                 # API on :4000 + Vite on :5173 (proxies /api)
```

Open `http://localhost:5173` and log in with the admin mobile. While `OTP_DEV_MODE=true`, the OTP is displayed on screen (no SMS gateway required). Add additional staff accounts from the Admin screen.

### Data Import (LGD, PLD & Boundaries)

Run these after `npm run db:migrate`:

```bash
# 1. Import Chhattisgarh LGD hierarchy (district → block → GP → village)
npm run geo:lgd
# Optional custom CSV:
npm run geo:lgd -- path/to/lgd.csv

# 2. Import Potential Lakhpati Didi (PLD) Excel list (requires geo:lgd first)
npm run pld:import -- "Potential Lakhpati Didi 2026-27.xlsx"

# 3. Optional: import GeoJSON boundaries (levels: state | district | block | gram_panchayat | village)
npm run geo:boundaries -- --level village --file villages.geojson --code-field VILLAGE_LGD --source "CGSRLM 2026"
```

- `npm run pld:import` imports SHGs (matched on LokOS code), households/Didis (`is_pld = 1`, matched on `lokos_member_code` while preserving existing `hh_code` values), and any panchayat/village missing from the LGD directory. It is safe to re-run and writes `<file> - new places.csv` beside the workbook if any places were added without an LGD code.

The app ships with no demo data. Demo Bastar fixtures in `e2e/fixtures/` are loaded only into the separate test database during `npm run e2e`.

## Quality Checks

```bash
npm run typecheck     # TypeScript (tsc --noEmit)
npm run lint          # ESLint (typescript-eslint, react-hooks, import order)
npm run format:check  # Prettier formatting check (npm run format to fix)
npm test              # Vitest: client (jsdom) + server (node) unit & integration tests
npm run e2e           # Playwright UI + API tests on separate `lakhpati_didi_test` DB
                      # (ports 4100/5273; requires local MySQL running)
```

## Production & Deployment

For step-by-step Ubuntu, MySQL, Nginx, SSL, and PM2 deployment instructions, see [DEPLOYMENT.md](DEPLOYMENT.md) and [deploy.sh](deploy.sh).

```bash
npm run build         # type-check + build PWA into dist/
npm start             # Node API on :4000 (also serves built dist/ if run standalone)
```

Key production requirements:

- Set `NODE_ENV=production` and `OTP_DEV_MODE=false`, and wire an SMS provider in `server/shared/otp.ts`.
- Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (`npx web-push generate-vapid-keys`) for Web Push notifications (`NODE_ENV=production` requires them at push initialization).
- Configure `PHOTO_STORAGE_DIR` (defaults to `storage/photos/`) on persistent writable storage and proxy `/api/` with Nginx `location ^~ /api/` so `/api/media/*` photos are served by Express rather than static asset rules.
- Optional environment variables: `DB_POOL_LIMIT` (default `30`), `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `LOCAL_LLM_URL` for AI drafting, and `VITE_MAP_TILE_URL` / `VITE_MAP_ATTRIBUTION` for custom map tiles.
- Use a dedicated MySQL user instead of `root`, and serve over HTTPS (required for PWA installation and Web Push).
- API authentication, `requireRole` checks, and geographic scope assignments are enforced server-side across all protected routes.

## Features Backed by Express & MySQL

- **Auth & RBAC**: OTP login, session tokens, multi-role switching, server-side role guards, rate limiting, and block/district/GP area assignments.
- **Households & Surveys**: PLD beneficiary register (`pld:import`), filters, CRP assignment, CSV export, household tracker, offline IndexedDB survey queue, Didi photo capture/cropping, sharded disk photo storage (`/api/media/*`), and consent OTP.
- **Convergence Workflow**: Application tracking, department inbox, BLCC agenda & meeting mode, sanction/reject/request-info/deliver/follow-up/escalate actions, comments, and PDF/CSV exports.
- **Monitoring, Geo & Reporting**: Live block/district/state KPIs, trends, entitlement gap analysis, LGD & GeoJSON maps, and printable monthly reports.
- **Livelihood Planning & Admin**: Didi Lakhpati meter & profile, scheme recommendations, DPR builder (with optional AI drafting), Web Push notifications, broadcasts, AI settings, survey section toggles, user management, and audit logs.
