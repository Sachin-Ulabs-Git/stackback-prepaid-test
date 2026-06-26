# Portal Edit Summary vs Timeline V3 — Audit Report

## 1. Edit Types Coverage

| Edit Type | V3 (Admin) | Portal Edit Summary | Notes |
|-----------|-----------|-------------------|-------|
| **Add Products** | Yes | Yes | Both use `add_products` change type |
| **Bundle Product Swap** | Yes | Yes | Both use `bundle_product_swap` change type |
| **Single Product Swap** | Yes | Yes | Both use `product_swap` change type |
| **Remove Products** | Yes | **No** | Portal has no remove UI |
| **Change Quantity** | Yes | **No** | Portal has no quantity change UI |
| **Tax Recalculation** | Yes | **No** | Portal doesn't recalc taxes on edits |
| **Freebie Add/Remove** | Yes | **No** | Portal has no freebie management |
| **Reschedule Delivery** | Yes | **No** | Portal has no reschedule UI |
| **Cancel Pending Edit** | Yes | **No** | Portal has no cancel-pending-edit flow |

## 2. Calculation Flow

### Shared Infrastructure
Both V3 and Portal use the **same** `PriceCalculator` class (`app/utils/price-calculator.core.js`):
- `calculateEditBreakdown()` — computes base, additions, subtractions, shipping delta
- `calculateConsolidatedTotal()` — produces final `total_charge`
- `calculateShippingDelta()` — determines shipping cost changes

### V3 Calculation Path
1. User makes edits → V3 `EditState` tracks changes
2. `reconstructEditState()` builds state from pending `updates[]`
3. Calls `PriceCalculator.calculateEditBreakdown(entry, changes)`
4. Displays breakdown in summary panel
5. On save → `saveTimelineUpdate()` with full update object

### Portal Calculation Path
1. User makes edits → portal `editState` tracks changes (via `portal-edit-summary` component)
2. `restorePendingUpdates()` restores state from pending `updates[]`
3. Calls same `PriceCalculator.calculateEditBreakdown(entry, changes)`
4. Displays breakdown in edit summary bar
5. On save → same `saveTimelineUpdate()` via `TimelineEditManager`

## 3. DB Save Path

Both share the **same** save pipeline:

```
TimelineEditManager.savePendingEdit()
  → saveTimelineUpdate() (app/services/portal-proxy.server.ts)
    → Updates timeline JSON in metaobject
    → Appends to updates[] array on the delivery entry
```

Key difference: **V3 filters out `isExisting` items** (additive model — only saves new changes), while **Portal sends ALL changes** (replace model — sends complete edit state). Both produce identical results because `saveTimelineUpdate()` handles both patterns.

## 4. Cart URL Generation

Both use `TimelineEditManager.generateEditLink()`:
- Encodes subscription ID, delivery index, total charge, link type
- Adds shipping service and per-delivery cost
- Appends customer address fields
- Returns checkout-ready cart URL

Portal calls this from `portal-edit-summary` component's save flow.
V3 calls this from the admin timeline page's save flow.

## 5. State Shape Comparison

### V3 EditState (Admin)
```js
{
  addedProducts: [],        // { variantId, title, price, quantity, image }
  removedProducts: [],      // { variantId, title, price, quantity }
  swaps: {},                // { [index]: { from, to, priceDifference } }
  quantityChanges: {},      // { [variantId]: { old, new } }
  isExisting: false,        // true if restored from pending update
}
```

### Portal editState
```js
{
  addedProducts: [],        // { variantId, title, price, quantity, image }
  swaps: {},                // { [index]: { originalVariantId, newVariantId, ... } }
  // No removedProducts
  // No quantityChanges
}
```

### Key Differences
- Portal swap objects are **richer** (include `originalTitle`, `newTitle`, `newImage`, `priceDifference`, `productIndex`)
- V3 swap objects are **leaner** (just `from`/`to` product refs with price diff)
- Portal lacks `removedProducts` and `quantityChanges` arrays
- Both use `isExisting` flag to mark restored pending edits

## 6. Pending Update Reconstruction

### V3: `reconstructEditState()`
- Called on page load in admin timeline
- Iterates through `entry.updates[]` array
- For each update, processes `changes[]`:
  - `add_products` → populates `addedProducts`
  - `remove_products` → populates `removedProducts`
  - `bundle_product_swap` / `product_swap` → populates `swaps`
  - `quantity_change` → populates `quantityChanges`
- Sets `isExisting: true` on all restored items
- Recalculates breakdown from restored state

### Portal: `restorePendingUpdates()`
- Called when edit drawer opens on delivery with existing `updates[]`
- Similar iteration through `entry.updates[]` → `changes[]`
- Only handles `add_products` and `bundle_product_swap` / `product_swap`
- Sets `isExisting: true` on restored items
- Triggers re-render of edit summary bar

### Differences
- Portal skips `remove_products` and `quantity_change` change types (doesn't support them)
- V3 reconstruction is more complete — handles all change types
- Both correctly handle multiple sequential updates on same delivery

## 7. What's Already Shared

| Component | File | Used By |
|-----------|------|---------|
| PriceCalculator | `app/utils/price-calculator.core.js` | Both |
| TimelineEditManager | `app/utils/timeline-edit-manager.ts` | Both |
| saveTimelineUpdate() | `app/services/portal-proxy.server.ts` | Both |
| generateEditLink() | `app/utils/timeline-edit-manager.ts` | Both |
| Shipping calculation | `app/utils/price-calculator.core.js` | Both |

## 8. Gaps in Portal (Prioritized)

### High Priority
1. **Remove Products** — Customers may want to remove an added product from a pending delivery
2. **Cancel Pending Edit** — No way for customer to undo a pending edit they initiated

### Medium Priority
3. **Quantity Changes** — Useful for bundles where customer might want 2x of an item
4. **Tax Recalculation** — Portal doesn't recalc taxes when products change; may cause invoice mismatch

### Low Priority (Merchant-Only)
5. **Freebie Management** — Typically merchant-controlled, not customer-facing
6. **Reschedule Delivery** — Complex flow, may not be suitable for self-service portal

## 9. Recommendations

1. **Keep shared infrastructure** — PriceCalculator and TimelineEditManager are the backbone. Any new edit types in portal should reuse these.
2. **Add remove support** — Portal's `editState` needs a `removedProducts` array; `restorePendingUpdates()` needs to handle `remove_products` change type.
3. **Tax handling** — When adding/swapping products, portal should call the same tax calculation used by V3 (or at minimum, apply the existing `taxRate` from the delivery entry).
4. **Unify swap shape** — Portal's richer swap objects could be adopted by V3, or a shared normalizer could translate between them.
