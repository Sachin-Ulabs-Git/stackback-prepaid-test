# Shipping calculator audit

Snapshot of shipping calculator/estimator usage + logical issues across the portal widget, legacy extension, and edit drawer. Captured pre-cleanup so findings don't get lost across conversations.

## Usage inventory

| Site | Path | Uses | Notes |
|---|---|---|---|
| React portal widget | `app/portal/components/shared/PurchaseOptionsWidget/PurchaseOptionsWidget.tsx:803-887` | Subscribe + bundle, prepaid + PAYG | Full Sync/Static/Free support. Two instantiations per variant (one for sub, one for bundle). |
| Legacy extension widget | `extensions/stackback-widgets/assets/sb-shipping-estimator.js` | Storefront theme block | **Static mode missing entirely** — reads old `flat_rate` shape, no static_rates array, hardcoded country list, different cookie keys (`sb_postal_code` vs `sb_ship_pin`). |
| Edit drawer | `app/portal/components/.../EditSummary.tsx` | Editing existing contract | No client matcher — calls `/calculate-edit-shipping` API. Separate track. |

## Component walkthrough — `ShippingEstimator.tsx`

### Props
```ts
interface Props {
  visible: boolean;
  result: ShippingResult | null;
  onResolved: (result: ShippingResult) => void;
  forceOpen?: boolean;
  onForceConsumed?: () => void;
  requestParams?: { type, subscribeCode?, variantId?, bundleCode?, bundleConfig?,
    selectedProducts?, planDiscount?, quantity?, optionCode?, duration?,
    paymentMethod?, presentmentCurrency?, shopCurrency? };
  shippingConfig?: ShippingConfigType;
  moneyFormat?: string;
  shopCurrency?: string;
  perDeliveryValue?: number; // defaults to 0 — SEE BUG #1
}
```

### Branches
- **Free (L150-157):** auto-resolves, collapses form, no error handling — always succeeds.
- **Static (L160-194):** calls `matchStaticRate(static_rates, {country, province, postalCode}, perDeliveryValue)`. Reason-classified errors: `location`, `min {threshold}`, `max {threshold}`.
- **Sync (L197-222):** guards on `pin.length < 4 || !requestParams`; fetches `/api/shipping-rates`; auto-selects first rate; keeps form open for manual override.

## `matchStaticRate` contract

### Signature
```ts
matchStaticRate(
  rates: StaticRate[],
  address: { country, province, postalCode },
  perDeliveryValue: number,
): { rate } | { reason: "location" | "min" | "max", threshold? }
```

### Order
1. Location filter (country+state AND zip both pass)
2. Value filter (min/max inclusive, undefined = unbounded)
3. First match wins; no fallthrough
4. No-match classifier: collects `minsAbove` + `maxsBelow`, picks nearest

### ZIP modes
- **exact:** case-insensitive + whitespace-stripped
- **pattern:** prefix match, trailing `*` stripped
- **range:** numeric only, non-numeric customer zip → silent fail

### Edge cases
| Case | Behavior | Notes |
|---|---|---|
| `rates = []` | `{ reason: "location" }` | Widget shows "We don't ship to this location" — fine |
| `conditions.states = {}` | Rate dropped from country match | Differs from missing key (matches all) — asymmetric |
| `conditions.zip_patterns = undefined` | Match-all ZIPs | Merchant can forget ZIP entries and rate matches every ZIP |
| `perDeliveryValue = undefined` | Coerced to falsy in comparisons | Blocks every rate with `min_value > 0` |
| Customer ZIP `"ABC"` in range mode | `parseInt → NaN → !finite → fail` | Silent fail, no error |

## Logical issues — ordered by impact

### Highest

1. **`perDeliveryValue` defaults to 0 silently** — `ShippingEstimator.tsx:59`. Parent forgets prop or computes late → every Static rate with `min_value > 0` fails with "requires minimum value" even when customer qualifies.

2. **Sync mode silently returns on missing ZIP / requestParams** — `ShippingEstimator.tsx:197-198`. User clicks "Get Rates" → no error, button frozen.

3. **Legacy extension widget on old shipping shape** — `sb-shipping-estimator.js` still reads `flat_rate`, no Static mode, hardcoded country list, different cookie keys. If shipping to stores, Static merchants see nothing on that surface.

4. **Stale `shippingConfig` cache** — widget reads `currentSubscription?.shipping` / `activeBundle?.shipping` at page load. Merchant flips mode mid-session → customer sees stale UI until refresh.

5. **ZIP normalization asymmetry** — widget stores raw `pin` in cookie + sends raw to sync API; matcher normalizes only at match time. Cross-mode inconsistencies.

6. **Empty `zip_patterns.entries` = match-all** — `shipping-matcher.ts:85`. Merchant creates rate with location filters, forgets ZIP entries → rate silently matches every ZIP.

### Medium

7. **Province format mismatch** — sync mode uses whatever label is in dropdown; matcher expects ISO province codes stored in `conditions.states`.

8. **Free mode auto-resolves unconditionally** — no customer acknowledgment.

9. **Currency ambiguity** — `min_value`/`max_value` are plain numbers. Multi-currency shop reinterprets thresholds silently.

10. **`rates` state typed as `any[]`** — no shape contract. API drift = silent break.

11. **Edit drawer flow diverges** — uses `/calculate-edit-shipping` backend, not client matcher. Static-mode edit behavior depends on whether that endpoint handles static mode.

### Low

- `forceOpen` pulsing reset depends on parent calling `onForceConsumed`
- Static mode resolves with `null` tax → "Est. Tax: Add location" sticks forever
- `countries = []` falls back to hardcoded 12-country list

## Cross-site parity check

- **React portal ↔ Extension widget:** different shipping shape (`flat_rate` vs `static_rates`), different cookie keys (`sb_postal_code` / `sb_province` vs `sb_ship_pin` / `sb_ship_province`), no Static mode in extension. **Parity gap.**
- **React portal ↔ Edit drawer:** different plumbing. Client matcher vs backend API endpoint. Needs verification that the endpoint honors Static mode.

## Recommendation scopes

- **(A) Correctness bugs:** #1, #2, #5, #6 — silent failures and wrong matches.
- **(B) Legacy widget:** #3 — port to Static mode or explicitly deprecate.
- **(C) Edit flow alignment:** #11 — verify `/calculate-edit-shipping` + Static mode.
