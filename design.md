# Design System — Ann Pagar Ayu

| Field | Value |
|---|---|
| **Brand** | Ann Pagar Ayu (Bridesmaid Management System) |
| **Reference Logo** | [logo.jpg](file:///d:/Antigravity/Ann/logo.jpg) |
| **Stitch Project** | `projects/14423074463951011253` (`Ann Pagar Ayu`) |
| **Stitch Design System** | `assets/17095363522102971405` (`Ann Pagar Ayu Brand System`) |
| **Aesthetic Direction** | Editorial luxury wedding hospitality — calm, warm, spacious, high-contrast |
| **Mode** | Light mode |

---

## 1. Visual Identity & Brand Principles

Directly derived from [logo.jpg](file:///d:/Antigravity/Ann/logo.jpg):
- **Warm Cream Canvas:** Soft alabaster/ivory tones (`#F4F0E9` / `#F7F3E8`) replace stark pure white backgrounds for an understated bridal editorial warmth.
- **Bold Obsidian Wordmark:** Crisp deep black (`#141312` / `#0F0E0B`) anchors headings, primary CTAs, and active navigation states, echoing the geometric `"Ann"` lettering.
- **Airy Subtitle Rhythm:** Wide-tracked lowercase labels and eyebrows (`0.14em`–`0.18em`) echo the `"Pagar ayu"` subtitle.
- **Champagne Butterfly Accent:** Muted champagne-taupe (`#BFA890` / `#74614C`) is used sparingly for butterfly line-art motifs, highlighted borders, active underlines, and subtle warmth—never overpowering operational data.
- **Operational Clarity:** Field Operations screens prioritize ballroom dim-light readability with strong foreground/background contrast and large touch targets (`≥ 44px`).

---

## 2. Color Palette

### 2.1 Core Brand & Neutral Tokens
| Role | Token Name | Hex | Usage |
|---|---|---|---|
| **Primary Ink / CTA** | `obsidian` / `inverse-surface` | `#141312` / `#0F0E0B` | Wordmark, headings, primary buttons, active nav |
| **Background Canvas** | `cream` / `surface-container` | `#F4F0E9` / `#F7F3E8` | Page workspace, landing background |
| **Elevated Card / Sidebar** | `ivory` / `surface-container-low` | `#FDFBF8` / `#FDF9F0` | Cards, sidebar, sticky navbar, login card |
| **Pure Surface** | `surface-container-lowest` | `#FFFFFF` | Modals, crisp input fields |
| **Subtle Surface / Linen** | `surface-container-high` | `#F2EEE0` / `#EAE3D8` | Table stripes, subtle pill fills, hover states |
| **Hairline Border** | `sand` / `outline-variant` | `#DFD6C9` / `#BCB9AB` | 1px card borders, section dividers, table rules |
| **Champagne Accent** | `champagne` | `#BFA890` | Butterfly motif, highlighted package border, accents |
| **Secondary / Bronze** | `secondary` / `tertiary` | `#74614C` / `#8C745A` | Subtitle text, active nav underlines, muted links |
| **Text Primary** | `on-surface` | `#39382E` / `#141312` | Primary body copy and table data |
| **Text Secondary** | `on-surface-variant` | `#666559` / `#5C544B` | Metadata, helper text, inactive nav |
| **Text Muted** | `outline` | `#838174` / `#857B70` | Placeholders, timestamps, captions |

### 2.2 Semantic / Operational Status Colors
| State | Text / Border | Soft Fill | Where Used |
|---|---|---|---|
| **Seated / Paid / Confirmed** | `#3E6B52` | `#E6EFE9` | Seated chairs, paid invoices, synced photos |
| **Partial / Pending / Understaffed** | `#9E6E24` | `#F6ECDA` | Partial guest arrival, background photo upload, understaffed warning, outstanding balance highlight |
| **Reserved / Pre-assigned** | `#5E6B82` | `#E8ECF2` | Pre-assigned chairs in layout editor & map view |
| **Cancelled / Failed / Broken** | `#9E3B33` / `#A54731` | `#F5E3E1` | Cancelled assignments, failed photo uploads, broken assets |

---

## 3. Typography

### 3.1 Font Families
- **Headlines & Display (`font-headline` / `font-display`):** `Montserrat` (weights `600`, `700`, `800`)
  - Echoes the bold geometric `"Ann"` wordmark.
- **Body, UI & Labels (`font-body` / `font-label`):** `Plus Jakarta Sans` (weights `400`, `500`, `600`, `700`)
  - Clean, readable across mobile reception workflows and dense admin tables.
- **Icons:** `Material Symbols Outlined` (`wght 300–400`, `opsz 20–24`, `FILL 0`).

### 3.2 Google Fonts Import
```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
  rel="stylesheet"
/>
<link
  href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
  rel="stylesheet"
/>
```

### 3.3 Type Scale & Rules
| Element | Font | Weight | Size | Tracking | Notes |
|---|---|---|---|---|---|
| **Brand Wordmark ("Ann")** | Montserrat | 800 | `24px–32px` | `-0.02em` | `leading-none` |
| **Brand Subtitle ("Pagar ayu")** | Plus Jakarta Sans | 500 | `11px–13px` | `0.16em` | Subtle `#74614C` |
| **Hero Headline** | Montserrat | 700–800 | `40px–56px` | `-0.02em` | Responsive |
| **Page Title (Admin)** | Montserrat | 700 | `24px–28px` | `-0.015em` | Top bar title |
| **Section / Card Title** | Montserrat | 700 | `16px–18px` | `-0.01em` | |
| **Body Copy** | Plus Jakarta Sans | 400 | `14px–16px` | `0` | `leading-relaxed` |
| **Table Cells / Controls** | Plus Jakarta Sans | 500 | `13px–14px` | `0` | |
| **Eyebrows / Badges** | Plus Jakarta Sans | 600 | `11px–12px` | `0.06em–0.12em` | Uppercase or title case |
| **Currency & Queue Numbers** | Montserrat / Plus Jakarta Sans | 600–800 | Varies | `0` | **Always** apply `tabular-nums` (`Rp 48.500.000`, `#016`) |

---

## 4. Shape, Borders & Spacing

- **Border Radius:** `ROUND_EIGHT` base system
  - `DEFAULT`: `0.25rem` (4px) — tight chips, inputs
  - `lg`: `0.5rem` (8px) — buttons, standard cards, inputs
  - `xl`: `0.75rem` (12px) — hero frames, elevated panels, mobile guest cards
  - `full`: `9999px` — status pills, avatars, round tables/chairs
- **Borders:** Prefer crisp `1px solid #DFD6C9` (or `outline-variant`) hairlines over heavy drop shadows.
- **Shadows:** Minimal, warm, low-opacity only on elevated overlays/modals/selected canvas objects.
- **Touch Targets (Mobile Field Ops):** Every interactive button, filter chip, stepper, and bottom nav item must be **`≥ 44px`** tall (`min-h-[44px]`). Primary Login CTA **`≥ 48px`**.

---

## 5. Component Patterns

- **Primary Button:** Solid `#141312` (`bg-inverse-surface`), white `#FFFFFF` text, `rounded-lg`, `font-semibold`, subtle press scale (`active:scale-95`).
- **Secondary / Outline Button:** `#FDFBF8` / transparent fill, `1px` `#DFD6C9` (or `#141312` for high emphasis) border, dark text.
- **Champagne Accent Button / Highlight:** `#F8DEC4` / `#EAE3D8` soft fill or `#BFA890` border (used for `+ Add Walk-In Guest`, highlighted pricelist tier).
- **Cards:** `#FDFBF8` surface, `1px solid #DFD6C9`, `rounded-xl`, generous internal padding (`p-4` on mobile, `p-5`/`p-6` on desktop).
- **Status Pills:** Compact rounded-full badges using semantic fill + text pairs (Section 2.2), never relying on color alone (always include clear text label).
- **Admin Sidebar:** Fixed `w-64` left rail (`#FDFBF8`, `1px` right border `#DFD6C9`), brand lockup top, grouped nav items, bottom `Field Operations` switch link + user profile/logout.
- **Mobile Bottom Navigation:** Fixed 4-tab bar (`Seat`, `Map`, `Attendance`, `Events`) on `#FDFBF8` with `1px` top border, obsidian active state (`#141312`), muted inactive state.
- **Layout Editor Canvas:** Warm alabaster (`#F8F5EF`) with subtle `#DFD6C9` dotted grid, `2000 × 2000` virtual coordinate system, obsidian dashed selection frame with rotation/corner handles, slim left tool palette, and `320px` right inspector panel.

---

## 6. Tailwind Configuration (For Vite `apps/web`)

Derived directly from the Stitch exports:

```js
// tailwind.config.js
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Brand & Semantic shortcuts
        cream: "#F4F0E9",
        ivory: "#FDFBF8",
        obsidian: "#141312",
        champagne: "#BFA890",
        bronze: "#8C745A",
        linen: "#EAE3D8",
        sand: "#DFD6C9",

        // Stitch Material-aligned surface & content tokens
        "surface-container-lowest": "#FFFFFF",
        "surface-container-low": "#FDF9F0",
        "surface-container": "#F7F3E8",
        "surface-container-high": "#F2EEE0",
        "surface-container-highest": "#ECE8D9",
        "surface-dim": "#E6E3D1",
        "surface-variant": "#ECE8D9",
        "inverse-surface": "#0F0E0B",
        "inverse-primary": "#FFFFFF",
        "inverse-on-surface": "#9F9D97",
        "on-surface": "#39382E",
        "on-surface-variant": "#666559",
        "on-background": "#39382E",
        outline: "#838174",
        "outline-variant": "#BCB9AB",
        secondary: "#74614C",
        "secondary-container": "#F8DEC4",
        "on-secondary-container": "#604F3B",
        tertiary: "#776048",
        "tertiary-container": "#FCDDBE",
        error: "#A54731",
        "error-container": "#FE8B70",
        "on-error-container": "#742410",

        // Operational status tokens
        status: {
          seated: "#3E6B52",
          "seated-bg": "#E6EFE9",
          warning: "#9E6E24",
          "warning-bg": "#F6ECDA",
          reserved: "#5E6B82",
          "reserved-bg": "#E8ECF2",
          danger: "#9E3B33",
          "danger-bg": "#F5E3E1",
        },
      },
      fontFamily: {
        headline: ["Montserrat", "sans-serif"],
        display: ["Montserrat", "sans-serif"],
        body: ["Plus Jakarta Sans", "sans-serif"],
        label: ["Plus Jakarta Sans", "sans-serif"],
      },
      borderRadius: {
        DEFAULT: "0.25rem",
        lg: "0.5rem",
        xl: "0.75rem",
        full: "9999px",
      },
    },
  },
};
```

```css
/* Base utility styles */
.tabular-nums {
  font-variant-numeric: tabular-nums;
}

.material-symbols-outlined {
  font-variation-settings: 'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 20;
  line-height: 1;
}
```

---

## 7. Downloaded Stitch HTML Reference Screens

All generated Stitch prototypes have been downloaded to [`design/stitch/`](file:///d:/Antigravity/Ann/design/stitch/) as static Tailwind HTML references (use them as visual/layout blueprints when building React components in `apps/web`):

| Surface | File | Device | Stitch Screen ID | Key Elements |
|---|---|---|---|---|
| **Landing Page** | [landing-page.html](file:///d:/Antigravity/Ann/design/stitch/landing-page.html) | Desktop | `9dd07c5b302a4e28a3e159a894443624` | Sticky nav, hero w/ butterfly accent, overview + stats, portfolio gallery, IDR pricelist, contact & footer |
| **Staff Login** | [staff-login.html](file:///d:/Antigravity/Ann/design/stitch/staff-login.html) | Mobile | `1194aa0a30d7480692ea6570a67ee658` | Centered brand lockup, ivory login card, show/hide password, no unauthenticated attendance CTA |
| **Admin Dashboard** | [admin-dashboard.html](file:///d:/Antigravity/Ann/design/stitch/admin-dashboard.html) | Desktop | `5ef258cd88ac47c5af46f4a22f5f2991` | Fixed sidebar, WIB header, 4 KPI cards (`tabular-nums`), upcoming events table, pending bookings & failed photo retry |
| **Layout Editor** | [admin-layout-editor.html](file:///d:/Antigravity/Ann/design/stitch/admin-layout-editor.html) | Desktop | `503fdd38ba18492dafe903b0c615cc0c` | Top toolbar w/ preload & zoom, slim tool palette, `2000 × 2000` dotted canvas, right inspector & guest pre-assign |
| **Assign Seat** | [field-assign-seat.html](file:///d:/Antigravity/Ann/design/stitch/field-assign-seat.html) | Mobile | `00967114a3054fc2a6bac346c1172184` | Active event header, search + filter chips, partial/checked-in/seated guest cards, `Seat` & `Move`, bottom tab bar |
| **Attendance & Check-In** | [field-attendance.html](file:///d:/Antigravity/Ann/design/stitch/field-attendance.html) | Mobile | `829a98d617bd400bb91a3c8088ce25ea` | Non-blocking background photo upload card, QR scan + search + walk-in quick-add, pax stepper, `Angpao`/`Cingciu`/`No Angpao`, `#016` queue strip |

---

## 8. Implementation Notes for Vite (`apps/web`)
- Replace the Stitch CDN `<script src="https://cdn.tailwindcss.com">` with local Tailwind CSS build tooling inside Vite (`apps/web`).
- Extract the repeated **Ann / Pagar ayu** brand lockup (with optional butterfly line-art SVG) into a reusable `<BrandLogo />` React component.
- Use `logo.jpg` or the clean SVG lockup in the favicon, Landing Page navbar, Login header, and Admin sidebar.
- Format all currency via a shared `formatIDR(amount: number)` helper (`Rp 1.500.000`) and all timestamps via a shared `formatWIB(isoUtc: string)` helper (`Asia/Jakarta`).
