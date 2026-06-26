// app/services/plan-suggestor/order-bulk-fetch.server.ts
//
// Step 1 of the Plan Suggestor: pull a shop's recent paid-order history out of
// Shopify via a Bulk Operation (bulkOperationRunQuery). Bulk traversal is free
// against the GraphQL rate limit and returns a streamable JSONL file, which is
// the lightest way to export large order histories. See
// temp-docs/plan-suggestor-breakdown.md for the bigger picture.
//
// API version 2025-10: poll via `currentBulkOperation`; one bulk op per shop at
// a time.

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import { eq } from "drizzle-orm";
import { db } from "../../db.server";
import { planSuggestorDatasetTable } from "../../../drizzle/schema";

type Admin = AdminApiContext["admin"];

// Trailing window to export. Single knob — change here when the window is
// finalised. (3 months to start.)
export const LOOKBACK_MONTHS = 3;

// ===== Shapes returned to callers =====
export type RawLineItem = {
  quantity: number;
  productId: string | null;
  productTitle: string | null;
  variantId: string | null;
  compareAtPrice: number | null; // current variant compare-at; null if missing/deleted
  unitPrice: number | null; // originalUnitPrice at order time
  currency: string | null;
};

export type RawOrder = {
  id: string;
  name: string;
  createdAt: string;
  customerId: string | null;
  customerEmail: string | null;
  lineItems: RawLineItem[];
};

export type BulkStatus = {
  id: string | null;
  status: string | null; // CREATED | RUNNING | COMPLETED | FAILED | CANCELED ...
  errorCode: string | null;
  objectCount: string | null;
  url: string | null;
  createdAt: string | null;
  completedAt: string | null;
};

export type OrderSummary = {
  totalOrders: number;
  totalLineItems: number;
  uniqueCustomers: number;
  avgItemsPerOrder: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
};

// ===== Window =====
export function computeCutoffDate(months = LOOKBACK_MONTHS): string {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

// ===== Submit =====
// Wraps the orders query in a bulkOperationRunQuery mutation. The inner query
// uses NO `first:` args — bulk auto-paginates, and nested connections (lineItems)
// are emitted as separate JSONL lines linked by `__parentId`.
export async function startOrderBulkExport(
  admin: Admin,
): Promise<{ ok: boolean; bulkOperation?: { id: string; status: string }; userErrors?: { field: string[] | null; message: string }[]; error?: string }> {
  const cutoff = computeCutoffDate();

  const mutation = `#graphql
    mutation {
      bulkOperationRunQuery(
        query: """
        {
          orders(query: "financial_status:paid AND created_at:>=${cutoff}") {
            edges {
              node {
                id
                name
                createdAt
                customer { id email }
                lineItems {
                  edges {
                    node {
                      quantity
                      product { id title }
                      variant { id compareAtPrice }
                      originalUnitPriceSet { shopMoney { amount currencyCode } }
                    }
                  }
                }
              }
            }
          }
        }
        """
      ) {
        bulkOperation { id status }
        userErrors { field message }
      }
    }`;

  const res = await admin.graphql(mutation);
  const body = await res.json();
  const payload = body?.data?.bulkOperationRunQuery;

  if (payload?.userErrors?.length) {
    return { ok: false, userErrors: payload.userErrors };
  }
  if (!payload?.bulkOperation) {
    return { ok: false, error: "No bulkOperation returned" };
  }
  return { ok: true, bulkOperation: payload.bulkOperation };
}

// ===== Poll =====
export async function pollOrderBulkExport(admin: Admin): Promise<BulkStatus | null> {
  const res = await admin.graphql(`#graphql
    query {
      currentBulkOperation(type: QUERY) {
        id
        status
        errorCode
        objectCount
        url
        createdAt
        completedAt
      }
    }`);
  const body = await res.json();
  const op = body?.data?.currentBulkOperation;
  if (!op) return null;
  return {
    id: op.id ?? null,
    status: op.status ?? null,
    errorCode: op.errorCode ?? null,
    objectCount: op.objectCount ?? null,
    url: op.url ?? null,
    createdAt: op.createdAt ?? null,
    completedAt: op.completedAt ?? null,
  };
}

// ===== Download + parse JSONL =====
// The signed URL is public (no auth). Each line is one JSON node: order lines
// have an `/Order/` id and no `__parentId`; line-item lines carry `__parentId`
// = their order's GID. `customer`/`product`/`variant` are one-to-one objects so
// they stay inline on their line.
export async function downloadAndParseBulkJsonl(url: string): Promise<RawOrder[]> {
  const text = await downloadBulkJsonl(url);
  return parseBulkJsonl(text);
}

// Fetch the raw JSONL text from the signed bulk-result URL (public, no auth).
export async function downloadBulkJsonl(url: string): Promise<string> {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Failed to download bulk result (${resp.status})`);
  }
  return resp.text();
}

// Pure: reassemble JSONL text into RawOrder[]. Order lines have an `/Order/` id
// and no `__parentId`; line-item lines carry `__parentId` = their order's GID.
export function parseBulkJsonl(text: string): RawOrder[] {
  const orders = new Map<string, RawOrder>();
  const getOrInit = (id: string): RawOrder => {
    let o = orders.get(id);
    if (!o) {
      o = { id, name: "", createdAt: "", customerId: null, customerEmail: null, lineItems: [] };
      orders.set(id, o);
    }
    return o;
  };

  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let obj: any;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue; // skip any malformed line rather than abort the whole parse
    }

    if (obj.__parentId) {
      // line item
      const o = getOrInit(obj.__parentId);
      const amount = obj.originalUnitPriceSet?.shopMoney?.amount;
      const compareAt = obj.variant?.compareAtPrice;
      o.lineItems.push({
        quantity: typeof obj.quantity === "number" ? obj.quantity : Number(obj.quantity) || 0,
        productId: obj.product?.id ?? null,
        productTitle: obj.product?.title ?? null,
        variantId: obj.variant?.id ?? null,
        compareAtPrice: compareAt != null ? Number(compareAt) : null,
        unitPrice: amount != null ? Number(amount) : null,
        currency: obj.originalUnitPriceSet?.shopMoney?.currencyCode ?? null,
      });
    } else if (typeof obj.id === "string" && obj.id.includes("/Order/")) {
      const o = getOrInit(obj.id);
      o.name = obj.name ?? "";
      o.createdAt = obj.createdAt ?? "";
      o.customerId = obj.customer?.id ?? null;
      o.customerEmail = obj.customer?.email ?? null;
    }
  }

  return Array.from(orders.values());
}

// ===== Summary (the skill's Step-1 validation outputs) =====
export function summarizeOrders(orders: RawOrder[]): OrderSummary {
  const totalOrders = orders.length;
  let totalLineItems = 0;
  const customers = new Set<string>();
  let firstOrderAt: string | null = null;
  let lastOrderAt: string | null = null;

  for (const o of orders) {
    totalLineItems += o.lineItems.length;
    const key = o.customerId || o.customerEmail;
    if (key) customers.add(key);
    if (o.createdAt) {
      if (!firstOrderAt || o.createdAt < firstOrderAt) firstOrderAt = o.createdAt;
      if (!lastOrderAt || o.createdAt > lastOrderAt) lastOrderAt = o.createdAt;
    }
  }

  return {
    totalOrders,
    totalLineItems,
    uniqueCustomers: customers.size,
    avgItemsPerOrder: totalOrders ? Number((totalLineItems / totalOrders).toFixed(2)) : 0,
    firstOrderAt,
    lastOrderAt,
  };
}

// ===== Analysis: orders per (product, variant) =====
// For each product+variant pair, the number of DISTINCT orders containing it.
// A variant counts once per order even if it appears on multiple line items
// (bundle lines, re-adds). product:null lines are skipped; variantId may be
// null → "—" bucket under that product.
export type ProductVariantOrders = {
  productId: string;
  productTitle: string | null;
  variantId: string | null;
  orders: number;
};

export function ordersPerProductVariant(orders: RawOrder[]): ProductVariantOrders[] {
  const counts = new Map<string, number>();
  const meta = new Map<string, { productId: string; productTitle: string | null; variantId: string | null }>();

  for (const order of orders) {
    const seen = new Set<string>();
    for (const li of order.lineItems) {
      if (!li.productId) continue;
      const key = `${li.productId}::${li.variantId ?? "—"}`;
      if (seen.has(key)) continue; // dedupe → counts once per order
      seen.add(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (!meta.has(key)) {
        meta.set(key, { productId: li.productId, productTitle: li.productTitle, variantId: li.variantId });
      }
    }
  }

  return Array.from(counts.entries())
    .map(([key, orders]) => ({ ...meta.get(key)!, orders }))
    .sort((a, b) => b.orders - a.orders);
}

// ===== Analysis: repeat rate by product =====
// repeat rate % = customers who bought the product in >=2 distinct orders /
// total customers who bought it. Buyer key = customer.id; quantity is irrelevant
// (qty 5 in one order is still one order). product:null lines and orders with no
// customerId are skipped. Product grain (not variant) so a customer rebuying a
// different variant of the same product still counts as repeat demand.
export type ProductRepeat = {
  productId: string;
  productTitle: string | null;
  totalBuyers: number;
  repeatBuyers: number;
  repeatRate: number; // percentage, 1 dp
};

export function repeatRateByProduct(orders: RawOrder[]): ProductRepeat[] {
  const byProduct = new Map<string, Map<string, Set<string>>>(); // productId -> customerId -> set(orderId)
  const titles = new Map<string, string | null>();

  for (const order of orders) {
    if (!order.customerId) continue;
    for (const li of order.lineItems) {
      if (!li.productId) continue;
      let buyers = byProduct.get(li.productId);
      if (!buyers) {
        buyers = new Map<string, Set<string>>();
        byProduct.set(li.productId, buyers);
        titles.set(li.productId, li.productTitle);
      }
      let ordersForBuyer = buyers.get(order.customerId);
      if (!ordersForBuyer) {
        ordersForBuyer = new Set<string>();
        buyers.set(order.customerId, ordersForBuyer);
      }
      ordersForBuyer.add(order.id);
    }
  }

  const rows: ProductRepeat[] = [];
  for (const [productId, buyers] of byProduct) {
    const totalBuyers = buyers.size;
    let repeatBuyers = 0;
    for (const orderSet of buyers.values()) {
      if (orderSet.size >= 2) repeatBuyers++;
    }
    const repeatRate = totalBuyers ? Number(((repeatBuyers / totalBuyers) * 100).toFixed(1)) : 0;
    rows.push({ productId, productTitle: titles.get(productId) ?? null, totalBuyers, repeatBuyers, repeatRate });
  }

  return rows.sort((a, b) => b.repeatRate - a.repeatRate || b.totalBuyers - a.totalBuyers);
}

// ===== Analysis: average reorder gap per (product, variant) =====
// For each variant, the mean number of days between consecutive orders of that
// variant by the same customer. Built per (variant, customer): collect distinct
// orders (deduped) with their dates; for customers with >=2 orders, take the
// day-gaps between consecutive orders; average all gaps across the variant's
// repeat customers. Variant grain (matches the orders metric); product:null
// lines and orders without a customerId/createdAt are skipped.
export type VariantGap = {
  productId: string;
  productTitle: string | null;
  variantId: string | null;
  customersWithGap: number; // customers who bought this variant in >=2 orders
  gapCount: number; // total consecutive-order intervals counted
  avgGapDays: number | null; // null when no customer reordered this variant
};

const DAY_MS = 1000 * 60 * 60 * 24;

export function avgGapByVariant(orders: RawOrder[]): VariantGap[] {
  // key -> { meta, customers: customerId -> (orderId -> createdAt ms) }
  const byKey = new Map<
    string,
    { productId: string; productTitle: string | null; variantId: string | null; customers: Map<string, Map<string, number>> }
  >();

  for (const order of orders) {
    if (!order.customerId || !order.createdAt) continue;
    const t = new Date(order.createdAt).getTime();
    if (Number.isNaN(t)) continue;

    for (const li of order.lineItems) {
      if (!li.productId) continue;
      const key = `${li.productId}::${li.variantId ?? "—"}`;
      let entry = byKey.get(key);
      if (!entry) {
        entry = { productId: li.productId, productTitle: li.productTitle, variantId: li.variantId, customers: new Map() };
        byKey.set(key, entry);
      }
      let orderDates = entry.customers.get(order.customerId);
      if (!orderDates) {
        orderDates = new Map();
        entry.customers.set(order.customerId, orderDates);
      }
      orderDates.set(order.id, t); // dedupe: one date per distinct order
    }
  }

  const rows: VariantGap[] = [];
  for (const entry of byKey.values()) {
    const gaps: number[] = [];
    let customersWithGap = 0;

    for (const orderDates of entry.customers.values()) {
      if (orderDates.size < 2) continue;
      customersWithGap++;
      const sorted = Array.from(orderDates.values()).sort((a, b) => a - b);
      for (let i = 1; i < sorted.length; i++) {
        gaps.push((sorted[i] - sorted[i - 1]) / DAY_MS);
      }
    }

    const avgGapDays = gaps.length ? Number((gaps.reduce((s, g) => s + g, 0) / gaps.length).toFixed(1)) : null;
    rows.push({
      productId: entry.productId,
      productTitle: entry.productTitle,
      variantId: entry.variantId,
      customersWithGap,
      gapCount: gaps.length,
      avgGapDays,
    });
  }

  // Variants with a real gap first (ascending = more frequent reorder), nulls last.
  return rows.sort((a, b) => {
    if (a.avgGapDays == null && b.avgGapDays == null) return 0;
    if (a.avgGapDays == null) return 1;
    if (b.avgGapDays == null) return -1;
    return a.avgGapDays - b.avgGapDays;
  });
}

// ===== Persistence (wrapped-blob store, one row per shop) =====
export type StoredDataset = {
  fetchedAt: Date;
  lookbackMonths: number;
  orderCount: number;
  payload: RawOrder[];
};

// Upsert the parsed dataset for a shop. Overwrites the previous snapshot.
export async function saveDataset(shop: string, orders: RawOrder[], lookbackMonths: number): Promise<void> {
  const row = {
    shop,
    fetchedAt: new Date(),
    lookbackMonths,
    orderCount: orders.length,
    payload: orders,
  };
  await db
    .insert(planSuggestorDatasetTable)
    .values(row)
    .onConflictDoUpdate({
      target: planSuggestorDatasetTable.shop,
      set: {
        fetchedAt: row.fetchedAt,
        lookbackMonths: row.lookbackMonths,
        orderCount: row.orderCount,
        payload: row.payload,
      },
    });
}

export async function loadDataset(shop: string): Promise<StoredDataset | null> {
  const [row] = await db
    .select()
    .from(planSuggestorDatasetTable)
    .where(eq(planSuggestorDatasetTable.shop, shop))
    .limit(1);
  if (!row) return null;
  return {
    fetchedAt: row.fetchedAt,
    lookbackMonths: row.lookbackMonths,
    orderCount: row.orderCount,
    payload: (row.payload as RawOrder[]) ?? [],
  };
}
