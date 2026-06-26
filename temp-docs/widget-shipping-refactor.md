# Widget-side shipping refactor — scan + build plan

Generated from a read-only inventory of the React portal + landing pages + liquid fragments + cart transform + subscription processor. Three-mode shipping (sync / static / free) is wired end-to-end on the admin + metaobject side; this doc lays out what still has to change on the customer-facing widget side.

---

## 1. Data pipeline (8 layers, one direction)

```
Plan metaobject field ──► Liquid fragment ──► JSON in <script> tag ──► React bootstrap
(shipping_type,                                                              │
 shipping_zones,                                                             ▼
 shipping_static_rates)                                             PurchaseOptionsWidget
                                                                             │
                                                                             ▼
                                                                    ShippingEstimator
                                                                             │
                                                                             ▼
                                                                    cart attr _sb_ship
                                                                        {svc, ppd, tpd}
                                                                             │
                                                                             ▼
                                                                    Cart transform
                                                                    (bakes into dummy price)
                                                                             │
                                                                             ▼
                                                                    Line props on order
                                                           (_sb_shipping_service/per_delivery)
                                                                             │
                                                                             ▼
                                                                    Subscription-processor
                                                                    (populates timeline)
```

All surfaces that render shipping UI (product-page PurchaseOptionsWidget, OG-subscription StickyBar, bundle-builder landing, modern BundleConfigurator) use the **same shared `ShippingEstimator.tsx`** — no forks. Single component to update.

---

## 2. Current shape the widget consumes

From the liquid fragments, the `shippingConfig` object the React widget receives today:

```ts
{
  type: "sync" | "free",            // "static" not yet emitted
  flat_rate: number,                 // STALE — field deleted from metaobject
  countries: [{ code, name, provinces: [{code, name}] }]
}
```

Target shape after refactor:

```ts
{
  type: "sync" | "static" | "free",
  countries: [...]                   // same as today, for Sync + Static
  static_rates: [                    // NEW — populated only for Static
    {
      id, name,
      price: number,                 // shop currency, per delivery
      conditions: {
        states?: { [countryCode]: string[] },
        zip_patterns?: string[],     // exact, ranges, wildcards
        min_value?: number,
        max_value?: number
      }
    }
  ]
}
```

---

## 3. Stale references (`flat_rate` — 6 files)

All read `metaobject.shipping_flat_rate.value | default: 0`. Field no longer exists in the metaobject definition; `| default: 0` swallows it safely. Cosmetic debt, not a functional bug.

| File | Lines | Surface |
|---|---|---|
| `app/constants/portal-drawer-choose-options.ts` | 75, 369 | portal drawer (subscribe + bundle blocks) |
| `app/constants/portal-drawer-bundle-fragment.ts` | 36 | bundle drawer |
| `app/services/landing-page-proxy.server.ts` | 205 | landing page bootstrap JSON — **also camelCase `flatRate`, inconsistency bug** |
| `extensions/stackback-widgets/blocks/unified-purchase-options-v2.liquid` | 65 | storefront theme block |
| `extensions/stackback-widgets/blocks/bundle-section-v2.liquid` | 151 | storefront theme block |

---

## 4. What's missing

- `shipping_static_rates` isn't emitted by any liquid fragment yet.
- Bundle metaobject service (`app/services/bundle-metaobject.server.ts`) is missing the `shipping_static_rates` field definition — subscribe has it, bundle doesn't. Parity gap.
- Three `shopify.app*.toml` files are missing `[metaobjects.app.bundle.fields.shipping_static_rates]` entries.
- `ShippingEstimator.tsx` has no `type === "static"` branch — a Static plan today would fall through to Sync and call the server.
- The `rate_type` values emitted by resolved rates are `"free" | "flat" | "live"` — `"flat"` needs to become `"static"` (and anywhere downstream that branches on the enum needs updating).

---

## 5. Where shipping integrates with price + cart

Relevant paths in `app/portal/utils/widget-utils.ts`:

- `calculateShippingTotal()` — lines ~380–391. Resolves shipping cost: per-delivery × deliveries for prepaid.
- `calculatePaymentSummary()` — lines ~461–474. Accumulates subtotal + shipping + tax. **Expand to include shipping in PAYG totals too.**
- Prepaid-only gate — `PurchaseOptionsWidget.tsx:491` (`paymentMethod === "prepaid"`). **Gate to be lifted** — shipping visible in both prepaid and PAYG.
- `getShippingProperties()` — lines ~101–119. Builds line-item props (`_sb_shipping_service`, `_sb_shipping_per_delivery`, etc.).
- Cart `_sb_ship` JSON blob — lines ~147–152, 198–203. Shape: `{ svc, ppd, tpd }` — handoff to the cart transform.

**The cart-attribute shape doesn't change for Static.** Static rates already have a per-delivery price, which maps directly onto `ppd`.

**Cart transform + subscription processor stay mode-agnostic** — they read whatever `ppd`/`svc` the widget writes. No changes needed there.

---

## 6. Key design decisions — locked

### Q1. No-match classification in Static mode — **LOCKED**
Widget must classify the reason for no-match and show a reason-specific message. Three categories:

1. **Location mismatch** — customer's `{country, state, zip}` doesn't satisfy the location conditions (states / zip_patterns) of any rate.
   - Message: *"We don't ship to this location."*
2. **Minimum subscription value not met** — at least one rate's location matches, but its `min_value` (per-delivery) is above the current per-delivery subscription value.
   - Message: *"Shipping requires a subscription value of at least {X} per delivery."* (where `X` = lowest `min_value` among location-matching rates)
3. **Maximum subscription value exceeded** — at least one rate's location matches, but its `max_value` (per-delivery) is below the current per-delivery subscription value.
   - Message: *"Your per-delivery value exceeds our shipping cap of {Y}."* (where `Y` = highest `max_value` among location-matching rates)

Classification order during match:
1. Filter rates by location (states + zip_patterns).
2. If zero remain → **Location mismatch**.
3. Otherwise, check `min_value`/`max_value` against current per-delivery value — pick the first matching rate (array order = priority).
4. If none match on value → report **Min not met** or **Max exceeded** based on whichever side the per-delivery value sits relative to the location-matching rates.

When no rates match, prepaid add-to-cart and PAYG checkout are both blocked (shipping is mandatory in either flow).

### Q2. Subscription-value semantics for `min_value` / `max_value` — **LOCKED**
Threshold is always evaluated against the **per-delivery subscription value** — not the total prepaid amount, not the cart subtotal. Same rule applies identically to **prepaid and PAYG**. Merchants write rules in per-delivery terms; evaluation matches that mental model.

### Q3. ZIP-matcher semantics — **LOCKED**
Admin modal gets a ZIP **mode selector** per rate: Exact / Pattern / Range. Merchant picks one; the textarea entries are interpreted per that mode. No mixed-format guessing.

Persisted shape:
```ts
conditions.zip_patterns?: {
  mode: "exact" | "pattern" | "range",
  entries: string[],
}
```

Widget matcher per mode (each mode OR across entries):
- **Exact** — normalize both sides (lowercase + strip whitespace) + string equality. `SW1A 1AA` ≡ `sw1a1aa`.
- **Pattern** — normalize both sides + strip trailing `*` from merchant entry + customer ZIP starts-with check. `9000*` covers `90030`.
- **Range** — parse endpoints and customer ZIP as integers, inclusive range check. If any fails to parse, rule doesn't match. Merchant sees "Numbers only" helper text under the input.

Empty entries → no ZIP filter for this rate.

### Q4. Widget UX when Static mode first renders — **LOCKED**
Same location form for all modes (Sync, Static, Free) — identical UX up front. We iterate on mode-specific behavior after wiring, once real scenarios surface.

### Q5. Bundle parity this round or deferred?
Subscribe metaobject has `shipping_static_rates`; bundle doesn't. Same three-line addition needed in `bundle-metaobject.server.ts` + toml files.
**Proposed:** include bundle metaobject parity in this round (trivial); defer bundle-$id plan editor port to the separate bundle round.

---

### NEW: PAYG flow now includes shipping — **LOCKED**
Shipping is no longer prepaid-only. PAYG subscriptions also resolve shipping at widget time and include it per delivery.

Shipping is collected by the widget and flows through cart attributes into the cart transform → line props — the data path is already mode-agnostic and payment-method-agnostic. What changes is on the React widget side only:

- `PurchaseOptionsWidget.tsx:491` — lift the `paymentMethod === "prepaid"` gate so the shipping estimator renders for PAYG too.
- `calculatePaymentSummary()` in `widget-utils.ts` — include per-delivery shipping in the PAYG display (typically shown as "{product} + {shipping} per delivery").
- `matchStaticRate()` runs identically for both — threshold comparison is against per-delivery value (Q2).

**No-match blocks checkout in both flows.** If Static mode can't resolve a rate, neither prepaid add-to-cart nor PAYG subscribe proceed.

---

## 7. Files that will change, grouped by concern

### Data emission — liquid + bootstrap JSON
1. `app/constants/portal-drawer-choose-options.ts` — remove `flat_rate` (2 spots), add `static_rates` (2 spots).
2. `app/constants/portal-drawer-bundle-fragment.ts` — remove `flat_rate`, add `static_rates`.
3. `app/services/landing-page-proxy.server.ts` — remove `flatRate` (camelCase), add `static_rates` (snake_case).
4. `extensions/stackback-widgets/blocks/unified-purchase-options-v2.liquid` — remove `flat_rate`, add `static_rates`.
5. `extensions/stackback-widgets/blocks/bundle-section-v2.liquid` — remove `flat_rate`, add `static_rates`.

### Bundle metaobject parity
6. `app/services/bundle-metaobject.server.ts` — add `shipping_static_rates` to `BundleForMetaobject` type, add to `metaFieldsDefinitions`, add conditional field-push block.
7. `shopify.app.toml`, `shopify.app.stackback-dev.toml`, `shopify.app.production.toml` — add `[metaobjects.app.bundle.fields.shipping_static_rates]` entry.

### React widget — Static mode + PAYG handling
8. `app/portal/components/shared/PurchaseOptionsWidget/ShippingEstimator.tsx`
   - Update `ShippingConfigType`: drop `flat_rate`, add `static_rates: StaticRate[]`.
   - Add `type === "static"` branch: show location form, on submit run the matcher, resolve locally.
   - On no-match, classify reason (location / min not met / max exceeded) and show reason-specific message; block checkout.
   - Update `rate_type` enum: `"free" | "flat" | "live"` → `"free" | "static" | "live"`.
9. `app/portal/components/shared/PurchaseOptionsWidget/PurchaseOptionsWidget.tsx`
   - Lift the `paymentMethod === "prepaid"` gate at `:491` — shipping visible for PAYG too.

### New shared helper
10. `app/portal/utils/widget-utils.ts`
    - New `matchStaticRate(rates, address, perDeliveryValue)` utility returning `{ rate } | { reason: "location" | "min" | "max", threshold?: number }`.
    - Expand `calculatePaymentSummary()` to include shipping in PAYG displays (per-delivery).

### Admin rate modal — ZIP mode selector
11. `app/components/settings/StaticRatesSection.tsx` — add a Radio group (Exact / Pattern / Range) to the rate modal. Adaptive helper text per mode. Persist the new `{ mode, entries }` shape.
12. `app/components/settings/shipping-types.ts` — update `StaticRate.conditions.zip_patterns` from `string[]` to `{ mode: "exact" | "pattern" | "range", entries: string[] }`.

### No changes
- Cart transform (`extensions/subscribe-transform/src/run.ts`) — widget writes `ppd`/`svc` into cart attrs the same way for all modes and both payment methods. Transform reads and writes line props as today.
- Subscription processor (`app/utils/subscription-processor.ts`) — already mode-agnostic, reads whatever line props the cart transform writes.
- Landing page templates (StickyBar, bundle-builder, etc.) — reuse `ShippingEstimator` through `PurchaseOptionsWidget`.

---

## 8. Proposed build order

1. **Admin modal: ZIP mode selector.** Update `StaticRate.conditions.zip_patterns` type + modal UI in `StaticRatesSection.tsx`.
2. **Data layer.** `static_rates` emission already landed in `landing-page-proxy.server.ts` (the other 5 stale references are retired per user note). Bundle metaobject parity (service file + three toml files).
3. **Matcher helper.** `matchStaticRate(rates, address, perDeliveryValue)` in `widget-utils.ts` — returns either a matched rate or a reason tag (`"location" | "min" | "max"`).
4. **Estimator Static branch.** Wire matcher into `ShippingEstimator.tsx`. Show reason-specific message on no-match. Update `rate_type` enum.
5. **Lift prepaid gate + PAYG display.** `PurchaseOptionsWidget.tsx:491` gate removed. `calculatePaymentSummary` expanded for PAYG.
6. **Smoke test** each mode × each payment method on dev shops.

---

## 9. Top 5 files by change volume

1. `ShippingEstimator.tsx` — type update + Static branch + reason classification display (medium).
2. `widget-utils.ts` — new `matchStaticRate` helper, expanded payment summary for PAYG (medium).
3. `StaticRatesSection.tsx` — ZIP mode selector + adaptive helper text (medium).
4. `bundle-metaobject.server.ts` + three toml files — bundle metaobject parity (low, copy of subscribe pattern).
5. `PurchaseOptionsWidget.tsx` — lift prepaid-only gate at :491 (low, one-line change).

---

## 10. Full scan references

Both scans (React portal + landing page + liquid + extensions) landed with file_path:line_number precision. The key file locations:

**React widget internals**
- `app/portal/components/shared/PurchaseOptionsWidget/ShippingEstimator.tsx` — 3 branches at lines 144 (free) / 154 (flat) / 167 (sync); `ShippingConfigType` interface at 18–22.
- `app/portal/components/shared/PurchaseOptionsWidget/PurchaseOptionsWidget.tsx` — `shippingConfig` passed at 756–766 (subscriptions) and 828–838 (bundles); `onResolved` handling at 435–438; prepaid gate at 491.
- `app/portal/utils/widget-utils.ts` — `fetchShippingRates` 614–688; `getShippingProperties` 101–119; `calculateShippingTotal` 380–391; `calculatePaymentSummary` 461–474; `_sb_ship` blob build 147–152, 198–203.

**Liquid fragments / bootstrap**
- `app/constants/portal-drawer-choose-options.ts:73–77, 367–371`.
- `app/constants/portal-drawer-bundle-fragment.ts:34–38`.
- `app/services/landing-page-proxy.server.ts:203–207`.
- `extensions/stackback-widgets/blocks/unified-purchase-options-v2.liquid:64–66`.
- `extensions/stackback-widgets/blocks/bundle-section-v2.liquid:150–152`.

**Cart transform + downstream**
- `extensions/subscribe-transform/src/run.ts` — reads `sbShip.ppd/svc` at 82 + 130; writes line props at 208–214; prepaid-only shipping bake at 474–475.
- `app/utils/subscription-processor.ts:596, 631, 648` — reads line props post-checkout.

**Landing rendering model**
- `app/routes/app_proxy.$.tsx` — splat="lp" entry.
- `app/services/landing-page-proxy.server.ts:64–250` — `serveLandingHtml` renders liquid + inlines bootstrap JSON.

**Surfaces reusing the shared estimator**
- `app/portal/landing/templates/og-subscription/StickyBar.tsx`
- `app/portal/landing/templates/bundle-builder/SubscriptionSection.tsx`
- `app/portal/landing/templates/bundle-builder/BundleBuilderPage.tsx`
- `app/portal/landing/templates/bundle-builder/BoxSidebar.tsx`
- `app/portal/templates/modern/BundleConfigurator.tsx`

All five render the same `<ShippingEstimator>` — a single update covers every surface.

---

## 11. Known parity gap (not in scope of this round)

- Bundle plan editor (`app/routes/app.bundle.$id.tsx`) still has the old inline shipping UI with its own local `ShopifyShippingRatesCard` memo (~260 lines). The three-mode plan editor port for bundle is a separate round.
- Bundle-level static override UI (per-plan price overrides for bundles) — only exists on subscribe today. Port alongside the bundle plan editor round.

---

## Edit this doc to tell me what to change

Flip any of the Q1–Q5 decisions, reorder the build steps, add/remove files, or annotate anywhere you want me to adjust. Once you're happy, I'll queue the tasks and execute.
