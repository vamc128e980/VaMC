# VaMC Restaurant Platform — Full Codebase Audit (Stage 1)

**Scope:** Complete file-by-file review of `d:\VaMC-main\VaMC-main` (`src/`, `supabase/`, `tests/`, config files).  
**Environment Check:** `.env.local` defines `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SESSION_SECRET` (secrets not inspected or logged).  

## Static Check & Dependency Audit Summary

| Check | Command | Result | Notes |
|---|---|---|---|
| Dependencies | `npm audit --json` | **0 vulnerabilities** (`total: 203` packages: `62` prod, `103` dev, `66` optional) | No known CVEs in installed npm tree |
| Typecheck | `npm run typecheck` (`tsc --noEmit`) | **Exit 0** | Passes only with `strict: false` in `tsconfig.json` |
| Lint | `npm run lint` (`next lint`) | **Broken script** | Next.js 16 removed `next lint`, causing `Invalid project directory provided, no such directory: D:\VaMC-main\VaMC-main\lint` |
| Unit Tests | `npm test` (`tsx --test tests/*.test.ts`) | **9 / 9 passed** (`1525.6ms`) | Covers Zod schemas, shop-sync store, and unit mocks (no live HTTP/DB integration tests) |

---

## 1. Security

### 1.1 Client-Side Direct Database Writes via Public `anon` Supabase Key
- **Location:** `src/app/table/[id]/page.tsx` (`563–567`, `653–708`), `src/app/waiter/page.tsx` (`716–732`, `880–979`, `1310–1314`), `src/app/admin/page.tsx` (`577–1125`, `3635–3691`, `3836–4111`, `4874`), `src/lib/supabase.ts` (`1–17`)
- **Severity:** **Critical**
- **What is wrong:** Customer (`table/[id]`) and staff portals import `supabase` created with `NEXT_PUBLIC_SUPABASE_ANON_KEY` and execute direct `.insert()`, `.update()`, `.delete()`, and `.rpc('adjust_inventory_stock', ...)` calls from the browser. `table/[id]/page.tsx` directly inserts `table_sessions`, inserts `order_items` with client-supplied `unit_price`, overwrites `table_sessions.total_amount`, mutates inventory stock, and updates `restaurant_tables.status`.
- **Why it matters:** Anyone with browser DevTools or the public `anon` key can bypass `/api/orders` validation, tamper with prices/bills, deduct arbitrary inventory, mark tables free/occupied, or mutate admin tables (`menu_items`, `inventory_items`, `combos`, `daily_expenses`, `site_settings`, `restaurant_tables`) if Supabase RLS permits `anon` writes.
- **Exact fix:** Route all mutations (`table/[id]`, `waiter`, `admin`) through authenticated server API routes using `supabaseAdmin` (`src/lib/supabase-server.ts`), Zod schemas, and role/ownership checks; restrict `supabase` (`anon`) in the browser to read-only queries + Realtime subscriptions, and lock down Supabase RLS policies to deny `anon` writes.

### 1.2 Unauthenticated Bill Cancellation / Modification & Guest Phone Leak (IDOR) — Deepthi's & JoyBoy
- **Location:**
  - `src/app/api/deepthis/sync/route.ts` (`134–233`, especially `170–174`)
  - `src/app/api/joyboy/sync/route.ts` (`176–314`, especially `233`)
- **Severity:** **Critical**
- **What is wrong:** Public `POST` actions (`place_order`, `adjust_bill`, `removeBillId` in Deepthi's; `place_order`, `adjust_bill`, `cancel_bill` in JoyBoy) require **zero authentication and zero table/guest ownership token**. Any anonymous caller knowing or guessing a `billId` (e.g., `runningBills` IDs returned publicly from `GET`) or `tableName` can cancel or overwrite any unserved customer order. Furthermore:
  - In `src/app/api/deepthis/sync/route.ts` (`170–174`), when `removeBillId` cancels a bill, the JSON response returns `...next` directly **without** passing bills through `redactGuestPhone`, leaking raw `guestPhone` PII.
  - In `src/app/api/joyboy/sync/route.ts` (`233`), `cancel_bill` returns `store: next.store` **without** calling `redactOrderGuestPhone`, exposing `store.orders[].guestName` phone numbers to unauthenticated callers.
- **Why it matters:** Remote attackers can cancel legitimate customers' live orders, alter quantities, spam fraudulent orders, and scrape customer phone numbers.
- **Exact fix:** Issue an HMAC-signed per-table QR token (`?t=<sig>`) + per-bill HMAC `billToken` upon `place_order`, require a valid `billToken` (or authenticated `waiter`/`admin` portal cookie) for `adjust_bill`, `cancel_bill`, and `removeBillId`, strip `guestPhone` / redact `store.orders` consistently in every unauthenticated response branch, and add per-IP rate limiting via `checkRateLimit`.

### 1.3 Predictable, Unauthenticated, Forgeable QR Codes & Open Fallback Table
- **Location:** `src/app/qr/page.tsx` (`82`, `91–105`), `src/app/table/[id]/page.tsx` (`263–294`), `src/app/deepthis/page.tsx` (`347`, `588`, `930`), `src/app/joyboy/page.tsx` (`180`, `316`, `536`), `src/app/api/joyboy/serve-code/route.ts` (`96–130`)
- **Severity:** **High**
- **What is wrong:**
  1. QR links encode plain predictable table names (`/table/1`, `/deepthis?tableName=Parasurama`, `/joyboy?tableName=Garden+Lounge`) with **no cryptographic signature or expiry**.
  2. `ALLOW_BROWSE_WITHOUT_QR = true` in `src/app/qr/page.tsx` (`82`) and hardcoded default tables (`'Parasurama'` in `deepthis/page.tsx:347,588`, `'Garden Lounge'` in `joyboy/page.tsx:316,536`) let anyone visiting `/deepthis`, `/joyboy`, or `/table/1` remotely place orders for an arbitrary table without scanning a physical QR.
  3. `/api/joyboy/serve-code` (`96–130`) allows unauthenticated `POST` requests to overwrite any table's active serve code, uses a tiny 3-digit `100–999` keyspace, and is disconnected from `joyboy/page.tsx` client-side `SRV-XXXX` generation (`joyboy/page.tsx:180`, `deepthis/page.tsx:930`).
- **Why it matters:** Attackers off-premises can forge QR URLs, place fake orders onto any table, impersonate customers, or overwrite active serve verification codes.
- **Exact fix:** Sign table QR URLs on the server with HMAC-SHA256 (`SESSION_SECRET`) bound to `(shop, table, version)` (verifying signatures server-side on order placement and `/qr` resolution), accept backward-compatible unsigned URLs only when strictly configured or require a valid QR check-in token for ordering, remove silent table auto-assignment where no valid QR token exists (or show an explicit table-scan prompt instead of silently ordering to table `'Parasurama'`/`'Garden Lounge'`), and lock `/api/joyboy/serve-code` `POST` behind rate limits + signed table/bill tokens or generate serve codes strictly server-side inside `place_order`.

### 1.4 Unauthenticated Session & Rewards Enumeration + Missing Rate Limiting
- **Location:** `src/app/api/session/route.ts` (`27–92`), `src/app/api/rewards/route.ts` (`33–136`)
- **Severity:** **High**
- **What is wrong:**
  - `src/app/api/session/route.ts` (`27–92`): Unauthenticated `GET ?table=1` returns the live `session.id`, and `GET ?sessionId=<uuid>` returns `order_pin`, `total_amount`, `batches`, and `items` without any session secret/token or rate limit.
  - `src/app/api/rewards/route.ts` (`33–136`): Unauthenticated `GET ?phone=...` reveals loyalty visit/reward counts for arbitrary phone numbers with no rate limiting; `POST` allows claiming a reward using only `{ session_id, phone }`.
- **Why it matters:** Exposes `order_pin` (facilitating unauthorized order modifications or fake waiter check-ins) and enables automated customer phone enumeration and reward probing.
- **Exact fix:** Apply `checkRateLimit` to `/api/session` and `/api/rewards`, strip `order_pin` from unauthenticated `GET /api/session` responses (only expose PINs to authenticated staff or the session-creating response/signed guest cookie), and avoid returning arbitrary user reward status without a valid active table/session token or rate-limited signed check.

### 1.5 Mastermind Auth Session-Version Bypass (`session_version === 0`) & Error Swallowing
- **Location:** `src/app/api/auth/mastermind/route.ts` (`167–170`, `221–222`)
- **Severity:** **High**
- **What is wrong:**
  - Line `221–222`: `Number(account.session_version ?? 1) !== 0 && ...` causes the session-version mismatch check to be **skipped** whenever `account.session_version` is `0`.
  - Lines `167–170`: Database query error when looking up `staff_accounts` by email is silently swallowed instead of failing closed.
- **Why it matters:** An account with `session_version === 0` cannot have existing sessions invalidated on password/credential rotation; silent DB errors mask auth outages or misconfigurations.
- **Exact fix:** Remove the `!== 0` short-circuit (`Number(account.session_version ?? 1) !== payload.sv`) and log + return HTTP 500 on unexpected Supabase lookup errors.

### 1.6 Megamind OTP Challenge Stored Only in Process Memory & Never Delivered
- **Location:** `src/app/api/auth/megamind/route.ts` (`42`, `489–612`)
- **Severity:** **High**
- **What is wrong:** `pendingChallenges` is an in-memory `Map` (`line 42`) that loses challenges across serverless instances/restarts and can grow unbounded if expired entries aren't pruned globally. Worse, `send_otp` (`514–543`) generates a random 6-digit `otpCode` in memory and **never sends it** via email, SMS, or external provider (simply returning `{ ok: true, message: 'OTP sent...' }` — leaving the operator unable to actually receive an OTP in production).
- **Why it matters:** Password reset / secondary OTP verification in Megamind is non-functional in production and vulnerable to multi-instance state mismatch.
- **Exact fix:** Persist OTP challenges hashed (`scrypt`/SHA-256) in Supabase (`app_kv_store` or dedicated table) with TTL + max-attempt lockout + cleanup, and either integrate actual email/SMS delivery when configured or clearly restrict/disable `send_otp` to explicit fallback when no mail/SMS provider env var is configured.

### 1.7 Rate Limiter Spoofable Client IP, Fail-Open DB Errors, and Read-Then-Write Race
- **Location:** `src/lib/auth.ts` (`53–74`, `369–431`)
- **Severity:** **High**
- **What is wrong:**
  - `getClientIp` (`53–74`) unconditionally trusts `x-forwarded-for` (first element) and `x-real-ip` headers sent by clients. Attacker scripts can pass a different `X-Forwarded-For: 1.2.3.<rand>` on every request to bypass all login/API rate limits.
  - `checkRateLimit` (`369–431`) returns `{ allowed: true }` whenever the Supabase query errors (fail-open), does not check errors on `.insert()` / `.update()`, and uses non-atomic read-then-write increments susceptible to parallel brute-force races.
- **Why it matters:** Brute-force protection on staff logins (`/api/auth/login/verify`, `/api/auth/mastermind`, `/api/auth/megamind`) can be trivially bypassed via spoofed `X-Forwarded-For` headers or concurrent requests.
- **Exact fix:** Prefer trusted platform headers (`x-vercel-forwarded-for`, `cf-connecting-ip`, or rightmost/trusted proxy IP) combined with target identifier rate keys (`login:id:<identifier>` alongside IP keys), wrap failed DB writes safely, and use atomic upsert/RPC or stricter in-memory+DB fallback tracking.

### 1.8 Portal Auth Case Sensitivity Mismatch (`portal-request-auth.ts`)
- **Location:** `src/lib/portal-request-auth.ts` (`66–72`)
- **Severity:** **Medium**
- **What is wrong:** `hasPortalAdminAccess` queries `.eq('identifier', normalized)` whereas `src/proxy.ts` and `src/app/api/auth/mastermind/route.ts` use `.ilike('identifier', ...)` (case-insensitive). If `staff_accounts.identifier` is mixed case, API portal checks fail even when login succeeded.
- **Why it matters:** Causes unexpected `401` errors on `/api/deepthis/sync` and `/api/joyboy/sync` for mixed-case account identifiers.
- **Exact fix:** Use `.ilike('identifier', escapeIlike(normalized))` (or normalize identifiers to lowercase everywhere).

### 1.9 Legacy Plaintext Password Acceptance in Staff Login
- **Location:** `src/app/api/auth/login/verify/route.ts` (`215–232`)
- **Severity:** **Medium**
- **What is wrong:** `verifyPassword` still compares non-`scrypt$` values in `staff_accounts.password_hash` as plaintext before upgrading on login.
- **Why it matters:** Plaintext database backups or leaked DB rows expose staff passwords directly until each user logs in once.
- **Exact fix:** Run a one-time migration/script or CLI helper to hash all legacy non-`scrypt$` rows and keep a startup/migration guard rather than storing plaintext passwords indefinitely.

### 1.10 Full-Array Store Overwrite & Missing Validation on Staff Sync (`deepthis/sync` & `joyboy/sync`)
- **Location:** `src/app/api/deepthis/sync/route.ts` (`235–288`), `src/app/api/joyboy/sync/route.ts` (`316–390`)
- **Severity:** **Medium**
- **What is wrong:** Authenticated `waiter` or `admin` `POST` calls replace the entire `runningBills` / `store.orders` arrays without structural Zod validation or optimistic concurrency versioning (`updatedAt`), allowing concurrent updates (e.g., customer placing an order simultaneously with a waiter marking another bill paid) to silently clobber orders.
- **Why it matters:** Concurrent staff/customer writes can drop live orders.
- **Exact fix:** Validate payload shapes with Zod and reject/merge stale updates (or use dedicated granular mutations like `mark_paid` / `confirm_pin` / `update_bill` inside `write*ServerState` atomic updaters).

### 1.11 Missing TSV Formula Injection Sanitization & SVG `data:` URL Filtering
- **Location:**
  - `src/app/mastermind/page.tsx` (`1146–1185`) and `src/app/megamind/page.tsx` (`1000–1073`)
  - `src/app/deepthis/page.tsx` (`117–130`) and `src/app/joyboy/page.tsx` (`183–196`)
  - `src/proxy.ts` (`425–440`)
- **Severity:** **Medium**
- **What is wrong:**
  - Spreadsheet TSV copy exports in `mastermind/page.tsx` and `megamind/page.tsx` do not prefix leading `=`, `+`, `-`, `@`, `\t`, `\r` cells (unlike `admin/page.tsx`), allowing guest-entered names/items to trigger Excel/Sheets formula injection.
  - `safeImageUrl` allows any `data:image/` URL, which permits `data:image/svg+xml` payloads containing embedded SVG markup/scripts.
  - `src/proxy.ts` uses `'unsafe-inline'` in CSP `script-src` and `style-src` for HTML responses.
- **Why it matters:** Increases XSS / client export risk when rendering uploaded images or copying guest data into spreadsheets.
- **Exact fix:** Add `sanitizeSheetCell` in `mastermind/page.tsx` & `megamind/page.tsx`; restrict `safeImageUrl` to safe raster `data:image/(png|jpeg|jpg|webp|gif|avif);base64,` MIME types (rejecting `svg+xml`); tighten `script-src` where feasible with Next.js nonce support.

---

## 2. Bugs and Logic Errors

### 2.1 Settled Bills Ignore Selected Add-ons & Leave Session `closed_at` / Table State Unupdated
- **Location:** `src/app/api/settle/route.ts` (`61–64`, `90–108`)
- **Severity:** **High**
- **What is wrong:** `/api/settle` computes `authoritativeTotal` as `unit_price * quantity`, completely ignoring `item.selected_addons` prices. By contrast, `src/app/admin/page.tsx` (`564–575`) and `src/app/waiter/page.tsx` (`867–878`) add `selected_addons` prices onto the item total. Additionally, `/api/settle` updates `settled_at` on `table_sessions` without setting `closed_at` or freeing `restaurant_tables.status = 'available'`.
- **Why it matters:** Bills containing add-ons settle for less than the true order total (causing accounting discrepancies and potentially failing the `>= 180` loyalty threshold), and tables can stay stuck in `'occupied'`.
- **Exact fix:** Compute `addonsTotal` per `order_items` row in `/api/settle` identically to `/api/orders` + UI, set `closed_at` when settling, and update `restaurant_tables` status to `'available'`.

### 2.2 Mastermind Hardcoded Dates & Broken Dot-Graph Lookup
- **Location:** `src/app/mastermind/page.tsx` (`108`, `147–155`, `230–231`, `900–920`)
- **Severity:** **High**
- **What is wrong:** `DEFAULT_CALENDAR_DAY = '2026-12-02'` and `DOT_GRAPH_DAYS = ['Nov 26'..'Dec 02']` are hardcoded constants, and `dotGraphPoints` matches `dateKey` (`YYYY-MM-DD`, e.g., `'2026-12-02'`) against `'Dec 02'`, which never matches — causing dot-graph day values to always show `₹0`.
- **Why it matters:** Analytics dot graph is permanently flat/zeroed and calendar defaults to a stale fixed date instead of today's IST date.
- **Exact fix:** Default `selectedDate` to current IST `YYYY-MM-DD`, compute `DOT_GRAPH_DAYS` dynamically over the 7-day window ending on `selectedDate` with both `dateKey` (`YYYY-MM-DD`) and display label (`MMM DD`), and aggregate sales by `dateKey`.

### 2.3 Mastermind Order Line Price Division Bug & Unicode `×` Breaking Deepthi's Parsing
- **Location:** `src/app/mastermind/page.tsx` (`162–202`, `965–995`), `src/app/deepthis/page.tsx` (`158–174`)
- **Severity:** **High**
- **What is wrong:**
  - `mastermind/page.tsx` (`162–202`): `getOrderLines` divides `bill.total / parts.length` equally across every item line regardless of actual menu prices!
  - `mastermind/page.tsx` writes `qty× name` (Unicode multiplication sign `×`) when saving adjusted bills, while `deepthis/page.tsx` (`158–174`) `parseBillLines` only matches `/^(\d+)x\s+(.+)$/` (ASCII `x`). Once Mastermind modifies a bill, `deepthis/page.tsx` can no longer parse or match item quantities on the customer's running bill.
- **Why it matters:** Corrupted line-item pricing in Mastermind drawer and broken live bill parsing on the customer's Deepthi's view.
- **Exact fix:** Format line quantities consistently with ASCII `x` (and accept `[x×]` in both parsers), and look up unit prices from `store.menu` + addons in `mastermind/page.tsx` instead of `bill.total / parts.length`.

### 2.4 Admin `[object Object]` Interpolation for `selected_weight_variant`
- **Location:** `src/app/admin/page.tsx` (`1259`, `1365`, `1888`, `2296`)
- **Severity:** **Medium**
- **What is wrong:** `src/app/table/[id]/page.tsx` writes `selected_weight_variant: { size: "..." }`, while `admin/page.tsx` interpolates `${it.selected_weight_variant}` directly into strings/JSX without extracting `.size` / `.label` / `.weight`, rendering `[object Object]`.
- **Why it matters:** Broken receipt text, kitchen display, and CSV/TSV exports when weight/size variants are ordered.
- **Exact fix:** Create a small `formatVariantLabel(v)` helper (matching `waiter/page.tsx` pattern) handling string or object `{ size, weight, label }` variants and use it at all 4 locations in `admin/page.tsx`.

### 2.5 Admin Dead `editingCombo` State & Wrong Bulk Stock Investment Formula
- **Location:** `src/app/admin/page.tsx` (`~148`, `~2600`, `4086`)
- **Severity:** **Medium**
- **What is wrong:**
  - `editingCombo` state exists in `admin/page.tsx` (`create/edit combo` modal), yet combo cards have no Edit button — only Delete/Toggle.
  - `Add Bulk Stock` (`line 4086`) calculates `total_investment = qty * selling_price` (`selling_price` rather than `cost_price`/input cost), overstating ingredient/stock investment in profit calculations.
  - VaMC counter POS in `admin/page.tsx` skips `/api/counter-sale` and performs fragmented client-side DB writes instead.
- **Why it matters:** Wrong profit/cost analytics and non-atomic counter sales.
- **Exact fix:** Wire combo Edit button to `editingCombo`, add explicit purchase cost field (or `cost_price`) for bulk stock investment, and route Admin counter sales through `/api/counter-sale`.

### 2.6 Megamind Payment Status Mismatch & Uncleaned Toast `setTimeout`
- **Location:** `src/app/megamind/page.tsx` (`587`, `1256–1282`)
- **Severity:** **Medium**
- **What is wrong:**
  - `handleMarkBillPaid` (`1256–1282`) sets `ord.status = 'served'` instead of `'paid'` and relies on prepending `'[PAID]'` to `itemsSummary` alongside `runningBills` `paid: true`.
  - `notify` (`line 587`) creates `setTimeout` timers without storing/clearing refs on unmount or subsequent calls, causing premature toast dismissal when two toasts fire rapidly.
- **Why it matters:** Fragile payment status detection across portals (`megamind`, `waiter`, `joyboy`) and minor UI timer bugs.
- **Exact fix:** Store active timeout ref and clear previous timer before starting a new toast + cleanup on unmount; keep explicit `status: 'paid'` while preserving backward-compatible `isOrderPaid` recognition for existing `'served'`/`[PAID]` records.

### 2.7 Duplicate / Stray Code & Minor Hygiene Issues
- **Location:** `src/lib/translations.ts` (`1–88`), `.env.example` (`1–14`)
- **Severity:** **Low**
- **What is wrong:** `src/lib/translations.ts` is completely unused anywhere in `src/`. `.env.example` documents `CRON_SECRET` for `/api/cron/cleanup`, which does not exist in `src/app/api/`.
- **Why it matters:** Confuses operators and leaves dead artifacts in the repository.
- **Exact fix:** Remove unused `translations.ts` (or integrate where intended — removing dead code is cleaner) and update `.env.example` to accurately match existing environment variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`).

---

## 3. Sync Between Files

### 3.1 JoyBoy Frontend vs Server Add-on Pricing & Rounding Mismatch
- **Location:** `src/app/joyboy/page.tsx` (`164–168`, `CATEGORY_ADDONS` ~`200–250`), `src/app/api/joyboy/sync/route.ts` (`40–82`)
- **Severity:** **High**
- **What is wrong:**
  - `joyboy/page.tsx` rounds prices to the nearest 10 (`toRoundFigure(n)`), whereas `src/app/api/joyboy/sync/route.ts` uses `Math.round`.
  - Server-side `getJoyBoyAddonPrice` (`40–53`) hardcodes add-on prices that **disagree** with `joyboy/page.tsx` `CATEGORY_ADDONS`:
    - `Peri-Peri Glaze` (+20 in UI) & `Peri-Peri Dust` (+10 in UI) both match `'peri-peri'` on server -> `25`!
    - `Whipped Cream` (+20 in UI) -> server returns `30`!
    - `Choco Fudge` (+30 in UI) -> server returns `35`!
- **Why it matters:** Whenever a customer orders JoyBoy items with those add-ons, the customer cart displays one total while `/api/joyboy/sync` charges/saves a completely different `authoritativeTotal` in `runningBills` and `store.orders`!
- **Exact fix:** Share a single canonical catalog/pricing helper (`src/lib/joyboy-store.ts`) imported by both `joyboy/page.tsx`, `waiter/page.tsx`, `megamind/page.tsx`, and `src/app/api/joyboy/sync/route.ts` using exact add-on definitions and consistent `toRoundFigure` rounding.

### 3.2 Waiter Portal ↔ Deepthi's Category ID & JoyBoy Order Sync Mismatches
- **Location:** `src/app/waiter/page.tsx` (`1182–1255`, `1271`, `1383–1388`), `src/lib/deepthis-catalog.ts` (`47–74`)
- **Severity:** **High**
- **What is wrong:**
  1. `waiter/page.tsx` (`1383–1388`) filters Deepthi's items using tab IDs `'pulaos'` and `'meals'`, while `DEFAULT_DEEPTHI_CATEGORIES` (`src/lib/deepthis-catalog.ts`) uses `'signature_pulaos'`, `'family_handis'`, `'starters'`, `'sides_drinks'` — so `'meals'` shows 0 items.
  2. `handlePunchOrderSubmit` for `joyboy` (`1182–1255`) updates `runningBills` via `/api/joyboy/sync` **without** appending an entry to `store.orders`, so waiter-punched JoyBoy orders are invisible in Megamind Live Orders.
  3. Line `1271` sends `ordered_at` inside `/api/orders` payload, which `placeOrderSchema` silently strips.
- **Why it matters:** Waiters cannot see `'meals'` items when punching Deepthi's orders, and JoyBoy waiter orders don't show up in Megamind Live Orders.
- **Exact fix:** Align `waiter/page.tsx` Deepthi's filter categories dynamically with `deepthiStore.categories`, use `place_order` / update both `runningBills` and `store.orders` when punching JoyBoy orders, and remove stripped fields from `/api/orders` payload.

### 3.3 TypeScript Models (`src/types/restaurant.ts`) Out of Sync with DB & Routes
- **Location:** `src/types/restaurant.ts` (`1–96`), `src/lib/validation.ts` (`12–34`)
- **Severity:** **Medium**
- **What is wrong:** `MenuItem` declares `is_veg: boolean` instead of `food_type` (`'veg' | 'non-veg' | 'egg'`) used in `admin`, `table/[id]`, and `waiter`; `CartItem` types `menuItemId: string` while `placeOrderSchema` requires `menu_item_id: z.number().int().positive()`.
- **Why it matters:** Hides real type bugs (masked by `tsconfig.json` `strict: false`).
- **Exact fix:** Sync `src/types/restaurant.ts` accurately with Supabase columns and Zod schemas.

### 3.4 `table/[id]` Direct Supabase Queries vs `/api/orders` & `/api/settle`
- **Location:** `src/app/table/[id]/page.tsx`, `src/app/api/orders/route.ts`, `src/app/api/session/route.ts`
- **Severity:** **High**
- **What is wrong:** Customer ordering logic is split: `/api/orders` exists with strict server-side pricing (`place_order_atomic`), yet `table/[id]/page.tsx` bypasses it with direct Supabase `anon` client inserts (`653–708`), duplicating and diverging from `/api/orders` behavior.
- **Why it matters:** Two parallel ordering code paths lead to pricing drift, broken stock adjustment, and critical client-tampering security holes.
- **Exact fix:** Make `table/[id]/page.tsx` always submit orders through `POST /api/orders` (with signed QR token) and `POST /api/rewards`, never writing directly to `table_sessions` / `order_items` / `restaurant_tables` from the client.

---

## 4. UI/UX Flaws

### 4.1 Liquid Glass Design Spec Non-Compliance Across Stylesheet & Pages
- **Location:** `src/app/glass.css` (`1–248`), `src/app/admin/page.tsx` (throughout), `src/app/page.tsx` (`1–355`)
- **Severity:** **High** (per design requirements)
- **What is wrong:**
  - `src/app/glass.css` uses heavy opaque blurs (`backdrop-filter: blur(22px)` / `blur(32px)` / `blur(36px)`) rather than clear, transparent iOS 26 Liquid Glass (`rgba(255,255,255,0.08–0.18)` + tiny `blur(2px) saturate(160%) brightness(1.05)`).
  - `.glass-button` token is missing (only `.glass-btn` / `.glass-btn-primary` exist).
  - Missing interactive specular gradient sheen shifting on hover/touch and optional SVG displacement refraction filter (`url(#liquid-glass-refract)`) with `@supports` fallback for Safari/Firefox.
  - `src/app/admin/page.tsx` and `src/app/page.tsx` completely bypass `glass.css` tokens, using opaque `#050505` / `#0d0d0f` / `backdrop-blur-2xl` / custom CSS variables instead.
- **Why it matters:** Visual language is inconsistent, surfaces obscure underlying gradients/artwork instead of looking crisp & translucent, and `admin` feels disconnected from the rest of the suite.
- **Exact fix:** Define `.glass`, `.glass-strong`, `.glass-button` (keeping `.glass-btn` as alias), CSS design tokens, shifting specular sheen (`::before`/`::after`), subtle SVG displacement filter with Safari/Firefox fallback, `prefers-reduced-motion`, spring curve (`cubic-bezier(0.22, 1, 0.36, 1)`), and skeleton loader utilities in `src/app/glass.css`, then apply consistently across all pages and modals.

### 4.2 Mobile-Screen Layout Exception Broken on `/qr`, `/deepthis`, and `/joyboy`
- **Location:** `src/app/qr/page.tsx` (`~190+`), `src/app/deepthis/page.tsx` (`~1020+`), `src/app/joyboy/page.tsx` (`~1050+`), `src/app/table/[id]/page.tsx`
- **Severity:** **High** (per design requirements)
- **What is wrong:** `/qr`, `/deepthis`, and `/joyboy` switch to wide multi-column desktop layouts (`max-w-5xl` / `max-w-[1520px]`) on tablets/laptops instead of maintaining a centered mobile-screen shell (`100dvh`, `100dvw`, `env(safe-area-inset-*)`) at all viewport sizes. `table/[id]` also needs `100dvh`/`100dvw` + `safe-area-inset` + clean overflow handling.
- **Why it matters:** Explicitly violates the design requirement that `joyboy`, `deepthis`, `table/[id]`, and `qr` stay in a full mobile-screen layout centered cleanly on larger screens without scroll traps or horizontal overflow.
- **Exact fix:** Add a shared `.mobile-shell` / `.mobile-stage` wrapper in `glass.css` (`min-height: 100dvh`, `max-width: 100dvw`, `safe-area-inset-*`, centered `max-width: 440px` phone frame on `sm+` viewports) and apply it to `joyboy`, `deepthis`, `table/[id]`, and `qr`, while keeping `admin`, `waiter`, `mastermind`, `megamind`, `/`, and `/login` fluid across `480 / 768 / 1024 / 1280` breakpoints.

### 4.3 Sub-44px Touch Targets, Missing Skeleton Loaders, and Accessibility Gaps
- **Location:** `src/app/waiter/page.tsx`, `src/app/admin/page.tsx`, `src/app/mastermind/page.tsx`, `src/app/megamind/page.tsx`, `src/app/table/[id]/page.tsx`, `src/app/deepthis/page.tsx`, `src/app/joyboy/page.tsx`
- **Severity:** **Medium**
- **What is wrong:**
  - Numerous interactive icon buttons (`w-6 h-6`, `w-7 h-7`, `w-8 h-8`, `min-h-[36px]`, `min-h-[38px]`) fall below the 44×44px accessible touch target floor.
  - Several icon-only `<button>` elements lack `aria-label` or `type="button"` attributes, and modals lack `role="dialog"` / `aria-modal="true"`.
  - Async initial loads in `admin`, `waiter`, `mastermind`, `megamind`, `table/[id]`, and `qr` flash empty lists or plain text `"Loading..."` instead of smooth animated skeleton loaders.
  - Some muted text opacities (`text-white/35`, `text-white/40`) over bright liquid backgrounds risk low contrast.
- **Why it matters:** Poor mobile usability (mis-taps on small `+`/`-`/close controls), jarring layout shifts while fetching data, and reduced readability.
- **Exact fix:** Enforce `min-h-[44px] min-w-[44px]` on `.glass-button` and interactive controls, add shared Liquid Glass skeleton components/classes (`glass-skeleton`), add `aria-label`s on icon-only buttons, boost muted text contrast (`rgba(255,255,255,0.72+)`), and use `transform`/`opacity` 60fps transitions with `@media (prefers-reduced-motion: reduce)` guards.

---

## 5. Performance & Code Quality

### 5.1 Monolithic Single-File Pages (1,650 – 4,935 lines) & Duplicated Helpers
- **Location:** `src/app/admin/page.tsx` (`4,935` lines), `src/app/megamind/page.tsx` (`4,805` lines), `src/app/joyboy/page.tsx` (`2,952` lines), `src/app/mastermind/page.tsx` (`2,862` lines), `src/app/waiter/page.tsx` (`2,493` lines), `src/app/deepthis/page.tsx` (`2,023` lines), `src/app/table/[id]/page.tsx` (`1,652` lines)
- **Severity:** **Medium**
- **What is wrong:** Each route bundles catalog helpers, pricing logic, CSV/TSV export formatters, SVG charts, authentication modals, audio synthesis, and all sub-tab UI inside a single 2,000–5,000 line client component. Helpers like `toRoundFigure`, `formatTimeIST`, `formatDateDDMMYYYY`, `safeImageUrl`, and `sanitizeSheetCell` are reimplemented repeatedly across files.
- **Why it matters:** Increases JS bundle size per route, makes bug fixes error-prone (leading directly to the pricing/date/CSV sync bugs above), and slows builds and reviews.
- **Exact fix:** Extract shared pure formatting/pricing/sanitization utilities into `src/lib/format.ts` and `src/lib/joyboy-store.ts`, extract shared Liquid Glass UI primitives (Skeleton, Toast, Confirm/Sheet Modal, SVG Refraction Filter) into `src/components/LiquidGlass.tsx`, and split large views cleanly where practical without breaking existing exports/routes.

### 5.2 Weak TypeScript Compiler Settings (`strict: false`) & Broken `npm run lint`
- **Location:** `tsconfig.json` (`1–41`), `package.json` (`8–12`)
- **Severity:** **Medium**
- **What is wrong:** `tsconfig.json` sets `"strict": false`, letting null/undefined bugs and type drift (`src/types/restaurant.ts`) pass silently. `package.json` `"lint": "next lint"` fails with exit code 1 / directory error in Next.js 16.
- **Why it matters:** `npm run lint` gives false confidence or fails CI; non-strict TypeScript misses unsafe property accesses.
- **Exact fix:** Replace `next lint` with a working lint/check setup (or `eslint` / `tsc --noEmit` + strict checks) or configure ESLint v9 flat config + `eslint .` cleanly so `npm run lint` passes accurately, and enable strict null/type hygiene on new/updated modules.

---

## Prioritized "How to Make This Codebase Clean and Clear" Plan

1. **Phase 0 — Critical Security & Data Integrity (Immediate):**
   - Lock down client-side `anon` DB writes: move `table/[id]`, `waiter`, and `admin` mutations onto authenticated/validated server API endpoints (`POST /api/orders`, `POST /api/table-session`, `POST /api/admin/manage`, etc.).
   - Eliminate Deepthi's & JoyBoy IDOR + PII leaks: issue HMAC-signed QR table tokens & per-bill ownership tokens, require ownership/staff auth for `adjust_bill`/`cancel_bill`/`removeBillId`, and redact `guestPhone` consistently on all responses.
2. **Phase 1 — High Auth, QR, Pricing & Sync Fixes:**
   - Fix `mastermind/route.ts` `session_version === 0` bypass & error handling; persist `megamind` OTP challenges in DB (`app_kv_store`) with attempt limits and clean fallback; harden `checkRateLimit` & `getClientIp` in `src/lib/auth.ts`; fix `ilike` in `portal-request-auth.ts`.
   - Enforce signed QR token verification & rate limits on `/api/session`, `/api/rewards`, `/api/joyboy/serve-code`, `/api/deepthis/sync`, `/api/joyboy/sync`.
   - Unify JoyBoy add-on & rounding math between client and `/api/joyboy/sync`, fix `/api/settle` add-on math + `closed_at`/table release, fix `mastermind` IST dates & dot-graph keys & `x`/`×` parsing, fix `waiter` Deepthi's `'meals'` filter & JoyBoy `store.orders` punch sync, fix `admin` `[object Object]` variant rendering & bulk stock cost calculation, and add TSV formula escaping + SVG `data:` rejection.
3. **Phase 2 — Unified Liquid Glass Design System & Mobile/Responsive Layout:**
   - Overhaul `src/app/glass.css` with `.glass`, `.glass-strong`, `.glass-button` (plus `.glass-btn` alias), clear low-opacity fills + `blur(2px) saturate(160%) brightness(1.05)`, 1px translucent borders + top highlight, shifting specular sheen, optional SVG displacement filter with Safari/Firefox fallback, `prefers-reduced-motion`, spring physics, and skeleton loaders.
   - Apply centered mobile-screen shell (`100dvh`/`100dvw`, `safe-area-inset-*`) on `joyboy`, `deepthis`, `table/[id]`, and `qr`, and responsive breakpoints (`480`/`768`/`1024`/`1280`) + ≥44px touch targets + skeleton loaders across all pages (`layout.tsx`, `page.tsx`, `admin`, `waiter`, `mastermind`, `megamind`, logins, modals).
4. **Phase 3 — Code Hygiene, Shared Helpers & Build Verification:**
   - Centralize shared formatters/sanitizers (`src/lib/format.ts`) and Liquid Glass primitives (`src/components/LiquidGlass.tsx`), fix `tsconfig`/`restaurant.ts` type alignment, remove dead `translations.ts`, fix `.env.example` and `package.json` `lint` script.
   - Expand `tests/` to cover signed QR verification, JoyBoy server/client price parity, settle add-on math, `session_version === 0`, and TSV sanitization, then verify `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.
