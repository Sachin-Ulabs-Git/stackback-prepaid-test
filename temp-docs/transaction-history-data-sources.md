# Transaction History — Data Sources Analysis

**Goal:** produce a chronological `transactions[]` array for a given subscription. Each transaction = one real payment event with one or more "action" line items.

## Target shape (what the UI needs)

```
{
  id: string;
  date: ISO8601;
  orderId: string;            // e.g. "#1234"
  amount: number;             // gross charge
  currency: string;
  status: "paid" | "pending" | "refunded";
  type: "contract_purchase" | "payg_renewal" | "edit_transaction";
  actions: Array<{
    type: "subscription_purchase" | "onetime_purchase" | "bundle_subscription"
        | "bundle_onetime"      | "payg_renewal"        | "swap"
        | "add_item"            | "remove_item"         | "quantity_change";
    detail: string;
  }>;
}
```

---

## How edit + PAYG payments actually work (the flow)

There are **no draft orders** for edits or renewals. Both go through normal Shopify orders:

1. Client generates a **cart permalink** via `createOrderEditCartLink` (`app/utils/order-edit-cart.ts`). The line item is a single dummy variant (`dummyVariantId` / `order_edits_variant_id`) priced at the total charge, with custom properties that identify the subscription:
   - `_sb_order_edit: "true"`
   - `_link_type: "modified"` (edit) or `"original"` (PAYG renewal)
   - `_subscription_id`, `_subscription_type`, `_delivery_index`, `_update_index`, `_total_charge`

2. Customer completes checkout → real Shopify order is created → `orders/create` webhook fires (`app/routes/webhooks.app.orders-create.tsx:980-1031`).

3. Webhook inspects line-item props. If `_sb_order_edit === "true"`:
   - `_link_type === "original"` → `completePaygPayment(...)` — the PAYG renewal path.
   - `_link_type === "modified"` → `completeSubscriptionEdit(...)` — the edit path.

4. Both handlers stamp the resulting order name / id back into the timeline JSON:
   - **`completePaygPayment` writes to the timeline ENTRY:** `entry.payment_order_id`, `entry.payment_order_name`, `entry.payment_completed_at`, `entry.first_payment = true`. (`webhooks.app.orders-create.tsx:266-273`)
   - **`completeSubscriptionEdit` writes to the UPDATE OBJECT inside the entry:** `update.order_id`, `update.order_name`, `update.payment_completed_at`, `update.payment_status = "completed"`. (`app/utils/subscription-edit-processor.ts:106-115`)

That answers where the order names live — **every payment stream already has its order name stored in the timeline JSON** and can be read without any extra Shopify API call.

---

## Three transaction streams

### Stream 1 — Contract purchase (exactly 1 row)

The order that created the subscription.

- DB: `subscriptionDetailsTable.parent_order_id` / `bundleDetailsTable.parent_order_id`.
- For PREPAID: this order charged for ALL deliveries upfront → amount = total contract value (sum of `timeline[*].totalAmount`).
- For PAYG: this order charged for delivery #1 only → amount = `timeline[firstIdx].totalAmount`.
- Date, order name, financial status → Shopify Admin `node(id)` GraphQL fetch (one call per page load).

Actions:
- Single-product sub → `{ type: "subscription_purchase", detail: "{plan title}" }`.
- Bundle sub → `{ type: "bundle_subscription", detail: "{bundle title}" }`.

### Stream 2 — PAYG renewals (0..N rows)

Timeline entries that completed a PAYG payment AFTER the contract delivery.

- Filter: `entry && entry.payment_method === "pay_as_you_go" && entry.payment_order_name && entry.deliveryNumber > 1`. (The contract payment also sets `payment_order_name` on delivery #1, so we exclude that one here — it's Stream 1.)
- Amount: `entry.totalAmount` (or summed breakdown).
- Date: `entry.payment_completed_at`.
- Order name: `entry.payment_order_name`.
- Order id: `entry.payment_order_id`.
- Status: always `"paid"` (if the field is set, the webhook fired = money moved).

Actions: single `{ type: "payg_renewal", detail: "Delivery #N renewed" }`.

### Stream 3 — Edit transactions (0..N rows, from any delivery)

Walk `timeline[i].updates[]` across the whole timeline.

- For each update:
  - `payment_status === "completed"` → `status: "paid"`.
  - `payment_status === "pending"` or `"pending_refund"` → `status: "pending"`.
- Amount: `update.total_charge`.
- Date: `update.payment_completed_at` (for completed) / `update.last_modified` (for pending).
- Order name: `update.order_name` (only set when completed).
- Order id: `update.order_id`.

**Change-type → UI action-type mapping:**

| `change.type`           | UI action.type      | Detail example                                        |
|-------------------------|---------------------|-------------------------------------------------------|
| `product_swap`          | `swap`              | `{from.title} → {to.title}`                           |
| `bundle_product_swap`   | `swap`              | `{from.title} → {to.title}` (inside bundle)           |
| `add_products`          | `add_item`          | `Added {products.map(p => p.title).join(", ")}`       |
| `remove_products`       | `remove_item`       | `Removed {products.map(p => p.title).join(", ")}`     |
| `quantity_change`       | `quantity_change`   | `{title}: {from_quantity} → {to_quantity}`            |
| `add_freebies`          | `add_item`          | `Freebie: {title}` (tag the row differently if wanted) |
| `remove_freebies`       | `remove_item`       |                                                       |
| `shipping_change`       | *skip in actions*   | folded into total_charge                              |
| `tax_change`            | *skip in actions*   | folded into total_charge                              |

(Change shapes confirmed in `app/utils/subscription-edit-processor.ts:400-539`.)

---

## Chronological merge

Concat all three streams → sort descending by date → return. UI shows top 3, "Show All N" expands.

---

## Data needs summary

| Data | Source | Cost |
|---|---|---|
| Contract order date + order name + financial status | Shopify Admin GraphQL `node($parent_order_id)` | **1** admin query per page load |
| Contract products + amount | `timeline[firstIdx].products` + `summary` (already enriched in the detail endpoint) | free |
| PAYG renewals (date, name, amount, action) | timeline entry fields (`payment_order_name`, `payment_completed_at`, `totalAmount`) | free |
| Edit transactions (date, name, amount, actions) | `timeline[i].updates[]` fields (`order_name`, `payment_completed_at`, `total_charge`, `changes[]`) | free |

One extra Shopify call per page load — acceptable. Could later be skipped by caching the contract order metadata onto the subscription record at creation time, but that's a followup.

---

## Remaining open questions

1. **Refunds in `updates[]`.** I've seen `payment_status: "pending" | "pending_refund" | "completed"` in the codebase. Is `"refunded"` a real terminal state (e.g. after a removal-with-refund edit settles), or are refunds not materialized as distinct updates yet? If refunds aren't yet modeled, we render `"refunded"` only when we see a negative `total_charge` on a `completed` update, treating the value as a refund. Need you to confirm the state machine.
2. **Cart-sibling one-time items at contract purchase.** Orders that created the sub may also have had one-time cart items (spec covers `onetime_purchase` / `bundle_onetime` action types). Do we include these as extra action rows on the contract transaction, or keep v1 scoped to the subscription's own items?
3. **Amount display.** Use `total_charge` / `totalAmount` (the customer-charged amount, post-tax, post-shipping) across all three streams — confirm?

## Proposed implementation sequence (single pass)

1. New service fn `fetchSubscriptionTransactions(shop, record, type, timeline)` in `app/services/portal-subscriptions.server.ts` (or inline in app_proxy for now). One Admin GraphQL for the contract order; rest from memory.
2. New endpoint branch `GET /api/subscription/:type/:id/transactions` in `app_proxy.$.tsx`.
3. New api client method `api.getSubscriptionTransactions(type, id)`.
4. New component `TransactionHistorySection.tsx` + `.module.css` in `templates/modern/`.
5. Wire into `ModernDetails.tsx` between past deliveries and `InfoSection`.
