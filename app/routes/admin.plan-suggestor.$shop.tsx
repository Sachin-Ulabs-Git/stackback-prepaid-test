// app/routes/admin.plan-suggestor.$shop.tsx
// Plan Suggestor — step 1: pull a shop's recent paid-order history via a Shopify
// Bulk Operation and show an acquisition summary. The analysis pipeline + .xlsx
// output come later. See temp-docs/plan-suggestor-breakdown.md.

import { json } from "@remix-run/node";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher, Link } from "@remix-run/react";
import { useEffect, useRef } from "react";
import { requireAdmin } from "../lib/require-admin.server";
import { unauthenticated } from "../shopify.server";
import {
  startOrderBulkExport,
  pollOrderBulkExport,
  downloadBulkJsonl,
  parseBulkJsonl,
  saveDataset,
  loadDataset,
  ordersPerProductVariant,
  repeatRateByProduct,
  avgGapByVariant,
  LOOKBACK_MONTHS,
  type BulkStatus,
  type ProductVariantOrders,
  type ProductRepeat,
  type VariantGap,
} from "../services/plan-suggestor/order-bulk-fetch.server";

type StoredMeta = { fetchedAt: string; orderCount: number; lookbackMonths: number };

// ==========================================
// LOADER — resume any in-progress/completed op on load
// ==========================================
export async function loader({ params, request }: LoaderFunctionArgs) {
  await requireAdmin(request);
  const shop = decodeURIComponent(params.shop || "");
  if (!shop) return json({ shop: "", current: null as BulkStatus | null, lookbackMonths: LOOKBACK_MONTHS, stored: null as StoredMeta | null });

  try {
    const { admin } = await unauthenticated.admin(shop);
    const [current, dataset] = await Promise.all([pollOrderBulkExport(admin), loadDataset(shop)]);
    const stored: StoredMeta | null = dataset
      ? { fetchedAt: dataset.fetchedAt.toISOString(), orderCount: dataset.orderCount, lookbackMonths: dataset.lookbackMonths }
      : null;
    return json({ shop, current, lookbackMonths: LOOKBACK_MONTHS, stored });
  } catch (error: any) {
    return json({ shop, current: null as BulkStatus | null, lookbackMonths: LOOKBACK_MONTHS, stored: null as StoredMeta | null, error: error.message });
  }
}

// ==========================================
// ACTION — start / poll the bulk export
// ==========================================
export async function action({ params, request }: ActionFunctionArgs) {
  await requireAdmin(request);
  const shop = decodeURIComponent(params.shop || "");
  if (!shop) return json({ ok: false, error: "Missing shop" });

  const form = await request.formData();
  const actionType = form.get("action");

  try {
    const { admin } = await unauthenticated.admin(shop);

    if (actionType === "start") {
      const result = await startOrderBulkExport(admin);
      // Surface the current op either way so the client can start polling.
      const current = await pollOrderBulkExport(admin);
      return json({ ...result, current });
    }

    if (actionType === "poll") {
      const current = await pollOrderBulkExport(admin);
      if (current?.status === "COMPLETED" && current.url) {
        const jsonl = await downloadBulkJsonl(current.url);
        const orders = parseBulkJsonl(jsonl);
        await saveDataset(shop, orders, LOOKBACK_MONTHS);
        const stored: StoredMeta = { fetchedAt: new Date().toISOString(), orderCount: orders.length, lookbackMonths: LOOKBACK_MONTHS };
        return json({ ok: true, current, jsonl, stored });
      }
      return json({ ok: true, current });
    }

    if (actionType === "analyze") {
      const dataset = await loadDataset(shop);
      if (!dataset) return json({ ok: false, error: "No stored dataset — pull orders first" });
      const rows = ordersPerProductVariant(dataset.payload);
      const repeat = repeatRateByProduct(dataset.payload);
      const gaps = avgGapByVariant(dataset.payload);
      return json({ ok: true, rows, repeat, gaps });
    }

    return json({ ok: false, error: "Invalid action" });
  } catch (error: any) {
    return json({ ok: false, error: error.message });
  }
}

// ==========================================
// STYLES
// ==========================================
const STATUS_COLORS: Record<string, string> = {
  CREATED: "#ffc107",
  RUNNING: "#007bff",
  COMPLETED: "#28a745",
  FAILED: "#dc3545",
  CANCELED: "#6c757d",
  CANCELING: "#6c757d",
  EXPIRED: "#6c757d",
};
const IN_PROGRESS = new Set(["CREATED", "RUNNING"]);

const btn = (bg: string, disabled?: boolean): React.CSSProperties => ({
  background: disabled ? "#adb5bd" : bg,
  color: "white",
  border: "none",
  padding: "9px 16px",
  borderRadius: "6px",
  fontSize: "13px",
  fontWeight: "bold",
  cursor: disabled ? "default" : "pointer",
});
const card: React.CSSProperties = {
  background: "white",
  border: "1px solid #e9ecef",
  borderRadius: "8px",
  padding: "16px",
  marginBottom: "16px",
};
const th: React.CSSProperties = { textAlign: "left", fontSize: "11px", color: "#6c757d", textTransform: "uppercase", padding: "6px 10px", borderBottom: "1px solid #e9ecef" };
const td: React.CSSProperties = { padding: "6px 10px", borderBottom: "1px solid #f1f3f5", fontSize: "12px", verticalAlign: "top" };

function StatusBadge({ status }: { status: string | null }) {
  if (!status) return <span style={{ color: "#adb5bd", fontSize: "12px" }}>No export yet</span>;
  return (
    <span style={{ background: STATUS_COLORS[status] ?? "#868e96", color: "white", padding: "3px 10px", borderRadius: "10px", fontSize: "11px", fontWeight: "bold" }}>
      {status}
    </span>
  );
}

// ==========================================
// COMPONENT
// ==========================================
export default function PlanSuggestorPage() {
  const loaderData = useLoaderData<typeof loader>() as { shop: string; current: BulkStatus | null; lookbackMonths: number; stored: StoredMeta | null; error?: string };
  const fetcher = useFetcher<any>();

  const current: BulkStatus | null = fetcher.data?.current ?? loaderData.current ?? null;
  const status = current?.status ?? null;
  const jsonl: string | undefined = fetcher.data?.jsonl;
  const stored: StoredMeta | null = fetcher.data?.stored ?? loaderData.stored ?? null;
  const rows: ProductVariantOrders[] | undefined = fetcher.data?.rows;
  const repeat: ProductRepeat[] | undefined = fetcher.data?.repeat;
  const gaps: VariantGap[] | undefined = fetcher.data?.gaps;
  const userErrors = fetcher.data?.userErrors as { message: string }[] | undefined;
  const errorMsg = fetcher.data?.error || loaderData.error;

  // Drive the export to a rendered result:
  //  - while RUNNING/CREATED → keep polling every 2.5s
  //  - once COMPLETED but results not yet fetched → fetch them once (handles the
  //    case where completion was first seen by the loader or the start action,
  //    e.g. a small/fast export that finished before any poll ran)
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultsRequestedFor = useRef<string | null>(null);
  useEffect(() => {
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
    if (fetcher.state !== "idle") return;

    if (status && IN_PROGRESS.has(status)) {
      pollTimer.current = setTimeout(() => {
        fetcher.submit({ action: "poll" }, { method: "post" });
      }, 2500);
    } else if (status === "COMPLETED" && !jsonl && current?.id && resultsRequestedFor.current !== current.id) {
      // One-shot results fetch for this completed op.
      resultsRequestedFor.current = current.id;
      fetcher.submit({ action: "poll" }, { method: "post" });
    }

    return () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, [status, fetcher.state, jsonl, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = fetcher.state !== "idle";
  const inProgress = !!status && IN_PROGRESS.has(status);

  return (
    <div style={{ padding: "24px", fontFamily: "system-ui, sans-serif", maxWidth: "1000px", margin: "0 auto", color: "#212529" }}>
      <div style={{ marginBottom: "8px" }}>
        <Link to="/admin/shop-queues" style={{ color: "#6c757d", textDecoration: "none", fontSize: "13px" }}>← Back to dashboard</Link>
      </div>

      <h1 style={{ fontSize: "20px", margin: "0 0 4px" }}>Plan Suggestor — order data</h1>
      <div style={{ color: "#6c757d", fontSize: "13px", marginBottom: "16px" }}>{loaderData.shop}</div>

      {errorMsg && (
        <div style={{ ...card, borderColor: "#f5c2c7", background: "#fff5f5", color: "#842029" }}>{errorMsg}</div>
      )}

      {/* Control card */}
      <div style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button
              onClick={() => fetcher.submit({ action: "start" }, { method: "post" })}
              disabled={busy || inProgress}
              style={btn("#0d6efd", busy || inProgress)}
            >
              {inProgress ? "Export running…" : `Pull last ${loaderData.lookbackMonths} months of paid orders`}
            </button>
            <button
              onClick={() => fetcher.submit({ action: "analyze" }, { method: "post" })}
              disabled={busy || !stored}
              style={btn("#20c997", busy || !stored)}
              title={!stored ? "Pull orders first" : undefined}
            >
              Analyze: orders per product/variant
            </button>
          </div>
          <div style={{ display: "flex", gap: "16px", alignItems: "center", fontSize: "12px", color: "#6c757d" }}>
            <span>Status: <StatusBadge status={status} /></span>
            {current?.objectCount != null && <span>Objects: <strong>{current.objectCount}</strong></span>}
            {fetcher.state !== "idle" && <span style={{ color: "#ffc107" }}>working…</span>}
          </div>
        </div>

        {userErrors?.length ? (
          <div style={{ marginTop: "12px", fontSize: "12px", color: "#842029" }}>
            {userErrors.map((e, i) => <div key={i}>• {e.message}</div>)}
          </div>
        ) : null}

        {status === "FAILED" && current?.errorCode && (
          <div style={{ marginTop: "12px", fontSize: "12px", color: "#842029" }}>Bulk operation failed: {current.errorCode}</div>
        )}

        {stored && (
          <div style={{ marginTop: "12px", padding: "10px 12px", background: "#e7f5ec", border: "1px solid #b7e0c5", borderRadius: "6px", fontSize: "12px", color: "#0f5132" }}>
            Stored dataset: <strong>{stored.orderCount}</strong> orders ({stored.lookbackMonths}-month window) · fetched{" "}
            <strong>{new Date(stored.fetchedAt).toLocaleString()}</strong>
          </div>
        )}
      </div>

      {/* Orders per product/variant */}
      {rows && (
        <div style={card}>
          <h2 style={{ fontSize: "14px", margin: "0 0 12px" }}>Orders per product / variant ({rows.length} rows)</h2>
          <div style={{ overflowX: "auto", maxHeight: "70vh", overflowY: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white" }}>Product</th>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white" }}>Variant</th>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white", textAlign: "right" }}>Orders</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.productId}::${r.variantId ?? "—"}`}>
                    <td style={td}>{r.productTitle || r.productId.replace("gid://shopify/Product/", "")}</td>
                    <td style={{ ...td, color: "#6c757d", fontFamily: "monospace", fontSize: "11px" }}>
                      {r.variantId ? r.variantId.replace("gid://shopify/ProductVariant/", "") : "—"}
                    </td>
                    <td style={{ ...td, textAlign: "right", fontWeight: "bold" }}>{r.orders}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Repeat rate by product */}
      {repeat && (
        <div style={card}>
          <h2 style={{ fontSize: "14px", margin: "0 0 12px" }}>Repeat rate by product ({repeat.length} products)</h2>
          <div style={{ overflowX: "auto", maxHeight: "70vh", overflowY: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white" }}>Product</th>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white", textAlign: "right" }}>Buyers</th>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white", textAlign: "right" }}>Repeat buyers</th>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white", textAlign: "right" }}>Repeat %</th>
                </tr>
              </thead>
              <tbody>
                {repeat.map((r) => (
                  <tr key={r.productId}>
                    <td style={td}>{r.productTitle || r.productId.replace("gid://shopify/Product/", "")}</td>
                    <td style={{ ...td, textAlign: "right" }}>{r.totalBuyers}</td>
                    <td style={{ ...td, textAlign: "right" }}>{r.repeatBuyers}</td>
                    <td style={{ ...td, textAlign: "right", fontWeight: "bold" }}>{r.repeatRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Avg reorder gap by product/variant */}
      {gaps && (
        <div style={card}>
          <h2 style={{ fontSize: "14px", margin: "0 0 12px" }}>Avg reorder gap per product / variant ({gaps.length} rows)</h2>
          <div style={{ overflowX: "auto", maxHeight: "70vh", overflowY: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white" }}>Product</th>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white" }}>Variant</th>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white", textAlign: "right" }}>Repeat customers</th>
                  <th style={{ ...th, position: "sticky", top: 0, background: "white", textAlign: "right" }}>Avg gap (days)</th>
                </tr>
              </thead>
              <tbody>
                {gaps.map((g) => (
                  <tr key={`${g.productId}::${g.variantId ?? "—"}`}>
                    <td style={td}>{g.productTitle || g.productId.replace("gid://shopify/Product/", "")}</td>
                    <td style={{ ...td, color: "#6c757d", fontFamily: "monospace", fontSize: "11px" }}>
                      {g.variantId ? g.variantId.replace("gid://shopify/ProductVariant/", "") : "—"}
                    </td>
                    <td style={{ ...td, textAlign: "right" }}>{g.customersWithGap}</td>
                    <td style={{ ...td, textAlign: "right", fontWeight: "bold" }}>{g.avgGapDays ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Raw JSONL */}
      {jsonl && (
        <div style={card}>
          <h2 style={{ fontSize: "14px", margin: "0 0 12px" }}>Raw JSONL</h2>
          <pre style={{ margin: 0, padding: "12px", background: "#0d1117", color: "#c9d1d9", borderRadius: "6px", fontSize: "11px", lineHeight: 1.5, maxHeight: "70vh", overflow: "auto", whiteSpace: "pre", fontFamily: "monospace" }}>
            {jsonl}
          </pre>
        </div>
      )}
    </div>
  );
}
