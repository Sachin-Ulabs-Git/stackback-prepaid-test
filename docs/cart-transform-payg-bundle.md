# Cart Transform — PAYG Bundle Subscription

Reference case showing the exact input/output shape the `subscribe-transform` function sees for a **mix-and-match pay-as-you-go bundle subscription**. Post-standardisation, PAYG bundles emit one dummy line (same shape as prepaid bundle) with `quantity: 1` — customer pays for the first delivery at checkout, deliveries 2..N are billed via payment-link carts.

## Scenario

Customer builds a "Build Your Own Snack Box" (mix-and-match) as an 8-delivery PAYG subscription:

| Parameter | Value |
|---|---|
| Bundle wrapper variant (cart line merchandise) | `gid://shopify/ProductVariant/88888888888888` |
| Bundle code | `bundle002` |
| Bundle type | `mix_and_match` |
| Bundle pricing | `sum_of_products` (min 3, max 5) |
| Plan option code | `2` |
| Frequency | Every 1 week |
| Duration | 8 deliveries (customer-chosen — flex plan) |
| Bundle discount | 10% off |
| Shipping | $6.00 / delivery |
| Tax | $2.00 / delivery |
| Dummy variant (`ADD_ON_PRODUCT_ID`) | `gid://shopify/ProductVariant/99999999999999` |
| Presentment currency | USD (rate = 1.0) |

### Products the customer picked

| Product | Variant ID | Qty | Unit price |
|---|---|---|---|
| Granola (Honey) | `gid://shopify/ProductVariant/44444444444444` | 2 | $8.00 |
| Dried Mango (Single Pack) | `gid://shopify/ProductVariant/55555555555555` | 1 | $6.00 |
| Trail Mix (Original) | `gid://shopify/ProductVariant/66666666666666` | 1 | $9.00 |

Bundle base total (pre-discount): `8×2 + 6×1 + 9×1 = $31.00`
After 10% discount: `$27.90`

## Input

```ts
const input = {
  presentmentCurrencyRate: "1.0",

  cart: {
    lines: [
      {
        id: "gid://shopify/CartLine/0",
        quantity: 1,

        // _sb — consolidated subscription attribute
        sb: {
          value: JSON.stringify({
            po:  "bundle",         // purchase_option
            pt:  "subscription",   // purchase_type
            pay: "pay_as_you_go",  // payment_type
            mc:  "bundle002",      // main_code (bundle code)
            oc:  "2",              // option_code (plan option)
            cd:  8                 // custom_deliveries — customer chose 8 (flex plan)
          })
        },

        // _sb_ship — shipping / tax per delivery (cents, PRESENTMENT currency)
        sbShip: {
          value: JSON.stringify({
            svc: "eco",
            ppd: 600,              // 600¢ = $6.00
            tpd: 200               // 200¢ = $2.00
          })
        },

        sbEdit: null,              // not an order edit

        // _selected_products — widget's canonical list: {variantId: [qty, price, title, variantTitle]}
        selectedProducts: {
          value: JSON.stringify({
            "gid://shopify/ProductVariant/44444444444444": [2, 8, "Granola", "Honey"],
            "gid://shopify/ProductVariant/55555555555555": [1, 6, "Dried Mango", "Single Pack"],
            "gid://shopify/ProductVariant/66666666666666": [1, 9, "Trail Mix", "Original"]
          })
        },

        cost: {
          amountPerQuantity: {
            amount: "0.00",
            currencyCode: "USD"
          }
        },

        merchandise: {
          id: "gid://shopify/ProductVariant/88888888888888",

          plansConfig: {
            value: JSON.stringify({
              purchase_options: {
                Bundles: {
                  "bundle002": {
                    title: "Build Your Own Snack Box",
                    bundle_type: "mix_and_match",
                    bundle_config: {
                      pricing_type: "sum_of_products",
                      min_products: 3,
                      max_products: 5
                    },
                    payment_options: [
                      {
                        optionCode:   "2",
                        planFreq:     { unit: "week", value: 1 },
                        planDuration: 1,              // ignored for flex; cd wins
                        plan_type:    true,           // flex — customer-chosen duration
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
| Parse `_sb` | `parseSb` | `{ po: "bundle", pt: "subscription", pay: "pay_as_you_go", mc: "bundle002", oc: "2", cd: 8 }` |
| Parse `_sb_ship` | `parseSbShip` | `{ svc: "eco", ppd: 600, tpd: 200 }` |
| Resolve bundle | `plansConfig.purchase_options.Bundles["bundle002"]` | `{ title: "Build Your Own Snack Box", bundle_type: "mix_and_match", … }` |
| Parse `_selected_products` | `buildBundleContext` | array of 3 products with qty/price/titles |
| `variantPrices` | `getVariantPrices(productsToExpand)` | `{ 44444: 8, 55555: 6, 66666: 9 }` |
| `totalOriginalPrice` | `Σ(price × qty)` | `8×2 + 6×1 + 9×1 = 31.00` |
| Resolve option | `findOptionByCode(payment_options, "2")` | option with `plan_type: true`, `discount: 10%` |
| `totalFinalPrice` | `applyDiscount(31, {percentage:10})` | `27.90` |
| `subDiscountMultiplier` | `27.90 / 31` | `0.90` |
| Per-product `finalPrice` | `basePrice × 0.90` rounded to 2dp | Granola `7.20`, Dried Mango `5.40`, Trail Mix `8.10` |
| Per-product `presentmentPrice` | `finalPrice × rate` | same (rate = 1) |
| `ctx.duration` | `getDuration(option, "8")` → `cd` wins (flex) | `8` |
| `ctx.presentmentFinalPrice` | `totalFinalPrice × rate` | `27.90` |
| `ctx.shippingPerDelivery` / `tax` | `ppd/100`, `tpd/100` | `6.00` / `2.00` |
| `ctx.shopShippingPerDelivery` / `shopTax…` | `/ rate` | `6.00` / `2.00` |
| Output `quantity` (PAYG → 1) | `1` | `1` |
| `pricePerDelivery` | `27.90 + 6 + 2` | `35.90` |
| Customer total at checkout | `35.90 × 1` | `$35.90` |

## Output

```ts
{
  operations: [
    {
      lineExpand: {
        cartLineId: "gid://shopify/CartLine/0",
        title: "Build Your Own Snack Box",
        expandedCartItems: [
          {
            merchandiseId: "gid://shopify/ProductVariant/99999999999999",
            quantity: 1,
            price: { adjustment: { fixedPricePerUnit: { amount: "35.90" } } },
            attributes: [
              // core bundle identifiers
              { key: "_bundle_code",        value: "bundle002" },
              { key: "_sb_subscription",    value: "true" },
              { key: "_payment_method",     value: "pay_as_you_go" },
              { key: "_bundle_plan_option", value: "2" },
              { key: "_bundle_duration",    value: "8" },

              // mix_and_match → passes through the raw _selected_products so webhook knows which variants were picked
              {
                key: "_selected_products",
                value: JSON.stringify({
                  "gid://shopify/ProductVariant/44444444444444": [2, 8, "Granola", "Honey"],
                  "gid://shopify/ProductVariant/55555555555555": [1, 6, "Dried Mango", "Single Pack"],
                  "gid://shopify/ProductVariant/66666666666666": [1, 9, "Trail Mix", "Original"]
                })
              },

              // display
              { key: "Info",     value: "Every 1 week for 8 deliveries" },
              { key: "Contains", value: "4 products" },

              // per-product breakdown (visible, indented under the bundle line)
              { key: "  Granola - Honey",           value: "× 2 = USD 14.40" },
              { key: "  Dried Mango - Single Pack", value: "× 1 = USD 5.40" },
              { key: "  Trail Mix - Original",      value: "× 1 = USD 8.10" },

              // shipping (shop-currency cents + display)
              { key: "_sb_shipping_per_delivery",      value: "600" },
              { key: "Includes Shipping per delivery", value: "USD 6.00" },
              { key: "_sb_shipping_service",           value: "eco" },

              // tax (shop-currency cents + display)
              { key: "_sb_tax_per_delivery", value: "200" },
              { key: "Includes Tax",         value: "USD 2.00" },

              { key: "_sb_plan_title", value: "Build Your Own Snack Box" }
            ]
          }
        ]
      }
    }
  ]
}
```

## PAYG bundle vs prepaid bundle — what's the same, what's different

| | Prepaid bundle | PAYG bundle |
|---|---|---|
| Dummy line count | 1 | 1 (post-standardisation; was N real-variant lines pre-standardisation) |
| Attribute set | same | same (all fields flow through `buildBundleDummyAttributes`) |
| `_payment_method` | `"prepaid"` | `"pay_as_you_go"` |
| `_bundle_group_id` | not emitted | not emitted (dropped from PAYG post-standardisation — no reassembly needed with one line) |
| `_custom_deliveries` | n/a (bundle uses `_bundle_duration`) | n/a — same |
| Per-unit price formula | `presentmentFinalPrice + shipping + tax` | **same** |
| Output `quantity` | `duration` | **`1`** |
| Customer total at checkout | `pricePerDelivery × duration` | `pricePerDelivery × 1` |
| Deliveries 2..N | scheduled immediately after webhook processes order | billed later via payment-link carts (`addPaymentLinksToTimeline` + `schedulePayAsYouGoEmailJobs`) |

## Field notes

- **One line post-standardisation** — before, PAYG bundles emitted N expanded items (one per product), each carrying a shared `_bundle_group_id` attribute so the webhook's `groupBundleItems` could stitch them back together. Now the bundle collapses to a single dummy line (same as prepaid bundle), so `_bundle_group_id` is no longer emitted and the webhook's group-id reassembly path is dead code for new orders.
- **`_selected_products` attribute on output** — emitted because `bundle_type === "mix_and_match"`. Value is the raw widget JSON, byte-for-byte (`ctx.selectedProductsRaw`). The webhook re-parses it to reconstruct per-variant qty/price for each delivery order.
- **Why the raw JSON pass-through** — `mix_and_match` selection is customer-specific and isn't recoverable from the bundle's metafield (which only knows the bundle config, not who picked what). Fixed bundles omit this attribute because the webhook can rebuild the list from `bundleTable.products`.
- **Per-product `× N = USD X.YY`** — post-discount presentment price × qty. Sum matches `totalFinalPrice`: `14.40 + 5.40 + 8.10 = $27.90`. Each delivery will include these same quantities at these same per-unit prices.
- **`ctx.duration = 8` from `cd`** — the `plan_type: true` flag on the option marks it as flex-duration; `getDuration(option, "8")` prefers the widget-supplied `cd` over `option.planDuration`. For a fixed-duration plan (`plan_type: false`), `cd` is ignored and `option.planDuration` is used.
- **`Contains: "4 products"`** — `buildProductCountSummary` sums quantities (`2 + 1 + 1 = 4`), not distinct products. Granola × 2 contributes 2 to the count.
- **Shop-currency cents in attrs, presentment in display** — same convention as other flows. `_sb_shipping_per_delivery: "600"` is shop cents; `"Includes Shipping per delivery": "USD 6.00"` is presentment. With rate = 1 they match numerically.
- **What happens post-checkout** — the `orders/create` webhook reads the dummy line, detects PAYG bundle via `_payment_method: pay_as_you_go + _bundle_code` in `detectSubscriptionItems` (doesn't require `isDummy`), builds an 8-entry timeline with per-delivery product lists sourced from `_selected_products` (mix_and_match) or `bundleTable.products` (fixed), stamps `first_payment: true` on index 1 (customer paid at checkout), generates payment links for indices 2..8, schedules delivery #1 via `scheduleSingleDeliveryJob`, then `schedulePayAsYouGoEmailJobs` handles reminders for 2..8 (skipping index 1).
