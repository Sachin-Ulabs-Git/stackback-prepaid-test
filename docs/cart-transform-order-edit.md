# Cart Transform — Order Edit (Payment Link)

Reference case for cart lines that represent a **payment link cart** — either a PAYG customer paying for an upcoming delivery, or a subscription-edit customer paying the difference after modifying a scheduled delivery. Order-edit lines take a separate path: they're detected by the `_sb_edit` attribute and routed to `buildOrderEditExpandOperation` **before** any `_sb` subscription processing runs.

## Two sub-cases, same code path

| Sub-case | `lt` value | Emitted title | `Info` attribute | Post-checkout webhook handler |
|---|---|---|---|---|
| **A. PAYG payment** — customer pays an already-scheduled PAYG delivery | `"original"` | `"Subscription Payment"` | `Info: "Order #<di>"` emitted | `completePaygPayment` |
| **B. Subscription edit** — customer pays the charge delta after editing a delivery | `"modified"` | `"Subscription Edit"` | **not emitted** | `completeSubscriptionEdit` |

Both sub-cases produce the same attribute shape and the same one-item output (qty = 1, price = `totalCharge`). The only output differences are the `title` and the presence of `Info`.

## Common input / output notes

- The cart line's `merchandise.id` is whatever the portal placed on the cart — conventionally the shop's dummy variant (`settings.dummy_variant_id`) so the customer sees a placeholder line rather than a real product at checkout.
- `_sb_edit` carries **subscription identifiers + charge amount** (no pricing computation happens in the cart transform; the portal pre-computes `tc`).
- `_sb` (the subscription attribute) is **absent**. Order-edit and subscription-creation paths are mutually exclusive per line. `run()` processes edit lines first and skips them in the subscription loop (`processedOrderEditLines`).

---

## Scenario A — PAYG payment for delivery #3

Customer clicks the payment link in the PAYG reminder email for delivery #3 of subscription 42. The portal builds a cart with `_sb_edit: { lt: "original", di: 3, … }` pointing at that delivery.

| Parameter | Value |
|---|---|
| Subscription ID | `42` |
| Subscription type | `subscription` (single product) |
| Delivery index being paid | `3` |
| Total charge (product + shipping + tax for delivery #3) | `$35.50` |
| Shipping service | `express` |
| Shipping per delivery (cents, presentment) | `700` |
| Cart line merchandise | dummy variant `gid://shopify/ProductVariant/99999999999999` |

### Input

```ts
const input = {
  presentmentCurrencyRate: "1.0",

  cart: {
    lines: [
      {
        id: "gid://shopify/CartLine/0",
        quantity: 1,

        // _sb — ABSENT for order-edit lines
        sb: null,

        // _sb_ship — optional; widget may carry shipping context forward
        sbShip: {
          value: JSON.stringify({
            svc: "express",
            ppd: 700
          })
        },

        // _sb_edit — the defining attribute for this code path
        sbEdit: {
          value: JSON.stringify({
            sid: "42",             // subscription_id
            st:  "subscription",   // subscription_type ("subscription" | "bundle")
            di:  "3",              // delivery_index being paid
            ui:  "0",              // update_index — unused for "original"
            lt:  "original",       // link_type
            tc:  "35.50"           // total_charge (what customer pays at checkout)
          })
        },

        selectedProducts: null,

        cost: {
          amountPerQuantity: {
            amount: "35.50",
            currencyCode: "USD"
          }
        },

        merchandise: {
          id: "gid://shopify/ProductVariant/99999999999999",

          // plansConfig is irrelevant on order-edit lines; transform never reads it
          plansConfig: null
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

### Pipeline trace

| Step | Function | Value |
|---|---|---|
| Parse `_sb_edit` | `parseSbEdit` | `{ sid: "42", st: "subscription", di: "3", ui: "0", lt: "original", tc: "35.50" }` |
| Parse `_sb_ship` | `parseSbShip` | `{ svc: "express", ppd: 700 }` |
| `totalCharge` | `parseFloat(sbEdit.tc)` | `35.50` |
| `isOriginalPayment` | `linkType === "original"` | `true` |
| Output title | ternary on `isOriginalPayment` | `"Subscription Payment"` |
| Output `quantity` | hardcoded | `1` |
| Output `price` | `totalCharge.toFixed(2)` | `"35.50"` |
| Output `merchandiseId` | `line.merchandise.id` (passed through `toVariantGid`) | `gid://shopify/ProductVariant/99999999999999` |
| Mark line as processed | `processedOrderEditLines.add(line.id)` | subscription loop skips this line |

### Output

```ts
{
  operations: [
    {
      lineExpand: {
        cartLineId: "gid://shopify/CartLine/0",
        title: "Subscription Payment",
        expandedCartItems: [
          {
            merchandiseId: "gid://shopify/ProductVariant/99999999999999",
            quantity: 1,
            price: { adjustment: { fixedPricePerUnit: { amount: "35.50" } } },
            attributes: [
              { key: "_sb_order_edit",    value: "true" },
              { key: "_subscription_id",  value: "42" },
              { key: "_subscription_type", value: "subscription" },
              { key: "_delivery_index",   value: "3" },
              { key: "_update_index",     value: "0" },
              { key: "_link_type",        value: "original" },
              { key: "_total_charge",     value: "35.5" },
              { key: "Info",              value: "Order #3" },              // emitted because isOriginalPayment
              { key: "_sb_shipping_service",       value: "express" },
              { key: "_sb_shipping_per_delivery",  value: "700" }            // raw cents from sbShip.ppd, NOT re-rounded
            ]
          }
        ]
      }
    }
  ]
}
```

---

## Scenario B — Subscription edit (delta payment for a modified delivery)

Customer already edited delivery #3 of subscription 42 through the portal (swapped a variant for a pricier one). The edit needs an extra $12.00 charge, so the portal produced a payment-link cart with `_sb_edit: { lt: "modified", di: 3, ui: 2, tc: 12.00, … }`.

| Parameter | Value |
|---|---|
| Subscription ID | `42` |
| Subscription type | `subscription` |
| Delivery index edited | `3` |
| Update index (which edit on delivery #3 this payment resolves) | `2` |
| Total charge (delta only) | `$12.00` |
| `_sb_ship` | absent (no shipping delta for this edit) |
| Cart line merchandise | dummy variant `gid://shopify/ProductVariant/99999999999999` |

### Input

```ts
const input = {
  presentmentCurrencyRate: "1.0",

  cart: {
    lines: [
      {
        id: "gid://shopify/CartLine/0",
        quantity: 1,

        sb: null,
        sbShip: null,              // no shipping context for this edit

        sbEdit: {
          value: JSON.stringify({
            sid: "42",
            st:  "subscription",
            di:  "3",
            ui:  "2",              // the 2nd edit-update on delivery #3
            lt:  "modified",       // link_type — the key differentiator
            tc:  "12.00"
          })
        },

        selectedProducts: null,

        cost: {
          amountPerQuantity: {
            amount: "12.00",
            currencyCode: "USD"
          }
        },

        merchandise: {
          id: "gid://shopify/ProductVariant/99999999999999",
          plansConfig: null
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

### Pipeline trace

| Step | Function | Value |
|---|---|---|
| Parse `_sb_edit` | `parseSbEdit` | `{ sid: "42", st: "subscription", di: "3", ui: "2", lt: "modified", tc: "12.00" }` |
| Parse `_sb_ship` | `parseSbShip` | `null` |
| `totalCharge` | `parseFloat(sbEdit.tc)` | `12.00` |
| `isOriginalPayment` | `linkType === "original"` | **`false`** |
| Output title | ternary on `isOriginalPayment` | `"Subscription Edit"` |
| `Info` attribute | only emitted when `isOriginalPayment` | **omitted** |
| Shipping attributes | `sbShip` is null | **omitted** |

### Output

```ts
{
  operations: [
    {
      lineExpand: {
        cartLineId: "gid://shopify/CartLine/0",
        title: "Subscription Edit",
        expandedCartItems: [
          {
            merchandiseId: "gid://shopify/ProductVariant/99999999999999",
            quantity: 1,
            price: { adjustment: { fixedPricePerUnit: { amount: "12.00" } } },
            attributes: [
              { key: "_sb_order_edit",     value: "true" },
              { key: "_subscription_id",   value: "42" },
              { key: "_subscription_type", value: "subscription" },
              { key: "_delivery_index",    value: "3" },
              { key: "_update_index",      value: "2" },
              { key: "_link_type",         value: "modified" },
              { key: "_total_charge",      value: "12" }
              // Info omitted (isOriginalPayment === false)
              // _sb_shipping_service / _sb_shipping_per_delivery omitted (sbShip === null)
            ]
          }
        ]
      }
    }
  ]
}
```

---

## Field notes

- **Detection** — `run()` scans every cart line for `_sb_edit` first, dispatches each matching line to `buildOrderEditExpandOperation`, and marks the line id in `processedOrderEditLines`. The second loop (subscription detection) then skips those lines, so a single cart line is never double-processed. Carts *can* mix edit lines and subscription lines across different lines, but not on the same line.
- **`_sb_edit` JSON keys** — `sid` subscription_id, `st` subscription_type (`"subscription"` or `"bundle"`), `di` delivery_index, `ui` update_index, `lt` link_type (`"original"` or `"modified"`), `tc` total_charge (decimal dollars, presentment currency). All values arrive as strings.
- **`_total_charge` value rendering** — `totalCharge.toString()` drops trailing zeros: `35.50 → "35.5"`, `12.00 → "12"`. The webhook's `parseFloat` on the receiving side handles both shapes fine, but it's worth knowing if you're eyeballing the attribute in a cart UI.
- **`merchandiseId` passes through `toVariantGid`** — `buildExpandedItem` wraps bare numeric IDs with the `gid://shopify/ProductVariant/` prefix if needed. Since the portal already emits GIDs, it's a no-op here.
- **`_sb_shipping_per_delivery` raw cents** — on the edit path, it's emitted as `String(sbShip.ppd)` directly, **without** the `Math.round(shopShipping * 100)` transform used on subscription lines. So whatever the portal put in `sbShip.ppd` (presentment cents) flows through byte-for-byte. The subscription bundle/single paths convert shop-currency values to cents; the edit path assumes the portal has already done that math.
- **No `plansConfig` dependency** — the edit path never reads the `plans_config` metafield. The plan details (frequency, duration, discount) are already baked into the subscription record that the webhook will update; the cart transform only needs to wire the charge amount onto a valid cart line.
- **`_subscription_type` tells the webhook which table to update** — `"subscription"` → `subscriptionDetailsTable`, `"bundle"` → `bundleDetailsTable`. Both paths are supported by `completePaygPayment` and `completeSubscriptionEdit`.
- **`_update_index` semantics** — only meaningful when `lt === "modified"`. The webhook reads `timeline[di].updates[ui]` to find the specific edit this payment closes out. For `lt === "original"`, `ui` is typically `"0"` and ignored.
- **Webhook routing** — the `orders/create` webhook detects these lines by `_sb_order_edit: "true"` and branches on `_link_type`:
  - `"original"` → `completePaygPayment(subscriptionId, subscriptionType, deliveryIndex, totalCharge, …)` — flips `timeline[di].first_payment` to `true`, destroys pending PAYG reminder jobs, schedules the delivery job.
  - `"modified"` → `completeSubscriptionEdit(subscriptionId, subscriptionType, deliveryIndex, updateIndex, totalCharge, …)` — marks the edit in `timeline[di].updates[ui]` as completed.
- **No interaction with the standardisation changes** — `buildOrderEditExpandOperation` was only touched to rename the output key `expand → lineExpand` during the 2026-04 API bump. Its input parsing, attribute set, and webhook contract are unchanged by the PAYG-dummy-line standardisation.
