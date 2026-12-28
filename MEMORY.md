# MEMORY.md — Ann Pagar Ayu

Last updated: 2026-12-28

## 1. Project & Workflow Preferences
- **Stack:** npm workspaces monorepo with Vite + React + TypeScript + Tailwind CSS (`apps/web`), Node.js + Express + TypeScript (`apps/api`), PostgreSQL 19 + Drizzle ORM, and shared Zod schemas/formatters (`packages/shared`).
- **Active rules:** `Agents.md` product/architecture guardrails, `antislop` (`during` mode — no em dashes in UI copy, no dead links/fake stats, WCAG contrast, keyboard/focus/cursor accessibility, honest UI states), `ponytail` (`full` level — smallest complete change, zero bloat, one-line comments only for why).
- **UI language & formats:** English UI, Indonesian Rupiah integers (`Rp 1.500.000`, stored as `BIGINT`), `Asia/Jakarta` (`WIB` / `GMT+7`) display and day-boundary queries (stored in UTC `TIMESTAMPTZ`), domain terms `angpao`, `cingciu`, `no_angpao`.

## 2. Completed Milestones

### PRD
- Created `PRD.md` defining v1 scope, hardcoded 3-role matrix (`admin`, `leader`, `bridesmaid`), full 13-table PostgreSQL model, transaction guarantees (atomic queue numbering, atomic table moves, restaurant layout preload, dynamic `outstanding`), REST API surface, and 5 implementation phases.
- Key v1 decisions confirmed: local disk uploads behind a `StorageService` interface, JWT access + DB-hashed rotating refresh tokens, walk-in guest quick-add during attendance, admin guest pre-assignment in Layout Editor, single queue number per guest on partial arrivals, manual bridesmaid attendance marking (`present`/`late`/`absent`) by `admin`/`leader`, CSV + print reports.

### UI/UX Design (Stitch + `design.md`)
- Stitch project: `projects/14423074463951011253` (`Ann Pagar Ayu`)
- Stitch design system: `assets/17095363522102971405` (`Ann Pagar Ayu Brand System`), derived from `logo.jpg`:
  - Colors: Warm Cream `#F4F0E9` / `#F7F3E8`, Soft Ivory `#FDFBF8` / `#FDF9F0`, Obsidian `#141312` / `#0F0E0B`, Champagne `#BFA890`, Sand `#DFD6C9`.
  - Fonts: `Montserrat` (headings/wordmark) + `Plus Jakarta Sans` (body/UI/wide-tracked subtitles), `tabular-nums` for IDR & queue numbers, Material Symbols Outlined icons.
- Exported 6 Stitch HTML screens into `design/stitch/`:
  - `landing-page.html` (Desktop)
  - `admin-dashboard.html` (Desktop)
  - `admin-layout-editor.html` (Desktop)
  - `staff-login.html` (Mobile)
  - `field-assign-seat.html` (Mobile)
  - `field-attendance.html` (Mobile)
- Consolidated tokens, Tailwind config, and component rules in `design.md`.

### Phase 1 — Foundation & Auth (Completed & Verified)
- **Root & Shared (`@ann/shared`):** `package.json`, `.gitignore`, `.env.example`, `uploads/.gitkeep`, `packages/shared/src/{constants,schemas,format,index}.ts` (`ROLES`, `UPLOAD_BUCKETS`, `loginSchema`, `authUserSchema`, `formatIDR`, `formatWIB`, `getTodayWIBRangeUtc`).
- **API & DB (`@ann/api`):**
  - Full 13-table, 11-enum Drizzle schema in `apps/api/src/db/schema.ts`: `users`, `refresh_tokens`, `restaurants`, `events`, `event_assignments`, `guests`, `layouts`, `layout_elements`, `seat_assignments`, `payments` (no static `outstanding` column), `purchases`, `assets`, `cms_sections`.
  - Auth: `node:crypto` `scrypt` password hashing (`lib/password.ts`), JWT access token (15m) + HMAC-hashed DB-backed rotating `HttpOnly` refresh cookie (7d) (`lib/jwt.ts`), `requireAuth` / `requireRole` middleware, rate-limited `/api/auth/{login,refresh,logout,me}`.
  - Storage: `LocalDiskStorage` (`lib/storage.ts`) with MIME/size validation, UUID filenames, and path-traversal guards + `GET /api/uploads/:bucket/:filename` (public for `cms`, auth-protected for `attendance`/`receipts`/`avatars`).
  - `GET /api/health` returning `{ status: 'ok', timeWIB }`.
  - Programmatic push script `apps/api/src/db/push.ts` and idempotent seed `apps/api/src/db/seed.ts` (default admin: `admin` / `admin123` — change before production).
- **Frontend (`@ann/web`):**
  - Vite + React + TypeScript + Tailwind configured from `design.md` with dev proxy `/api -> http://localhost:3001`, `public/logo.jpg`, base accessibility/cursor/focus/`prefers-reduced-motion` styles.
  - Built `BrandLogo`, `AuthContext` (in-memory access token + deduplicated silent refresh), `ProtectedRoute`, `LandingPage` (`/`), `LoginPage` (`/login`), `AdminShell` (`/admin`, `/admin/layouts`), and `FieldShell` (`/app/seat`).
- **Verification passed:**
  - Created PostgreSQL DB `ann_pagar_ayu`, pushed 55 statements, confirmed all 13 tables in `public`.
  - Seed run twice (idempotent: created `admin`, then skipped).
  - `npm.cmd run test:phase1` passed: IDR/WIB formatters, storage validation & traversal guards, live auth login/me/refresh rotation/replay rejection/logout.
  - `npm.cmd run build` passed cleanly across `@ann/shared`, `@ann/api`, `@ann/web`.
  - Live HTTP smoke check returned `200` on `/`, `/login`, `/admin`, `/admin/layouts`, `/app/seat`, and proxied `/api/health`.

### Phase 2 — Admin Core CRUD (Completed & Verified)
- **Dependencies (`@ann/api`):** Added pure-JS `multer`, `qrcode`, `@types/multer`, `@types/qrcode` (Node 26 compatible, no native addons).
- **Shared (`@ann/shared`):**
  - Added domain enums: `EVENT_TYPES`, `EVENT_STATUSES`, `GUEST_TAGS`, `PAYMENT_METHODS`, `PAYMENT_STATUSES`, `PURCHASE_TYPES`, `ASSET_STATUSES`.
  - Added helpers: `formatWIBDate`, `formatWIBTime`, `toWIBInputParts`, `wibDateTimeToUtcIso`, `computePaymentStatus`.
  - Added Zod schemas & types for Users, Restaurants, Events, Guests (+ CSV/batch import), Payments, Purchases, and Assets.
- **API (`@ann/api`):**
  - Helpers & middleware: `lib/http.ts` (`HttpError`, Express 5-safe `parseUuidParam`, `extractUploadFilename`, `getPgErrorCode`), `lib/csv.ts` (RFC-4180 CSV parser), `lib/qr.ts` (branded SVG card, PNG buffer, data URL), `middleware/upload.ts` (`multer` memory storage wrapper).
  - Updated `app.ts` error handling (`HttpError`, `MulterError`, PG codes `23505`/`23503`/`22P02`) and mounted routers:
    - `/api/dashboard` — live KPIs (upcoming events, total collected, dynamic outstanding, pending bookings, failed photo count), upcoming events, recent payments, pending bookings, failed photo alerts.
    - `/api/users` — CRUD (no `passwordHash` leaks), duplicate username `409` ("Username is already taken"), self-deactivation/demotion `400`, password reset & deactivation revoke active refresh tokens in a transaction, avatar upload to `avatars` bucket.
    - `/api/restaurants` — CRUD with `eventCount`, `hasPreviousLayout`, and delete `409` when linked to events.
    - `/api/events` — CRUD with UTC storage / WIB `today`/`upcoming`/`past` filters, enriched dynamic `paidAmount`, `outstanding`, `paymentStatus`, `guestCount`, `assignedCount`, `bookedCount`, delete `409` when payments exist.
    - `/api/events/:eventId/guests` & `/api/guests` — CRUD, atomic CSV bulk import with row-level error reporting, individual QR SVG card & PNG export, and printable QR sheet endpoint.
    - `/api/payments` — partial payments with required receipt upload on create (optional replace on edit), dynamically computed `outstanding` & `paymentStatus`, delete cleans up receipt file and recalculates balance.
    - `/api/purchases` — CRUD with `asset`/`non_asset` totals and optional transactional auto-creation of a linked asset (`createAsset: true`).
    - `/api/assets` — CRUD with status summary (`available`/`in_use`/`broken`) and originating purchase link.
- **Frontend (`@ann/web`):**
  - Added `apiFetchBlob` and `downloadAuthFile` to `lib/api.ts`, shared types in `lib/adminTypes.ts`, and `@media print` rules for QR sheets in `index.css`.
  - Built reusable admin components in `components/admin/`: `AdminLayout` (desktop sidebar + responsive mobile drawer), `AuthImage`, `Modal`, `ConfirmDialog`, `StatusBadge`, `StateBlocks` (`LoadingBlock`, `ErrorBlock`, `EmptyBlock`). Removed obsolete `AdminShell.tsx`.
  - Built all Phase 2 pages in `pages/admin/`: `AdminDashboardPage`, `AdminUsersPage`, `AdminRestaurantsPage`, `AdminEventsPage`, `AdminGuestsPage` (CSV import + QR preview/download + portal print sheet), `AdminPaymentsPage` (Event Balances + Payment Ledger tabs + receipt lightbox), `AdminPurchasesPage`, `AdminAssetsPage`, and `AdminLayoutsStubPage` (honest Phase 3 placeholder).
- **Verification passed:**
  - `npm.cmd run build` passed cleanly across `@ann/shared`, `@ann/api`, `@ann/web`.
  - `npm.cmd run test:phase1` passed (no regressions).
  - `npm.cmd run test:phase2` (`apps/api/src/scripts/verify-phase2.ts`) passed: WIB/payment helpers, users CRUD/409/role guards/avatar auth/session revoke, restaurants & events CRUD/WIB filter/409, guests CRUD/CSV validation/QR SVG+PNG+sheet, payments partial/paid/overpaid dynamic balance & receipt auth, purchases auto-linked asset creation & assets status update, dashboard live KPI aggregation.
  - Em-dash scan across `apps/web/src` returned 0 matches.
  - Live HTTP smoke check returned `200` on `/`, `/login`, `/admin`, `/admin/events`, `/admin/restaurants`, `/admin/guests`, `/admin/payments`, `/admin/purchases`, `/admin/assets`, `/admin/users`, `/admin/layouts`, `/app/seat`, and proxied `/api/health`.

### Phase 3 — Bridesmaid Staffing & Layouts (Completed & Verified)
- **Shared (`@ann/shared`):**
  - Added constants: `ASSIGNMENT_STATUSES`, `BRIDESMAID_ATTENDANCE_STATUSES`, `LAYOUT_ELEMENT_TYPES`, `TABLE_SHAPES`, `LAYOUT_CANVAS_SIZE` (`2000`).
  - Added Zod schemas & types: `createAssignmentSchema`, `updateAssignmentSchema`, `initLayoutSchema`, `layoutElementInputSchema`, `saveLayoutSchema`, `preAssignGuestSchema`.
- **API (`@ann/api`):**
  - `GET /api/events/open` (`routes/events.ts`, registered before `/:id`) — returns upcoming open/assigned events and any events where the current user already has an assignment, with computed `bookingState` (`available`, `booked`, `assigned`, `cancelled`, `closed`).
  - `routes/assignments.ts` — mounted at `/api/events/:eventId/book`, `/api/events/:eventId/assignments`, and `/api/assignments`:
    - `POST /api/events/:eventId/book` (all auth) creates `booked` request queue entry (blocks past/non-open events and duplicate rows with `409`).
    - `GET /api/events/:eventId/assignments` (`admin`/`leader`) returns booked-first list, staffing summary (`understaffed`/`exact`/`overstaffed`), and `availableStaff` for admins.
    - `POST /api/events/:eventId/assignments` (`admin`) directly assigns or promotes `booked`/`closed` staff without blocking on `bridesmaidTotal` (blocks overwriting `cancelled` rows).
    - `PATCH /api/assignments/:id` (`admin`/`leader`) enforces leader `403` on status/cancel changes, preserves `cancelled` rows (`409` on reactivation, no hard-delete endpoint), and allows `admin`/`leader` attendance marking (`present`/`late`/`absent`).
  - `routes/layouts.ts` — mounted at `/api/events/:eventId/layout`:
    - `GET /` (all auth) returns event, layout (`null` if missing), `preloadCandidate` (most recent layout at same `restaurantId`), elements, seat assignments, and enriched guests.
    - `POST /init` (`admin`/`leader`) creates blank `2000 x 2000` layout or deep-copies most recent restaurant layout with new UUIDs, remapped `parentTableId`, `sourceLayoutId`, and zero copied `seat_assignments`.
    - `PUT /` (`admin`/`leader`) validates unique table names and chair numbering, upserts elements atomically inside a transaction (preserving existing IDs and `seat_assignments`), and nullifies surviving chair numbers temporarily to prevent unique-index collisions on renumbering.
    - `POST /pre-assign` & `DELETE /pre-assign/:guestId` (`admin`/`leader`) lock target chairs (`FOR UPDATE`), enforce capacity (`>= totalPax`, `409`) and occupancy conflicts (`409`), and atomically replace a guest's chair assignments.
- **Frontend (`@ann/web`):**
  - Updated `lib/adminTypes.ts`, `components/admin/StatusBadge.tsx`, `components/admin/AdminLayout.tsx` (added `Staff & Bookings`, removed `Phase 3` label on `Layout Editor`), `AdminEventsPage.tsx` (added `Staff` & `Layout` quick links), `AdminDashboardPage.tsx` (linked pending bookings to `/admin/assignments`), `FieldShell.tsx` (added `Book Event` + role-appropriate shortcuts), `index.css` (`.canvas-dotted-grid` and `.editor-slider`), and `App.tsx` (removed `AdminLayoutsStubPage.tsx`).
  - Built `pages/admin/AdminAssignmentsPage.tsx` — event selector with pending badge, non-blocking understaffed/overstaffed warning banner, booked-first approval queue, assigned team attendance toggles, direct assign modal, and soft-cancel modal with optional reason & history list.
  - Built `pages/field/FieldBookEventPage.tsx` — mobile-first open events request queue with `>= 44px` tap targets and clear single-action request status states.
  - Built `components/layout/layoutGeometry.ts` & `pages/admin/AdminLayoutEditorPage.tsx` — full freeform `2000 x 2000` drag-and-drop editor with blank/preload onboarding, zoom/fit/Space+pan, pointer drag/resize/rotate, keyboard nudge/delete, undo/redo (50 steps), table shape/chair-count/rotation inspector, chair status legend (`empty`, `reserved`, `partial`, `seated`), and guest pre-assignment modal (auto-saves unsaved edits before pre-assigning).
- **Verification passed:**
  - `npm.cmd run build` passed cleanly across `@ann/shared`, `@ann/api`, `@ann/web`.
  - `npm.cmd run test:phase1`, `npm.cmd run test:phase2`, and `npm.cmd run test:phase3` (`apps/api/src/scripts/verify-phase3.ts`) all passed.
  - Em-dash scan across `apps/web/src` returned 0 matches (`ZERO_EM_DASHES`).
  - Live HTTP smoke check returned `200` on `/`, `/admin`, `/admin/assignments`, `/admin/layouts`, `/app/seat`, `/app/book`, and proxied `/api/health`.

### Phase 4 — Field Operations Frontend (Completed & Verified)
- **Dependencies (`@ann/web`):** Added pure-JS `jsqr` for client-side camera QR code decoding with `BarcodeDetector` fast-path and manual QR entry fallback.
- **Shared (`@ann/shared`):**
  - Added constants: `ANGPAO_TYPES` (`angpao`, `cingciu`, `no_angpao`) and `PHOTO_STATUSES` (`pending`, `uploaded`, `failed`, `none`).
  - Added Zod schemas & types: `walkInGuestSchema`, `checkInGuestSchema`, `updatePhotoStatusSchema`, `seatGuestSchema`, `moveGuestSchema`.
- **API (`@ann/api`):**
  - `lib/ics.ts` — RFC 5545 `.ics` generator with `Asia/Jakarta` (`WIB` / `+0700`) `VTIMEZONE`, CRLF endings, and escaped text fields.
  - `lib/guestEnrichment.ts` — shared helper attaching `chairElementIds`, sorted `chairNumbers`, `tableElementId`, `tableLabel`, `seatedByName`, and `checkedInByName` to guest records.
  - `routes/events.ts` (registered before `/:id`):
    - `GET /api/events/today` — WIB day-boundary filter (all non-cancelled today events for `admin`, assigned-only for `leader`/`bridesmaid`) with guest/layout counts.
    - `GET /api/events/upcoming` — upcoming schedule with `isTodayWIB` flag and assignment metadata.
    - `GET /api/events/:id/ics` — `.ics` download (`403` for unassigned non-admins).
  - `routes/guests.ts` — enriched `GET /api/events/:eventId/guests` with `queueCounter`, `?qrCode=` lookup, table-name/queue-number search, extended summary counts, and `POST /api/events/:eventId/guests/walk-in` (all auth roles, sets `isWalkIn: true`, generates unique `APA-` QR code).
  - `routes/attendance.ts` — mounted at `/api/events/:eventId/attendance` and `/api/guests`:
    - `POST /api/events/:eventId/attendance/check-in` — locks `events` row (`FOR UPDATE`) for atomic queue numbering, handles partial & repeat check-ins (preserving original `queueNumber` and preventing downgrade of `'uploaded'` photos), and enforces `409` when `arrivedPax > totalPax` without `allowExceedTotalPax`.
    - `POST /api/guests/:id/photo` — saves uploaded attendance photo to `attendance` bucket and marks `photoStatus = 'uploaded'` (cleans up old file).
    - `PATCH /api/guests/:id/photo-status` — updates `pending`/`failed`/`none` without losing check-in data (`uploaded` requires existing `photoUrl`).
    - `POST /api/guests/:id/seat` — seats guest while keeping all pre-assigned chairs reserved (including partial arrivals), records `seatedBy`/`seatedAt`, returns `409` if unassigned without chairs, and `403` if a `bridesmaid` tries to change existing seats.
    - `POST /api/guests/:id/move` (`admin`/`leader` only) — locks target chairs (`FOR UPDATE`), checks capacity/occupancy (`409`), and atomically frees old chairs and assigns new chairs inside one transaction.
- **Frontend (`@ann/web`):**
  - Added `lib/imageCompression.ts` (client-side canvas resize to max 1280px JPEG @ 0.75 quality), `lib/fieldTypes.ts`, and `context/FieldEventContext.tsx` (persists active today event ID in `sessionStorage` + shared background photo upload queue surviving tab switches).
  - Built reusable field components in `components/field/`: `FieldLayout` (sticky top bar, desktop nav, role/account menu, mobile 4-tab bottom bar with upload badge), `ChairPickerModal` (table/chair picker with capacity warnings & auto-select for both seating and moving), and `QrScannerModal` (rear camera `BarcodeDetector`/`jsQR` scanner with graceful fallback + manual entry).
  - Built Field Ops pages in `pages/field/`: `FieldAssignSeatPage` (`/app/seat`), `FieldMapViewPage` (`/app/map`, pinch/wheel zoom & pan read-only `2000 x 2000` canvas with empty/reserved/partial/seated legend & tap details), `FieldAttendancePage` (`/app/attendance`, non-blocking photo capture -> QR/search/walk-in -> pax stepper & angpao type -> atomic queue confirmation + retry banner), `FieldUpcomingEventsPage` (`/app/upcoming`, `.ics` download + Open Live Ops shortcut), and refactored `FieldBookEventPage` (`/app/book`) into `FieldLayout`. Removed obsolete `FieldShell.tsx`.
- **Verification passed:**
  - `npm.cmd run build` passed cleanly across `@ann/shared`, `@ann/api`, `@ann/web`.
  - `npm.cmd run test:phase1`, `test:phase2`, `test:phase3`, and `test:phase4` (`apps/api/src/scripts/verify-phase4.ts`) all passed (including 5x concurrent check-in uniqueness, non-blocking photo fail/retry/auth, repeat check-in queue preservation, seat/move RBAC, and atomic chair transfer).
  - Em-dash scan across `apps/web/src` returned 0 matches (`ZERO_EM_DASHES`).
  - Live HTTP smoke check returned `200` on `/api/health`, `/`, `/login`, `/admin`, `/admin/assignments`, `/admin/layouts`, `/app/seat`, `/app/map`, `/app/attendance`, `/app/upcoming`, and `/app/book`.

### Phase 5 — Landing Page, CMS & Reports (Completed & Verified)
- **Shared (`@ann/shared`):**
  - Added constants: `CMS_SECTION_KEYS`, `PRICELIST_EVENT_TYPES`, `REPORT_TYPES`.
  - Added `wibDateRangeToUtc(fromWIB, toWIB)` helper in `format.ts` converting WIB date boundaries into UTC ranges with validation.
  - Added safe URL helpers (`safeHrefSchema`, `safeImageUrlSchema`, `safeImageUrlRequiredSchema`), Zod schemas/types for all 5 CMS sections (`hero`, `overview`, `portfolio`, `pricelist`, `contact`), `CMS_SECTION_SCHEMAS`, and `cmsLandingContentSchema`.
  - Added `DEFAULT_CMS_CONTENT` in `packages/shared/src/cmsDefaults.ts` (zero em dashes, zero fabricated stats, zero broken external image URLs, 3 starter IDR packages, Jakarta service area).
- **API (`@ann/api`):**
  - Extended `lib/csv.ts` with RFC-4180 `toCsv` (UTF-8 BOM, formula-injection escaping without corrupting negative integers) and `sendCsv`.
  - Added `routes/cms.ts`: public unauthenticated `GET /api/public/landing` (`Cache-Control: no-store`) and admin-only `/api/cms` (`GET /`, `POST /upload` to `cms` bucket, `PUT /:sectionKey` with Zod validation and upsert).
  - Added `routes/reports.ts` (admin-only `/api/reports`, all supporting `?format=csv`):
    - `GET /guest-book` — event-scoped guest list enriched with table/chairs/staff attribution, tag/angpao/status/search filters, summary KPIs.
    - `GET /financial` — WIB date range, dynamic `outstanding = price - COALESCE(SUM(payments.amount), 0)`, purchases breakdown (`asset` vs `non_asset`), `netCashflow = collected - purchases`.
    - `GET /assets` — status grouping (`available`/`in_use`/`broken`) and deduplicated purchase cost summary.
    - `GET /performance` — strictly computed from tracked `present`/`late`/`absent` attendance, `cancelled` assignments, and `guests.seated_by` counts.
  - Mounted `/api/public`, `/api/cms`, and `/api/reports` in `app.ts`, and updated `db/seed.ts` to idempotently seed all 5 `cms_sections` rows.
- **Frontend (`@ann/web`):**
  - Added CMS & report response types plus `ANGPAO_TYPE_LABELS` and `PHOTO_STATUS_LABELS` to `lib/adminTypes.ts`.
  - Added `Landing CMS` (`/admin/cms`) and `Reports` (`/admin/reports`) admin-only items to `AdminLayout.tsx`, plus `.no-print`, `.print-only`, and `.print-reset-layout` print styles in `index.css` preserving existing QR print sheet rules.
  - Replaced placeholder `LandingPage.tsx` with full CMS-driven public site (`hero` with butterfly motif & `/logo.jpg` fallback, `overview` with conditional verified stats, filterable `portfolio` with lightbox modal, IDR `pricelist` with WhatsApp prefill links, populated `contact` cards, footer, sticky nav + mobile menu).
  - Built `pages/admin/AdminCmsPage.tsx` — 5-tab form editor with image uploads (`/api/cms/upload`), reorderable array editors, live `formatIDR` and `wa.me` previews, dirty tracking, save/discard, and `Preview Landing Page` link.
  - Built `pages/admin/AdminReportsPage.tsx` — URL-synced 4-tab report center with WIB date filters, quick ranges, attendance photo lightbox, KPI strips, authenticated CSV export, and clean print view.
  - Registered `/admin/cms` and `/admin/reports` routes in `App.tsx`.
- **Verification passed:**
  - `npm.cmd run build` passed cleanly across `@ann/shared`, `@ann/api`, `@ann/web`.
  - `npm.cmd run db:seed` run twice cleanly (seeded 5 default CMS sections, then skipped all idempotently).
  - `npm.cmd run test:phase1`, `test:phase2`, `test:phase3`, `test:phase4`, and `test:phase5` (`apps/api/src/scripts/verify-phase5.ts`) all passed (public landing unauthenticated access, non-admin `403` guards, CMS upload/MIME validation/public GET, invalid URL/non-integer price `400`, CMS persistence + restoration, and all 4 reports in JSON + CSV).
  - Em-dash scan across `apps/web/src` returned 0 matches (`ZERO_EM_DASHES`).
  - Live HTTP smoke check returned `200` on `/api/health`, `/api/public/landing`, `/`, `/admin/cms`, `/admin/reports`, and proxied `/api/health` & `/api/public/landing`.

### Motion Polish — GSAP Animations (`@ann/web`)
- Installed `gsap` in `@ann/web` and added shared helper `apps/web/src/lib/motion.ts` (`ScrollTrigger` registration, `EASE_EDITORIAL`/`EASE_GENTLE`, `prefersReducedMotion()`, and `animateSvgStrokeDraw()`).
- Added reduced-motion-safe, `gsap.context()`-cleaned animations:
  - `LandingPage.tsx`: Staggered hero text entrance (hero `<img>` stays at `opacity: 1` for LCP), gentle hero frame parallax (`ScrollTrigger`), butterfly SVG stroke-draw, scroll-triggered section reveals (Overview, highlights, stats, Pricelist, Contact), portfolio card reveals + filter re-staggers, and lightbox/mobile menu transitions.
  - `LoginPage.tsx`: `<BrandLogo />` butterfly stroke-draw, subtle login card lift, and horizontal shake feedback on login errors.
  - `AdminDashboardPage.tsx`: One-shot staggered entrance for the 4 KPI cards.
  - `FieldAttendancePage.tsx`: Check-in confirmation card reveal and queue number scale pop.
- Verified with `npm.cmd run build`, `ZERO_EM_DASHES`, and HTTP `200` smoke checks on `/`, `/login`, `/admin`, `/app/attendance`.

### Bride Guest Book Share Link (Completed & Verified)
- **Shared (`@ann/shared`):** Added `GUEST_BOOK_SHARE_DEFAULT_EXPIRY_DAYS` (`30`), `guestBookShareOptionsSchema`, `DEFAULT_GUEST_BOOK_SHARE_OPTIONS` (`showPhotos: true`, `showAngpao: true`, `showPhone: false`), and Zod schemas/types for creating, updating, and regenerating share links.
- **Database (`@ann/api`):** Added `guest_book_shares` table in `apps/api/src/db/schema.ts` (UNIQUE `event_id`, UNIQUE `token`, `is_active`, nullable `expires_at`, `options` JSONB, FK `created_by` ON DELETE SET NULL, FK `event_id` ON DELETE CASCADE). Both FKs and constraints verified in PostgreSQL.
- **API (`@ann/api`):**
  - Exported `loadPublicCmsContact()` from `routes/cms.ts` for real contact links on active, expired, and disabled share pages.
  - Added `routes/guestBookShares.ts`:
    - Admin-only `/api/events/:eventId/guest-book-share` (`GET`, `POST`, `PATCH`, `POST /regenerate`, `DELETE` soft-revoke) with 32-byte `base64url` tokens, default `event_at + 30 days` UTC expiry, and `409` on duplicate event share.
    - Public rate-limited (`600 req/min`, `X-Robots-Tag: noindex, nofollow`) `/api/public/guest-book`: `GET /:token` (JSON + `?format=csv`, `Cache-Control: no-store`, strict allowlist omitting `seatedBy`/`checkedInBy`/`photoStatus`/`qrCode`/raw upload URLs/`price`) and `GET /:token/photo/:guestId` (token-verified, event-scoped proxy keeping `uploads/attendance/` authenticated, `?download=1` sanitized attachment filename).
  - Mounted `/api/public/guest-book` before `/api/public` and `/api/events/:eventId/guest-book-share` before `/api/events` in `app.ts`.
- **Frontend (`@ann/web`):**
  - Added share link and public guest-book types to `lib/adminTypes.ts`.
  - Built `components/admin/GuestBookShareModal.tsx` (generate, copy, open preview, visibility toggles, WIB expiry + `+30 Days` / `Reset to Event + 30 Days` / `No expiration`, regenerate & disable/re-enable with confirmations) and wired **`Share with Bride`** into `AdminReportsPage.tsx` (Guest Book tab).
  - Built standalone `pages/PublicGuestBookPage.tsx` at `/share/guest-book/:token` (native `fetch`, no `AuthContext`, editorial cream/ivory design, KPI progress strip, Guest List & Photo Gallery views, mobile cards + desktop/print table, keyboard-accessible Lightbox, CSV export, Print view, 25s visibility-aware polling that stops on `404`/`410`, friendly expired/revoked/not-found states with CMS contact links).
- **Verification passed:**
  - `npm.cmd run build` passed across `@ann/shared`, `@ann/api`, `@ann/web`.
  - `npm.cmd run test:share` (`apps/api/src/scripts/verify-guest-book-share.ts`) passed (admin-only RBAC, default +30d expiry, `409` duplicate, privacy leak assertions on JSON & CSV, photo proxy & cross-event isolation, raw upload `401`, visibility toggles, `410 EXPIRED` / `410 REVOKED`, token regeneration invalidating old token with `404`).
  - `npm.cmd run test:phase1` and `test:phase5` passed (no regressions).
  - Em-dash scan across `apps/web/src` returned `ZERO_EM_DASHES`.
  - Live HTTP smoke check passed: `/api/health` (`200`), `/api/public/landing` (`200`), `/api/public/guest-book/invalid-token` (`404 NOT_FOUND`, `X-Robots-Tag: noindex, nofollow`), and Vite preview `/share/guest-book/test-token` (`200`, `hasRoot=True`).

## 3. Environment & Technical Quirks
- **PowerShell script policy:** `npm.ps1` / `npx.ps1` are blocked on this machine; always use `npm.cmd` and `npx.cmd`.
- **Node.js v26.1.0:** Avoid native C++ addons (`argon2`, `bcrypt`); built-in `node:crypto` `scrypt` is used instead.
- **Drizzle Kit CLI workaround & PG19 quirk:** `drizzle-kit@0.30.6` CLI fails with `require is not defined in ES module scope` inside `"type": "module"` workspaces on Node 26. Additionally, on PostgreSQL 19 (which stores `NOT NULL` as named `pg_constraint` entries), `pushSchema` generates `DROP CONSTRAINT "*_not_null"` statements for existing tables and fails with `42P16: column "id" is in a primary key`. For incremental table/column additions on this existing PG19 DB, apply targeted idempotent SQL DDL directly rather than relying on `pushSchema`.
- **Database:** Local PostgreSQL 19 (`postgresql-x64-19`). Connection string lives in gitignored `.env` (never commit or log credentials).

## 4. Next Up & Deferred Items
- **Status:** All 5 planned v1 phases plus the Bride Guest Book Share Link feature are complete and verified via automated API/helper suites and HTTP smoke checks.
- **Deferred / Risks:** Interactive browser click-through of Phase 1–5 UI screens and `/share/guest-book/:token` (especially Guest Book modal/preview, photo gallery/lightbox, CSV download, print preview, Landing Page CMS updates, Layout Editor drag/rotate/resize, mobile Map View pinch-zoom, and camera QR/photo flows) and `npm audit` warning triage not yet done; replace default `admin` / `admin123` credentials, configure real contact details & portfolio photos in `/admin/cms`, and run behind HTTPS (`NODE_ENV=production`) before deployment.
