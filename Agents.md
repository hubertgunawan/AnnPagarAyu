# AGENTS.md — Ann Pagar Ayu (Bridesmaid Management System)

This document defines the product scope, architecture decisions, business rules, and engineering guardrails for **Ann Pagar Ayu**. Coding agents and contributors must follow these rules strictly when implementing features.

---

## 1. Project Overview

Ann Pagar Ayu is a web application for managing wedding, engagement, and birthday bridesmaid operations across three surfaces:
1. **Landing Page** — Public single-page site (`hero`, `overview`, `portfolio`, `pricelist`, `contact info`), editable via the Admin CMS.
2. **Frontend (Field Operations)** — Mobile-first interface used by bridesmaids and leaders during live events (attendance/check-in, guest seating, table map view, event booking requests).
3. **Backend (Admin Console)** — Desktop-first dashboard for administrators (event management, guest/QR management, payments, purchases/assets, bridesmaid assignments, freeform layout editor, CMS, and reports).

---

## 2. Core Technical Standards

- **Timezones:** Store all timestamps in **UTC**. Convert to `Asia/Jakarta` (`WIB` / `GMT+7`) for display and when computing "today's event" date range filters before querying the database.
- **Currency:** Indonesian Rupiah (`IDR`). Store all monetary values as **integers** (`BIGINT` / `INTEGER`). Never use floating-point types for prices, payments, or purchases.
- **Authentication & Authorization (No Dynamic RBAC in v1):**
  - Hardcode exactly three roles: `admin`, `leader`, `bridesmaid`.
  - Do **not** build dynamic Role Management or Access Management CRUD tables/menus for v1.
  - Access rules:
    - `admin`: Full access to Backend and Frontend.
    - `leader`: Full access to Frontend + Layout Management + ability to move guests between tables.
    - `bridesmaid`: Access to Frontend only.
  - **All frontend flows—including Attendance—require authentication.** *(Exception: the read-only tokenized Bride Guest Book share link `/share/guest-book/:token`.)*

---

## 3. Architectural Decisions & Guardrails

### 3.1 Attendance & Check-In Flow
- Accessible **only after login**.
- **Async Photo Upload (Non-blocking):**
  - Take the guest photo first, compress it client-side, and start uploading in the background.
  - Allow the bridesmaid to immediately continue with QR scan / guest search and selecting `angpao` type (`angpao`, `cingciu`, `no_angpao`) while the photo uploads.
  - **Do not** block saving the check-in record on the image upload completing.
  - Store `photo_status` (`pending`, `uploaded`, `failed`) alongside `photo_url` so failed uploads can be retried without losing attendance data.
- **Atomic Queue Numbering:** Generate the guest check-in sequence number inside a database transaction or with row-level locking to prevent duplicate numbers during concurrent scans.
- **No Offline Mode for v1:** Do not build IndexedDB/service-worker offline sync for v1. Rely on fast, atomic backend endpoints and clear error/retry states on poor connections.

### 3.2 Seating, Partial Arrivals & Moving Guests
- **Partial Arrivals:** When a guest arrives partially (e.g., `arrived_pax < total_pax`), keep all assigned chairs reserved for that guest so their group sits together. Track `arrived_pax` separately from `total_pax` so leaders still know who has not arrived yet.
- **Map View (Frontend):** Read-only zoomable map showing empty vs. reserved/seated chairs.
- **Moving Guests Between Tables:**
  - Restricted to `leader` (and `admin`).
  - Must execute inside a **single database transaction**: unassign old chairs and assign new chairs atomically.
  - Warn or block if the target table lacks enough empty chairs for the guest's `total_pax`.
- **Audit for Performance:** Always record `seated_by` (user ID) and `seated_at` when seating a guest.

### 3.3 Freeform Layout Editor (Backend & Leader)
- Build a freeform, zoomable drag-and-drop editor supporting: `stage`, `path`, `table`, and `chair` (numbered `1..N` per table).
- **Previous Layout Preload:** When creating a layout for a new event at a restaurant, preload the most recent layout used for that same restaurant as a starting draft. Every event still gets its own independent layout record (never mutate a previous event's layout).
- **Normalized Coordinates:** Store element coordinates (`x`, `y`, `width`, `height`, `rotation`) in a fixed virtual canvas coordinate space (e.g., `2000 x 2000`) or normalized percentages so layouts render consistently across admin desktops and bridesmaid phones.

### 3.4 Guest & QR Management
- Fields: `event_id`, `name`, `total_pax`, `arrived_pax`, `phone_number`, `tag` (e.g., `VIP`, `Family`, `Vendor`, `Regular`), `qr_code`.
- Auto-generate a unique QR code per guest. (Broadcasting QR codes is handled manually by the admin in v1; provide easy QR download/export.)

### 3.5 Sales, Payments, Purchases & Assets
- **Sales / Payments:**
  - Support partial payments.
  - **Never store `outstanding` as a static database column.** Calculate it dynamically as `event.price - SUM(payments.amount)`.
  - Required fields on payment records: `event_id`, `amount`, `payment_date`, `payment_method`, `receipt_url` (proof of payment).
- **Purchases & Assets:**
  - Purchases log `type` (`asset` or `non_asset`), `name`, `amount`.
  - Assets management tracks `name`, `quantity`, and `status` (`available`, `in_use`, `broken`).

### 3.6 Event Assignment & Booking Request Queue
- Frontend **Book Event** is a **request queue** notifying admins that a bridesmaid is available on that date.
- Admins must explicitly approve/assign bridesmaids (`booked` -> `assigned` / `closed`).
- Admins are **not** hard-blocked from exceeding or falling short of `event.bridesmaid_total`, but the UI must display a clear warning if too many or too few bridesmaids are assigned.
- Never hard-delete cancelled assignments; mark them as `cancelled` with `cancelled_at` and an optional `reason` for performance reporting.

### 3.7 Bridesmaid Performance Report
Compute performance strictly from tracked operational records:
1. **Attendance:** Based on check-in / attendance status (`present`, `late`, `absent`) on assigned events.
2. **Cancelled Jobs:** Count of assignments marked `cancelled`.
3. **Guests Seated:** Count of guest seating actions attributed to `seated_by`.

### 3.8 Landing Page CMS
- Keep the landing page editable from the backend (`hero`, `overview`, `portfolio`, `pricelist`, `contact info`) so admins can update outdated pricelists and portfolios.
- Keep the CMS editor form-based (inputs + image uploads) with a simple preview/open-in-new-tab link.

### 3.9 Shared Guest Book Link (Bride Access)
- **One secret link per event** (`/share/guest-book/:token`), managed exclusively by `admin` (no PIN/passcode in v1).
- Default expiration is **30 days after `event_at`** (UTC). Admins can extend expiry, revoke, or regenerate the token, and toggle visibility options (`show_photos`, `show_angpao`, `show_phone`).
- Strictly **read-only**—never expose internal operational fields (`seated_by`, `checked_in_by`, `photo_status` internals, payments, or staffing).
- Serve guest photos exclusively through a token-verified endpoint (never expose `uploads/attendance/` publicly).
- Allow the bride to export CSV, print, and download individual guest photos.

---

## 4. Feature Checklist by Surface

### Backend (Admin)
- Auth: Login, Logout
- User Management: CRUD (`name`, `username`, `photo`, `role`)
- Restaurant Management: CRUD (`name`)
- Event Management: CRUD (`type`: wedding/engagement/birthday, `name`, `restaurant`, `date`, `time`, `price`, `bridesmaid_total`)
- Guest Management: CRUD (`event`, `name`, `total_pax`, `arrived_pax`, `phone_number`, `tag`, `qr`)
- Dashboard: Upcoming events, revenue, outstanding balances
- Sales / Payments: Partial payments (`event`, `amount`, `payment_date`, `payment_method`, `receipt_url`, computed `outstanding`)
- Purchases: Log purchases (`type`: asset/non-asset, `name`, `amount`)
- Assets Management: View/update assets (`name`, `quantity`, `status`: available/in_use/broken)
- Assign Bridesmaid: Approve requests & assign (show booked requests first; warn on over/under staffing)
- Layout Management: Freeform zoomable editor (preload previous restaurant layout, save per event)
- Landing Page CMS: Edit `hero`, `overview`, `portfolio`, `pricelist`, `contact info` + preview
- Reports: Guest book (with admin-managed Bride Share Link), Financial, Assets, Bridesmaid performance

### Frontend (Bridesmaid & Leader)
- Auth: Login, Logout
- Assign Seat (default post-login screen): Search current event guests, view details (`table name`, `pax`, `tag`), tap **Seat**
- Move Guest (`leader` & `admin` only): Reassign guest to another table atomically
- Upcoming Events: List assigned upcoming events + Add to Calendar
- Book Event: Request available slots (`booked`, `assigned`, `closed`)
- Map View: Read-only zoomable map showing empty vs. seated/reserved chairs
- Attendance (post-login): Photo capture (async upload) -> QR scan / guest search -> Angpao type (`angpao`, `cingciu`, `no_angpao`) -> Queue number display

### Landing Page
- Single-page layout: `hero`, `overview`, `portfolio`, `pricelist`, `contact info` (all driven by CMS data)