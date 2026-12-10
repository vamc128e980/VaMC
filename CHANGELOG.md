# Changelog — Stage 2 Security, Sync, Logic & Liquid Glass Fixes

## Summary
Addressed all Critical, High, and key Medium/Low issues identified in `AUDIT.md`, unified the iOS 26 Liquid Glass design system across every route and modal, and enforced centered mobile-screen layouts (`100dvh` / `100dvw` + `safe-area-inset-*`) on customer QR/menu views (`/qr`, `/table/[id]`, `/deepthis`, `/joyboy`).

---

## 1. Security & Access Control Fixes

- **Server-Side Mutations Replacing Client `anon` DB Writes**:
  - Added [`src/app/api/table/call-waiter/route.ts`](src/app/api/table/call-waiter/route.ts) (`POST /api/table/call-waiter`) with IP+table rate limiting and QR verification so `/table/[id]` never inserts directly into `waiter_calls`.
  - Extended [`src/app/api/orders/route.ts`](src/app/api/orders/route.ts) & [`src/lib/validation.ts`](src/lib/validation.ts) to accept `df_items` (Dry Fruits counter items) and price them authoritatively from `df_menu_items` server-side while updating `restaurant_tables.status = 'occupied'`, removing client-side `table_sessions` / `order_items` / `adjust_inventory_stock` / `restaurant_tables` mutations from `src/app/table/[id]/page.tsx` and `src/app/waiter/page.tsx`.
  - Added [`src/app/api/waiter/actions/route.ts`](src/app/api/waiter/actions/route.ts) (staff role guarded) for `confirm_simha_batch`, `modify_quantity`, `cancel_item`, `mark_item_served`, and `dismiss_waiter_call`.
  - Added [`src/app/api/admin/actions/route.ts`](src/app/api/admin/actions/route.ts) (admin role guarded) for Admin CRUD/floor mutations, and switched Admin VaMC counter checkout to [`src/app/api/counter-sale/route.ts`](src/app/api/counter-sale/route.ts).
- **IDOR & Guest Phone PII Leak Remediation**:
  - Created [`src/lib/qr-token.ts`](src/lib/qr-token.ts) providing HMAC-SHA256 QR table signatures (`signQrTableToken`, `verifyQrTableToken`) and expiring per-bill/session ownership tokens (`createOwnershipToken`, `verifyOwnershipToken`).
  - Added [`src/app/api/qr-token/route.ts`](src/app/api/qr-token/route.ts) for staff to mint signed QR table links.
  - Updated [`src/app/api/deepthis/sync/route.ts`](src/app/api/deepthis/sync/route.ts) and [`src/app/api/joyboy/sync/route.ts`](src/app/api/joyboy/sync/route.ts) to require a valid `billToken` (or authenticated staff portal cookie) for `adjust_bill`, `cancel_bill`, and `removeBillId`, generate 4-digit server-side serve codes, and redact `guestPhone` / `store.orders[].guestName` phone numbers across **every** unauthenticated response branch (including cancellation responses).
  - Updated [`src/app/api/joyboy/serve-code/route.ts`](src/app/api/joyboy/serve-code/route.ts) to require staff auth or a verified `billToken` on `POST`, redact serve codes on unauthenticated `GET`, expand codes to 4 digits, and rate-limit lookups.
  - Updated [`src/app/api/session/route.ts`](src/app/api/session/route.ts) to rate-limit lookups and strip `order_pin` unless a valid staff cookie or matching `x-session-token` (`verifyOwnershipToken`) is supplied.
  - Added per-phone + per-IP rate limiting in [`src/app/api/rewards/route.ts`](src/app/api/rewards/route.ts).
- **Authentication & Rate-Limiting Hardening**:
  - [`src/app/api/auth/mastermind/route.ts`](src/app/api/auth/mastermind/route.ts): Removed the `session_version !== 0` bypass, matched `sv` strictly, logged non-`42703` email lookup errors, and enforced combined IP + identifier rate limits.
  - [`src/lib/portal-request-auth.ts`](src/lib/portal-request-auth.ts): Switched `.eq('identifier'|'email')` checks to case-insensitive `.ilike()` with `escapeIlikePattern`.
  - [`src/app/api/auth/megamind/route.ts`](src/app/api/auth/megamind/route.ts): Persisted 2FA challenges in Supabase KV (`shop_sync_state`) with HMAC-hashed OTP comparison and attempt limits instead of process-local memory `Map`; returned HTTP `501` explicitly when unconfigured email/SMS OTP delivery is requested instead of hanging silently.
  - [`src/lib/auth.ts`](src/lib/auth.ts): Hardened `getClientIp` against spoofed `x-forwarded-for` prefixes and added in-memory rate-limit backup when DB reads fail so rate limits fail safely.
- **XSS / Formula Injection Hygiene**:
  - Created [`src/lib/format.ts`](src/lib/format.ts) (`sanitizeSheetCell`, `safeImageUrl` blocking `data:image/svg+xml`, `formatVariantLabel`, IST date helpers) and applied `sanitizeSheetCell` in [`src/app/mastermind/page.tsx`](src/app/mastermind/page.tsx) and [`src/app/megamind/page.tsx`](src/app/megamind/page.tsx), plus safe raster-only `safeImageUrl` across [`src/app/deepthis/page.tsx`](src/app/deepthis/page.tsx) and [`src/app/joyboy/page.tsx`](src/app/joyboy/page.tsx).

---

## 2. Bugs, Pricing & Sync Fixes

- **Unified JoyBoy Add-on Pricing & Rounding**: Moved canonical `JOYBOY_CATEGORY_ADDONS`, `getJoyBoyAddonsForItem`, `getJoyBoyAddonPrice`, `toRoundFigure`, and `computeAuthoritativeJoyBoyTotal` into [`src/lib/joyboy-store.ts`](src/lib/joyboy-store.ts) and imported them from both [`src/app/joyboy/page.tsx`](src/app/joyboy/page.tsx) and [`src/app/api/joyboy/sync/route.ts`](src/app/api/joyboy/sync/route.ts) so frontend totals and server verification never diverge.
- **Fixed `/api/settle` Add-on Totals & Table Release**: Updated [`src/app/api/settle/route.ts`](src/app/api/settle/route.ts) to include `selected_addons` prices in `finalTotal`, write `subtotal`/`final_payable`/`closed_at`, and release `restaurant_tables` (`status: 'available'`, `waiter_called: false`).
- **Mastermind Analytics & Bill Formatting**: Fixed hardcoded `2026-12-02` calendar default and broken dot-graph lookup in [`src/app/mastermind/page.tsx`](src/app/mastermind/page.tsx), replaced equal bill division in `getOrderLines` with menu-catalog unit price matching, standardized `qtyx Name` ASCII formatting, and accepted `[x×]` in [`src/app/deepthis/page.tsx`](src/app/deepthis/page.tsx).
- **Waiter Portal Sync**: Updated [`src/app/waiter/page.tsx`](src/app/waiter/page.tsx) Deepthi's punch filters to match real catalog categories (`DEFAULT_DEEPTHI_CATEGORIES`), fixed JoyBoy waiter-punched orders to submit `action: 'place_order'` so they appear in Megamind Live Orders, and removed stripped `ordered_at` fields.
- **Admin Bug Fixes**: Fixed `[object Object]` rendering of `selected_weight_variant` using `formatVariantLabel` in [`src/app/admin/page.tsx`](src/app/admin/page.tsx), wired Combo Edit button to `editingCombo`, and added an optional Total Purchase Cost field on Bulk Stock instead of multiplying by `selling_price`.
- **Megamind State & Timer Hygiene**: Added `toastTimerRef` cleanup in [`src/app/megamind/page.tsx`](src/app/megamind/page.tsx) and allowed `'paid'` status on `JoyBoyOrderRecord`.
- **Project Tooling & Dead Code**: Updated [`src/types/restaurant.ts`](src/types/restaurant.ts), fixed broken `next lint` script in [`package.json`](package.json), updated [`.env.example`](.env.example), removed unused `src/lib/translations.ts`, and added unit tests in [`tests/security-and-pricing.test.ts`](tests/security-and-pricing.test.ts).

---

## 3. Liquid Glass Design System & Responsive Layout

- **Shared Liquid Glass System ([`src/app/glass.css`](src/app/glass.css) & [`src/components/LiquidGlass.tsx`](src/components/LiquidGlass.tsx))**:
  - Defined reusable `.glass`, `.glass-strong`, `.glass-button` (with `.glass-btn` compatibility alias), `.glass-nav`, `.glass-card`, `.glass-chip`, `.glass-pill`, `.glass-input`, `.glass-modal`, `.glass-overlay`, and `.glass-skeleton` tokens wrapped in zero-specificity `:where(...)` selectors so Tailwind utilities (`sticky`, `fixed`, `overflow-visible`, `rounded-*`, `p-*`) always compose cleanly without cascade overrides.
  - Styled clear low-opacity fills (`rgba(255,255,255,0.09–0.16)`) paired with light `blur(2px) saturate(160%) brightness(1.05)`, 1px translucent borders, `inset 0 1px 0 rgba(255,255,255,0.5)` top highlight, soft outer shadow, interactive background-position specular gradient sheen (preserving `fixed`/`sticky`/`overflow-visible`), optional `#liquid-glass-refract` SVG displacement filter (`@supports` fallback for Safari/Firefox), and high-contrast light (`[data-glass="light"]`) & dark mesh backdrops (`.glass-bg`).
  - Added spring motion tokens (`cubic-bezier(0.22, 1, 0.36, 1)`), 60fps `transform`/`opacity`-only shimmer skeletons, `@media (prefers-reduced-motion: reduce)` guards, and `min-height: 44px` touch targets.
- **Applied Across Entry & Portals**: Mounted `<LiquidGlassDefs />` in [`src/app/layout.tsx`](src/app/layout.tsx) with `viewportFit: 'cover'`, converted remaining dark surfaces, stats cards, drawers, and POS/menu cards in [`src/app/admin/page.tsx`](src/app/admin/page.tsx) to Liquid Glass, and aligned [`src/app/page.tsx`](src/app/page.tsx), [`src/app/mastermind/page.tsx`](src/app/mastermind/page.tsx), [`src/app/megamind/page.tsx`](src/app/megamind/page.tsx), and [`src/app/waiter/page.tsx`](src/app/waiter/page.tsx).
- **Centered Mobile-Screen Exception Shell**: Wrapped [`src/app/qr/page.tsx`](src/app/qr/page.tsx), [`src/app/table/[id]/page.tsx`](src/app/table/%5Bid%5D/page.tsx), [`src/app/deepthis/page.tsx`](src/app/deepthis/page.tsx), and [`src/app/joyboy/page.tsx`](src/app/joyboy/page.tsx) in `<MobileScreenShell>` (`min-height: 100dvh`, `max-width: 100dvw`, `env(safe-area-inset-*)`, centered `max-width: 440px` mobile container on tablets/laptops) with single-column mobile grids to eliminate desktop stretching and horizontal scroll.

---

## 4. `LiveScene.tsx` Organic Motion & Random Events Upgrade

- **Silky Frame-Rate-Independent Physics ([`src/components/LiveScene.tsx`](src/components/LiveScene.tsx))**:
  - Upgraded procedural noise from cubic to $C^2$-continuous `quintic` multi-octave `fbm`, and replaced raw linear lerps with exponential damping (`damp`) and second-order spring physics (`stepSpring`) across wind gusts, tree sway, bunny head/ear lag, buoyant bobber dips, butterflies, and fireflies (eliminating per-frame random velocity jitter).
  - Added `visibilitychange` delta-time reset so switching tabs never produces an animation jump, and added gentle pointer proximity sway on shore grass plus playful bunny ear/gaze reactions on pointer taps near the dock.
- **Non-Repeating Random Pond & Sky Events**:
  - **Aquatic life**: Curved-spine fish turning smoothly with angular momentum (`angVel`), rising underwater `bubbles` popping into surface ripples, floating `lilyPads`, a blinking/croaking/pad-hopping `frog`, and subtle inverted pond reflections for shore trees.
  - **Air & atmosphere**: Hovering and rod-perching `dragonflies` watched by the bunny, `swoopers` (skimming swallow water-touch swoops spawning ripples), wind-drifting `fluff` (seed puffs), and dawn/dusk/post-rain `mistBoost` haze.

---

## 5. Additional UI, Tab Glide & Canvas Polish

- **Shared Liquid Glass & Sticky Fix ([`src/app/glass.css`](src/app/glass.css))**:
  - Fixed `.mobile-shell-frame` and `.mobile-shell-stage` `overflow-x: hidden` -> `overflow-x: clip` so `position: sticky` headers and category bars stick cleanly on `/table/[id]`, `/deepthis`, and `/joyboy`.
  - Refined `.glass-nav` (`22px` bar radius) vs `.glass-nav-pill` / `.glass-nav-bottom` (`9999px` pill radius), enhanced hover border/highlight elevation, and kept 60fps `transform`/`opacity` transitions.
- **Live Counter Scenes & Mobile Ordering UX**:
  - Upgraded [`src/components/BlockScene.tsx`](src/components/BlockScene.tsx) to quintic noise, exponential damping (`damp`), sine-smoothed glass glint sweeps, and `visibilitychange` timing reset, and mounted `<BlockScene />` behind `<BlockArt />` inside the 3 counter cards in [`src/app/qr/page.tsx`](src/app/qr/page.tsx) with staggered entrance transitions.
  - Fixed Framer Motion `layoutId` sliding tab pills in [`src/app/deepthis/page.tsx`](src/app/deepthis/page.tsx), [`src/app/joyboy/page.tsx`](src/app/joyboy/page.tsx), and [`src/app/mastermind/page.tsx`](src/app/mastermind/page.tsx) by removing conflicting `data-active="true"` backgrounds, clamped mobile popovers to `w-[min(22rem,calc(100vw-2rem))]`, and upgraded `UpwardSmokeBackdrop` & `LiveFireCanvas` to DPR-aware delta-time `dt` loops.
  - Replaced cramped 3-column dish cards in [`src/app/table/[id]/page.tsx`](src/app/table/%5Bid%5D/page.tsx) with a breathable 2-column staggered grid, added `<GlassGridSkeleton />` menu loading state, fixed double-nested glass category bar, and enlarged stepper tap controls.
- **Portal Glass Consistency**: Replaced the remaining dark `#161619` / `#18181c` / `bg-neutral-900` inputs and card thumbnails in [`src/app/admin/page.tsx`](src/app/admin/page.tsx), converted auth verification screens in [`src/app/mastermind/page.tsx`](src/app/mastermind/page.tsx) and [`src/app/megamind/page.tsx`](src/app/megamind/page.tsx) to Liquid Glass, and wrapped [`src/app/page.tsx`](src/app/page.tsx) and [`src/app/megamind/login/page.tsx`](src/app/megamind/login/page.tsx) in `<MotionConfig reducedMotion="user">`.

---

## Verification Results

- `npm run typecheck`: **Passed** (`0` errors)
- `npm run lint`: **Passed** (`0` errors)
- `npm test`: **14 / 14 tests passed** (`0` failed)
- `npx next build --webpack`: **Passed** (`✓ Compiled successfully in 4.3s`, `16/16` static pages generated)
