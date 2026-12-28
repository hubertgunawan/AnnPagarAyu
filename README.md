# Ann Pagar Ayu

Bridesmaid management system for weddings, engagements, and birthdays across three surfaces:
1. **Landing Page (`/`)**: Public single-page site (to be driven by the Admin CMS in Phase 5).
2. **Field Operations (`/app/*`)**: Mobile-first app for bridesmaids and leaders (guest seating, table map, upcoming events, booking requests, and attendance check-in).
3. **Admin Console (`/admin/*`)**: Desktop-first dashboard for admins (plus layout editor access for leaders).

## Architecture

npm workspaces monorepo:
- `packages/shared` (`@ann/shared`): Hardcoded roles (`admin`, `leader`, `bridesmaid`), upload buckets, Zod schemas, and `formatIDR` / `formatWIB` / `getTodayWIBRangeUtc` helpers.
- `apps/api` (`@ann/api`): Node.js + Express + TypeScript REST API, PostgreSQL + Drizzle ORM, `node:crypto` `scrypt` password hashing, JWT access + rotating DB-hashed refresh cookies, and local disk upload storage.
- `apps/web` (`@ann/web`): Vite + React + TypeScript + Tailwind CSS SPA following [design.md](design.md).
- `uploads/`: Server-local upload buckets (`attendance/`, `receipts/`, `avatars/`, `cms/`).

## Prerequisites

- **Node.js** (tested on v26.1.0) and **npm**
- **PostgreSQL 19** running locally

> **Windows PowerShell note:** If script execution policy blocks `npm.ps1` / `npx.ps1`, use `npm.cmd` and `npx.cmd` instead of `npm` and `npx`.

## Quick Start

1. **Install dependencies:**
   ```powershell
   npm.cmd install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and set `DATABASE_URL` plus two random JWT secrets:
   ```powershell
   Copy-Item .env.example .env
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Run the secret generator twice and paste the values into `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` in `.env`. Never commit `.env`.

3. **Create the PostgreSQL database:**
   ```sql
   CREATE DATABASE ann_pagar_ayu;
   ```
   (Matches the database name configured in your `DATABASE_URL`.)

4. **Build shared package:**
   ```powershell
   npm.cmd run build -w @ann/shared
   ```

5. **Push the schema and seed the default admin:**
   ```powershell
   npm.cmd run db:push
   npm.cmd run db:seed
   ```

## Database Schema & Migrations

The single source of truth for the PostgreSQL schema is [apps/api/src/db/schema.ts](apps/api/src/db/schema.ts) (13 tables, 11 enums):
- `users`, `refresh_tokens`, `restaurants`, `events`, `event_assignments`, `guests`, `layouts`, `layout_elements`, `seat_assignments`, `payments`, `purchases`, `assets`, `cms_sections`.
- All timestamps are stored as UTC `TIMESTAMPTZ` and displayed in `Asia/Jakarta` (`WIB`).
- All currency values are stored as integer `BIGINT` (IDR). `payments` intentionally has no `outstanding` column; it is computed dynamically as `events.price - COALESCE(SUM(payments.amount), 0)`.

### Applying Schema Changes (`db:push`)

1. Edit [apps/api/src/db/schema.ts](apps/api/src/db/schema.ts).
2. Run:
   ```powershell
   npm.cmd run db:push
   ```
   (Or `npm.cmd run db:push -w @ann/api`.)
3. **Data-loss safety guard:** [apps/api/src/db/push.ts](apps/api/src/db/push.ts) checks `hasDataLoss` before executing SQL. If a change would drop a table or column, it aborts and lists the warnings. Review them carefully, back up your database first, and only pass `-- --force` when intentional:
   ```powershell
   npm.cmd run db:push -w @ann/api -- --force
   ```

> **Why `push.ts` instead of `drizzle-kit push` CLI?** `drizzle-kit@0.30.6` CLI fails under Node v26.1.0 inside `"type": "module"` workspaces (`require is not defined in ES module scope`). [apps/api/src/db/push.ts](apps/api/src/db/push.ts) loads `drizzle-kit/api`'s `pushSchema` via `createRequire(import.meta.url)` to avoid that issue.

### Production / Versioned Migrations

Versioned SQL migration files are not enabled yet in Phase 1. Before deploying to production:
- Always back up PostgreSQL (`pg_dump`) and the `uploads/` directory before applying schema changes.
- To adopt tracked SQL migrations later, generate SQL diffs using `drizzle-kit/api` (`generateDrizzleJson` + `generateMigration`) into `apps/api/drizzle/` and apply them with `drizzle-orm/node-postgres/migrator`.

### Seeding

```powershell
npm.cmd run db:seed
```
- Creates upload bucket directories (`uploads/{attendance,receipts,avatars,cms}`).
- Inserts the default admin account (`admin` / `admin123`) using `onConflictDoNothing()`, so running it multiple times is safe.
- **Change the default admin password before any production deployment.**

## Running Locally

Start API and frontend in separate terminals:
```powershell
npm.cmd run dev:api   # http://localhost:3001
npm.cmd run dev:web   # http://localhost:5173 (proxies /api to :3001)
```

Production build & API start:
```powershell
npm.cmd run build
npm.cmd run start -w @ann/api
```

## Verification

Run the Phase 1 self-checks (IDR/WIB formatters, upload path-traversal/MIME guards, and live login/refresh rotation/replay rejection/logout cycle):
```powershell
npm.cmd run test:phase1
```

## Project Documents

- [PRD.md](PRD.md): Full product scope, data model, transaction guarantees, API surface, and 5 phases.
- [Agents.md](Agents.md): Product rules and engineering guardrails.
- [design.md](design.md): Brand tokens, typography, component rules, and Stitch HTML exports.
- [MEMORY.md](MEMORY.md): Completed milestones, local quirks, and next steps.
