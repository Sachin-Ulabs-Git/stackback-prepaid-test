# Flash Sale Landing Page — Analysis (v3)

Working understanding doc for the **flash-sale** landing page type. Updated as the user corrects Claude's reading.

---

## Status legend

- **CLAUDE:** assumption or observation
- **USER:** correction or confirmation from the user
- **OPEN:** undecided

---

## 1. What a flash sale actually is

**USER (v1):** A flash sale is a **time-sequenced wrapper around N existing bundles**. Each sale has an ordered list of `(window, bundle)` pairs — when `now` falls inside a window, that window's bundle is the "live" bundle and its regular bundle UI renders inside the flash-sale shell. Outside all windows, the UI is browse-only (locked states on upcoming, ended states on past).

- "Day 1 / Day 2" in the original spec is just UI labelling — the underlying model is pure time windows
- A window points to **one** pre-built bundle (1:1). Each window = its own bundle.
- Backend is 100% the existing bundle machinery. The "flash" concept lives purely in the frontend wrapper.

---

## 2. Merchant workflow (corrected)

**USER (v1):**
1. Merchant creates a bundle normally in `app.bundle.$id.tsx` (the existing bundle builder/editor).
2. On that bundle's edit page, there's a **"Flash Sale Bundle"** toggle.
3. When toggled on, the bundle:
   - Is **filtered out** of anywhere a regular bundle would appear: Shop Bundles nav, New Bundle flow, bundle configurator drawer, regular bundle landing pages, etc.
   - Only appears inside a **flash sale landing page** that references it.
4. The flash sale landing page (separate page type) is where merchant assembles `(window_start, window_end) → bundle_id` pairs, plus sale name.

**OPEN:** Details of the filter behavior are still to be decided as we implement (e.g. where exactly flash-sale bundles are shown in the admin — they must remain editable in the bundle list, just not surfaced to storefront-browsing flows).

---

## 3. Pricing, discounts, subscriptions — zero special logic

**USER (v1):** Everything works exactly like existing bundles.

- Pricing modes (`sum` / `percentage` / `static` / `tiered`) — already supported via `bundle_config.pricing_type` on the existing bundle table.
- Subscription schedules — already supported via `bundlePlanOptionTable`.
- `customerChoice`, min/max deliveries, rewards/free-gifts — already supported.
- **"Extra {N}% off" on the Subscribe card** = the bundle's plan option `discount_value`, applied on top of the bundle's final line price. Existing behavior, no stacking logic to build.
- **"Flash price locked 🔒"** is pure UI copy. The subscription contract preserves the bundle_code → bundle's pricing_type stays the same → future deliveries use the same pricing rules. Nothing contract-level to flag.

---

## 4. Per-window data shape (data Claude reads from spec)

Each window in the sale's `custom_settings`:
```js
{
  window: { start, end },   // Unix ms timestamps
  label,                     // e.g. "Day 1" — display name
  date,                      // e.g. "Monday, July 15" — display date
  bundle_code                // Reference to existing bundle
}
```

All the per-day fields in the spec (`pricingMode`, `tiers`, `percentageOff`, `staticPrice`, `minQty`, `maxQty`, `hasSubscription`, `schedules`, `products`) are just **derived from the referenced bundle's config** — they don't need to be stored on the sale landing page.

---

## 5. Three window-states

**CLAUDE (unchanged):** Derived from current time vs. window timestamps.

- **live** — current time inside `window.start..window.end` — full bundle UI renders, ATC enabled
- **upcoming** — before `window.start` — locked overlay (blurred product teasers + countdown card) — browse-only
- **ended** — after `window.end` — checkmark on tab, locked

---

## 6. What we can reuse vs. build

| Spec component | Codebase equivalent | Action |
|---|---|---|
| Window-active bundle rendering (products grid, variant selectors, qty steppers) | Existing `BundleBuilderPage` internals | ✅ reuse |
| PlanSelector (one-time / subscribe toggle, schedule cards, payment toggle, rewards pill) | `PurchaseOptionsWidget/ScheduleCard` + `PaymentToggle` + existing widget | ✅ reuse |
| Shipping estimator | `PurchaseOptionsWidget/ShippingEstimator` | ✅ reuse |
| Variant selectors | Widget's variantSelector (image-chip / chip / dropdown) | ✅ reuse |
| CtaBar (breakdown + ATC) | Existing widget `StickyBar` | ✅ reuse |
| `Timer` | — | ❌ new (small) |
| `DayTabs` with live/upcoming/ended states | — | ❌ new (small) |
| `LockedDay` (blurred teasers + countdown card) | — | ❌ new (small) |
| `FlashSalePage` wrapper / router (decides which bundle to mount based on `now`) | — | ❌ new |
| Urgency chrome (flash-orange accents, LIVE dot, dark header, flash-price badges) | — | ❌ new (styling only) |
| Landing page infra (`/lp/flash-sale/<handle>`, metaobject, customize route, handle persistence) | Existing landing-page pipeline, reuse template_key pattern | ✅ reuse |
| Back-to-dashboard link | Already on OG + bundle-builder landings | ✅ port |
| Bunny Fonts loader | Already per-template | ✅ reuse |
| Cart add | `handleWidgetCartAdd` — bundle intent | ✅ reuse unchanged |

---

## 7. Data model (final)

**USER-confirmed, no schema changes needed.**

### New
- A new row in `landing_templates` with `template_key = "flash-sale"`, its own `settings_schema` + `default_settings`.
- Per-shop flash sales: one `shop_landing_pages` row per sale, `custom_settings` carrying `{ name, windows: [{ label, date, window: {start,end}, bundle_code }, ...] }`.

### Existing (no changes needed)
- `bundleTable` / `bundle_config` / `bundleProductTable` / `bundlePlanOptionTable` — drive what's inside each window
- `subscriptionDetailsTable` / `bundleDetailsTable` contract tables — unchanged
- Cart transform + PAYG flow — unchanged
- Shopify metaobject definitions — unchanged (flash sale uses shop_landing_pages only)

### Resolved

**USER (v2):**
1. **Flag storage:** dedicated boolean column `is_flash_sale_bundle` on `bundleTable`. Also mirrored into the **bundle metaobject** so storefront-side resolvers can see it. That means: schema.ts column + all 3 tomls (`shopify.app.toml`, `shopify.app.production.toml`, `shopify.app.stackback-dev.toml`) + `portal-metaobject.server.ts` field list and write path.
2. **Admin bundle list:** flash-sale bundles still appear and remain editable. Shown with a badge indicating their flash-sale status.
3. **Flag is one-way until deactivation.** Once a bundle is saved with `is_flash_sale_bundle = true`, the toggle becomes **read-only**. It can only be unflagged after the flash-sale landing page referencing it is deactivated. This prevents orphaning a sale mid-lifecycle.

---

## 8. Merchant-side pages (structure)

**CLAUDE-hypothesized, pending confirmation:**

### Existing — extended
- `app.bundle.$id.tsx` — add the "Flash Sale Bundle" toggle. When on, this bundle is filtered out of non-flash surfaces.

### Existing listing pages — needs filter logic
- Shop Bundles portal nav (`fetchBundleShowcaseCards`) — filter out flash-sale bundles
- Any regular bundle browse / configurator — filter out flash-sale bundles
- Admin bundle list / purchase-contracts / orders — keep showing (just marked)

### New — flash sale landing customizer

**USER (v2):** Reuse the **same UI** as the bundle-landing customizer (`app.landing-pages.customize.$id_.bundle.$bundleCode.tsx`) — design, layout, handle input, URL preview, save bar, activate/deactivate toggle. The only differences:
- Adds a **windows section** where the merchant can add/reorder multiple `(label, date, window_start, window_end, bundle_code)` rows.
- The per-window bundle picker is a dropdown **filtered to bundles where `is_flash_sale_bundle = true`** (the regular-bundle landing customizer isn't filtered).

Route shape mirrors the bundle-landing pattern; exact URL TBD during implementation.

---

## 9. Out-of-scope confirmations

**USER (v1):**
- No new cart-transform logic, no `_sb_flash_price` attribute, no server-side window gate. A post-close ATC just becomes a regular bundle ATC at its normal config.
- No contract-level "flash sale" flag. The subscription contract is a regular bundle subscription.
- No pricing-override layer beyond what bundles already support.

---

## 10. Truly new code surface (scope estimate)

1. `is_flash_sale_bundle` toggle on `app.bundle.$id.tsx` + schema column + filtering calls at the ~4 sites where regular bundles are listed (Shop Bundles fetcher, configurator, etc.).
2. New `landing_templates` row + settings schema for `"flash-sale"`.
3. Merchant customizer route for flash sales (windows picker + bundle picker + sale handle input). Reuses the bundle-landing customizer pattern.
4. `app/portal/landing/templates/flash-sale/` — new template directory:
   - `FlashSalePage.tsx` (root wrapper, picks active bundle by `now`)
   - `Timer.tsx`, `DayTabs.tsx`, `LockedDay.tsx` (small components)
   - CSS module with urgency styling
   - Reuses `BundleBuilderPage` internals for the live-window render
5. Server-side registration of the new template key in the landing-page proxy / resolver (existing wiring, just one more branch).

---

## 11. Still-open questions

**OPEN (deferred):**
- Number of sales allowed per shop, overlap rules — user said leave for now (each sale is just its own landing page, collision semantics can be sorted later).
- Exact route path for the flash-sale customizer — pin down during implementation.
- Exact visual treatment of the "Flash Sale Bundle" badge in the admin bundle list.

---

## Change log

- **v0** — Claude's first pass. Misunderstood the subscription path as novel; inflated the scope (new tables, contract model options, cart-transform changes). All wrong.
- **v1** — User corrections: (1) it's an extended bundle builder, windows → bundles, 1:1; (2) merchant toggles a "Flash Sale Bundle" flag on existing bundles, filtering them out of regular surfaces; (3) all pricing / subscription / contract logic stays exactly as-is.
- **v2** — User clarifications:
  - Flag is a dedicated column `is_flash_sale_bundle` on `bundleTable` **+ mirrored into the bundle metaobject** (schema.ts + tomls + metaobject field list + write path).
  - Flash-sale bundles remain editable in the admin bundle list with a badge.
  - Flag is **one-way after first save** — can only be un-set after the flash-sale landing page referencing this bundle is deactivated.
  - Flash-sale customizer reuses the bundle-landing customizer UI; only difference is the per-window bundle picker is filtered to `is_flash_sale_bundle = true`.
  - Overlap / count rules deferred.
- **v3** — Phase-0 decisions locked:
  - No portal-nav card for flash sales (out of scope for this build).
  - `BundleBuilderPage` will be split into outer shell (keeps name) + `BundleBuilderContent` (the actual bundle UI) so FlashSalePage can mount just the content.
  - Lock-after-save is **client-side only** — the customizer loader reports "is any referencing flash-sale landing page active?"; if yes, the toggle renders disabled. No server-side reject.

---

## Implementation phases (locked)

1. **Flag infra** — schema column + 3 tomls + metaobject write path.
2. **Admin toggle** — `app.bundle.$id.tsx`: toggle + lock-when-referenced behavior.
3. **Filter regular-bundle surfaces** — `fetchBundleShowcaseCards` + bundle-landing customizer 404 on flash-sale bundles + grep-verify.
4. **Landing template row** — `landing-templates.ts` + seed.
5. **Flash sale customizer route** — mirror of bundle-landing customizer with windows editor.
6. **Split `BundleBuilderPage`** → outer shell + `BundleBuilderContent`.
7. **FlashSalePage + Timer + DayTabs + LockedDay** + landing-proxy branch + `LandingRoot` branch.

Phase sequencing: 1 → 2 → 3 chain; 4 parallel; 5 after 4; 6 anytime after 1; 7 after 4 + 6.
