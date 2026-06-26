// app/routes/admin.shop-jobs.$shop.tsx - Per-shop job dashboard (grouped by subscription)

import { json } from "@remix-run/node";
import type { LoaderFunctionArgs, ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher, Link } from "@remix-run/react";
import { useState } from "react";
import { getJobDetails, markJobAsCancelled } from "../services/queue/job-tracking";
import { requireAdmin } from "../lib/require-admin.server";
import { shopQueueManager, getShopQueueStats, destroyJob, scheduleSingleDeliveryJob } from "../services/queue/shop-queue-manager";
import { db } from "../db.server";
import { eq, and, desc } from "drizzle-orm";
import { scheduledJobsTable, subscriptionDetailsTable, bundleDetailsTable } from "../../drizzle/schema";

// ==========================================
// LOADER
// ==========================================
export async function loader({ params, request }: LoaderFunctionArgs) {
  await requireAdmin(request);
  const shop = decodeURIComponent(params.shop || "");
  if (!shop) return json({ error: "Missing shop parameter" }, { status: 400 });

  const url = new URL(request.url);
  const tab = url.searchParams.get("tab") || "subscription";

  try {
    let queueStats = null;
    try { queueStats = await getShopQueueStats(shop); } catch { }

    // Fetch ALL jobs for this shop (no pagination — group client-side)
    const allJobs = await db
      .select()
      .from(scheduledJobsTable)
      .where(and(
        eq(scheduledJobsTable.shop, shop),
        eq(scheduledJobsTable.purchase_option, tab === "bundle" ? "bundle" : "subscription"),
      ))
      .orderBy(desc(scheduledJobsTable.scheduled_to_run_at));

    // Check BullMQ state for pending/active jobs only (skip terminal states)
    const queue = shopQueueManager.getQueue(shop);
    const jobsWithState = await Promise.all(
      allJobs.map(async (dbJob) => {
        let queueState: string = "n/a";
        let queueInfo: any = null;

        if (dbJob.status === "pending" || dbJob.status === "active") {
          try {
            const bullJob = await queue.getJob(dbJob.job_id);
            if (bullJob) {
              const state = await bullJob.getState();
              queueState = state || "unknown";
              queueInfo = {
                failedReason: bullJob.failedReason || null,
                stacktrace: bullJob.stacktrace || [],
                attemptsMade: bullJob.attemptsMade,
                processedOn: bullJob.processedOn || null,
                finishedOn: bullJob.finishedOn || null,
                delay: bullJob.delay || 0,
                timestamp: bullJob.timestamp,
              };
            } else {
              queueState = "missing";
            }
          } catch { queueState = "error"; }
        }

        const isStuck = (dbJob.status === "pending" || dbJob.status === "active") && queueState === "missing";
        return { ...dbJob, queueState, queueInfo, isStuck };
      })
    );

    // Group by subscription_code
    const grouped: Record<string, any[]> = {};
    for (const job of jobsWithState) {
      const code = job.subscription_code || "unknown";
      if (!grouped[code]) grouped[code] = [];
      grouped[code].push(job);
    }

    // Fetch subscription info for each code
    const subTable = tab === "bundle" ? bundleDetailsTable : subscriptionDetailsTable;
    const codeField = tab === "bundle" ? bundleDetailsTable.bundleCode : subscriptionDetailsTable.subscriptionCode;
    const statusField = tab === "bundle" ? bundleDetailsTable.status : subscriptionDetailsTable.planStatus;

    const subInfoMap: Record<string, { customer: string; email: string; status: string }> = {};
    for (const code of Object.keys(grouped)) {
      try {
        const rows = await db
          .select({
            customer: subTable.customer,
            email: subTable.customerEmail,
            status: statusField,
          })
          .from(subTable)
          .where(and(eq(subTable.shop, shop), eq(codeField, code)))
          .limit(1);
        if (rows[0]) {
          subInfoMap[code] = { customer: rows[0].customer, email: rows[0].email, status: rows[0].status || "active" };
        }
      } catch { }
    }

    // Build reschedule chain map: jobId → previous scheduled_to_run_at
    const rescheduleMap: Record<string, string> = {};
    for (const job of jobsWithState) {
      if (job.rescheduled_from_job_id) {
        const fromJob = jobsWithState.find(j => j.job_id === job.rescheduled_from_job_id);
        if (fromJob?.scheduled_to_run_at) {
          rescheduleMap[job.job_id] = fromJob.scheduled_to_run_at instanceof Date
            ? fromJob.scheduled_to_run_at.toISOString()
            : String(fromJob.scheduled_to_run_at);
        }
      }
    }

    // Timeline viewer data
    let timelineData: any[] = [];
    if (tab === "timeline") {
      const subRows = await db.select({ id: subscriptionDetailsTable.id, code: subscriptionDetailsTable.subscriptionCode, customer: subscriptionDetailsTable.customer, details: subscriptionDetailsTable.details }).from(subscriptionDetailsTable).where(eq(subscriptionDetailsTable.shop, shop));
      const bundleRows = await db.select({ id: bundleDetailsTable.id, code: bundleDetailsTable.bundleCode, customer: bundleDetailsTable.customer, details: bundleDetailsTable.details }).from(bundleDetailsTable).where(eq(bundleDetailsTable.shop, shop));

      const allRows = [
        ...subRows.map((r: any) => ({ ...r, type: 'subscription' })),
        ...bundleRows.map((r: any) => ({ ...r, type: 'bundle' })),
      ];
      timelineData = allRows.map((row: any) => {
        let timeline: any[] = [];
        try { timeline = row.details ? JSON.parse(row.details) : []; } catch {}
        return {
          id: row.id,
          code: row.code,
          customer: row.customer,
          type: row.type || 'subscription',
          deliveries: timeline.filter(Boolean).map((entry: any, idx: number) => ({
            index: idx,
            deliveryNumber: entry.deliveryNumber,
            status: entry.status,
            datetime: entry.datetime,
            paymentMethod: entry.payment_method,
            subtotalAmount: entry.subtotalAmount,
            totalAmount: entry.totalAmount,
            taxAmount: entry.taxAmount,
            shippingCost: entry.shippingCost,
            taxesIncluded: entry.taxesIncluded,
            products: (entry.products || []).map((p: any) => ({
              variantId: p.variantId,
              title: p.productTitle,
              price: p.price,
              originalPrice: p.originalPrice,
              quantity: p.quantity,
            })),
            freebieIds: entry.freebieIds || [],
            additionalProducts: entry.additionalProducts || [],
            updates: (entry.updates || []).map((u: any) => ({
              timestamp: u.timestamp,
              lastModified: u.last_modified,
              initiatedBy: u.initiated_by,
              paymentStatus: u.payment_status,
              totalCharge: u.total_charge,
              changes: u.changes || [],
              breakdown: u.breakdown || [],
            })),
          })),
        };
      });
    }

    return json({
      shop, tab, queueStats, grouped, subInfoMap, rescheduleMap,
      totalJobs: jobsWithState.length,
      timelineData,
      success: true,
    });
  } catch (error: any) {
    return json({ shop, tab, error: error.message, success: false });
  }
}

// ==========================================
// ACTION (unchanged)
// ==========================================
export async function action({ request, params }: ActionFunctionArgs) {
  await requireAdmin(request);
  const shop = decodeURIComponent(params.shop || "");
  const formData = await request.formData();
  const actionType = formData.get("action")?.toString();

  try {
    if (actionType === "cancel-job") {
      const jobId = formData.get("jobId")?.toString();
      if (!jobId) return json({ success: false, error: "Missing jobId" });
      await markJobAsCancelled(jobId, "manual");
      await destroyJob(jobId);
      return json({ success: true, message: `Job ${jobId} cancelled` });
    }

    if (actionType === "retry-job") {
      const jobId = formData.get("jobId")?.toString();
      if (!jobId) return json({ success: false, error: "Missing jobId" });

      const job = await getJobDetails(jobId);
      if (!job) return json({ success: false, error: "Job not found in DB" });
      if (job.status !== "failed" && job.status !== "pending") {
        return json({ success: false, error: `Cannot retry job with status: ${job.status}` });
      }

      await markJobAsCancelled(jobId, "replaced_by_retry");
      await destroyJob(jobId);

      let customerEmail = (job.job_data as any)?.customerEmail || "";
      if (!customerEmail && job.subscription_id) {
        if (job.purchase_option === "bundle") {
          const rows = await db.select({ email: bundleDetailsTable.customerEmail }).from(bundleDetailsTable).where(eq(bundleDetailsTable.id, job.subscription_id)).limit(1);
          customerEmail = rows[0]?.email || "";
        } else {
          const rows = await db.select({ email: subscriptionDetailsTable.customerEmail }).from(subscriptionDetailsTable).where(eq(subscriptionDetailsTable.id, job.subscription_id)).limit(1);
          customerEmail = rows[0]?.email || "";
        }
      }

      await scheduleSingleDeliveryJob(
        shop,
        {
          subscriptionId: job.subscription_id,
          subscriptionCode: job.subscription_code || "",
          customerEmail,
          orderIndex: job.order_index,
          deliveryDate: (job.delivery_date || job.scheduled_to_run_at)?.toISOString(),
          purchase_option: job.purchase_option || "subscription",
        },
        0
      );

      return json({ success: true, message: `Retried: old ${jobId} cancelled, new job scheduled` });
    }

    return json({ success: false, error: "Invalid action" });
  } catch (error: any) {
    return json({ success: false, error: error.message });
  }
}

// ==========================================
// STYLES
// ==========================================
const STATUS_COLORS: Record<string, string> = {
  pending: '#ffc107', active: '#007bff', completed: '#28a745',
  failed: '#dc3545', cancelled: '#6c757d', rescheduled: '#6f42c1',
  stuck: '#fd7e14', missing: '#dc3545', paused: '#fd7e14',
  delayed: '#6f42c1', waiting: '#ffc107', unknown: '#868e96', 'n/a': '#dee2e6',
};

const RECONCILE_COLORS: Record<string, string> = {
  confirmed: '#28a745', recovered: '#fd7e14', missing_data: '#dc3545',
};

function fmtDate(val: string | number | Date | null | undefined): string {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '-';
  const month = d.toLocaleString('en-US', { month: 'short' });
  const day = d.getDate();
  const time = d.toTimeString().slice(0, 5);
  return `${month} ${day}, ${time}`;
}

function fmtCancelReason(reason: string | null | undefined): string {
  switch (reason) {
    case 'subscription_paused': return 'Subscription paused';
    case 'subscription_cancelled': return 'Subscription cancelled';
    case 'payg_non_payment': return 'PAYG non-payment';
    case 'payg_payment_received': return 'Payment received';
    case 'edit_payment_received': return 'Edit payment received';
    case 'manual': return 'Manually cancelled';
    case 'replaced_by_retry': return 'Replaced by retry';
    case 'missing_data': return 'Missing data (reconciler)';
    default: return reason || 'Cancelled';
  }
}

function fmtJobType(type: string): string {
  switch (type) {
    case 'delivery': return 'Delivery';
    case 'payg_email': return 'PAYG Reminder';
    case 'payg_reminder': return 'PAYG Reminder';
    case 'pause_check': return 'Pause Check';
    default: return type;
  }
}

function Badge({ label, color }: { label: string; color: string }) {
  return (
    <span style={{
      background: color, color: 'white', padding: '2px 8px', borderRadius: '10px',
      fontSize: '10px', fontWeight: 'bold', textTransform: 'uppercase', whiteSpace: 'nowrap',
    }}>{label}</span>
  );
}

function StatusBadge({ status, isStuck }: { status: string; isStuck?: boolean }) {
  const label = isStuck ? 'STUCK' : status;
  const color = isStuck ? STATUS_COLORS.stuck : (STATUS_COLORS[status] || '#868e96');
  return <Badge label={label} color={color} />;
}

function RedisBadge({ inRedis, reconcileStatus }: { inRedis?: boolean; reconcileStatus?: string | null }) {
  if (reconcileStatus) {
    return <Badge label={reconcileStatus} color={RECONCILE_COLORS[reconcileStatus] || '#868e96'} />;
  }
  if (inRedis === true) return <Badge label="In Redis" color="#28a745" />;
  if (inRedis === false) return <Badge label="Not in Redis" color="#868e96" />;
  return null;
}

const cardStyle: React.CSSProperties = {
  background: 'white', border: '1px solid #dee2e6', borderRadius: '8px',
  marginBottom: '16px', boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
};
const sectionHeader: React.CSSProperties = {
  padding: '8px 14px', background: '#f8f9fa', borderBottom: '1px solid #eee',
  fontSize: '12px', fontWeight: 'bold', color: '#495057', cursor: 'pointer',
  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
};
const thStyle: React.CSSProperties = { padding: '6px 8px', borderBottom: '2px solid #dee2e6', fontSize: '11px', fontWeight: 'bold', textAlign: 'left' };
const tdStyle: React.CSSProperties = { padding: '5px 8px', fontSize: '12px' };
const btnStyle = (bg: string): React.CSSProperties => ({
  background: bg, color: 'white', border: 'none', padding: '3px 8px',
  borderRadius: '3px', cursor: 'pointer', fontSize: '10px', fontWeight: 'bold',
});
const subTabStyle = (active: boolean): React.CSSProperties => ({
  padding: '6px 14px', border: 'none', borderBottom: active ? '2px solid #495057' : '2px solid transparent',
  background: 'transparent', cursor: 'pointer', fontWeight: active ? 'bold' : 'normal',
  fontSize: '12px', color: active ? '#495057' : '#6c757d',
});
const tabStyle = (active: boolean): React.CSSProperties => ({
  padding: '8px 20px', border: 'none', borderBottom: active ? '3px solid #007bff' : '3px solid transparent',
  background: 'transparent', cursor: 'pointer', fontWeight: active ? 'bold' : 'normal',
  fontSize: '14px', color: active ? '#007bff' : '#6c757d',
});

// ==========================================
// COMPONENT
// ==========================================
export default function ShopJobsPage() {
  const data = useLoaderData<typeof loader>() as any;
  const fetcher = useFetcher();
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [activeJobTab, setActiveJobTab] = useState<Record<string, string>>({});
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  const [searchCode, setSearchCode] = useState("");

  console.log("[STALE CHECK] admin.shop-jobs build: 2026-03-15T05:00");

  if (!data.success) {
    return (
      <div style={{ padding: '20px', fontFamily: 'Arial, sans-serif' }}>
        <Link to="/admin/shop-queues" style={{ color: '#007bff' }}>Back to Dashboard</Link>
        <h1>Error</h1>
        <p style={{ color: '#dc3545' }}>{data.error}</p>
      </div>
    );
  }

  const { shop, tab, queueStats, grouped, subInfoMap, rescheduleMap, totalJobs, timelineData } = data;
  const actionResult = fetcher.data as any;

  const toggleCard = (code: string) => {
    setExpandedCards(prev => ({ ...prev, [code]: !prev[code] }));
  };

  const getJobTab = (code: string) => activeJobTab[code] || 'delivery';
  const setJobTab = (code: string, tab: string) => {
    setActiveJobTab(prev => ({ ...prev, [code]: tab }));
  };

  const subscriptionCodes = Object.keys(grouped).sort()
    .filter(code => !searchCode || code.toLowerCase().includes(searchCode.toLowerCase()));

  return (
    <div style={{ padding: '20px', fontFamily: 'Arial, sans-serif', maxWidth: '1200px' }}>
      {/* Header */}
      <div style={{ marginBottom: '10px' }}>
        <Link to="/admin/shop-queues" style={{ color: '#007bff', fontSize: '13px' }}>Back to Dashboard</Link>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
        <h1 style={{ margin: 0, fontSize: '1.3em' }}>{shop}</h1>
        <span style={{ fontSize: '12px', color: '#6c757d' }}>{totalJobs} jobs</span>
      </div>

      {/* Action result */}
      {actionResult?.message && (
        <div style={{
          background: actionResult.success ? '#d4edda' : '#f8d7da',
          border: `1px solid ${actionResult.success ? '#28a745' : '#dc3545'}`,
          borderRadius: '6px', padding: '10px 14px', marginBottom: '12px', fontSize: '13px',
        }}>
          {actionResult.message || actionResult.error}
        </div>
      )}

      {/* Queue Stats */}
      {queueStats && (
        <div style={{ display: 'flex', gap: '12px', marginBottom: '18px', flexWrap: 'wrap' }}>
          {[
            { label: 'Waiting', value: queueStats.waiting, color: '#ffc107' },
            { label: 'Active', value: queueStats.active, color: '#007bff' },
            { label: 'Completed', value: queueStats.completed, color: '#28a745' },
            { label: 'Failed', value: queueStats.failed, color: '#dc3545' },
            { label: 'Delayed', value: queueStats.delayed, color: '#6f42c1' },
          ].map(s => (
            <div key={s.label} style={{ background: '#f8f9fa', padding: '8px 14px', borderRadius: '6px', textAlign: 'center', minWidth: '70px' }}>
              <div style={{ color: s.color, fontWeight: 'bold', fontSize: '1.1em' }}>{s.value}</div>
              <div style={{ fontSize: '10px', color: '#6c757d' }}>{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div style={{ borderBottom: '1px solid #dee2e6', marginBottom: '20px' }}>
        <Link to={`/admin/shop-jobs/${encodeURIComponent(shop)}?tab=subscription`} style={{ textDecoration: 'none' }}>
          <button style={tabStyle(tab === 'subscription')}>Product Subscriptions</button>
        </Link>
        <Link to={`/admin/shop-jobs/${encodeURIComponent(shop)}?tab=bundle`} style={{ textDecoration: 'none' }}>
          <button style={tabStyle(tab === 'bundle')}>Bundle Subscriptions</button>
        </Link>
        <Link to={`/admin/shop-jobs/${encodeURIComponent(shop)}?tab=timeline`} style={{ textDecoration: 'none' }}>
          <button style={tabStyle(tab === 'timeline')}>Timeline Viewer</button>
        </Link>
        <Link to={`/admin/metaobject-sync/${encodeURIComponent(shop)}`} style={{ textDecoration: 'none', float: 'right' }}>
          <button style={tabStyle(false)}>Metaobject sync ↗</button>
        </Link>
      </div>

      {/* Search */}
      <input
        type="text"
        placeholder="Search by subscription code..."
        value={searchCode}
        onChange={e => setSearchCode(e.target.value)}
        style={{
          width: '100%', padding: '8px 12px', marginBottom: '16px', border: '1px solid #dee2e6',
          borderRadius: '6px', fontSize: '13px', boxSizing: 'border-box',
        }}
      />

      {/* Timeline Viewer */}
      {tab === 'timeline' && (
        <div>
          {(!timelineData || timelineData.length === 0) ? (
            <div style={{ padding: '40px', textAlign: 'center', background: '#f8f9fa', borderRadius: '8px', border: '2px dashed #dee2e6', color: '#6c757d' }}>
              No subscriptions found for this shop
            </div>
          ) : (
            timelineData.map((sub: any) => (
              <div key={`${sub.type}-${sub.id}`} style={{ border: '1px solid #dee2e6', borderRadius: '8px', marginBottom: '12px', overflow: 'hidden' }}>
                <div
                  onClick={() => toggleCard(`${sub.type}-${sub.id}`)}
                  style={{ padding: '10px 14px', background: '#f8f9fa', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <div>
                    <strong style={{ fontSize: '13px' }}>{sub.code}</strong>
                    <span style={{ fontSize: '11px', color: '#6c757d', marginLeft: '8px' }}>{sub.customer}</span>
                    <span style={{ fontSize: '10px', color: '#fff', background: sub.type === 'bundle' ? '#6f42c1' : '#007bff', padding: '1px 6px', borderRadius: '4px', marginLeft: '8px' }}>{sub.type}</span>
                  </div>
                  <span style={{ fontSize: '11px', color: '#6c757d' }}>{sub.deliveries.length} deliveries</span>
                </div>

                {expandedCards[`${sub.type}-${sub.id}`] && (
                  <div style={{ padding: '10px' }}>
                    {sub.deliveries.map((del: any) => (
                      <div key={del.index} style={{ border: '1px solid #e9ecef', borderRadius: '6px', marginBottom: '8px', overflow: 'hidden' }}>
                        {/* Delivery header */}
                        <div style={{ padding: '8px 12px', background: del.status === 1 ? '#d4edda' : '#fff3cd', display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                          <span><strong>#{del.deliveryNumber}</strong> (idx: {del.index}) — {del.paymentMethod}</span>
                          <span>{del.status === 1 ? '✅ Completed' : '⏳ Pending'} — {del.datetime ? new Date(del.datetime).toLocaleDateString() : 'n/a'}</span>
                        </div>

                        {/* Pricing */}
                        <div style={{ padding: '6px 12px', fontSize: '11px', background: '#f8f9fa', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                          <span>Subtotal: <strong>{del.subtotalAmount}</strong></span>
                          <span>Tax: <strong>{del.taxAmount}</strong>{del.taxesIncluded ? ' (incl)' : ''}</span>
                          <span>Shipping: <strong>{del.shippingCost}</strong></span>
                          <span>Total: <strong>{del.totalAmount}</strong></span>
                        </div>

                        {/* Products */}
                        <div style={{ padding: '6px 12px' }}>
                          <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#495057', marginBottom: '4px' }}>Products ({del.products.length})</div>
                          <table style={{ width: '100%', fontSize: '10px', borderCollapse: 'collapse' }}>
                            <thead>
                              <tr style={{ background: '#e9ecef' }}>
                                <th style={{ padding: '3px 6px', textAlign: 'left' }}>Title</th>
                                <th style={{ padding: '3px 6px', textAlign: 'right' }}>Price</th>
                                <th style={{ padding: '3px 6px', textAlign: 'right' }}>Original</th>
                                <th style={{ padding: '3px 6px', textAlign: 'right' }}>Qty</th>
                                <th style={{ padding: '3px 6px', textAlign: 'left' }}>VariantId</th>
                              </tr>
                            </thead>
                            <tbody>
                              {del.products.map((p: any, pi: number) => (
                                <tr key={pi} style={{ borderBottom: '1px solid #f1f3f5' }}>
                                  <td style={{ padding: '3px 6px' }}>{p.title}</td>
                                  <td style={{ padding: '3px 6px', textAlign: 'right' }}>{p.price}</td>
                                  <td style={{ padding: '3px 6px', textAlign: 'right', color: p.originalPrice > p.price ? '#dc3545' : '#6c757d' }}>{p.originalPrice}</td>
                                  <td style={{ padding: '3px 6px', textAlign: 'right' }}>{p.quantity}</td>
                                  <td style={{ padding: '3px 6px', fontSize: '9px', color: '#6c757d' }}>{String(p.variantId).replace('gid://shopify/ProductVariant/', '')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* FreebieIds */}
                        {del.freebieIds.length > 0 && (
                          <div style={{ padding: '4px 12px', fontSize: '10px' }}>
                            <strong style={{ color: '#28a745' }}>Freebies:</strong> {del.freebieIds.map((id: string) => String(id).replace('gid://shopify/ProductVariant/', '')).join(', ')}
                          </div>
                        )}

                        {/* Additional Products */}
                        {del.additionalProducts.length > 0 && (
                          <div style={{ padding: '4px 12px', fontSize: '10px' }}>
                            <strong style={{ color: '#007bff' }}>Additional Products:</strong>
                            {del.additionalProducts.map((ap: any, ai: number) => (
                              <span key={ai} style={{ marginLeft: '6px' }}>{ap.title} (${ap.price} ×{ap.quantity || 1})</span>
                            ))}
                          </div>
                        )}

                        {/* Updates */}
                        {del.updates.length > 0 && (
                          <div style={{ padding: '6px 12px', borderTop: '1px solid #e9ecef' }}>
                            <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#495057', marginBottom: '4px' }}>Updates ({del.updates.length})</div>
                            {del.updates.map((upd: any, ui: number) => (
                              <div key={ui} style={{ border: '1px solid #dee2e6', borderRadius: '4px', marginBottom: '6px', overflow: 'hidden' }}>
                                <div style={{
                                  padding: '4px 8px', fontSize: '10px',
                                  background: upd.paymentStatus === 'completed' ? '#d4edda' : upd.paymentStatus === 'pending' ? '#fff3cd' : '#f8d7da',
                                  display: 'flex', justifyContent: 'space-between',
                                }}>
                                  <span><strong>{upd.paymentStatus}</strong> — charge: {upd.totalCharge} — by: {upd.initiatedBy || 'merchant'}</span>
                                  <span>{upd.timestamp ? new Date(upd.timestamp).toLocaleString() : 'n/a'}</span>
                                </div>
                                {upd.changes.length > 0 && (
                                  <div style={{ padding: '4px 8px' }}>
                                    {upd.changes.map((ch: any, ci: number) => (
                                      <div key={ci} style={{ fontSize: '10px', padding: '2px 0', borderBottom: '1px solid #f1f3f5' }}>
                                        <strong style={{ color: '#495057' }}>{ch.type}</strong>
                                        <pre style={{ margin: '2px 0', fontSize: '9px', background: '#f8f9fa', padding: '4px', borderRadius: '3px', overflow: 'auto', maxHeight: '80px', whiteSpace: 'pre-wrap' }}>
                                          {JSON.stringify(ch, null, 2)}
                                        </pre>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {upd.breakdown.length > 0 && (
                                  <div style={{ padding: '4px 8px', background: '#f8f9fa', fontSize: '10px' }}>
                                    <strong>Breakdown:</strong>
                                    {upd.breakdown.map((b: any, bi: number) => (
                                      <span key={bi} style={{ marginLeft: '8px' }}>{b.label}: {b.amount} ({b.type})</span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Subscription Cards (hidden on timeline tab) */}
      {tab !== 'timeline' && (subscriptionCodes.length === 0 ? (
        <div style={{ padding: '40px', textAlign: 'center', background: '#f8f9fa', borderRadius: '8px', border: '2px dashed #dee2e6', color: '#6c757d' }}>
          No {tab === 'bundle' ? 'bundle' : 'product'} subscription jobs found for this shop
        </div>
      ) : (
        subscriptionCodes.map(code => {
          const jobs = grouped[code] || [];
          const info = subInfoMap[code];

          // Group by job type
          const deliveryJobs = jobs.filter((j: any) => j.job_type === 'delivery');
          const reminderJobs = jobs.filter((j: any) => j.job_type === 'payg_email' || j.job_type === 'payg_reminder');
          const pauseJobs = jobs.filter((j: any) => j.job_type === 'pause_check');

          const pendingCount = jobs.filter((j: any) => j.status === 'pending').length;
          const failedCount = jobs.filter((j: any) => j.status === 'failed').length;
          const stuckCount = jobs.filter((j: any) => j.isStuck).length;

          const isCardExpanded = expandedCards[code] || false;
          const currentTab = getJobTab(code);
          const tabJobs = currentTab === 'delivery' ? deliveryJobs
            : currentTab === 'reminders' ? reminderJobs
            : pauseJobs;

          return (
            <div key={code} style={cardStyle}>
              {/* Subscription Header — clickable to expand/collapse */}
              <div
                onClick={() => toggleCard(code)}
                style={{ padding: '12px 16px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: isCardExpanded ? '1px solid #eee' : 'none' }}
              >
                <div>
                  <span style={{ fontSize: '13px', color: '#6c757d', marginRight: '6px' }}>{isCardExpanded ? '▼' : '▶'}</span>
                  <span style={{ fontWeight: 'bold', fontSize: '15px', marginRight: '10px' }}>#{code}</span>
                  {info && (
                    <>
                      <span style={{ fontSize: '13px', color: '#495057', marginRight: '8px' }}>{info.customer}</span>
                      <span style={{ fontSize: '12px', color: '#6c757d' }}>{info.email}</span>
                    </>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  {info && <StatusBadge status={info.status} />}
                  <span style={{ fontSize: '11px', color: '#6c757d' }}>{jobs.length} jobs</span>
                  {pendingCount > 0 && <Badge label={`${pendingCount} pending`} color="#ffc107" />}
                  {failedCount > 0 && <Badge label={`${failedCount} failed`} color="#dc3545" />}
                  {stuckCount > 0 && <Badge label={`${stuckCount} stuck`} color="#fd7e14" />}
                </div>
              </div>

              {isCardExpanded && (
                <>
                  {/* Job type tabs */}
                  <div style={{ borderBottom: '1px solid #eee', padding: '0 12px', background: '#fafafa' }}>
                    {deliveryJobs.length > 0 && (
                      <button onClick={() => setJobTab(code, 'delivery')} style={subTabStyle(currentTab === 'delivery')}>
                        Delivery ({deliveryJobs.length})
                      </button>
                    )}
                    {reminderJobs.length > 0 && (
                      <button onClick={() => setJobTab(code, 'reminders')} style={subTabStyle(currentTab === 'reminders')}>
                        Reminders ({reminderJobs.length})
                      </button>
                    )}
                    {pauseJobs.length > 0 && (
                      <button onClick={() => setJobTab(code, 'pause')} style={subTabStyle(currentTab === 'pause')}>
                        Pause Checks ({pauseJobs.length})
                      </button>
                    )}
                  </div>

                  {/* Active tab content */}
                  {tabJobs.length > 0 && (
                    <JobTypeSection
                      jobs={tabJobs}
                      expandedJobId={expandedJobId}
                      onExpandJob={setExpandedJobId}
                      fetcher={fetcher}
                      rescheduleMap={rescheduleMap}
                    />
                  )}
                </>
              )}
            </div>
          );
        })
      ))}
    </div>
  );
}

// ==========================================
// JOB TYPE SECTION (table for active tab)
// ==========================================
function JobTypeSection({ jobs, expandedJobId, onExpandJob, fetcher, rescheduleMap }: {
  jobs: any[]; expandedJobId: string | null; onExpandJob: (id: string | null) => void;
  fetcher: any; rescheduleMap: Record<string, string>;
}) {
  return (
    <div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#f8f9fa' }}>
                <th style={thStyle}>Del #</th>
                <th style={thStyle}>Status</th>
                <th style={thStyle}>Outcome</th>
                <th style={thStyle}>Scheduled For</th>
                <th style={thStyle}>Started</th>
                <th style={thStyle}>Finished</th>
                <th style={thStyle}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job: any) => {
                const finishedAt = job.completed_at || job.failed_at || job.cancelled_at;
                const isExpanded = expandedJobId === job.job_id;
                const canRetry = job.status === 'failed' || job.isStuck;
                const canCancel = job.status === 'pending' && !job.isStuck;
                const prevSchedule = rescheduleMap[job.job_id];

                return (
                  <React.Fragment key={job.job_id}>
                    <tr style={{ borderBottom: '1px solid #f0f0f0', background: job.isStuck ? '#fff8f0' : 'white' }}>
                      <td style={{ ...tdStyle, fontWeight: 'bold', textAlign: 'center' }}>
                        {job.delivery_number ?? job.order_index ?? '-'}
                        {job.rescheduled_from_job_id && (
                          <div style={{ fontSize: '9px', color: '#6f42c1', fontWeight: 'normal' }} title={`Rescheduled from: ${job.rescheduled_from_job_id}`}>
                            ↰ rescheduled
                          </div>
                        )}
                      </td>
                      <td style={tdStyle}><StatusBadge status={job.status} isStuck={job.isStuck} /></td>
                      <td style={tdStyle}><OutcomeCell job={job} /></td>
                      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                        {fmtDate(job.scheduled_to_run_at)}
                        {prevSchedule && (
                          <div style={{ fontSize: '10px', color: '#6f42c1' }}>
                            was: {fmtDate(prevSchedule)}
                          </div>
                        )}
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{fmtDate(job.started_at || job.queueInfo?.processedOn)}</td>
                      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{fmtDate(finishedAt || job.queueInfo?.finishedOn)}</td>
                      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', gap: '3px' }}>
                          <button onClick={() => onExpandJob(isExpanded ? null : job.job_id)} style={btnStyle('#17a2b8')}>
                            {isExpanded ? 'Hide' : 'Info'}
                          </button>
                          {canRetry && (
                            <button onClick={() => {
                              if (confirm(`Retry this job?\nCancels old job and creates a new immediate one.`))
                                fetcher.submit({ action: 'retry-job', jobId: job.job_id }, { method: 'post' });
                            }} style={btnStyle('#28a745')}>Retry</button>
                          )}
                          {canCancel && (
                            <button onClick={() => {
                              if (confirm(`Cancel this job?`))
                                fetcher.submit({ action: 'cancel-job', jobId: job.job_id }, { method: 'post' });
                            }} style={btnStyle('#dc3545')}>Cancel</button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr style={{ background: '#f8f9fa' }}>
                        <td colSpan={7} style={{ padding: '10px 14px' }}>
                          <JobDetailsPanel job={job} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
    </div>
  );
}

// ==========================================
// OUTCOME CELL — brief inline outcome per status
// ==========================================
function OutcomeCell({ job }: { job: any }) {
  const result = job.result as any;

  switch (job.status) {
    case 'completed': {
      if (job.job_type === 'delivery' && result?.orderName) {
        return <span style={{ color: '#28a745', fontSize: '11px', fontWeight: 'bold' }}>{result.orderName}</span>;
      }
      if ((job.job_type === 'payg_email' || job.job_type === 'payg_reminder') && job.email_sent) {
        return <span style={{ color: '#28a745', fontSize: '11px' }}>Email sent</span>;
      }
      if (job.job_type === 'pause_check') {
        return <span style={{ color: '#28a745', fontSize: '11px' }}>Check done</span>;
      }
      return <span style={{ color: '#28a745', fontSize: '11px' }}>Done</span>;
    }
    case 'failed': {
      const err = job.error_message || job.queueInfo?.failedReason || '';
      return <span style={{ color: '#dc3545', fontSize: '10px' }} title={err}>{err.slice(0, 40) || 'Failed'}{err.length > 40 ? '...' : ''}</span>;
    }
    case 'cancelled':
      return <span style={{ color: '#6c757d', fontSize: '11px' }}>{fmtCancelReason(job.cancellation_reason)}</span>;
    case 'rescheduled':
      return <span style={{ color: '#6f42c1', fontSize: '11px' }}>Rescheduled</span>;
    case 'pending':
    case 'active':
      return <RedisBadge inRedis={job.queued_in_redis} reconcileStatus={job.reconciliation_status} />;
    default:
      return <span style={{ fontSize: '11px', color: '#868e96' }}>-</span>;
  }
}

// ==========================================
// DETAIL PANEL — status-aware
// ==========================================
function JobDetailsPanel({ job }: { job: any }) {
  const qi = job.queueInfo;
  const result = job.result as any;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '11px' }}>
      {/* Left: Job identity */}
      <div>
        <strong style={{ color: '#6c757d' }}>Job Details</strong>
        <pre style={preStyle}>
{`Job ID: ${job.job_id}
Type: ${fmtJobType(job.job_type)}
Subscription ID: ${job.subscription_id ?? '-'}
Delivery #: ${job.delivery_number ?? '-'}
Delivery Date: ${fmtDate(job.delivery_date)}
Created: ${fmtDate(job.scheduled_at)}
Run At: ${fmtDate(job.scheduled_to_run_at)}
Attempts: ${job.attempt_number ?? '-'} / ${job.max_attempts ?? '-'}`}
        </pre>
        {(job.rescheduled_from_job_id || job.rescheduled_to_job_id) && (
          <>
            <strong style={{ color: '#6f42c1', marginTop: '6px', display: 'block' }}>Reschedule Chain</strong>
            <pre style={{ ...preStyle, background: '#f0e6ff' }}>
{[
  job.rescheduled_from_job_id && `Created from: ${job.rescheduled_from_job_id}`,
  job.rescheduled_from_job_id && `Reason: ${job.job_id.includes('-rescheduled-') ? 'Delivery date changed (auto-reschedule)' : job.job_id.includes('-retry-') ? 'Previous delivery not yet completed' : 'Rescheduled by system'}`,
  job.rescheduled_to_job_id && `Replaced by: ${job.rescheduled_to_job_id}`,
].filter(Boolean).join('\n')}
            </pre>
          </>
        )}
      </div>

      {/* Right: Status-specific info */}
      <div>
        {(job.status === 'pending' || job.status === 'active') && (
          <>
            <strong style={{ color: '#6c757d' }}>Queue State</strong>
            {qi ? (
              <pre style={preStyle}>
{`BullMQ State: ${job.queueState}
Attempts Made: ${qi.attemptsMade}
Delay: ${qi.delay}ms
Queued: ${qi.timestamp ? fmtDate(qi.timestamp) : '-'}
Started: ${qi.processedOn ? fmtDate(qi.processedOn) : '-'}
In Redis: ${job.queued_in_redis ? 'Yes' : 'No'}
Reconciled: ${job.reconciliation_status || 'Not yet'} ${job.last_reconciled_at ? `(${fmtDate(job.last_reconciled_at)})` : ''}`}
              </pre>
            ) : (
              <pre style={{ ...preStyle, background: '#fff3cd' }}>
{job.isStuck
  ? 'Job missing from Redis — use Retry to recover'
  : 'Waiting in queue'}
              </pre>
            )}
          </>
        )}

        {job.status === 'completed' && (
          <>
            <strong style={{ color: '#28a745' }}>Outcome</strong>
            <pre style={{ ...preStyle, background: '#d4edda' }}>
{job.job_type === 'delivery' && result
  ? `Order Created Successfully
Order: ${result.orderName || '-'}
Order ID: ${result.orderId || '-'}
Processed: ${fmtDate(result.processedAt || job.completed_at)}
${result.orderSummary ? `Total: ${result.orderSummary.totalAmount || '-'}
Products: ${result.orderSummary.productsTotal || '-'}
Line Items: ${result.orderSummary.lineItemsCreated || '-'}` : ''}`
  : (job.job_type === 'payg_email' || job.job_type === 'payg_reminder')
    ? `Invoice Email Sent
${job.email_message_id ? `Message ID: ${job.email_message_id}` : ''}
${job.email_delivered_at ? `Delivered: ${fmtDate(job.email_delivered_at)}` : ''}
${job.email_opened_at ? `Opened: ${fmtDate(job.email_opened_at)}` : ''}
${job.email_bounced_at ? `BOUNCED: ${fmtDate(job.email_bounced_at)}` : ''}`.trim()
    : job.job_type === 'pause_check'
      ? `Pause Check Completed
${fmtDate(job.completed_at)}`
      : `Completed at ${fmtDate(job.completed_at)}`}
            </pre>
          </>
        )}

        {job.status === 'failed' && (
          <>
            <strong style={{ color: '#dc3545' }}>Failure Details</strong>
            <pre style={{ ...preStyle, background: '#f8d7da' }}>
{`Error: ${job.error_message || qi?.failedReason || 'Unknown error'}
Failed At: ${fmtDate(job.failed_at)}
Attempt: ${job.attempt_number ?? '-'} / ${job.max_attempts ?? '-'}
${qi?.failedReason && qi.failedReason !== job.error_message ? `BullMQ Reason: ${qi.failedReason}` : ''}`}
            </pre>
          </>
        )}

        {job.status === 'cancelled' && (
          <>
            <strong style={{ color: '#6c757d' }}>Cancellation</strong>
            <pre style={preStyle}>
{`Cancelled At: ${fmtDate(job.cancelled_at)}
Reason: ${fmtCancelReason(job.cancellation_reason)}${job.error_message ? `\nDetails: ${job.error_message}` : ''}`}
            </pre>
          </>
        )}

        {job.status === 'rescheduled' && (
          <>
            <strong style={{ color: '#6f42c1' }}>Rescheduled</strong>
            <pre style={{ ...preStyle, background: '#f0e6ff' }}>
{`Original Schedule: ${fmtDate(job.scheduled_to_run_at)}
New Job: ${job.rescheduled_to_job_id || '-'}
Reason: Delivery date changed — new job created`}
            </pre>
          </>
        )}
      </div>

      {/* Full-width error/stacktrace sections */}
      {qi?.stacktrace && qi.stacktrace.length > 0 && (
        <div style={{ gridColumn: '1 / -1' }}>
          <strong style={{ color: '#dc3545' }}>Stacktrace</strong>
          <pre style={{ ...preStyle, background: '#f8d7da', maxHeight: '120px' }}>
            {qi.stacktrace.join('\n---\n')}
          </pre>
        </div>
      )}
    </div>
  );
}

const preStyle: React.CSSProperties = {
  background: '#e9ecef', padding: '8px', borderRadius: '4px', fontSize: '10px',
  maxHeight: '200px', overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: '4px 0',
};

// Need React import for Fragment
import React from "react";
