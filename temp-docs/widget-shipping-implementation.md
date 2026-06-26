# Widget-side shipping — step-by-step implementation plan

Companion to `widget-shipping-refactor.md` (the scan). This doc is the build order. **Five steps, one at a time.** Each step is self-contained, independently verifiable, and independently revertable. Bundle is out of scope.

---

## Overview

| # | Step | Surface | Risk |
|---|---|---|---|
| 1 | Admin modal: ZIP mode selector | `StaticRatesSection.tsx`, `shipping-types.ts` | Low — admin only |
| 2 | Matcher helper | New `shipping-matcher.ts` | Very low — pure function, unit-testable |
| 3 | ShippingEstimator: Static branch + reason display | `ShippingEstimator.tsx` | Medium — widget logic |
| 4 | Lift prepaid gate + PAYG payment summary | `PurchaseOptionsWidget.tsx`, `widget-utils.ts` | Low — one gate + one sum |
| 5 | Smoke test matrix | Manual, dev shop | N/A |

Each step ends with a build check (`npx vite build`), a concrete behaviour verification, and a commit before moving to the next.

---

## Step 1 — Admin modal: ZIP mode selector

### Goal
Let merchants pick **Exact / Pattern / Range** per rate on the admin side. Persist the new `{ mode, entries }` shape. No widget effect yet.

### Files touched

1. **`app/components/settings/shipping-types.ts`** — update `StaticRate.conditions.zip_patterns` from `string[]` to:
   ```ts
   zip_patterns?: {
     mode: "exact" | "pattern" | "range";
     entries: string[];
   };
   ```
   Other condition fields unchanged. Export a `ZipMode` type alias for reuse.

2. **`app/components/settings/StaticRatesSection.tsx`** — in the rate-edit modal:
   - New local state: `const [zipMode, setZipMode] = useState<ZipMode>("exact")`.
   - Render a `RadioButton` group (Exact / Pattern / Range) above the existing ZIP textarea.
   - Adaptive `helpText` on the textarea per mode:
     - Exact: "Full postal codes. Case and whitespace ignored on match."
     - Pattern: "Format: `9000*` — asterisk at end only."
     - Range: "Format: `10001-10099` — numbers only."
   - `openForEdit`: read `rate.conditions.zip_patterns?.mode` and fall back to `"exact"` if absent OR if the value is a plain array (legacy shape).
   - `commit`: write `{ mode: zipMode, entries: parsedEntries }` when entries are non-empty. Drop the key entirely when entries is empty (existing behaviour).

### Verification
- Open `/app/settings` → Shipping Zones → add Static mode → add a rate, pick Pattern mode, type `9000*`, save.
- Reload. Open the rate again, confirm mode is still Pattern and textarea shows `9000*`.
- Repeat for Exact and Range.
- Inspect `settings.shipping_rules.static_rates` in DB — shape is `{ mode, entries }`.
- `npx vite build` clean.

### Commit message
```
feat(admin): zip mode selector for static shipping rates
```

---

## Step 2 — Matcher helper

### Goal
Pure function that takes (rates, address, perDeliveryValue) and returns either a matched rate or a classified no-match reason. Zero UI coupling; unit-testable in isolation.

### Files touched

1. **New: `app/portal/utils/shipping-matcher.ts`**

```ts
import type { StaticRate } from "~/components/settings/shipping-types";

export type MatcherAddress = { country: string; province: string; postalCode: string };

export type MatchResult =
  | { rate: StaticRate }
  | { reason: "location" }
  | { reason: "min"; threshold: number }
  | { reason: "max"; threshold: number };

export function matchStaticRate(
  rates: StaticRate[],
  address: MatcherAddress,
  perDeliveryValue: number,
): MatchResult;
```

### Algorithm

**Location check** (both conditions AND'd per rate):

- States: pass if `rate.conditions.states` is undefined/empty. Else require `states[address.country]` to exist and either be empty (all states of that country) or include `address.province`.
- ZIP: pass if `rate.conditions.zip_patterns` is undefined or `entries.length === 0`. Else per `mode`:
  - **Exact**: normalize both sides (`.toUpperCase().replace(/\s+/g, "")`), any-equals.
  - **Pattern**: normalize same way; strip one trailing `*` from the entry; check `customerZip.startsWith(prefix)`. If entry has no trailing `*`, treat as exact (silent fallback).
  - **Range**: parse entry with `/^(\d+)\s*-\s*(\d+)$/`. Parse customer ZIP with `/^\d+$/`. If all three parse, inclusive range check. Any parse failure → rule doesn't match.

**Flow:**
1. Keep only location-passing rates.
2. If empty → `{ reason: "location" }`.
3. Iterate location-passing rates in array order. Return first `{ rate }` where value passes (`min_value` undefined or `>=`, `max_value` undefined or `<=`).
4. If none pass value: classify.
   - `minsAbove` = location-passing rates whose `min_value > perDeliveryValue`.
   - `maxsBelow` = location-passing rates whose `max_value < perDeliveryValue`.
   - If `minsAbove.length > 0` → `{ reason: "min", threshold: Math.min(...minsAbove.map(r => r.min_value)) }`.
   - Else → `{ reason: "max", threshold: Math.max(...maxsBelow.map(r => r.max_value)) }`.

### Verification
- No build-side test harness exists; I'll add a small sibling `shipping-matcher.test.ts` with the three location-match types × three value-reason outcomes. Run via the existing test runner (flag which one if needed).
- `npx vite build` clean (the new file doesn't break anything).

### Commit message
```
feat(widget): add matchStaticRate helper with classified no-match reasons
```

---

## Step 3 — ShippingEstimator: Static branch + reason display

### Goal
Wire `matchStaticRate` into the widget's Static branch. Render reason-specific messages on no-match. Block `onResolved` emit when no match so checkout stays un-shippable.

### Files touched

1. **`app/portal/components/shared/PurchaseOptionsWidget/ShippingEstimator.tsx`**

#### Type updates (lines 18–28 area)
- `ShippingConfigType`:
  - Drop `flat_rate?: number`.
  - Add `static_rates?: StaticRate[]`.
  - Keep `type`, `countries`.
- `ShippingResult.rate.rate_type`: change enum from `"free" | "flat" | "live"` → `"free" | "static" | "live"`.
- New required prop on the component: `perDeliveryValue: number`.

#### Branch updates (lines ~138–195)
- **Free branch (keep)** — auto-resolve at mount, no form needed.
- **Flat branch (remove)** — the old single-number `config.flat_rate` path goes.
- **New: Static branch** — runs only when `config.type === "static"`:
  - Same location form as Sync (country → province → zip).
  - On submit, call `matchStaticRate(config.static_rates ?? [], { country, province, postalCode }, perDeliveryValue)`.
  - Branches on result:
    - `{ rate }` → build `ShippingResult`:
      ```ts
      {
        rate: {
          service_name: rate.name,
          total_price: (rate.price * deliveries).toFixed(2),   // prepaid accumulates
          per_delivery_price: rate.price.toFixed(2),
          rate_type: "static",
        },
        address,
      }
      ```
      Render as a single-rate display (reuse the sync-branch single-rate renderer). Emit via `onResolved`.
    - `{ reason: "location" }` → inline error: *"We don't ship to this location."* Do NOT emit.
    - `{ reason: "min", threshold }` → *"Shipping requires a subscription value of at least `{threshold} {currency}` per delivery."* Do NOT emit.
    - `{ reason: "max", threshold }` → *"Your per-delivery value exceeds our shipping cap of `{threshold} {currency}`."* Do NOT emit.
- **Sync branch (keep)** — unchanged.

#### Polaris messaging
Use Polaris `<Banner tone="critical">` or an inline `Text` block with `tone="critical"` for the three reason messages — match whatever pattern the existing sync-error message uses.

### Verification
- Admin-side: create three Static rates (US-CA min $20, US-CA max $100, worldwide no-constraint) on a dev shop.
- Browser: open a prepaid subscription product page.
  - Enter US/CA address with $15 per-delivery value → expect "min threshold $20" message.
  - Enter US/CA with $50 per-delivery value → expect US-CA rate to resolve.
  - Enter US/CA with $150 per-delivery value → expect "max threshold $100" message.
  - Enter IN/MH with any value → expect "We don't ship to this location."
- `npx vite build` clean.

### Commit message
```
feat(widget): static shipping mode with reason-classified no-match messages
```

---

## Step 4 — Lift prepaid gate + PAYG payment summary

### Goal
Shipping visible in PAYG flows. Payment summary shows per-delivery shipping for PAYG.

### Files touched

1. **`app/portal/components/shared/PurchaseOptionsWidget/PurchaseOptionsWidget.tsx`**
   - Line ~491: remove the `paymentMethod === "prepaid" && ...` gate wrapping the `<ShippingEstimator>` render. Shipping now renders for both prepaid and PAYG.
   - Ensure `perDeliveryValue` is passed down — this value is already computed in the component for pricing; just thread it through to the estimator.

2. **`app/portal/utils/widget-utils.ts`**
   - `calculatePaymentSummary()` (lines ~461–474):
     - Prepaid: unchanged. `subtotal + (shipping × deliveries) + tax`.
     - PAYG: add `shipping + tax` at per-delivery level so the "per delivery" display includes shipping.
     - Shape-preserving: returned object keeps same keys; only the numeric value shifts for PAYG.

### Verification
- Browser: switch a plan to PAYG payment method.
- Sync mode: estimator renders, customer enters location, Shopify rates fetched, per-delivery cost shown in summary.
- Static mode: estimator renders, matcher resolves, per-delivery cost shown in summary.
- Free mode: estimator auto-resolves, summary shows $0 shipping line for PAYG.
- Switch back to Prepaid on same plan — nothing regresses: shipping × deliveries still computes correctly.
- `npx vite build` clean.

### Commit message
```
feat(widget): show shipping in PAYG flows (lift prepaid-only gate)
```

---

## Step 5 — Smoke test matrix

### Goal
Validate the mode × payment method grid on dev shops.

### Test cases

| # | Mode | Payment | Store | Expected |
|---|---|---|---|---|
| 1 | Sync | Prepaid | indiana-jones-2 | Unchanged behaviour. |
| 2 | Sync | PAYG | indiana-jones-2 | Estimator now shows. Customer → Shopify live rates → per-delivery summary. |
| 3 | Static | Prepaid | india-new-3 | Location form → matched rate OR reason message. |
| 4 | Static | PAYG | india-new-3 | Same, per-delivery display. |
| 5 | Free | Prepaid | indiana-jones-2 | Auto-resolve "Free shipping" on mount. |
| 6 | Free | PAYG | indiana-jones-2 | Same. |

### Static-mode edge cases (case 3)
- Customer in covered country + within value band → resolves with rate.
- Customer in uncovered country → "We don't ship to this location."
- Covered country, value below all `min_value` → "Shipping requires at least $X per delivery."
- Covered country, value above all `max_value` → "Your per-delivery value exceeds our shipping cap of $Y."

### Non-goals for step 5
- Bundle surfaces (explicitly out of scope this round).
- Tax numbers. Widget tax handling is untouched.
- No automated CI test — this is manual admin-dashboard + storefront verification.

---

## Principles across all steps

1. **One file at a time where possible** — each step touches a small, reviewable set.
2. **Build check between steps** — `npx vite build` before committing each.
3. **No schema changes** — this whole plan is zero DB migrations.
4. **No metaobject field additions** — `shipping_static_rates` is already registered + emitted; bundle is deferred.
5. **Cart transform + subscription processor untouched** — the `_sb_ship` attrs and line props pipe works identically regardless of mode or payment method.

---

## What happens after step 5

- If smoke passes cleanly → bundle port (plan editor + metaobject + widget surfaces that consume bundle_data) becomes the next round.
- If any edge case breaks → revert the specific commit, fix, re-smoke. Steps are isolated by design so revert blast radius is small.
