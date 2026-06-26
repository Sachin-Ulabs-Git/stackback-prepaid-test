/**
 * Derives the transaction history for one subscription: every time we charged
 * (or refunded) the customer's card against this subscription, merged from
 * three streams and sorted newest-first.
 *
 * Streams:
 *   1. Contract purchase  — the one Shopify order that created the subscription
 *      (record.parent_order_id). Fetched via Admin GraphQL for date + name.
 *   2. PAYG renewals      — timeline entries with payment_order_name set,
 *      after the contract delivery.
 *   3. Edit transactions  — timeline[i].updates[] entries in any state
 *      (completed / pending / pending_refund). Refunds are `completed` with
 *      negative total_charge.
 *
 * All order identifiers come from the timeline JSON — no extra Shopify calls
 * for streams 2 and 3. Stream 1 needs one `node(id)` lookup.
 */

import { unauthenticated } from "../shopify.server";

export type TxActionType =
  | "subscription_purchase"
  | "onetime_purchase"
  | "bundle_subscription"
  | "bundle_onetime"
  | "payg_renewal"
  | "swap"
  | "add_item"
  | "remove_item"
  | "quantity_change";

export interface TxAction {
  type: TxActionType;
  detail: string;
}

export type TxType = "contract_purchase" | "payg_renewal" | "edit_transaction";
export type TxStatus = "paid" | "pending" | "refunded";

export interface Transaction {
  id: string;
  date: string;
  orderId: string;
  amount: number;
  currency: string;
  status: TxStatus;
  type: TxType;
  actions: TxAction[];
}

export async function fetchSubscriptionTransactions(
  shop: string,
  record: { id: number; parent_order_id: string | null },
  type: "subscription" | "bundle",
  timeline: any[],
  planTitle: string,
  currency: string,
): Promise<Transaction[]> {
  const transactions: Transaction[] = [];
  const entries = timeline
    .map((e, idx) => (e ? { entry: e, idx } : null))
    .filter(Boolean) as { entry: any; idx: number }[];
  const firstIdx = entries[0]?.idx;
  const firstEntry = entries[0]?.entry;

  // ── Stream 1: Contract purchase ─────────────────────────────────────────
  // parent_order_id is stored as a raw numeric id (e.g. "7377411703080"),
  // not a GID — Shopify's Node interface needs the fully-qualified form.
  const rawOrderId = record.parent_order_id;
  const contractOrderGid = rawOrderId
    ? String(rawOrderId).startsWith("gid://")
      ? String(rawOrderId)
      : `gid://shopify/Order/${rawOrderId}`
    : null;
  if (contractOrderGid && firstEntry) {
    try {
      const { admin } = await unauthenticated.admin(shop);
      const res = await admin.graphql(
        `#graphql
        query GetContractOrder($id: ID!) {
          node(id: $id) {
            ... on Order {
              id
              name
              processedAt
              createdAt
              displayFinancialStatus
            }
          }
        }`,
        { variables: { id: contractOrderGid } },
      );
      const data = await res.json();
      const order = data?.data?.node;
      if (order) {
        const isPrepaid = firstEntry.payment_method !== "pay_as_you_go";
        // Prepaid contract paid for all deliveries upfront. PAYG contract paid
        // for delivery #1 only.
        const contractAmount = isPrepaid
          ? timeline
              .filter((e) => e)
              .reduce((s, e) => s + (parseFloat(e.totalAmount) || 0), 0)
          : parseFloat(firstEntry.totalAmount || "0");

        const actionType: TxActionType =
          type === "bundle" ? "bundle_subscription" : "subscription_purchase";
        const actionDetail =
          planTitle || (type === "bundle" ? "Bundle subscription" : "Subscription");

        transactions.push({
          id: `contract-${record.id}`,
          date: order.processedAt || order.createdAt || firstEntry.datetime || "",
          orderId: order.name || "",
          amount: contractAmount,
          currency,
          status: "paid",
          type: "contract_purchase",
          actions: [{ type: actionType, detail: actionDetail }],
        });
      }
    } catch (e) {
      console.error("[fetchSubscriptionTransactions] contract order fetch failed:", e);
    }
  }

  // ── Stream 2: PAYG renewals ─────────────────────────────────────────────
  for (const { entry, idx } of entries) {
    if (idx === firstIdx) continue; // first delivery = contract, not renewal
    if (entry.payment_method !== "pay_as_you_go") continue;
    if (!entry.payment_order_name) continue;
    const deliveryNumber = entry.deliveryNumber || idx;
    transactions.push({
      id: `renewal-${idx}`,
      date: entry.payment_completed_at || entry.processedAt || entry.datetime || "",
      orderId: entry.payment_order_name,
      amount: parseFloat(entry.totalAmount) || 0,
      currency,
      status: "paid",
      type: "payg_renewal",
      actions: [{ type: "payg_renewal", detail: `Delivery #${deliveryNumber} renewed` }],
    });
  }

  // ── Stream 3: Edit transactions ─────────────────────────────────────────
  for (const { entry, idx } of entries) {
    const updates = entry.updates || [];
    for (let uIdx = 0; uIdx < updates.length; uIdx++) {
      const u = updates[uIdx];
      if (!u) continue;
      const isCompleted = u.payment_status === "completed";
      const isPending =
        u.payment_status === "pending" || u.payment_status === "pending_refund";
      if (!isCompleted && !isPending) continue;

      const totalCharge = parseFloat(u.total_charge) || 0;
      const isRefund = isCompleted && totalCharge < 0;
      const status: TxStatus = isRefund ? "refunded" : isCompleted ? "paid" : "pending";
      const date = u.payment_completed_at || u.last_modified || entry.datetime || "";

      transactions.push({
        id: `edit-${idx}-${uIdx}`,
        date,
        orderId: u.order_name || "",
        amount: totalCharge,
        currency,
        status,
        type: "edit_transaction",
        actions: mapChangesToActions(u.changes || []),
      });
    }
  }

  // Newest first.
  transactions.sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
  return transactions;
}

function mapChangesToActions(changes: any[]): TxAction[] {
  const actions: TxAction[] = [];
  for (const c of changes) {
    switch (c.type) {
      case "product_swap":
      case "bundle_product_swap":
        actions.push({
          type: "swap",
          detail: `${c.from_product?.title || "?"} → ${c.to_product?.title || "?"}`,
        });
        break;
      case "add_products": {
        const titles = (c.products || [])
          .map((p: any) => p.title)
          .filter(Boolean);
        if (titles.length) {
          actions.push({
            type: "add_item",
            detail: `Added ${titles.join(", ")}`,
          });
        }
        break;
      }
      case "remove_products": {
        const titles = (c.products || [])
          .map((p: any) => p.title)
          .filter(Boolean);
        if (titles.length) {
          actions.push({
            type: "remove_item",
            detail: `Removed ${titles.join(", ")}`,
          });
        }
        break;
      }
      case "quantity_change": {
        for (const p of c.products || []) {
          actions.push({
            type: "quantity_change",
            detail: `${p.title}: ${p.from_quantity} → ${p.to_quantity}`,
          });
        }
        break;
      }
      case "add_freebies": {
        const titles = (c.freebies || [])
          .map((f: any) => f.title)
          .filter(Boolean);
        if (titles.length) {
          actions.push({
            type: "add_item",
            detail: `Freebie: ${titles.join(", ")}`,
          });
        }
        break;
      }
      case "remove_freebies":
        if ((c.freebieIds || []).length) {
          actions.push({ type: "remove_item", detail: "Removed freebies" });
        }
        break;
      // shipping_change / tax_change intentionally skipped — they're folded
      // into total_charge and the action list should stay about product-level
      // edits only.
    }
  }
  return actions;
}
