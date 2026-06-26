// app/routes/admin.shop-queues.tsx - Multi-Shop Queue Dashboard

import { json } from "@remix-run/node";
import type { LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher, Link } from "@remix-run/react";
import { useEffect, useState } from "react";
import { getAllShopQueues, getShopQueueStats } from "../services/queue/shop-queue-manager";
import { unauthenticated } from "../shopify.server";
import { requireAdmin } from "../lib/require-admin.server";
import { db } from "../db.server";
import { sessionTable, settingsTable } from "../../drizzle/schema";
import { inArray } from "drizzle-orm";

export async function loader({ request }: LoaderFunctionArgs) {
  await requireAdmin(request);
  try {
    // Base universe = installed shops (one row per shop). Sessions are deleted on
    // uninstall, so this self-cleans; it's also the precondition for running jobs / GraphQL.
    const shopsInDB = await db
      .select({ shop: sessionTable.shop })
      .from(sessionTable)
      .groupBy(sessionTable.shop);

    const activeQueues = await getAllShopQueues();

    const shopsWithStats = await Promise.all(
      activeQueues.map(async (queue) => {
        try {
          const stats = await getShopQueueStats(queue.shop);
          return { shop: queue.shop, queueName: queue.queueName, hasWorker: queue.hasWorker, hasEvents: queue.hasEvents, stats };
        } catch (error: any) {
          return {
            shop: queue.shop, queueName: queue.queueName, hasWorker: queue.hasWorker, hasEvents: queue.hasEvents,
            stats: { error: true, errorMessage: error.message, waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0, totalJobs: 0 }
          };
        }
      })
    );

    const activeShopNames = new Set(activeQueues.map(q => q.shop));
    const inactiveShops = shopsInDB
      .filter(dbShop => !activeShopNames.has(dbShop.shop))
      .map(dbShop => ({
        shop: dbShop.shop,
        queueName: `subscription-${dbShop.shop.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()}`,
        hasWorker: false, hasEvents: false,
        stats: { waiting: 0, active: 0, completed: 0, failed: 0, delayed: 0, totalJobs: 0, inactive: true }
      }));

    const allShops = [...shopsWithStats, ...inactiveShops];

    // Attach persisted setup-health (cheap DB read, no Shopify calls). Written by the
    // admin Re-check/Heal actions and the background sweep — never on this load.
    const shopDomains = allShops.map((s) => s.shop);
    const healthRows = shopDomains.length
      ? await db
          .select({
            shop: settingsTable.shop,
            setup_health: settingsTable.setup_health,
            setup_health_checked_at: settingsTable.setup_health_checked_at,
          })
          .from(settingsTable)
          .where(inArray(settingsTable.shop, shopDomains))
      : [];
    const healthByShop = new Map(healthRows.map((r) => [r.shop, r]));
    const allShopsWithHealth = allShops.map((s) => ({
      ...s,
      health: healthByShop.get(s.shop)?.setup_health ?? null,
      healthCheckedAt: healthByShop.get(s.shop)?.setup_health_checked_at ?? null,
    }));

    return json({
      shops: allShopsWithHealth,
      totalShopsInDB: shopsInDB.length,
      totalActiveQueues: activeQueues.length,
      loadedAt: new Date().toISOString(),
      success: true
    });
  } catch (error: any) {
    return json({
      shops: [], totalShopsInDB: 0, totalActiveQueues: 0,
      error: error.message, loadedAt: new Date().toISOString(), success: false
    });
  }
}

export async function action({ request }: any) {
  await requireAdmin(request);
  const formData = await request.formData();
  const actionType = formData.get("action");
  const shop = formData.get("shop");

  try {
    if (actionType === "reconcile") {
      const { reconcileJobs } = await import("../services/queue/job-recovery");
      const result = await reconcileJobs();
      return json({
        success: true,
        message: `Reconciliation complete: ${result.totalChecked} checked, ${result.recovered} recovered, ${result.confirmed} confirmed, ${result.failedRecovery} failed`,
        result,
      });
    }

    if (actionType === "test-graphql") {
      if (!shop) return json({ success: false, error: "Missing shop" });
      const { admin } = await unauthenticated.admin(shop as string);
      const res = await admin.graphql(`#graphql
        query Probe {
          shop { name myshopifyDomain currencyCode }
          products(first: 5) { nodes { id title status } }
        }`);
      const body = await res.json();
      const products = body?.data?.products?.nodes ?? [];
      return json({
        success: true,
        probe: {
          shop,
          shopName: body?.data?.shop?.name ?? null,
          currency: body?.data?.shop?.currencyCode ?? null,
          productCount: products.length,
          productTitles: products.map((p: any) => p.title),
          raw: body,
        },
      });
    }

    if (actionType === "recheck-setup") {
      if (!shop) return json({ success: false, error: "Missing shop" });
      const { admin } = await unauthenticated.admin(shop as string);
      const { checkShopSetupHealth } = await import("../services/setup-health/setup-health.server");
      const { persistSetupHealth } = await import("../services/setup-health/setup-health-heal.server");
      const health = await checkShopSetupHealth(admin, shop as string);
      await persistSetupHealth(shop as string, health);
      return json({ success: true, setupHealth: { shop, health } });
    }

    if (actionType === "heal-setup") {
      if (!shop) return json({ success: false, error: "Missing shop" });
      const { admin } = await unauthenticated.admin(shop as string);
      const { healShopSetup } = await import("../services/setup-health/setup-health-heal.server");
      const result = await healShopSetup(admin, shop as string);
      return json({
        success: true,
        setupHealth: { shop, health: result.after },
        heal: { actions: result.actions, errors: result.errors },
      });
    }

    return json({ success: false, error: "Invalid action" });
  } catch (error: any) {
    return json({ success: false, error: error.message });
  }
}

export default function MultiShopQueueDashboard() {
  const loaderData = useLoaderData<typeof loader>();
  const fetcher = useFetcher();
  const [lastRefresh, setLastRefresh] = useState(loaderData?.loadedAt || new Date().toISOString());
  // Live per-shop health from the latest Re-check/Heal, overlaid on the persisted loader value.
  const [healthOverrides, setHealthOverrides] = useState<Record<string, any>>({});

  useEffect(() => {
    if (fetcher.data?.loadedAt) setLastRefresh(fetcher.data.loadedAt);
    const sh = (fetcher.data as any)?.setupHealth;
    if (sh?.shop && sh.health) setHealthOverrides((prev) => ({ ...prev, [sh.shop]: sh.health }));
  }, [fetcher.data]);

  // Action results (recheck/heal/test/reconcile) don't carry `shops` — only fetcher.load does.
  // Prefer fetcher.data for the table ONLY when it has shops, else keep the loader's list so an
  // action doesn't blank the dashboard.
  const tableData = Array.isArray((fetcher.data as any)?.shops) ? fetcher.data : loaderData;
  const { shops = [], error = null, totalShopsInDB = 0, totalActiveQueues = 0 } = (tableData || {}) as any;
  const safeShops = Array.isArray(shops) ? shops : [];

  if (error) {
    return (
      <div style={{ padding: '20px', fontFamily: 'Arial, sans-serif' }}>
        <h1>Error Loading Shop Queues</h1>
        <p>{error}</p>
        <button onClick={() => window.location.reload()} style={{ background: '#007bff', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '5px', cursor: 'pointer' }}>
          Retry
        </button>
      </div>
    );
  }

  const btnStyle = (bg: string, disabled?: boolean): React.CSSProperties => ({
    background: bg, color: 'white', border: 'none', padding: '8px 16px', borderRadius: '4px',
    cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.7 : 1, fontWeight: 'bold', fontSize: '13px',
  });

  return (
    <div style={{ padding: '20px', fontFamily: 'Arial, sans-serif' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '10px' }}>
        <h1 style={{ margin: 0 }}>Multi-Shop Queue Dashboard</h1>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button onClick={() => fetcher.load('/admin/shop-queues')} disabled={fetcher.state === 'loading'} style={btnStyle('#007bff', fetcher.state === 'loading')}>
            {fetcher.state === 'loading' ? 'Loading...' : 'Refresh'}
          </button>
          <button
            onClick={() => { if (confirm('Run job reconciliation? Checks all pending jobs against Redis.')) fetcher.submit({ action: 'reconcile' }, { method: 'post' }); }}
            disabled={fetcher.state === 'submitting'} style={btnStyle('#17a2b8', fetcher.state === 'submitting')}
          >Reconcile</button>
        </div>
      </div>

      {/* Action result */}
      {fetcher.data?.message && (
        <div style={{
          background: (fetcher.data as any).success ? '#d4edda' : '#f8d7da',
          border: `1px solid ${(fetcher.data as any).success ? '#28a745' : '#dc3545'}`,
          borderRadius: '8px', padding: '12px', marginBottom: '15px', fontSize: '14px',
        }}>
          {(fetcher.data as any).message || (fetcher.data as any).error}
        </div>
      )}

      {/* GraphQL probe result */}
      {(fetcher.data as any)?.probe && (() => {
        const probe = (fetcher.data as any).probe;
        return (
          <div style={{ background: '#f3effa', border: '1px solid #6f42c1', borderRadius: '8px', padding: '12px', marginBottom: '15px', fontSize: '13px' }}>
            <div style={{ fontWeight: 'bold', marginBottom: '6px' }}>
              GraphQL probe — {probe.shop}
            </div>
            <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', marginBottom: '8px' }}>
              <span><strong>Shop:</strong> {probe.shopName || '-'}</span>
              <span><strong>Currency:</strong> {probe.currency || '-'}</span>
              <span><strong>Products returned:</strong> {probe.productCount}</span>
            </div>
            {probe.productTitles.length > 0 && (
              <div style={{ marginBottom: '8px' }}>
                <strong>Titles:</strong> {probe.productTitles.join(', ')}
              </div>
            )}
            <details>
              <summary style={{ cursor: 'pointer', fontSize: '12px', color: '#6f42c1' }}>Raw response</summary>
              <pre style={{ background: '#fff', border: '1px solid #e0d6f0', borderRadius: '4px', padding: '8px', fontSize: '11px', overflow: 'auto', maxHeight: '300px', marginTop: '6px' }}>
                {JSON.stringify(probe.raw, null, 2)}
              </pre>
            </details>
          </div>
        );
      })()}

      {/* Setup health result */}
      {(fetcher.data as any)?.setupHealth && (() => {
        const sh = (fetcher.data as any).setupHealth;
        const heal = (fetcher.data as any).heal;
        const h = sh.health;
        const color = h.status === 'ok' ? '#28a745' : h.status === 'degraded' ? '#fd7e14' : '#dc3545';
        return (
          <div style={{ background: '#f8f9fa', border: `1px solid ${color}`, borderRadius: '8px', padding: '12px', marginBottom: '15px', fontSize: '13px' }}>
            <div style={{ fontWeight: 'bold', marginBottom: '6px' }}>
              Setup health — {sh.shop} <span style={{ color, textTransform: 'uppercase' }}>{h.status}</span>
            </div>
            {Array.isArray(h.problems) && h.problems.length > 0 ? (
              <ul style={{ margin: '4px 0', paddingLeft: '18px' }}>
                {h.problems.map((p: any, i: number) => (
                  <li key={i} style={{ color: p.severity === 'broken' ? '#dc3545' : '#fd7e14' }}>
                    {p.message}{!p.healable && ' (needs `shopify app deploy` — not auto-healable)'}
                  </li>
                ))}
              </ul>
            ) : <div style={{ color: '#28a745' }}>No problems detected.</div>}
            {heal && (
              <div style={{ marginTop: '6px', fontSize: '12px' }}>
                {heal.actions?.length > 0 && <div><strong>Healed:</strong> {heal.actions.join('; ')}</div>}
                {heal.errors?.length > 0 && <div style={{ color: '#dc3545' }}><strong>Heal errors:</strong> {heal.errors.join('; ')}</div>}
                {(!heal.actions?.length && !heal.errors?.length) && <div style={{ color: '#6c757d' }}>Nothing to heal.</div>}
              </div>
            )}
          </div>
        );
      })()}

      {/* Status bar */}
      <div style={{ background: '#e9f7ff', border: '1px solid #b6e3ff', borderRadius: '8px', padding: '10px 14px', marginBottom: '20px', fontSize: '13px', display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
        <span><strong>Shops:</strong> {totalShopsInDB}</span>
        <span><strong>Active Queues:</strong> {totalActiveQueues}</span>
        <span><strong>Updated:</strong> {new Date(lastRefresh).toLocaleTimeString()}</span>
        <span>{fetcher.state === 'loading' ? <span style={{ color: '#ffc107' }}>Refreshing...</span> : <span style={{ color: '#28a745' }}>Up to date</span>}</span>
      </div>

      {/* Per-Shop Table */}
      <div style={{ marginBottom: '25px' }}>
        <h2>Stores ({safeShops.length})</h2>
        {safeShops.length === 0 ? (
          <div style={{ padding: '40px', textAlign: 'center', background: '#f8f9fa', borderRadius: '8px', border: '2px dashed #dee2e6' }}>
            <h3>No Shop Queues Found</h3>
            <p>Process an order with subscription products to create queues.</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', background: 'white', border: '1px solid #dee2e6', borderRadius: '8px' }}>
              <thead>
                <tr style={{ background: '#f8f9fa' }}>
                  <th style={thStyle}>Store</th>
                  <th style={thStyle}>Status</th>
                  <th style={thStyle}>Cart transform</th>
                  <th style={thStyle}>Payment product</th>
                  <th style={thStyle}>Metafields</th>
                  <th style={{ ...thStyle, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {safeShops.map((shop: any) => {
                  const isError = shop.stats?.error;
                  const isInactive = shop.stats?.inactive;
                  const h = healthOverrides[shop.shop] ?? shop.health;
                  const checkedAt = healthOverrides[shop.shop]?.checkedAt ?? shop.healthCheckedAt;

                  return (
                    <tr key={shop.shop} style={{ borderTop: '1px solid #f0f0f0' }}>
                      <td style={tdStyle}>
                        <Link
                          to={`/admin/shop-jobs/${encodeURIComponent(shop.shop)}`}
                          style={{ color: '#007bff', textDecoration: 'none', fontWeight: 'bold' }}
                        >
                          {shop.shop}
                        </Link>
                      </td>
                      <td style={tdStyle}>
                        <span style={{
                          fontSize: '11px', padding: '3px 8px', borderRadius: '4px',
                          color: isError ? '#dc3545' : isInactive ? '#856404' : '#155724',
                          background: isError ? '#f8d7da' : isInactive ? '#fff3cd' : '#d4edda',
                        }}>
                          {isError ? 'Error' : isInactive ? 'Inactive' : 'Active'}
                        </span>
                      </td>
                      <td style={tdStyle}><HealthCell s={cartState(h)} /></td>
                      <td style={tdStyle}><HealthCell s={productState(h)} /></td>
                      <td style={tdStyle}>
                        <HealthCell s={metafieldState(h)} />
                        {checkedAt && (
                          <div style={{ fontSize: '10px', color: '#adb5bd', marginTop: '2px' }}>
                            checked {new Date(checkedAt).toLocaleString()}
                          </div>
                        )}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Link
                          to={`/admin/shop-jobs/${encodeURIComponent(shop.shop)}`}
                          style={{ ...btnStyle('#17a2b8'), padding: '5px 10px', fontSize: '11px', textDecoration: 'none', display: 'inline-block', marginRight: '8px' }}
                        >View Jobs</Link>
                        <Link
                          to={`/admin/plan-suggestor/${encodeURIComponent(shop.shop)}`}
                          style={{ ...btnStyle('#20c997'), padding: '5px 10px', fontSize: '11px', textDecoration: 'none', display: 'inline-block', marginRight: '8px' }}
                        >Plans</Link>
                        <button
                          onClick={() => fetcher.submit({ action: 'test-graphql', shop: shop.shop }, { method: 'post' })}
                          disabled={fetcher.state === 'submitting'}
                          style={{ ...btnStyle('#6f42c1', fetcher.state === 'submitting'), padding: '5px 10px', fontSize: '11px', marginRight: '8px' }}
                        >Test API</button>
                        <button
                          onClick={() => fetcher.submit({ action: 'recheck-setup', shop: shop.shop }, { method: 'post' })}
                          disabled={fetcher.state === 'submitting'}
                          style={{ ...btnStyle('#0d6efd', fetcher.state === 'submitting'), padding: '5px 10px', fontSize: '11px', marginRight: '8px' }}
                        >Re-check</button>
                        <button
                          onClick={() => { if (confirm(`Heal setup for ${shop.shop}? Repairs cart transform / Payment For product / metafields as needed.`)) fetcher.submit({ action: 'heal-setup', shop: shop.shop }, { method: 'post' }); }}
                          disabled={fetcher.state === 'submitting'}
                          style={{ ...btnStyle('#198754', fetcher.state === 'submitting'), padding: '5px 10px', fontSize: '11px' }}
                        >Heal</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: '8px 12px', borderBottom: '2px solid #dee2e6', fontSize: '12px',
  fontWeight: 'bold', textAlign: 'left', color: '#495057',
};
const tdStyle: React.CSSProperties = { padding: '8px 12px', fontSize: '13px', verticalAlign: 'middle' };

// ===== Granular setup-health cells (derived from the persisted setup_health blob) =====
type CellState = { label: string; color: string | null }; // color null => muted "—" (not checked / n/a)

function cartState(h: any): CellState {
  if (!h) return { label: '—', color: null };
  if (!h.cartTransform?.deployed) return { label: 'Not deployed', color: '#dc3545' };
  if (!h.cartTransform?.active) return { label: 'Inactive', color: '#dc3545' };
  return { label: 'Active', color: '#28a745' };
}

function productState(h: any): CellState {
  if (!h) return { label: '—', color: null };
  if (!h.dummyProduct?.idOnRecord) return { label: 'Missing', color: '#dc3545' };
  if (!h.dummyProduct?.exists) return { label: 'Deleted', color: '#dc3545' };
  return { label: 'OK', color: '#28a745' };
}

function metafieldState(h: any): CellState {
  if (!h || !h.dummyProduct?.idOnRecord) return { label: '—', color: null };
  return h.metafieldSync?.inSync
    ? { label: 'In sync', color: '#28a745' }
    : { label: 'Out of sync', color: '#fd7e14' };
}

function HealthCell({ s }: { s: CellState }) {
  if (!s.color) return <span style={{ color: '#adb5bd', fontSize: '12px' }}>{s.label}</span>;
  return (
    <span style={{ fontSize: '11px', padding: '3px 8px', borderRadius: '4px', color: 'white', background: s.color, fontWeight: 'bold', whiteSpace: 'nowrap' }}>
      {s.label}
    </span>
  );
}
