# Cart Transform — Prepaid Single Product Subscription

Reference case showing the exact input/output shape the `subscribe-transform` function sees for a single-product prepaid subscription.

**Post-cutover**: single-product subscriptions now source `(variantId, quantity, basePrice)` from `_selected_products` — the same input shape used by bundles. A single subscription is semantically a bundle with one product entry.

## Scenario

Customer adds a "Protein Powder" subscription to cart with:

| Parameter | Value |
|---|---|
| Real variant | `gid://shopify/ProductVariant/44444444444444` |
| Unit price | `$25.00 USD` |
| Plan option code | `sub001-1` |
| Frequency | Every 1 month |
| Duration | 6 deliveries (fixed) |
| Per-delivery qty | 2 |
| Discount | 10% off |
| Shipping | $5.00 / delivery |
| Tax | $2.50 / delivery |
| Dummy variant (`ADD_ON_PRODUCT_ID`) | `gid://shopify/ProductVariant/99999999999999` |
| Presentment currency | USD (rate = 1.0) |

## Input

```ts
const input = {
  presentmentCurrencyRate: "1.0",

  cart: {
    lines: [
      {
        id: "gid://shopify/CartLine/0",

        // _sb — consolidated subscription attribute (no longer carries qty — sourced from _selected_products now)
        sb: {
          value: JSON.stringify({
            po:  "single",         // purchase_option
            pt:  "subscription",   // purchase_type
            pay: "prepaid",        // payment_type
            oc:  "sub001-1"        // option_code (base-serial)
            // cd omitted → use planDuration from plansConfig (fixed plan)
          })
        },

        // _sb_ship — shipping / tax per delivery (cents, PRESENTMENT currency)
        sbShip: {
          value: JSON.stringify({
            svc: "standard",       // shipping service label
            ppd: 500,              // 500¢ = $5.00
            tpd: 250               // 250¢ = $2.50
          })
        },

        // _sb_edit — not an order edit
        sbEdit: null,

        // _selected_products — ONE entry for single-product subscription (unified with bundle shape)
        // Format: { "<variantGid>": [qty, unitPrice, productTitle, variantTitle] }
        selectedProducts: {
          value: JSON.stringify({
            "gid://shopify/ProductVariant/44444444444444": [2, 25, "Protein Powder", "Vanilla 500g"]
          })
        },

        // cost — amountPerQuantity.amount no longer queried (run.graphql dropped it); only currencyCode flows through
        cost: {
          amountPerQuantity: {
            currencyCode: "USD"
          }
        },

        merchandise: {
          // Cart line's merchandise is still the real variant, used as the anchor for the plansConfig metafield lookup
          id: "gid://shopify/ProductVariant/44444444444444",

          plansConfig: {
            value: JSON.stringify({
              purchase_options: {
                Subscriptions: {
                  "sub001": {
                    title: "Monthly Protein Plan",
                    options: [
                      {
                        optionCode:   "sub001",
                        planFreq:     { unit: "month", value: 1 },
                        planDuration: 6,
                        plan_type:    false,
                        discount:     { type: "percentage", value: 10 }
                      }
                    ]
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
      value: "gid://shopify/ProductVariant/99999999999999"
    }
  }
};
```

## Pipeline trace

| Step | Function | Value |
|---|---|---|
| Parse `_sb` | `parseSb` | `{ po: "single", pt: "subscription", pay: "prepaid", oc: "sub001-1" }` |
| Parse `_sb_ship` | `parseSbShip` | `{ svc: "standard", ppd: 500, tpd: 250 }` |
| Parse `_selected_products` | `buildSingleProductContext` | one entry → `{ variantId, qty: 2, basePrice: 25 }` |
| `variantId` | from `_selected_products` key | `gid://shopify/ProductVariant/44444444444444` |
| `basePrice` | from `_selected_products[.][1]` | `25` |
| `shippingPerDelivery` | `ppd / 100` | `5.00` |
| `taxPerDelivery` | `tpd / 100` | `2.50` |
| Discounted unit price | `applyDiscount(25, {percentage:10})` | `22.50` |
| `ctx.price.shipping` / `tax` | flows through | `5.00` / `2.50` |
| `ctx.quantity` (per-delivery) | from `_selected_products[.][0]` | `2` |
| `ctx.duration` | `getDuration(option, null)` → `option.planDuration` | `6` |
| Output `quantity` (prepaid → duration) | `ctx.duration` | `6` |
| `pricePerDelivery` | `(22.50 × 2) + 5 + 2.50` | `52.50` |
| Customer total | `52.50 × 6` | `$315.00` |

## Output

```ts
{
  operations: [
    {
      lineExpand: {
        cartLineId: "gid://shopify/CartLine/0",
        title: "Monthly Protein Plan",
        expandedCartItems: [
          {
            merchandiseId: "gid://shopify/ProductVariant/99999999999999",
            quantity: 6,
            price: { adjustment: { fixedPricePerUnit: { amount: "52.50" } } },
            attributes: [
              // from buildCommonAttributes
              { key: "_sb_subscription",      value: "true" },
              { key: "_payment_method",       value: "prepaid" },
              { key: "_plan_option_code",     value: "sub001-1" },
              { key: "_original_price",       value: "25" },
              { key: "_sb_qty",               value: "2" },   // emitted because qty > 1
              // _custom_deliveries omitted (plan_type: false → fixed plan)
              { key: "Info",                  value: "Every 1 month for 6 deliveries" },

              // from buildSingleProductDummyAttributes
              { key: "_original_variant_id",           value: "gid://shopify/ProductVariant/44444444444444" },
              { key: "_plan_reference_code",           value: "sub001-1" },
              { key: "_sb_plan_title",                 value: "Monthly Protein Plan" },
              { key: "_sb_shipping_per_delivery",      value: "500" },
              { key: "Includes Shipping per delivery", value: "USD 5.00" },
              { key: "_sb_shipping_service",           value: "standard" },
              { key: "_sb_tax_per_delivery",           value: "250" },
              { key: "Includes Tax",                   value: "USD 2.50" }
            ]
          }
        ]
      }
    }
  ]
}
```

## Field notes

- **Single and bundle now share input shape.** Both read `(variantId, qty, basePrice)` from `_selected_products`. A single subscription is a `_selected_products` map with exactly one entry; bundles have multiple. The cart-transform dispatcher still routes single vs bundle via `_sb.po`, but the per-product data source is unified.
- **`_selected_products` value shape** — `Record<variantGid, [qty, unitPrice, productTitle?, variantTitle?]>`. Same format as bundles. The legacy numeric shorthand (`{variantId: qty}`) is coerced to `[qty, 0]` at parse time, though single subscriptions are expected to always use the full tuple.
- **Multiple entries on a single line** — not expected; if it happens, the transform warns and uses the first entry.
- **`_sb_qty` attribute** — only emitted when `ctx.quantity > 1`. Absence means 1. The webhook uses this to reconstruct the real-variant quantity when creating each delivery order. Source changed from `_sb.qty` to `_selected_products[.][0]`, but the attribute's semantics are unchanged.
- **`_original_price`** — shop-currency base price (pre-discount, pre-ship, pre-tax) used by the webhook for timeline entries. Now sourced from `_selected_products[.][1]` instead of the cart line's per-quantity price.
- **`_original_variant_id`** — the real variant the dummy stands in for. Sourced from the `_selected_products` key. The webhook needs this to create real fulfillment orders for each scheduled delivery.
- **`_plan_reference_code`** — kept as `"{baseCode}-{serial}"` for backwards compatibility with older webhook consumers.
- **`_sb_shipping_per_delivery` / `_sb_tax_per_delivery`** — **shop-currency cents** (for timeline/orders on the webhook side). Display attributes show presentment-currency amounts.
- **Output `quantity: 6`** — one dummy unit per scheduled delivery. Shopify charges `52.50 × 6 = $315` at checkout; the webhook schedules all 6 deliveries.
- **Cart line `merchandise` still points at the real variant** — required so the `plansConfig` metafield (attached to the real variant) can be read. Only the cart-transform's per-line price / quantity source changed; the cart line identity is unchanged.
- **Missing `_selected_products` → subscription not detected.** If the widget doesn't populate `_selected_products`, `buildSingleProductContext` returns null, the dispatcher skips the line, and the transform emits no operation for it. This is the hard-cutover guard: old-widget carts will not produce subscription lines.
