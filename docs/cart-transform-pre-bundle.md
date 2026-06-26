# Cart Transform — Prepaid Bundle Subscription

Reference case showing the exact input/output shape the `subscribe-transform` function sees for a **fixed prepaid bundle subscription**. The dummy-line pattern carries bundle metadata (code, plan option, duration, per-product breakdown) plus a human-readable "Contains" summary.

## Scenario

Customer adds the "Starter Wellness Bundle" (3 products, fixed composition) as a 3-month prepaid subscription:

| Parameter | Value |
|---|---|
| Bundle wrapper variant (cart line merchandise) | `gid://shopify/ProductVariant/77777777777777` |
| Bundle code | `bundle001` |
| Bundle type | `fixed` |
| Plan option code | `1` |
| Frequency | Every 1 month |
| Duration | 3 deliveries (fixed) |
| Bundle discount | 15% off (applies to bundle total) |
| Shipping | $8.00 / delivery |
| Tax | $3.00 / delivery |
| Dummy variant (`ADD_ON_PRODUCT_ID`) | `gid://shopify/ProductVariant/99999999999999` |
| Presentment currency | USD (rate = 1.0) |

### Bundle contents (as selected by widget)

| Product | Variant ID | Qty | Unit price |
|---|---|---|---|
| Vitamin C (60 capsules) | `gid://shopify/ProductVariant/11111111111111` | 1 | $12.00 |
| Magnesium (120 tabs) | `gid://shopify/ProductVariant/22222222222222` | 2 | $10.00 |
| Omega 3 (90 softgels) | `gid://shopify/ProductVariant/33333333333333` | 1 | $18.00 |

Bundle base total (pre-discount): `12×1 + 10×2 + 18×1 = $50.00`
After 15% discount: `$42.50`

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
            pay: "prepaid",        // payment_type
            mc:  "bundle001",      // main_code (bundle code)
            oc:  "1"               // option_code (plan option)
            // cd omitted → use planDuration from payment_options (fixed plan)
          })
        },

        // _sb_ship — shipping / tax per delivery (cents, PRESENTMENT currency)
        sbShip: {
          value: JSON.stringify({
            svc: "standard",
            ppd: 800,              // 800¢ = $8.00
            tpd: 300               // 300¢ = $3.00
          })
        },

        sbEdit: null,              // not an order edit

        // _selected_products — widget's canonical list: {variantId: [qty, price, title, variantTitle]}
        selectedProducts: {
          value: JSON.stringify({
            "gid://shopify/ProductVariant/11111111111111": [1, 12, "Vitamin C", "60 capsules"],
            "gid://shopify/ProductVariant/22222222222222": [2, 10, "Magnesium", "120 tabs"],
            "gid://shopify/ProductVariant/33333333333333": [1, 18, "Omega 3", "90 softgels"]
          })
        },

        // cart wrapper variant price — not consumed by bundle path (variantPrices come from _selected_products)
        cost: {
          amountPerQuantity: {
            amount: "0.00",
            currencyCode: "USD"
          }
        },

        merchandise: {
          id: "gid://shopify/ProductVariant/77777777777777",

          plansConfig: {
            value: JSON.stringify({
              purchase_options: {
                Bundles: {
                  "bundle001": {
                    title: "Starter Wellness Bundle",
                    bundle_type: "fixed",
                    bundle_config: { pricing_type: "fixed_price" },
                    payment_options: [
                      {
                        optionCode:   "1",
                        planFreq:     { unit: "month", value: 1 },
                        planDuration: 3,
                        plan_type:    false,
                        discount:     { type: "percentage", value: 15 }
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
| Parse `_sb` | `parseSb` | `{ po: "bundle", pt: "subscription", pay: "prepaid", mc: "bundle001", oc: "1" }` |
| Parse `_sb_ship` | `parseSbShip` | `{ svc: "standard", ppd: 800, tpd: 300 }` |
| Resolve bundle | `plansConfig.purchase_options.Bundles["bundle001"]` | `{ title: "Starter Wellness Bundle", bundle_type: "fixed", payment_options: [...] }` |
| Parse `_selected_products` | `buildBundleContext` | array of 3 products |
| `variantPrices` | `getVariantPrices(productsToExpand)` | `{ 11111: 12, 22222: 10, 33333: 18 }` |
| `totalOriginalPrice` | `Σ(price × qty)` | `12×1 + 10×2 + 18×1 = 50.00` |
| Resolve option | `findOptionByCode(payment_options, "1")` | option with `planDuration: 3`, `discount: 15%` |
| `totalFinalPrice` | `applyDiscount(50, {percentage:15})` | `42.50` |
| `subDiscountMultiplier` | `42.50 / 50` | `0.85` |
| Per-product `finalPrice` | `basePrice × 0.85` rounded to 2dp | Vitamin C `10.20`, Magnesium `8.50`, Omega 3 `15.30` |
| Per-product `presentmentPrice` | `finalPrice × rate` | same (rate = 1) |
| `ctx.duration` | `option.planDuration` | `3` |
| `ctx.presentmentFinalPrice` | `totalFinalPrice × rate` | `42.50` |
| `ctx.shippingPerDelivery` / `tax` | `ppd/100`, `tpd/100` | `8.00` / `3.00` |
| `ctx.shopShippingPerDelivery` / `shopTax…` | `/ rate` | `8.00` / `3.00` |
| Output `quantity` (prepaid → duration) | `ctx.duration` | `3` |
| `pricePerDelivery` | `42.50 + 8 + 3` | `53.50` |
| Customer total at checkout | `53.50 × 3` | `$160.50` |

## Output

```ts
{
  operations: [
    {
      lineExpand: {
        cartLineId: "gid://shopify/CartLine/0",
        title: "Starter Wellness Bundle",
        expandedCartItems: [
          {
            merchandiseId: "gid://shopify/ProductVariant/99999999999999",
            quantity: 3,
            price: { adjustment: { fixedPricePerUnit: { amount: "53.50" } } },
            attributes: [
              // core bundle identifiers
              { key: "_bundle_code",        value: "bundle001" },
              { key: "_sb_subscription",    value: "true" },
              { key: "_payment_method",     value: "prepaid" },
              { key: "_bundle_plan_option", value: "1" },
              { key: "_bundle_duration",    value: "3" },
              // _selected_products omitted (bundle_type: "fixed" — webhook recovers from metafield)

              // display
              { key: "Info",     value: "Every 1 month for 3 deliveries" },
              { key: "Contains", value: "4 products" },

              // per-product breakdown (visible in cart/order)
              { key: "  Vitamin C - 60 capsules", value: "× 1 = USD 10.20" },
              { key: "  Magnesium - 120 tabs",    value: "× 2 = USD 17.00" },
              { key: "  Omega 3 - 90 softgels",   value: "× 1 = USD 15.30" },

              // shipping (shop-currency cents + display)
              { key: "_sb_shipping_per_delivery",      value: "800" },
              { key: "Includes Shipping per delivery", value: "USD 8.00" },
              { key: "_sb_shipping_service",           value: "standard" },

              // tax (shop-currency cents + display)
              { key: "_sb_tax_per_delivery", value: "300" },
              { key: "Includes Tax",         value: "USD 3.00" },

              { key: "_sb_plan_title", value: "Starter Wellness Bundle" }
            ]
          }
        ]
      }
    }
  ]
}
```

## Field notes

- **`_selected_products` value shape** — `Record<variantGid, [qty, price, title?, variantTitle?]>`. The legacy numeric shorthand (`{variantId: qty}`) is coerced to `[qty, 0]` at parse time.
- **`_selected_products` attribute on output** — only emitted for `bundle_type: "mix_and_match"`. For fixed bundles it's omitted because the webhook can rebuild the product list from `bundleTable.products` via `_bundle_code`.
- **Per-product breakdown keys** — prefixed with two spaces (`"  Vitamin C - 60 capsules"`) so Shopify renders them as indented sub-lines under the bundle line in cart/order email. Hidden keys (prefix `_`) carry machine-readable data; visible keys are human-facing.
- **Per-product `× N = USD X.YY`** — the `X.YY` is **post-discount presentment price × qty**, i.e. what the customer is effectively paying for that product per delivery. Sum of all lines equals `totalFinalPrice` (`10.20 + 17.00 + 15.30 = $42.50`).
- **Product filter for breakdown** — `p.title && p.title !== 'Product'`. The literal string `'Product'` is the fallback `buildBundleContext` assigns when the widget omits a title. Such rows are hidden from the breakdown (keeps unlabelled items from showing as `"  Product"`).
- **Variant-title suffix** — `${p.title} - ${p.variantTitle}` unless `variantTitle` is empty or `"Default Title"`, in which case just `p.title` renders.
- **`ctx.price` doesn't exist for bundles** — bundle context uses `totalFinalPrice`, `presentmentFinalPrice`, `shippingPerDelivery`, `taxPerDelivery`, and `shopShippingPerDelivery` / `shopTaxPerDelivery` (shop-currency equivalents). No `PriceComponents` struct like single product.
- **Output `quantity: 3`** — one dummy unit per scheduled delivery. Customer pays `53.50 × 3 = $160.50` at checkout; webhook schedules all 3 deliveries.
- **Shop-currency vs presentment** — `_sb_shipping_per_delivery: "800"` and `_sb_tax_per_delivery: "300"` are **shop-currency cents** (for timeline storage). `"Includes Shipping per delivery": "USD 8.00"` displays presentment. With `rate = 1`, both match; for multi-currency stores the display amount is `shop_amount × rate`.
- **What happens post-checkout** — the `orders/create` webhook reads the dummy line, detects it via `isDummy && _bundle_code && _payment_method: prepaid` (`detectSubscriptionItems`), builds a 3-entry timeline with `first_payment: true` on every entry, and schedules all 3 deliveries via `scheduleDeliveryJobs`.
