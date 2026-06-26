# Cart Transform — PAYG Single Product Subscription

Reference case showing the exact input/output shape the `subscribe-transform` function sees for a single-product **pay-as-you-go** subscription.

**Post-cutover**: single-product subscriptions now source `(variantId, quantity, basePrice)` from `_selected_products` — same input shape as bundles. Under the PAYG flow, the dummy line has `quantity: 1` (customer pays for the first delivery at checkout; deliveries 2..N are billed later via payment links).

## Scenario

Customer adds a "Daily Greens Shake" PAYG subscription to cart with:

| Parameter | Value |
|---|---|
| Real variant | `gid://shopify/ProductVariant/55555555555555` |
| Unit price | `$30.00 USD` |
| Plan option code | `sub002-1` |
| Frequency | Every 2 weeks |
| Duration | 12 deliveries (customer-chosen — flex plan) |
| Per-delivery qty | 1 |
| Discount | 5% off |
| Shipping | $7.00 / delivery |
| Tax | $0.00 (US, no tax) |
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

        // _sb — consolidated subscription attribute (qty removed; comes from _selected_products now)
        sb: {
          value: JSON.stringify({
            po:  "single",         // purchase_option
            pt:  "subscription",   // purchase_type
            pay: "pay_as_you_go",  // payment_type
            oc:  "sub002-1",       // option_code (base-serial)
            cd:  12                // custom_deliveries — customer chose 12 (flex plan)
          })
        },

        // _sb_ship — shipping / tax per delivery (cents, PRESENTMENT currency)
        sbShip: {
          value: JSON.stringify({
            svc: "express",
            ppd: 700,              // 700¢ = $7.00
            tpd: 0                 // no tax
          })
        },

        sbEdit: null,

        // _selected_products — ONE entry for single-product subscription
        selectedProducts: {
          value: JSON.stringify({
            "gid://shopify/ProductVariant/55555555555555": [1, 30, "Daily Greens Shake", "Original 350ml"]
          })
        },

        cost: {
          amountPerQuantity: {
            currencyCode: "USD"
          }
        },

        merchandise: {
          id: "gid://shopify/ProductVariant/55555555555555",

          plansConfig: {
            value: JSON.stringify({
              purchase_options: {
                Subscriptions: {
                  "sub002": {
                    title: "Flex Shake Plan",
                    options: [
                      {
                        optionCode:   "sub002",
                        planFreq:     { unit: "week", value: 2 },
                        planDuration: 1,              // ignored for flex; cd wins
                        plan_type:    true,           // flex — customer-chosen duration
                        discount:     { type: "percentage", value: 5 }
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
| Parse `_sb` | `parseSb` | `{ po: "single", pt: "subscription", pay: "pay_as_you_go", oc: "sub002-1", cd: 12 }` |
| Parse `_sb_ship` | `parseSbShip` | `{ svc: "express", ppd: 700, tpd: 0 }` |
| Parse `_selected_products` | `buildSingleProductContext` | one entry → `{ variantId, qty: 1, basePrice: 30 }` |
| `variantId` | from `_selected_products` key | `gid://shopify/ProductVariant/55555555555555` |
| `basePrice` | from `_selected_products[.][1]` | `30` |
| `shippingPerDelivery` | `ppd / 100` | `7.00` |
| `taxPerDelivery` | `tpd / 100` | `0.00` |
| Discounted unit price | `applyDiscount(30, {percentage:5})` | `28.50` |
| `ctx.price.shipping` / `tax` | flows through | `7.00` / `0.00` |
| `ctx.quantity` (per-delivery) | from `_selected_products[.][0]` | `1` |
| `ctx.duration` | `getDuration(option, "12")` → `cd` wins (flex) | `12` |
| Output `quantity` (PAYG → 1) | `1` | `1` |
| `pricePerDelivery` | `(28.50 × 1) + 7.00 + 0.00` | `35.50` |
| Customer total at checkout | `35.50 × 1` | `$35.50` |

## Output

```ts
{
  operations: [
    {
      lineExpand: {
        cartLineId: "gid://shopify/CartLine/0",
        title: "Flex Shake Plan",
        expandedCartItems: [
          {
            merchandiseId: "gid://shopify/ProductVariant/99999999999999",
            quantity: 1,
            price: { adjustment: { fixedPricePerUnit: { amount: "35.50" } } },
            attributes: [
              // from buildCommonAttributes
              { key: "_sb_subscription",      value: "true" },
              { key: "_payment_method",       value: "pay_as_you_go" },
              { key: "_plan_option_code",     value: "sub002-1" },
              { key: "_original_price",       value: "30" },
              // _sb_qty omitted (ctx.quantity === 1)
              { key: "_custom_deliveries",    value: "12" },   // emitted because plan_type: true
              { key: "Info",                  value: "Every 2 weeks for 12 deliveries" },

              // from buildSingleProductDummyAttributes
              { key: "_original_variant_id",           value: "gid://shopify/ProductVariant/55555555555555" },
              { key: "_plan_reference_code",           value: "sub002-1" },
              { key: "_sb_plan_title",                 value: "Flex Shake Plan" },
              { key: "_sb_shipping_per_delivery",      value: "700" },
              { key: "Includes Shipping per delivery", value: "USD 7.00" },
              { key: "_sb_shipping_service",           value: "express" },
              // _sb_tax_per_delivery + "Includes Tax" omitted (tax === 0)
            ]
          }
        ]
      }
    }
  ]
}
```

## PAYG vs prepaid — what's the same, what's different

| | Prepaid | PAYG |
|---|---|---|
| `merchandiseId` | dummy (`ADD_ON_PRODUCT_ID`) | dummy (`ADD_ON_PRODUCT_ID`) |
| Input — `_selected_products` | required (one entry) | required (one entry) |
| Attribute set | same | same |
| `_payment_method` | `"prepaid"` | `"pay_as_you_go"` |
| `_custom_deliveries` | only when `plan_type: true` | only when `plan_type: true` |
| Per-unit price formula | `(item × qty) + shipping + tax` | **same** |
| Output `quantity` | `duration` (all N deliveries upfront) | **`1`** (first delivery only) |
| Customer total at checkout | `pricePerDelivery × duration` | `pricePerDelivery × 1` |
| Deliveries 2..N | scheduled immediately after webhook processes order | billed later via payment-link carts (handled by `addPaymentLinksToTimeline` + `schedulePayAsYouGoEmailJobs` on webhook side) |

## Field notes

- **Single and bundle share input shape.** Both read `(variantId, qty, basePrice)` from `_selected_products`. A single subscription is a `_selected_products` map with exactly one entry.
- **`quantity: 1` on the dummy** — the defining PAYG trait. `expandSingleProductAsDummy` computes `quantity = ctx.paymentType === 'prepaid' ? ctx.duration : 1`.
- **`_sb_qty` attribute** — only emitted when `ctx.quantity > 1`. Per-delivery qty of 1 here, so the attribute is absent. Source is `_selected_products[.][0]`.
- **`_custom_deliveries: "12"`** — emitted because `option.plan_type === true` (flex plan, customer picked duration). For a fixed-duration plan this attribute is omitted and the webhook reads the duration from `plansConfig.planDuration` via the resolved option code.
- **`_original_price: "30"`** — shop-currency base price (pre-discount, pre-ship, pre-tax). Sourced from `_selected_products[.][1]`. With `presentmentCurrencyRate: 1.0`, shop == presentment. For multi-currency stores this number diverges from the presentment display.
- **`_original_variant_id`** — the real "Daily Greens Shake" variant, sourced from the `_selected_products` key. The webhook needs this to create the real first-delivery order (and all subsequent delivery orders after payment-link completions).
- **Tax absent in output** — `_sb_tax_per_delivery` and `"Includes Tax"` attributes are only emitted when `ctx.price.tax > 0`. A tax-inclusive or taxable store would carry both.
- **Shop-currency cents in attrs, presentment in display** — `_sb_shipping_per_delivery: "700"` is shop-currency cents (for webhook timeline storage). The visible `"Includes Shipping per delivery"` line shows presentment (`USD 7.00`). Same convention as prepaid.
- **Missing `_selected_products` → subscription not detected.** Hard-cutover guard: old-widget carts will not produce subscription lines.
- **What happens post-checkout** — the `orders/create` webhook reads the dummy line, detects it via `_payment_method: pay_as_you_go + _plan_option_code` (without requiring `isDummy`), builds a 12-entry timeline, stamps `first_payment: true` on index 1 (customer paid at checkout), generates payment links for indices 2..12 via `addPaymentLinksToTimeline`, schedules delivery #1 via `scheduleSingleDeliveryJob`, then `schedulePayAsYouGoEmailJobs` handles the reminder/pause-check jobs for 2..12 (skipping index 1 because `first_payment === true`).
