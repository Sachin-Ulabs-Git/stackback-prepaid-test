// app/routes/admin.metaobject-sync.$shop.tsx
// Per-shop, configuration-level metaobject drift inspector.
// Cards (one per subscribe plan / bundle) load from the DB with no Shopify
// calls; each card is checked on demand (Re-check), or all at once (Check all).
// Read-only. Standalone detail route — does NOT touch the shop-jobs loader/action.

import { json } from "@remix-run/node";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher, Link } from "@remix-run/react";
import { useState, useEffect } from "react";
import { db } from "../db.server";
import { eq, and, isNull } from "drizzle-orm";
import {
  subscribeTable,
  subscribePlanOptionTable,
  subscribeProductTable,
  bundleTable,
  bundlePlanOptionTable,
  bundleProductTable,
} from "../../drizzle/schema";
import { unauthenticated } from "../shopify.server";
import {
  checkConfigSync,
  checkMetaobjectSyncReport,
  groupEntitiesIntoConfigs,
  type ConfigDrift,
  type EntityResult,
  type RecurringDrift,
} from "../services/metaobject-sync-health/metaobject-sync-health.server";
import {
  checkConfigAdapter,
  type AdapterStatus,
  type AdapterArtifact,
} from "../services/custom-checkout/adapter-status.server";

// ==========================================
// LOADER — list configs from the DB (no Shopify calls)
// ==========================================
export async function loader({ params }: LoaderFunctionArgs) {
  const shop = decodeURIComponent(params.shop || "");
  if (!shop) return json({ shop: "", subscriptions: [], bundles: [] });

  const [plans, planOpts, planProds, bundleRows, bundleOpts, bundleProds] = await Promise.all([
    db.select().from(subscribeTable).where(and(eq(subscribeTable.shop, shop), isNull(subscribeTable.deletedAt))),
    db.select({ subscribeId: subscribePlanOptionTable.subscribeId }).from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.shop, shop)),
    db.select({ subscribeId: subscribeProductTable.subscribeId }).from(subscribeProductTable).where(eq(subscribeProductTable.shop, shop)),
    db.select().from(bundleTable).where(and(eq(bundleTable.shop, shop), isNull(bundleTable.deletedAt))),
    db.select({ bundleId: bundlePlanOptionTable.bundleId }).from(bundlePlanOptionTable).where(eq(bundlePlanOptionTable.shop, shop)),
    db.select({ bundleId: bundleProductTable.bundleId }).from(bundleProductTable).where(eq(bundleProductTable.shop, shop)),
  ]);

  const countBy = (rows: any[], key: string, id: number) => rows.filter((r) => r[key] === id).length;

  const subscriptions = plans.map((p) => ({
    kind: "subscribe" as const,
    id: p.id,
    code: p.subscribe_code,
    title: p.internal_title || p.title || `Plan ${p.id}`,
    active: p.active,
    optionCount: countBy(planOpts, "subscribeId", p.id),
    productCount: countBy(planProds, "subscribeId", p.id),
  }));

  const bundles = bundleRows.map((b) => ({
    kind: "bundle" as const,
    id: b.id,
    code: b.bundle_code,
    title: b.internal_title || b.title || `Bundle ${b.id}`,
    active: b.active,
    optionCount: countBy(bundleOpts, "bundleId", b.id),
    productCount: countBy(bundleProds, "bundleId", b.id),
  }));

  return json({ shop, subscriptions, bundles });
}

// ==========================================
// ACTION — per-config check, or check-all sweep
// ==========================================
export async function action({ params, request }: ActionFunctionArgs) {
  const shop = decodeURIComponent(params.shop || "");
  if (!shop) return json({ ok: false, error: "Missing shop" });
  const form = await request.formData();
  const actionType = form.get("action");

  try {
    const { admin } = await unauthenticated.admin(shop);

    if (actionType === "check-config") {
      const kind = (form.get("kind") as "subscribe" | "bundle") || "subscribe";
      const id = Number(form.get("id"));
      const config = await checkConfigSync(admin, shop, kind, id);
      return json({ ok: true, config });
    }

    if (actionType === "check-adapter") {
      const kind = (form.get("kind") as "subscribe" | "bundle") || "subscribe";
      const id = Number(form.get("id"));
      const adapter = await checkConfigAdapter(admin, shop, kind, id);
      return json({ ok: true, adapter });
    }

    if (actionType === "check-all") {
      const [plans, bundleRows] = await Promise.all([
        db.select().from(subscribeTable).where(and(eq(subscribeTable.shop, shop), isNull(subscribeTable.deletedAt))),
        db.select().from(bundleTable).where(and(eq(bundleTable.shop, shop), isNull(bundleTable.deletedAt))),
      ]);
      const dbConfigs = [
        ...plans.map((p) => ({ kind: "subscribe" as const, id: p.id, code: p.subscribe_code, title: p.internal_title || p.title || `Plan ${p.id}` })),
        ...bundleRows.map((b) => ({ kind: "bundle" as const, id: b.id, code: b.bundle_code, title: b.internal_title || b.title || `Bundle ${b.id}` })),
      ];
      const report = await checkMetaobjectSyncReport(admin, shop);
      const grouped = groupEntitiesIntoConfigs(report, shop, dbConfigs);
      return json({ ok: true, grouped, recurring: report.recurring, reportError: report.error });
    }

    return json({ ok: false, error: "Unknown action" });
  } catch (e: any) {
    return json({ ok: false, error: e?.message ?? String(e) });
  }
}

// ==========================================
// UI helpers
// ==========================================
const STATUS_COLOR: Record<string, string> = {
  in_sync: "#28a745",
  drifted: "#fd7e14",
  missing: "#dc3545",
  orphan: "#6f42c1",
  not_checked: "#adb5bd",
};

function Badge({ label, color }: { label: string; color: string }) {
  return (
    <span style={{ fontSize: "11px", padding: "2px 8px", borderRadius: "4px", color: "white", background: color, fontWeight: "bold", whiteSpace: "nowrap" }}>
      {label}
    </span>
  );
}

const th: React.CSSProperties = { textAlign: "left", fontSize: "11px", color: "#6c757d", textTransform: "uppercase", padding: "6px 10px", borderBottom: "1px solid #e9ecef" };
const td: React.CSSProperties = { padding: "8px 10px", borderBottom: "1px solid #f1f3f5", fontSize: "13px", verticalAlign: "top" };

const mono: React.CSSProperties = { fontFamily: "monospace", fontSize: "11px", maxWidth: "420px", overflowWrap: "anywhere", whiteSpace: "pre-wrap" };

// Comprehensive field view: every field for the entity, each labelled in-sync or
// drifted. Drifted rows show expected (DB) vs live (metaobject); in-sync rows
// show the single agreed value.
function FieldTable({ e }: { e: EntityResult }) {
  if (!e.fields.length) return <div style={{ color: "#adb5bd", fontSize: "11px", padding: "4px 0" }}>No fields.</div>;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "6px", tableLayout: "fixed" }}>
      <thead>
        <tr>
          <th style={{ ...th, width: "160px" }}>Field</th>
          <th style={{ ...th, width: "78px" }}>Status</th>
          <th style={th}>DB (expected)</th>
          <th style={th}>Live (metaobject)</th>
        </tr>
      </thead>
      <tbody>
        {e.fields.map((f) => (
          <tr key={f.key} style={{ background: f.drifted ? "#fff8f1" : "transparent" }}>
            <td style={td}><code>{f.key}</code><div style={{ color: "#adb5bd", fontSize: "10px" }}>{f.kind}</div></td>
            <td style={td}>
              {f.drifted
                ? <Badge label="drift" color="#fd7e14" />
                : <Badge label="in sync" color="#28a745" />}
            </td>
            <td style={{ ...td, ...mono, color: f.drifted ? "#0f5132" : "#6c757d" }}>{f.expected || "∅"}</td>
            <td style={{ ...td, ...mono, color: f.drifted ? "#842029" : "#6c757d" }}>{f.live || "∅"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const ARTIFACT_COLOR: Record<string, string> = {
  ok: "#28a745",
  drift: "#fd7e14",
  missing: "#dc3545",
  inactive: "#dc3545",
  off: "#adb5bd",
  na: "#adb5bd",
};

// Comprehensive adapter view: one labelled row per artifact (active flag, dummy
// product, each variant, each discount, shipping) + the engine's drift changes.
function ArtifactTable({ a }: { a: AdapterStatus }) {
  return (
    <>
      {a.error && <div style={{ color: "#842029", fontSize: "12px", padding: "4px 0" }}>Adapter check error: {a.error}</div>}
      <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "6px", tableLayout: "fixed" }}>
        <thead>
          <tr>
            <th style={{ ...th, width: "200px" }}>Artifact</th>
            <th style={{ ...th, width: "90px" }}>Status</th>
            <th style={th}>Detail</th>
          </tr>
        </thead>
        <tbody>
          {a.artifacts.map((art: AdapterArtifact, i) => (
            <tr key={i} style={{ background: art.status === "missing" || art.status === "inactive" ? "#fff5f5" : art.status === "drift" ? "#fff8f1" : "transparent" }}>
              <td style={td}>{art.label}<div style={{ color: "#adb5bd", fontSize: "10px" }}>{art.kind}</div></td>
              <td style={td}><Badge label={art.status} color={ARTIFACT_COLOR[art.status] ?? "#6c757d"} /></td>
              <td style={{ ...td, fontSize: "12px", color: "#6c757d", overflowWrap: "anywhere" }}>{art.detail || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {a.changes.length > 0 && (
        <div style={{ marginTop: "8px", fontSize: "12px" }}>
          <div style={{ color: "#6c757d", textTransform: "uppercase", fontSize: "11px", marginBottom: "4px" }}>Drift changes</div>
          {a.changes.map((ch, i) => <div key={i} style={{ color: "#842029" }}>• {ch}</div>)}
        </div>
      )}
    </>
  );
}

// ==========================================
// PAGE
// ==========================================
type ConfigCard = { kind: "subscribe" | "bundle"; id: number; code: number | null; title: string; active: boolean; optionCount: number; productCount: number };

export default function MetaobjectSyncInspector() {
  const { shop, subscriptions, bundles } = useLoaderData<typeof loader>() as {
    shop: string;
    subscriptions: ConfigCard[];
    bundles: ConfigCard[];
  };
  const fetcher = useFetcher<typeof action>();

  const [tab, setTab] = useState<"subscribe" | "bundle">("subscribe");
  const [results, setResults] = useState<Record<string, ConfigDrift>>({});
  const [adapterResults, setAdapterResults] = useState<Record<string, AdapterStatus>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [orphans, setOrphans] = useState<EntityResult[]>([]);
  const [recurring, setRecurring] = useState<RecurringDrift[]>([]);

  useEffect(() => {
    const d: any = fetcher.data;
    if (!d?.ok) return;
    if (d.config) {
      const c = d.config as ConfigDrift;
      setResults((prev) => ({ ...prev, [`${c.kind}:${c.id}`]: c }));
    }
    if (d.adapter) {
      const a = d.adapter as AdapterStatus;
      setAdapterResults((prev) => ({ ...prev, [`${a.kind}:${a.id}`]: a }));
    }
    if (d.grouped) {
      const map: Record<string, ConfigDrift> = {};
      for (const c of [...d.grouped.subscriptions, ...d.grouped.bundles] as ConfigDrift[]) map[`${c.kind}:${c.id}`] = c;
      setResults((prev) => ({ ...prev, ...map }));
      setOrphans(d.grouped.orphans || []);
      setRecurring(d.recurring || []);
    }
  }, [fetcher.data]);

  const inflightAction = fetcher.state !== "idle" ? fetcher.formData?.get("action") : null;
  const inflightKey = fetcher.formData ? `${fetcher.formData.get("kind")}:${fetcher.formData.get("id")}` : null;
  const checkingAll = inflightAction === "check-all";
  const pendingKey = inflightAction === "check-config" ? inflightKey : null;
  const pendingAdapterKey = inflightAction === "check-adapter" ? inflightKey : null;

  const wrap: React.CSSProperties = { fontFamily: "system-ui, sans-serif", maxWidth: "1100px", margin: "0 auto", padding: "24px", color: "#212529" };
  const card: React.CSSProperties = { border: "1px solid #e9ecef", borderRadius: "8px", marginBottom: "10px", background: "white" };
  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: "8px 16px", border: "none", borderBottom: active ? "2px solid #0d6efd" : "2px solid transparent",
    background: "none", color: active ? "#0d6efd" : "#6c757d", fontWeight: active ? "bold" : "normal", cursor: "pointer", fontSize: "14px",
  });

  const list = tab === "subscribe" ? subscriptions : bundles;

  function runConfig(c: ConfigCard) {
    fetcher.submit({ action: "check-config", kind: c.kind, id: String(c.id) }, { method: "post" });
  }
  function runAdapter(c: ConfigCard) {
    fetcher.submit({ action: "check-adapter", kind: c.kind, id: String(c.id) }, { method: "post" });
  }
  function runAll() {
    fetcher.submit({ action: "check-all" }, { method: "post" });
  }

  const ADAPTER_ROLLUP: Record<AdapterStatus["rollup"], { label: string; color: string }> = {
    not_enabled: { label: "Adapter: off", color: STATUS_COLOR.not_checked },
    not_built: { label: "Adapter: not built", color: STATUS_COLOR.not_checked },
    in_sync: { label: "Adapter: in sync", color: STATUS_COLOR.in_sync },
    out_of_sync: { label: "Adapter: out of sync", color: STATUS_COLOR.drifted },
    broken: { label: "Adapter: broken", color: STATUS_COLOR.missing },
  };
  function adapterBadge(key: string) {
    const a = adapterResults[key];
    if (!a) return <Badge label="Adapter: not checked" color={STATUS_COLOR.not_checked} />;
    const m = ADAPTER_ROLLUP[a.rollup];
    return <Badge label={m.label} color={m.color} />;
  }

  function statusBadge(key: string) {
    const r = results[key];
    if (!r) return <Badge label="Not checked" color={STATUS_COLOR.not_checked} />;
    if (r.status === "in_sync") return <Badge label="In sync" color={STATUS_COLOR.in_sync} />;
    if (r.status === "missing") return <Badge label="Missing" color={STATUS_COLOR.missing} />;
    const parts = [r.counts.drifted && `${r.counts.drifted} drifted`, r.counts.missing && `${r.counts.missing} missing`, r.counts.orphan && `${r.counts.orphan} orphan`].filter(Boolean);
    return <Badge label={parts.join(" · ") || "Drifted"} color={STATUS_COLOR.drifted} />;
  }

  return (
    <div style={wrap}>
      <div style={{ marginBottom: "8px" }}>
        <Link to={`/admin/shop-jobs/${encodeURIComponent(shop)}`} style={{ color: "#6c757d", textDecoration: "none", fontSize: "13px" }}>← Back to jobs</Link>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "8px" }}>
        <div>
          <h1 style={{ fontSize: "20px", margin: "0 0 4px" }}>Metaobject sync inspector</h1>
          <div style={{ color: "#6c757d", fontSize: "13px" }}>{shop}</div>
        </div>
        <button
          onClick={runAll}
          disabled={fetcher.state !== "idle"}
          style={{ padding: "8px 16px", background: checkingAll ? "#adb5bd" : "#0d6efd", color: "white", border: "none", borderRadius: "6px", fontSize: "13px", fontWeight: "bold", cursor: fetcher.state !== "idle" ? "default" : "pointer" }}
        >
          {checkingAll ? "Checking all…" : "Check all"}
        </button>
      </div>
      <div style={{ color: "#6c757d", fontSize: "12px", margin: "8px 0 16px" }}>
        Read-only — reads DB + Shopify metaobjects, writes nothing. Per-card Re-check is scoped to that configuration.
      </div>

      {(fetcher.data as any)?.ok === false && (
        <div style={{ ...card, borderColor: "#f5c2c7", background: "#fff5f5", padding: "12px 16px", color: "#842029" }}>
          {(fetcher.data as any).error}
        </div>
      )}

      {/* Recurring drift (after a Check all) */}
      {recurring.length > 0 && (
        <div style={{ ...card, padding: "16px" }}>
          <h2 style={{ fontSize: "14px", margin: "0 0 6px" }}>Recurring drift by field</h2>
          <div style={{ fontSize: "12px", color: "#6c757d", marginBottom: "10px" }}>
            A field drifting across many configs usually points to a systematic writer bug worth fixing in code.
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Entity</th><th style={th}>Field</th><th style={{ ...th, textAlign: "right" }}>Count</th></tr></thead>
            <tbody>
              {recurring.map((r) => (
                <tr key={`${r.entityType}:${r.key}`}>
                  <td style={td}>{r.entityType}</td>
                  <td style={td}><code>{r.key}</code></td>
                  <td style={{ ...td, textAlign: "right", fontWeight: "bold" }}>{r.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Orphans (after a Check all) */}
      {orphans.length > 0 && (
        <div style={{ ...card, padding: "16px", borderColor: "#e0cffc" }}>
          <h2 style={{ fontSize: "14px", margin: "0 0 6px" }}>Orphan metaobjects ({orphans.length})</h2>
          <div style={{ fontSize: "12px", color: "#6c757d", marginBottom: "10px" }}>Exist in Shopify but have no DB configuration.</div>
          {orphans.map((o) => (
            <div key={o.handle} style={{ padding: "4px 0", fontSize: "12px" }}>
              <Badge label={o.entityType} color={STATUS_COLOR.orphan} /> <code style={{ marginLeft: "6px" }}>{o.handle}</code>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div style={{ borderBottom: "1px solid #dee2e6", margin: "8px 0 16px" }}>
        <button style={tabStyle(tab === "subscribe")} onClick={() => setTab("subscribe")}>Subscriptions ({subscriptions.length})</button>
        <button style={tabStyle(tab === "bundle")} onClick={() => setTab("bundle")}>Bundles ({bundles.length})</button>
      </div>

      {list.length === 0 ? (
        <div style={{ padding: "40px", textAlign: "center", background: "#f8f9fa", borderRadius: "8px", border: "2px dashed #dee2e6", color: "#6c757d" }}>
          No {tab === "bundle" ? "bundles" : "subscribe plans"} for this shop
        </div>
      ) : (
        list.map((c) => {
          const key = `${c.kind}:${c.id}`;
          const r = results[key];
          const a = adapterResults[key];
          const isOpen = expanded[key];
          const isPending = pendingKey === key;
          const isAdapterPending = pendingAdapterKey === key;
          return (
            <div key={key} style={card}>
              <div style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div style={{ cursor: "pointer" }} onClick={() => setExpanded((p) => ({ ...p, [key]: !p[key] }))}>
                  <span style={{ fontSize: "13px", color: "#6c757d", marginRight: "6px" }}>{isOpen ? "▼" : "▶"}</span>
                  <span style={{ fontWeight: "bold", fontSize: "15px", marginRight: "8px" }}>#{c.code ?? c.id}</span>
                  <span style={{ fontSize: "13px", color: "#495057", marginRight: "8px" }}>{c.title}</span>
                  {!c.active && <span style={{ fontSize: "11px", color: "#adb5bd" }}>(inactive)</span>}
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "11px", color: "#6c757d" }}>{c.optionCount} opts · {c.productCount} prods</span>
                  {statusBadge(key)}
                  <button
                    onClick={() => runConfig(c)}
                    disabled={fetcher.state !== "idle"}
                    style={{ padding: "5px 12px", background: isPending ? "#adb5bd" : "#0d6efd", color: "white", border: "none", borderRadius: "5px", fontSize: "12px", cursor: fetcher.state !== "idle" ? "default" : "pointer" }}
                  >
                    {isPending ? "Checking…" : r ? "Re-check" : "Check metaobject"}
                  </button>
                  {adapterBadge(key)}
                  <button
                    onClick={() => runAdapter(c)}
                    disabled={fetcher.state !== "idle"}
                    style={{ padding: "5px 12px", background: isAdapterPending ? "#adb5bd" : "#6f42c1", color: "white", border: "none", borderRadius: "5px", fontSize: "12px", cursor: fetcher.state !== "idle" ? "default" : "pointer" }}
                  >
                    {isAdapterPending ? "Checking…" : a ? "Re-check adapter" : "Check adapter"}
                  </button>
                </div>
              </div>

              {isOpen && (
                <div style={{ padding: "0 16px 14px", borderTop: "1px solid #f1f3f5" }}>
                  {/* ── Metaobject sync ── */}
                  <div style={{ fontSize: "12px", fontWeight: "bold", color: "#495057", margin: "12px 0 4px" }}>Metaobject sync</div>
                  {!r ? (
                    <div style={{ color: "#adb5bd", fontSize: "12px", padding: "4px 0" }}>Not checked — click “Check metaobject”.</div>
                  ) : (
                    <>
                      <div style={{ fontSize: "11px", color: "#adb5bd", margin: "2px 0 8px" }}>checked {new Date(r.checkedAt).toLocaleString()}</div>
                      <div style={{ padding: "6px 0" }}>
                        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                          <Badge label={r.parent.status} color={STATUS_COLOR[r.parent.status] ?? "#6c757d"} />
                          <code style={{ fontSize: "12px" }}>{r.parent.handle}</code>
                          <span style={{ color: "#6c757d", fontSize: "11px" }}>{c.kind === "bundle" ? "bundle" : "plan"} metaobject</span>
                        </div>
                        <FieldTable e={r.parent} />
                      </div>
                      {r.options.length > 0 && (
                        <div style={{ marginTop: "8px" }}>
                          <div style={{ fontSize: "11px", color: "#6c757d", textTransform: "uppercase", marginBottom: "4px" }}>Options ({r.options.length})</div>
                          {r.options.map((o) => (
                            <div key={o.handle} style={{ padding: "6px 0", borderTop: "1px solid #f8f9fa" }}>
                              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                                <Badge label={o.status} color={STATUS_COLOR[o.status] ?? "#6c757d"} />
                                <code style={{ fontSize: "11px" }}>{o.handle}</code>
                              </div>
                              <FieldTable e={o} />
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {/* ── Custom-checkout adapter ── */}
                  <div style={{ fontSize: "12px", fontWeight: "bold", color: "#495057", margin: "16px 0 4px" }}>Custom-checkout adapter</div>
                  {!a ? (
                    <div style={{ color: "#adb5bd", fontSize: "12px", padding: "4px 0" }}>Not checked — click “Check adapter”.</div>
                  ) : (
                    <>
                      <div style={{ fontSize: "11px", color: "#adb5bd", margin: "2px 0 8px" }}>checked {new Date(a.checkedAt).toLocaleString()}</div>
                      <ArtifactTable a={a} />
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
