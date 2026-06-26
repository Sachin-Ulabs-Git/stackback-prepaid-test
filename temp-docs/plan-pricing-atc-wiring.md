# Wire pricing + add-to-cart in PlanPicker

## Context
PlanPicker renders schedule cards with prices computed inline (raw multiplication). Now we wire it to use the same pricing utilities as the portal's PurchaseOptionsWidget, and add the add-to-cart CTA so the page is functional end-to-end.

## What exists and will be reused (no new server code)

| Utility | File | Purpose |
|---|---|---|
| `calculatePaymentSummary()` | `app/portal/utils/widget-utils.ts:383` | Computes subtotal, discount, shipping, tax, total for any subscription/bundle. Inputs: basePrice, quantity, planDiscount, paymentMethod, deliveries, shippingRate, estimatedTax, taxesIncluded. |
| `buildSubscriptionCartProperties()` | `app/portal/utils/widget-utils.ts:162` | Builds the `_sb` + `_sb_ship` line-item properties the cart transform reads. |
| `handleWidgetCartAdd()` | `app/portal/utils/cart.ts:403` | Takes a CartData object → calls `buildSubscriptionCartProperties` → `addToCart` (POST `/cart/add.js`) → fetches cart → dispatches `cart:update` event → opens drawer. |
| `addToCart()` | `app/portal/utils/cart.ts:466` | Low-level: POST to `/cart/add.js`, update cart badges, open drawer. |
| `formatPrice()` | `app/portal/utils/format.ts:27` | `$XX.XX` formatting. |

## Changes

### Step 0 — Git backup

### 1. `PlanPicker.tsx` — use `calculatePaymentSummary` for pricing

Replace the inline price math (`Math.round(unitPrice * (1 - s.discount / 100))`) with `calculatePaymentSummary()`.

For each schedule card:
```ts
import { calculatePaymentSummary } from "~/portal/utils/widget-utils";

const summary = calculatePaymentSummary({
  type: "subscription",
  basePrice: productPrice / 100,  // widget-utils expects decimal, not paise
  quantity: qty,
  planDiscount: { type: schedule.discountType, value: schedule.discount },
  paymentMethod: isPrepaid ? "prepaid" : "pay_as_you_go",
  deliveries: del,
});
```

Then use `summary.perDeliveryPrice`, `summary.subtotal`, `summary.total`, `summary.discountAmount` for display instead of local `discountedUnit`, `showPrice`, `selSavings`.

**Update the normalizer** to also extract `discount.type` (percentage vs fixed) from the raw data. Currently only stores `discount` as a number. The raw shape has `opt.discount = { type: "percentage", value: 25 }`.

Update `NormalizedSchedule`:
```ts
discountType: string;  // "percentage" | "fixed_amount" | "none"
discount: number;
```

### 2. `PlanPicker.tsx` — format prices with moneyFormat

Replace the local `fmt()` function with proper formatting. The current `fmt` divides by 100 — but if we feed `calculatePaymentSummary` with decimal prices (already divided), the output is in decimal too. Use `formatPrice` from `~/portal/utils/format.ts` or keep a local formatter that applies `moneyFormat`.

Decision: keep local `fmt` but remove the `/100` since `calculatePaymentSummary` returns decimal amounts:
```ts
function fmt(amount: number, moneyFormat: string): string {
  return moneyFormat
    .replace("{{amount}}", amount.toFixed(2))
    .replace("{{amount_no_decimals}}", Math.round(amount).toString())
    .replace("{{amount_with_comma_separator}}", amount.toFixed(2).replace(".", ","));
}
```

### 3. `PlanPicker.tsx` — add-to-cart CTA

Add a CTA button below the summary nudge. Text: "Subscribe & Save" (or "Subscribe Now"). On click:

```ts
import { handleWidgetCartAdd } from "~/portal/utils/cart";

async function handleAddToCart() {
  if (!selectedSchedule) return;
  const numericVariantId = selectedVariantId; // already numeric from ProductBlock
  await handleWidgetCartAdd({
    intent: "subscribe",
    variantId: numericVariantId,
    quantity: qty,
    subscribeCode: currentPlan.subscribeCode,  // from raw subscription data
    optionCode: selectedSchedule.optionCode,
    paymentMethod: paymentType === "prepaid" ? "prepaid" : "pay_as_you_go",
    customDeliveries: selectedSchedule.customerChoice ? customDeliveries : null,
    serialNumber: currentPlan.serialNumber,  // from raw data
    taxesIncluded: false,  // will wire from portal context later
  });
}
```

`handleWidgetCartAdd` calls `addToCart` → POSTs to `/cart/add.js` → dispatches `cart:update` → portal header picks up the new cart count via the event listener already wired in `PortalApp`.

**Update normalizer** to also extract `subscribeCode` and `serialNumber` from the raw subscription data. These are needed for the cart properties.

Update `NormalizedPlan`:
```ts
interface NormalizedPlan {
  id: string;
  name: string;
  subscribeCode: string;
  serialNumber?: string;
  schedules: NormalizedSchedule[];
}
```

### 4. `PlanPicker.tsx` — accept `taxesIncluded` prop

Add to Props:
```ts
taxesIncluded?: boolean;
```

ProductBlock passes `portal.shop.taxesIncluded`.

### 5. `ProductBlock.tsx` — pass new props to PlanPicker

```tsx
<PlanPicker
  purchaseOptions={purchaseOptions}
  selectedVariantId={numericId}
  productPrice={parseFloat(String(selectedVariant.price))}
  moneyFormat={moneyFormat}
  qty={qty}
  taxesIncluded={portal.shop.taxesIncluded}
/>
```

### 6. CTA button styling — `PlanPicker.module.css`

Add a `.ctaButton` class:
- Full width, dark background (`#0f172a`), white text, rounded-12px, py-14px.
- Hover darken, disabled state for loading/unavailable.
- Matches spec's "Subscribe & Save" button style.

## Files touched
| Path | Action |
|---|---|
| `app/portal/landing/templates/og-subscription/PlanPicker.tsx` | Use calculatePaymentSummary, add CTA with handleWidgetCartAdd, update normalizer for subscribeCode/serialNumber/discountType |
| `app/portal/landing/templates/og-subscription/PlanPicker.module.css` | Add CTA button styles |
| `app/portal/landing/templates/og-subscription/ProductBlock.tsx` | Pass taxesIncluded to PlanPicker |

## Not touched
- `widget-utils.ts`, `cart.ts`, `format.ts` — used as-is.
- Server, proxy, services — no changes.
- PurchaseOptionsWidget — not imported, not modified.

## Verification
1. `npm run build:portal`.
2. Schedule card prices match what portal's widget would show for the same product/plan/variant.
3. Click "Subscribe & Save" → Network tab shows POST to `/cart/add.js` with correct `_sb` properties (subscribeCode, optionCode, paymentMethod).
4. Cart count in portal header increments.
5. `cart:update` event dispatches (verify in console or by checking that the header badge updates).
6. Selecting a customer-choice schedule → customDeliveries value flows into the cart properties as `cd`.
7. Prepaid vs payg pricing differs correctly (prepaid = per-delivery × deliveries; payg = per-delivery only).
8. Portal unchanged.
