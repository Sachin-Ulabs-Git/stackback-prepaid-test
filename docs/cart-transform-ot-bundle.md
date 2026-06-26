# Cart Transform — One-Time Bundle

Reference case for a **non-subscription, one-off bundle purchase**. One-time bundles don't follow the dummy-line pattern — the cart transform expands them into **one real-variant line per product**, each tagged with a minimal set of bundle-identifier attributes. No subscription scheduling, no per-delivery shipping/tax baked into price, no dummy-product collapse.

## Scenario

Customer buys a mix-and-match "Artisan Gift Box" as a one-off purchase (no recurring deliveries):

| Parameter | Value |
|---|---|
| Bundle wrapper variant (cart line merchandise) | `gid://shopify/ProductVariant/10101010101010` |
| Bundle code | `bundle003` |
| Bundle type | `mix_and_match` |
| Bundle pricing | `sum_of_products` (min 3, max 5) |
| Purchase type | `one_time` |
| Discount | none (one-time path doesn't apply bundle-level discounts) |
| Presentment currency | USD (rate = 1.0) |

### Products the customer picked

| Product | Variant ID | Qty | Unit price |
|---|---|---|---|
| Lavender Candle | `gid://shopify/ProductVariant/10000000000011` | 1 | $18.00 |
| Rose Soap | `gid://shopify/ProductVariant/10000000000022` | 2 | $12.00 |
| Dark Chocolate 70% | `gid://shopify/ProductVariant/10000000000033` | 1 | $8.00 |

Bundle total: `18×1 + 12×2 + 8×1 = $50.00`

## Input

```ts
const input = {
  presentmentCurrencyRate: "1.0",

  cart: {
    lines: [
      {
        id: "gid://shopify/CartLine/0",
        quantity: 1,

        // _sb — consolidated attribute; pt="one_time" routes this to the one-time branch
        sb: {
          value: JSON.stringify({
            po:  "bundle",         // purchase_option
            pt:  "one_time",       // purchase_type
            pay: "prepaid",        // unused for one-time; widget sends its default
            mc:  "bundle003"       // main_code (bundle code)
            // oc omitted — no plan option for one-time
            // cd omitted — no duration
          })
        },

        // _sb_ship absent — one-time bundles don't pre-bake per-delivery shipping/tax
        sbShip: null,

        sbEdit: null,

        // _selected_products — widget's canonical list: {variantId: [qty, price, title, variantTitle]}
        selectedProducts: {
          value: JSON.stringify({
            "gid://shopify/ProductVariant/10000000000011": [1, 18, "Lavender Candle", "Large"],
            "gid://shopify/ProductVariant/10000000000022": [2, 12, "Rose Soap",       "200g"],
            "gid://shopify/ProductVariant/10000000000033": [1,  8, "Dark Chocolate",  "70%"]
          })
        },

        cost: {
          amountPerQuantity: {
            amount: "0.00",
            currencyCode: "USD"
          }
        },

        merchandise: {
          id: "gid://shopify/ProductVariant/10101010101010",

          plansConfig: {
            value: JSON.stringify({
              purchase_options: {
                Bundles: {
                  "bundle003": {
                    title: "Artisan Gift Box",
                    bundle_type: "mix_and_match",
                    bundle_config: {
                      pricing_type: "sum_of_products",
                      min_products: 3,
                      max_products: 5
                    }
                    // payment_options not needed for one-time
                  }
                }
              }
            })
          }
        }
      }
    ]
  },

  shop: {
    futureDeliveriesProduct: {
      value: "gid://shopify/ProductVariant/99999999999999"  // present but unused for one-time
    }
  }
};
```

## Pipeline trace

| Step | Function | Value |
|---|---|---|
| Parse `_sb` | `parseSb` | `{ po: "bundle", pt: "one_time", pay: "prepaid", mc: "bundle003" }` |
| Parse `_sb_ship` | `parseSbShip` | `null` |
| Resolve bundle | `plansConfig.purchase_options.Bundles["bundle003"]` | `{ title: "Artisan Gift Box", bundle_type: "mix_and_match", … }` |
| Parse `_selected_products` | `buildBundleContext` | array of 3 products |
| `variantPrices` | `getVariantPrices(productsToExpand)` | `{ 11: 18, 22: 12, 33: 8 }` |
| `totalOriginalPrice` | `Σ(price × qty)` | `18×1 + 12×2 + 8×1 = 50.00` |
| Discount path (subscription only) | **skipped** — `purchaseType !== 'subscription'` | — |
| `totalFinalPrice` | unchanged | `50.00` |
| `subDiscountMultiplier` | `50 / 50` | `1` |
| `option` | stays null | `null` |
| `ctx.duration` | default fallback | `1` (irrelevant for one-time) |
| `ctx.shippingPerDelivery` / `tax` | `sbShip` is null | `0` / `0` |
| Per-product `finalPrice` | `basePrice × 1` | same as unit price |
| Per-product `presentmentPrice` | `finalPrice × rate` | same |
| `ctx.presentmentFinalPrice` | `totalFinalPrice × rate` | `50.00` |
| Dispatcher branch | `ctx.purchaseType === 'one_time'` | `expandOneTimeBundle(ctx)` |
| Output items | `ctx.products.map(p => buildExpandedItem(p.variantId, p.quantity, p.presentmentPrice, attrs))` | 3 real-variant items |
| Customer total at checkout | `18 + 12×2 + 8` | `$50.00` |

## Output

```ts
{
  operations: [
    {
      lineExpand: {
        cartLineId: "gid://shopify/CartLine/0",
        title: "Artisan Gift Box",
        expandedCartItems: [
          {
            merchandiseId: "gid://shopify/ProductVariant/10000000000011",
            quantity: 1,
            price: { adjustment: { fixedPricePerUnit: { amount: "18.00" } } },
            attributes: [
              { key: "_bundle_code",   value: "bundle003" },
              { key: "_purchase_type", value: "one_time" },
              {
                key: "_selected_products",
                value: JSON.stringify({
                  "gid://shopify/ProductVariant/10000000000011": [1, 18, "Lavender Candle", "Large"],
                  "gid://shopify/ProductVariant/10000000000022": [2, 12, "Rose Soap",       "200g"],
                  "gid://shopify/ProductVariant/10000000000033": [1,  8, "Dark Chocolate",  "70%"]
                })
              }
            ]
          },
          {
            merchandiseId: "gid://shopify/ProductVariant/10000000000022",
            quantity: 2,
            price: { adjustment: { fixedPricePerUnit: { amount: "12.00" } } },
            attributes: [
              { key: "_bundle_code",      value: "bundle003" },
              { key: "_purchase_type",    value: "one_time" },
              { key: "_selected_products", value: "{…same JSON as above…}" }
            ]
          },
          {
            merchandiseId: "gid://shopify/ProductVariant/10000000000033",
            quantity: 1,
            price: { adjustment: { fixedPricePerUnit: { amount: "8.00" } } },
            attributes: [
              { key: "_bundle_code",      value: "bundle003" },
              { key: "_purchase_type",    value: "one_time" },
              { key: "_selected_products", value: "{…same JSON as above…}" }
            ]
          }
        ]
      }
    }
  ]
}
```

## One-time bundle vs subscription bundle — what's different

| | Subscription bundle (prepaid/PAYG) | One-time bundle |
|---|---|---|
| Merchandise on expanded items | dummy (`ADD_ON_PRODUCT_ID`) | **real variants** (one expanded item per picked product) |
| Number of expanded items | 1 | **N** (one per selected variant) |
| `quantity` per item | `duration` (prepaid) or `1` (PAYG) | **product's own qty** from `_selected_products` |
| `price` per item | `bundle total + shipping + tax` (single pooled dummy price) | **per-variant unit price** (post-discount in sub bundles; raw unit price here since one-time skips discount) |
| Attribute count | ~12 (code, plan option, duration, breakdown, shipping/tax, title, …) | **3** (`_bundle_code`, `_purchase_type`, `_selected_products` for mix_and_match — 2 for fixed) |
| `_sb_subscription` | `"true"` | **not emitted** |
| `_payment_method` | `"prepaid"` / `"pay_as_you_go"` | **not emitted** |
| `_bundle_plan_option`, `_bundle_duration`, `Info`, `Contains`, per-product breakdown, `_sb_plan_title` | emitted | **not emitted** |
| Shipping / tax attrs | baked into per-unit price + emitted as display attrs | **not handled here** — Shopify's native shipping/tax calc applies to the real variants at checkout |
| Discount application | bundle-level discount applied via `applyDiscount` on `totalFinalPrice` | **no cart-transform discount path** — widget's per-unit prices in `_selected_products` are used as-is |
| Webhook routing | `detectSubscriptionItems` → `saveSingleProductSubscription` / `saveBundleSubscription` | `detectSubscriptionItems` → `saveOneTimeBundleOrder` (via the `'bundle_one_time'` type branch) |

## Field notes

- **Real variants, not dummy** — `expandOneTimeBundle` maps over `ctx.products` and calls `buildExpandedItem(product.variantId, …)`. Customer sees three distinct cart lines: Lavender Candle × 1, Rose Soap × 2, Dark Chocolate 70% × 1. Standard Shopify behaviour (tax, shipping, inventory decrements) applies per variant.
- **Attributes duplicated across all N items** — because every expanded item passes the same `attrs` reference, each real-variant line carries the identical 3-attribute set. The webhook uses `_bundle_code` + `_purchase_type: "one_time"` on any one of the lines to reassemble the bundle (`groupOneTimeBundleItems` in `subscription-processor.ts`).
- **`_selected_products` attribute — always emitted for `mix_and_match`, omitted for `fixed`** — `buildOneTimeBundleAttributes` preserves the attribute conditional from the subscription bundle builder. For fixed bundles the attribute list drops to just `_bundle_code` + `_purchase_type`.
- **No discount applied** — `buildBundleContext`'s discount path is gated on `purchaseType === 'subscription'`, so one-time bundles flow through with `totalFinalPrice === totalOriginalPrice` and `subDiscountMultiplier === 1`. If merchants want a one-time bundle discount, it has to happen upstream in the widget's per-variant prices, or be applied via a separate Shopify discount code.
- **No shipping / tax baking** — `sbShip` is effectively irrelevant for one-time. Even if the widget sent it, `buildOneTimeBundleAttributes` wouldn't emit shipping/tax attributes and the per-unit price is not augmented with them. Shopify charges shipping/tax on the real variants via its native rules.
- **`_sb.pay` value is ignored** — for one-time, `paymentType` is computed but never used by `expandOneTimeBundle` or `buildOneTimeBundleAttributes`. Widget may or may not send `pay`; doesn't matter.
- **`ctx.duration` defaults to 1** — since the discount/duration block is skipped for one-time, `duration` stays at its initial value. It's harmless in the output (never referenced by the one-time path).
- **Customer total** — `Σ(product.presentmentPrice × product.quantity)` = `18×1 + 12×2 + 8×1 = $50.00`. Shopify charges this at checkout, plus native shipping/tax.
- **What happens post-checkout** — the `orders/create` webhook's `detectSubscriptionItems` picks up each line with `_bundle_code + _purchase_type: "one_time"` as a `'bundle_one_time'` typed item, then `groupOneTimeBundleItems` groups all three back together by shared `_bundle_code`, and `saveOneTimeBundleOrder` creates a single `bundleDetailsTable` row with `status: 'completed'` and a single-entry timeline (no scheduled deliveries, no PAYG reminders).
