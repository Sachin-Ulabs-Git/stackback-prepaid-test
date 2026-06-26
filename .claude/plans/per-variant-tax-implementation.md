# Per-Variant Tax Implementation Plan

## Problem
Currently taxes are extracted from order-level `payload.total_tax` and `payload.tax_lines`, but we need per-variant taxes from `lineItem.tax_lines` for:
1. **Different tax rates per product** (food=0%, electronics=10%, etc.)
2. **Accurate PAYG payment charging**

## Current vs Required

### Current (Order-Level)
```typescript
const totalTaxAmount = parseFloat(payload?.total_tax || 0);  // <-- Order total
const taxLines = payload?.tax_lines || [];                    // <-- Order-level types
```

### Required (Per-Variant)
```typescript
const lineItemTax = item.lineItem.tax_lines || [];  // <-- Per line item
// Structure: [{ title: "Sales Tax", price: "60.00", rate: 0.1 }]
```

---

## Implementation Plan

### File: `app/utils/subscription-processor.ts` (lines 606-631)

**Function signature already has `allLineItems`:**
```typescript
export function calculatePricing(
  item: DetectedItem,
  data: SubscriptionData,
  payload: any,
  allLineItems: any[]  // <-- Already available for bundle aggregation
): PricingData
```

#### Key Issue: Prepaid actual product has NO subscription identifier!

Looking at cart transform (`run.ts` lines 554-561):
```typescript
// Actual product ONLY gets Display text - no subscription property!
buildExpandedItem(
  line.merchandise.id,
  1,
  finalPrice,
  [{ key: "Display", value: subscriptionDisplayText }]  // <-- ONLY THIS!
),
```

The **dummy product** has `_plan_reference_code`, but the **actual product** has NO unique identifier.

**Problem**: If order has same product both as subscription and regular purchase, we can't distinguish them.

---

## Part 1: Add Unified Identifier to ORIGINAL Products Only (NOT Dummies)

**Add `_sb_subscription: true` ONLY to original subscription products, NOT to dummy products:**

### File: `extensions/subscribe-transform/src/run.ts`

#### 1. Prepaid Single Product - ORIGINAL ONLY (line 556-561)
```typescript
// ORIGINAL product - ADD _sb_subscription
buildExpandedItem(
  line.merchandise.id,  // <-- This is original product variant
  1,
  finalPrice,
  [
    { key: "Display", value: subscriptionDisplayText },
    { key: "_sb_subscription", value: "true" },  // <-- ADD THIS
  ]
),
```

The dummy product (via `buildDummyProducts()` at lines 565-581) should NOT get this property.

#### 2. PAYG Single Product (lines 493-504)
```typescript
// PAYG has no dummy - this IS the original product
attributes: [
  { key: "Display", value: subscriptionDisplayText },
  { key: "payment_method", value: "pay_as_you_go" },
  { key: "plan_option_code", value: optionCode },
  { key: "_original_price", value: originalPrice.toString() },
  { key: "_sb_subscription", value: "true" },  // <-- ADD THIS
  // ... rest
],
```

#### 3. Bundle Products - ORIGINAL ONLY (buildBundleAttributes function)
Add to `buildBundleAttributes()` function (lines 125-150):
```typescript
// This function is used ONLY for original bundle products, not dummies
attrs.push({ key: "_sb_subscription", value: "true" });
```

**NOTE**: Bundle dummy products are created via `buildDummyProducts()` (lines 401-418) with different attributes - they already have `_bundle_reference_code` to identify them as dummies.

### Webhook Detection
```typescript
const isSubscription = li.properties?.some(p =>
  p.name === '_sb_subscription' && p.value === 'true'
);
// This will match ONLY original products, not dummies
```

---

## Part 2: Store `taxable` Per Variant in Timeline

Each line item has `taxable: boolean`. Store this in timeline.

**File: `app/utils/subscription-processor.ts`**

### Step 1: Add `allLineItems` to `buildTimelineInput` function signature (line 671)
```typescript
export function buildTimelineInput(
  item: DetectedItem,
  data: SubscriptionData,
  pricing: PricingData,
  payload: any,
  settings: any,
  allLineItems: any[]  // <-- ADD THIS PARAMETER
): TimelineInput {
```

### Step 2: Find source line item and extract `taxable` (in buildTimelineInput, before products array)
```typescript
// Find source line item for taxable (same logic as Part 3)
let sourceLineItem = item.lineItem;
if (item.type === 'single_product' && item.paymentMethod === 'prepaid') {
  const sourceVariantId = data.productInfo.productVariantId;
  const originalLineItem = allLineItems.find(li => {
    const itemVariantId = `gid://shopify/ProductVariant/${li.variant_id}`;
    const isSubscription = li.properties?.some(p => p.name === '_sb_subscription' && p.value === 'true');
    return itemVariantId === sourceVariantId && isSubscription;
  });
  if (originalLineItem) sourceLineItem = originalLineItem;
}
```

### Step 3: Add `taxable` and `taxLines` to products array (lines 694-711)
```typescript
// Single product:
products = [{
  variantId: data.productInfo.productVariantId,
  productId: data.productInfo.productId,
  productTitle,
  originalPrice,
  price: pricing.price,
  quantity: pricing.quantity,
  taxable: sourceLineItem.taxable ?? true,  // <-- ADD THIS
  taxLines: (sourceLineItem.tax_lines || []).map(t => ({  // <-- ADD THIS
    title: t.title || "Tax",
    price: parseFloat(t.price || '0'),
    rate: t.rate || 0,
  })),
}];

// Bundle products:
products = data.productsToInclude!.map(p => {
  // Find the bundle line item for this product
  const lineItem = allLineItems.find(li => {
    const isSubscription = li.properties?.some(prop => prop.name === '_sb_subscription' && prop.value === 'true');
    return `gid://shopify/ProductVariant/${li.variant_id}` === p.productVariantId && isSubscription;
  });
  return {
    variantId: p.productVariantId,
    productId: p.productId,
    productTitle: p.productTitle || "Product",
    originalPrice: parseFloat(p.variantPrice || p.finalPrice || 0),
    price: parseFloat(p.finalPrice || 0),
    quantity: p.quantity || 1,
    taxable: lineItem?.taxable ?? true,  // <-- ADD THIS
    taxLines: (lineItem?.tax_lines || []).map(t => ({  // <-- ADD THIS
      title: t.title || "Tax",
      price: parseFloat(t.price || '0'),
      rate: t.rate || 0,
    })),
  };
});
```

### Timeline Product Structure (after changes)
```typescript
// Each product in timeline will have:
{
  variantId: string;
  productId: string;
  productTitle: string;
  originalPrice: number;
  price: number;
  quantity: number;
  taxable: boolean;      // Whether this product is taxable
  taxLines: Array<{      // Per-product tax info
    title: string;       // e.g., "Sales Tax", "VAT"
    price: number;       // Tax amount for this product
    rate: number;        // Tax rate (0.1 = 10%)
  }>;
}
```

### Step 4: Update call site in `processSubscriptionItem` to pass `allLineItems`

---

## Part 3: Update Webhook Tax Extraction

#### Solution: Determine source line item for tax

**Add after subtotalAmount calculation (around line 604), before tax extraction:**

```typescript
// Determine the source line item for tax extraction
let sourceLineItem = item.lineItem;  // Default: use detected item's lineItem

if (item.type === 'single_product' && item.paymentMethod === 'prepaid') {
  // Prepaid: item.lineItem is dummy, find actual product by _sb_subscription + variant_id
  const sourceVariantId = data.productInfo.productVariantId;

  const originalLineItem = allLineItems.find(li => {
    const itemVariantId = `gid://shopify/ProductVariant/${li.variant_id}`;
    const isSubscription = li.properties?.some(p => p.name === '_sb_subscription' && p.value === 'true');
    return itemVariantId === sourceVariantId && isSubscription;
  });

  if (originalLineItem) {
    sourceLineItem = originalLineItem;
  }
}
```

#### Replace lines 606-631 with:

```typescript
// Extract tax from line item(s) - per variant, not order total
let lineItemTaxLines: Array<{ title?: string; price?: string; rate?: number }> = [];
let totalTaxAmount = 0;

if (item.type === 'single_product') {
  // Single product: use source line item's tax_lines (prepaid=found via _sb_subscription, PAYG=detected item)
  lineItemTaxLines = sourceLineItem.tax_lines || [];
  totalTaxAmount = lineItemTaxLines.reduce(
    (sum, t) => sum + parseFloat(t.price || '0'), 0
  );
} else {
  // Bundle: sum tax_lines from all items with _sb_subscription + matching _bundle_group_id
  const bundleGroupId = item.properties.find(p => p.name === '_bundle_group_id')?.value;
  const bundleLineItems = allLineItems.filter(li => {
    const isSubscription = li.properties?.some(p => p.name === '_sb_subscription' && p.value === 'true');
    const liGroupId = li.properties?.find(p => p.name === '_bundle_group_id')?.value;
    return isSubscription && liGroupId === bundleGroupId;
  });

  // Aggregate tax from all bundle items
  bundleLineItems.forEach(li => {
    const taxLines = li.tax_lines || [];
    lineItemTaxLines.push(...taxLines);
    totalTaxAmount += taxLines.reduce((sum, t) => sum + parseFloat(t.price || '0'), 0);
  });
}

// Extract shipping (unchanged - still from order level)
const totalShippingCost = parseFloat(
  payload?.total_shipping_price_set?.shop_money?.amount ||
  payload?.shipping_lines?.[0]?.price || 0
);
const taxesIncluded = payload?.taxes_included || false;
const currency = item.lineItem.price_set?.shop_money?.currency_code || "USD";

// Tax titles from line item tax_lines (deduplicated)
const taxTitles = [...new Set(lineItemTaxLines.map(t => t.title || "Tax"))];
const shippingLines = payload?.shipping_lines || [];
const shippingTitles = shippingLines.map(s => s.title || "Shipping");

// Calculate per-delivery tax using line item tax rate if available
let taxRate = 0;
let perDeliveryTax = 0;

if (totalTaxAmount > 0) {
  // Use line item rate if available, otherwise back-calculate
  const lineItemRate = lineItemTaxLines[0]?.rate;

  if (lineItemRate !== undefined) {
    taxRate = lineItemRate;
    perDeliveryTax = taxesIncluded
      ? (subtotalAmount * taxRate) / (1 + taxRate)
      : subtotalAmount * taxRate;
  } else if (taxesIncluded) {
    const priceBeforeTax = subtotalAmount - (totalTaxAmount / duration);
    taxRate = priceBeforeTax > 0 ? ((totalTaxAmount / duration) / priceBeforeTax) : 0;
    perDeliveryTax = (subtotalAmount * taxRate) / (1 + taxRate);
  } else {
    taxRate = subtotalAmount > 0 ? (totalTaxAmount / subtotalAmount) : 0;
    perDeliveryTax = subtotalAmount * taxRate;
  }
}
```

---

## Key Changes Summary

| Aspect | Before | After |
|--------|--------|-------|
| Tax source | `payload.total_tax` | `item.lineItem.tax_lines` |
| Tax titles | `payload.tax_lines[].title` | `item.lineItem.tax_lines[].title` |
| Tax rate | Back-calculated | Use `tax_lines[].rate` if available |
| Bundle tax | Order total / items | Sum of all bundle item tax_lines |

---

## Files to Modify

1. **`extensions/subscribe-transform/src/run.ts`**
   - Line 556-561: Add `_sb_subscription: true` to prepaid single product ORIGINAL (not dummy)
   - Line 493-504: Add `_sb_subscription: true` to PAYG single product
   - Line 125-150: Add `_sb_subscription: true` to `buildBundleAttributes()` (used for originals, not dummies)

2. **`app/utils/subscription-processor.ts`**
   - Line 671: Add `allLineItems` parameter to `buildTimelineInput`
   - Lines 694-701: Add `taxable` to single product object
   - Lines 704-711: Add `taxable` to bundle products (with line item lookup)
   - Lines 604-631: Add `sourceLineItem` logic + per-variant tax extraction
   - Call site: Update `processSubscriptionItem` to pass `allLineItems` to `buildTimelineInput`
