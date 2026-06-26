// app/routes/app.orders.tsx
// Orders = the delivery worklist. Indexed on scheduledJobsTable `delivery` jobs
// (filter/sort/paginate in SQL), enriched per-page from each subscription/bundle timeline.
// "Which orders are getting placed, and when." Payment reminders live on their own screen.
import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useNavigate, useSearchParams, useNavigation } from "@remix-run/react";
import {
  Page,
  Card,
  Badge,
  Button,
  Text,
  Thumbnail,
  Tooltip,
  BlockStack,
  InlineStack,
  Divider,
  Collapsible,
  Pagination,
  TextField,
  Select,
  DatePicker,
  Popover,
  Tabs,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { useState, useEffect, useCallback, type CSSProperties, type ReactNode } from "react";
import { db } from "../db.server";
import { subscriptionDetailsTable, bundleDetailsTable, scheduledJobsTable } from "../../drizzle/schema";
import { eq, ne, and, or, not, ilike, gte, lte, asc, desc, inArray, sql } from "drizzle-orm";

const PAGE_SIZE = 50;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const url = new URL(request.url);
  const tab = url.searchParams.get("tab") === "bundle" ? "bundle" : "subscription";
  const status = url.searchParams.get("status") || "all";
  const q = (url.searchParams.get("q") || "").trim();
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const sort = url.searchParams.get("sort") === "delivery-asc" ? "delivery-asc" : "delivery-desc";
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1") || 1);

  try {
    const detailsTable = tab === "bundle" ? bundleDetailsTable : subscriptionDetailsTable;
    const codeCol = tab === "bundle" ? bundleDetailsTable.bundleCode : subscriptionDetailsTable.subscriptionCode;

    // Index on delivery jobs. Exclude superseded rows so each delivery yields one row:
    // 'rescheduled' (old reschedule) and retry-replaced cancellations.
    const conds: any[] = [
      eq(scheduledJobsTable.shop, shop),
      eq(scheduledJobsTable.job_type, "delivery"),
      eq(scheduledJobsTable.purchase_option, tab),
      ne(scheduledJobsTable.status, "rescheduled"),
      not(
        and(
          eq(scheduledJobsTable.status, "cancelled"),
          eq(scheduledJobsTable.cancellation_reason, "replaced_by_retry"),
        )!,
      ),
    ];
    if (status === "scheduled") conds.push(inArray(scheduledJobsTable.status, ["pending", "active"]));
    else if (status === "placed") conds.push(eq(scheduledJobsTable.status, "completed"));
    else if (status === "failed") conds.push(eq(scheduledJobsTable.status, "failed"));
    else if (status === "cancelled") conds.push(eq(scheduledJobsTable.status, "cancelled"));
    if (q) conds.push(or(ilike(codeCol, `%${q}%`), ilike(detailsTable.customer, `%${q}%`))!);
    if (from) conds.push(gte(scheduledJobsTable.delivery_date, new Date(`${from}T00:00:00`)));
    if (to) {
      const end = new Date(`${to}T00:00:00`);
      end.setHours(23, 59, 59, 999);
      conds.push(lte(scheduledJobsTable.delivery_date, end));
    }
    const whereExpr = and(...conds);

    // Total (for pagination) — same filters/join.
    const [cnt] = await db
      .select({ value: sql<number>`count(*)` })
      .from(scheduledJobsTable)
      .innerJoin(detailsTable, eq(detailsTable.id, scheduledJobsTable.subscription_id))
      .where(whereExpr);
    const total = Number(cnt?.value ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);

    // One page of delivery jobs joined to their contract.
    const jobRows = await db
      .select({
        jobId: scheduledJobsTable.job_id,
        status: scheduledJobsTable.status,
        cancellationReason: scheduledJobsTable.cancellation_reason,
        orderIndex: scheduledJobsTable.order_index,
        deliveryNumber: scheduledJobsTable.delivery_number,
        deliveryDate: scheduledJobsTable.delivery_date,
        scheduledToRunAt: scheduledJobsTable.scheduled_to_run_at,
        completedAt: scheduledJobsTable.completed_at,
        failedAt: scheduledJobsTable.failed_at,
        errorMessage: scheduledJobsTable.error_message,
        subscriptionId: scheduledJobsTable.subscription_id,
        code: codeCol,
        customer: detailsTable.customer,
        customerEmail: detailsTable.customerEmail,
        details: detailsTable.details,
      })
      .from(scheduledJobsTable)
      .innerJoin(detailsTable, eq(detailsTable.id, scheduledJobsTable.subscription_id))
      .where(whereExpr)
      .orderBy(sort === "delivery-asc" ? asc(scheduledJobsTable.delivery_date) : desc(scheduledJobsTable.delivery_date))
      .limit(PAGE_SIZE)
      .offset((safePage - 1) * PAGE_SIZE);

    // Enrich this page from the timeline entry at order_index (only ~50 timelines parsed).
    const rows = jobRows.map((j) => {
      let entry: any = null;
      let totalDeliveries = 0;
      try {
        const timeline = j.details ? JSON.parse(j.details) : [];
        entry = timeline[j.orderIndex as number] || null;
        totalDeliveries = timeline.filter(Boolean).length; // exclude the null at index 0
      } catch {
        /* malformed timeline — render without enrichment */
      }
      const products = (entry?.products || []).map((p: any) => ({ variantId: p.variantId, title: p.productTitle }));
      const iso = (d: any) => (d ? new Date(d).toISOString() : null);
      return {
        id: `${tab}-${j.subscriptionId}-${j.orderIndex}-${j.jobId}`,
        type: tab,
        subscriptionId: j.subscriptionId,
        deliveryIndex: j.orderIndex,
        code: j.code || "N/A",
        customer: j.customer || "Unknown",
        deliveryNumber: j.deliveryNumber || j.orderIndex,
        totalDeliveries,
        jobStatus: j.status,
        cancellationReason: j.cancellationReason || null,
        deliveryDate: iso(j.deliveryDate),
        scheduledToRunAt: iso(j.scheduledToRunAt),
        completedAt: iso(j.completedAt),
        failedAt: iso(j.failedAt),
        errorMessage: j.errorMessage || null,
        orderName: entry?.orderName || "",
        processedAt: entry?.processedAt || null,
        paymentMethod: entry?.payment_method || "N/A",
        amount: entry?.totalAmount ?? entry?.price ?? entry?.bundle_price ?? 0,
        currency: entry?.currency || "USD",
        products,
        productCount: products.length,
      };
    });

    // Batch-fetch product images for this page's variants (one call, not per-product).
    const toVariantGid = (v: any) =>
      String(v).startsWith("gid://") ? String(v) : `gid://shopify/ProductVariant/${v}`;
    const imageByVariant = new Map<string, string>();
    const variantGids = [
      ...new Set(rows.flatMap((r) => r.products).map((p: any) => p.variantId).filter(Boolean).map(toVariantGid)),
    ];
    if (variantGids.length > 0) {
      try {
        for (let i = 0; i < variantGids.length; i += 250) {
          const chunk = variantGids.slice(i, i + 250);
          const res = await admin.graphql(
            `query OrdersProductImages($ids: [ID!]!) {
              nodes(ids: $ids) { ... on ProductVariant { id product { featuredImage { url } } } }
            }`,
            { variables: { ids: chunk } },
          );
          const data = await res.json();
          for (const n of (data?.data?.nodes ?? [])) {
            if (n?.id) imageByVariant.set(n.id, n.product?.featuredImage?.url ?? "");
          }
        }
      } catch (imgErr) {
        console.error("⚠️ Could not fetch product images for orders:", imgErr);
      }
    }
    const withImages = rows.map((r) => ({
      ...r,
      productImages: r.products.map((p: any) => ({ title: p.title, imageUrl: imageByVariant.get(toVariantGid(p.variantId)) || null })),
    }));

    return json({ rows: withImages, total, totalPages, page: safePage, pageSize: PAGE_SIZE, tab, status, q, from, to, sort });
  } catch (error: any) {
    console.error("❌ Error fetching orders:", error);
    return json({ rows: [], total: 0, totalPages: 1, page: 1, pageSize: PAGE_SIZE, tab, status, q, from, to, sort, error: error.message });
  }
};

export default function OrdersPage() {
  const data = useLoaderData<typeof loader>() as any;
  const { rows, total, totalPages, page, pageSize, tab, status, q, from, to, sort, error } = data;
  const navigate = useNavigate();
  const navigation = useNavigation();
  const [searchParams, setSearchParams] = useSearchParams();

  const loading = navigation.state !== "idle";

  // Update a URL param (filters drive the loader). Non-page changes reset to page 1.
  const setParam = useCallback(
    (updates: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams);
      for (const [k, v] of Object.entries(updates)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      if (resetPage && !("page" in updates)) next.delete("page");
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  // Debounced search → URL.
  const [searchInput, setSearchInput] = useState(q || "");
  useEffect(() => {
    const t = setTimeout(() => {
      if ((searchInput || "") !== (q || "")) setParam({ q: searchInput || null });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // Date range popover.
  const today = new Date();
  const [scheduledMonth, setScheduledMonth] = useState(today.getMonth());
  const [scheduledYear, setScheduledYear] = useState(today.getFullYear());
  const [popoverActive, setPopoverActive] = useState(false);
  const [range, setRange] = useState<{ start: Date; end: Date } | null>(
    from && to ? { start: new Date(`${from}T00:00:00`), end: new Date(`${to}T00:00:00`) } : null,
  );
  const toDateParam = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const dateRangeLabel = range
    ? `${range.start.toLocaleDateString()} - ${range.end.toLocaleDateString()}`
    : "Select date range";

  const formatTimestamp = (timestamp?: string | null) => {
    if (!timestamp) return "—";
    const date = new Date(timestamp);
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    const hh = String(date.getHours()).padStart(2, "0");
    const min = String(date.getMinutes()).padStart(2, "0");
    return `${mm}/${dd}/${date.getFullYear()}, ${hh}:${min}`;
  };

  const paymentMethodBadge = (pm: string) => {
    if (pm === "prepaid") return <Badge tone="success">Prepaid</Badge>;
    if (pm === "pay_as_you_go") return <Badge tone="info">Pay As You Go</Badge>;
    return <Badge>{pm || "—"}</Badge>;
  };

  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = Math.min(page * pageSize, total);

  return (
    <Page
      title="Orders"
      subtitle="Deliveries getting placed — scheduled, placed, failed, or cancelled."
      backAction={{ content: "Dashboard", url: "/app" }}
    >
      <BlockStack gap="400">
        {error && (
          <Card>
            <Text as="p" tone="critical">Error loading orders: {error}</Text>
          </Card>
        )}

        <Tabs
          tabs={[
            { id: "subscriptions", content: "Single Product Subscriptions", panelID: "subscriptions-panel" },
            { id: "bundles", content: "Bundles", panelID: "bundles-panel" },
          ]}
          selected={tab === "bundle" ? 1 : 0}
          onSelect={(idx) => setParam({ tab: idx === 1 ? "bundle" : "subscription" })}
        />

        <Card>
          <BlockStack gap="400">
            <TextField
              label="Search"
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Search by code or customer name"
              clearButton
              onClearButtonClick={() => setSearchInput("")}
              autoComplete="off"
            />

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "16px", alignItems: "end" }}>
              <Select
                label="Sort By"
                options={[
                  { label: "Delivery date: Newest First", value: "delivery-desc" },
                  { label: "Delivery date: Oldest First", value: "delivery-asc" },
                ]}
                value={sort}
                onChange={(v) => setParam({ sort: v })}
              />
              <Select
                label="Status"
                options={[
                  { label: "All Statuses", value: "all" },
                  { label: "Scheduled", value: "scheduled" },
                  { label: "Placed", value: "placed" },
                  { label: "Failed", value: "failed" },
                  { label: "Cancelled", value: "cancelled" },
                ]}
                value={status}
                onChange={(v) => setParam({ status: v === "all" ? null : v })}
              />
              <div>
                <Text variant="bodySm" as="p" fontWeight="medium">Delivery Date</Text>
                <div style={{ marginTop: "4px" }}>
                  <Popover
                    active={popoverActive}
                    activator={
                      <Button onClick={() => setPopoverActive(!popoverActive)} disclosure={popoverActive ? "up" : "down"} fullWidth textAlign="left">
                        {dateRangeLabel}
                      </Button>
                    }
                    onClose={() => setPopoverActive(false)}
                  >
                    <div style={{ padding: "16px" }}>
                      <DatePicker
                        month={scheduledMonth}
                        year={scheduledYear}
                        onChange={(r) => setRange(r)}
                        onMonthChange={(m, y) => { setScheduledMonth(m); setScheduledYear(y); }}
                        selected={range || undefined}
                        allowRange
                      />
                      <div style={{ marginTop: "12px", display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                        <Button size="slim" onClick={() => { setRange(null); setPopoverActive(false); setParam({ from: null, to: null }); }}>
                          Clear
                        </Button>
                        <Button
                          size="slim"
                          variant="primary"
                          onClick={() => {
                            setPopoverActive(false);
                            if (range) setParam({ from: toDateParam(range.start), to: toDateParam(range.end) });
                          }}
                        >
                          Done
                        </Button>
                      </div>
                    </div>
                  </Popover>
                </div>
              </div>
            </div>
          </BlockStack>
        </Card>

        <Card padding="0">
          {rows.length === 0 ? (
            <div style={{ padding: "40px", textAlign: "center" }}>
              <Text as="p" variant="bodyMd" tone="subdued">No orders found</Text>
            </div>
          ) : (
            <>
              <div style={{ overflowX: "auto", opacity: loading ? 0.6 : 1, transition: "opacity 120ms" }}>
                <div style={{ display: "grid", gridTemplateColumns: ORDERS_GRID_COLUMNS, minWidth: "1180px", alignItems: "stretch" }}>
                  {ORDERS_HEADINGS.map((heading, i) => (
                    <div key={`heading-${i}`} style={headerCellStyle}>
                      {heading ? <Text as="span" variant="bodySm" fontWeight="semibold">{heading}</Text> : null}
                    </div>
                  ))}
                  {rows.map((order: any) => (
                    <OrderRow
                      key={order.id}
                      order={order}
                      paymentMethodBadge={paymentMethodBadge(order.paymentMethod)}
                      statusBadge={deliveryStatusBadge(order.jobStatus)}
                      formatTimestamp={formatTimestamp}
                      onViewDetails={() => navigate(`/app/timeline-order-v3/${order.type}/${order.subscriptionId}/${order.deliveryIndex}`)}
                    />
                  ))}
                </div>
              </div>
              <div style={{ padding: "12px 16px", borderTop: "1px solid var(--p-color-border-subdued)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Text as="span" variant="bodySm" tone="subdued">
                  Showing {firstRow}–{lastRow} of {total} order{total !== 1 ? "s" : ""}
                </Text>
                <Pagination
                  hasPrevious={page > 1}
                  onPrevious={() => setParam({ page: String(page - 1) }, false)}
                  hasNext={page < totalPages}
                  onNext={() => setParam({ page: String(page + 1) }, false)}
                  label={`Page ${page} of ${totalPages}`}
                />
              </div>
            </>
          )}
        </Card>
      </BlockStack>
    </Page>
  );
}

// Worklist status from the delivery job.
function deliveryStatusBadge(status: string) {
  switch (status) {
    case "completed":
      return <Badge tone="success">Placed</Badge>;
    case "pending":
    case "active":
      return <Badge tone="info">Scheduled</Badge>;
    case "failed":
      return <Badge tone="critical">Failed</Badge>;
    case "cancelled":
      return <Badge>Cancelled</Badge>;
    default:
      return <Badge>{status || "Unknown"}</Badge>;
  }
}

// ===== Expandable orders table (Polaris tables can't expand in v13, so this is a CSS grid:
// 10 columns per row + one full-width cell holding the Collapsible delivery-job detail) =====

const ORDERS_GRID_COLUMNS = "32px 130px 150px 90px minmax(180px, 1.4fr) 110px 130px 140px 170px 120px";

const ORDERS_HEADINGS = ["", "Code", "Customer", "Delivery #", "Products", "Amount", "Payment", "Status", "Delivery date", "Action"];

function PlaceholderThumb() {
  return (
    <div style={{ width: "40px", height: "40px", borderRadius: "8px", background: "var(--p-color-bg-surface-secondary)", border: "1px solid var(--p-color-border-subdued)", flex: "0 0 auto" }} />
  );
}

const headerCellStyle: CSSProperties = {
  padding: "10px 12px",
  background: "var(--p-color-bg-surface-secondary)",
  display: "flex",
  alignItems: "center",
};

const cellStyle: CSSProperties = {
  padding: "10px 12px",
  borderTop: "1px solid var(--p-color-border-subdued)",
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  gap: "2px",
  minWidth: 0,
  overflow: "hidden",
};

function OrderRow({
  order,
  paymentMethodBadge,
  statusBadge,
  formatTimestamp,
  onViewDetails,
}: {
  order: any;
  paymentMethodBadge: ReactNode;
  statusBadge: ReactNode;
  formatTimestamp: (t?: string | null) => string;
  onViewDetails: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <>
      <div style={cellStyle}>
        <Button
          variant="tertiary"
          disclosure={expanded ? "up" : "down"}
          onClick={() => setExpanded((e) => !e)}
          accessibilityLabel={expanded ? "Hide delivery details" : "Show delivery details"}
        />
      </div>
      <div style={cellStyle}>
        <Text as="span" variant="bodyMd" fontWeight="semibold">{order.code}</Text>
      </div>
      <div style={cellStyle}>
        <Text as="span" variant="bodySm">{order.customer}</Text>
      </div>
      <div style={cellStyle}>
        <Text as="span" variant="bodySm">
          #{order.deliveryNumber}{order.totalDeliveries ? ` / ${order.totalDeliveries}` : ""}
        </Text>
      </div>
      <div style={cellStyle}>
        {Array.isArray(order.productImages) && order.productImages.length > 0 ? (
          <InlineStack gap="100" blockAlign="center">
            {order.productImages.slice(0, 3).map((p: any, idx: number) => (
              <Tooltip key={idx} content={p.title || "Product"}>
                {p.imageUrl ? <Thumbnail source={p.imageUrl} alt={p.title || "Product"} size="small" /> : <PlaceholderThumb />}
              </Tooltip>
            ))}
            {order.productImages.length > 3 ? (
              <Text as="span" variant="bodySm" tone="subdued">+{order.productImages.length - 3}</Text>
            ) : null}
          </InlineStack>
        ) : (
          <Text as="span" variant="bodySm" tone="subdued">—</Text>
        )}
        <Text as="span" variant="bodySm" tone="subdued">
          {order.productCount} product{order.productCount !== 1 ? "s" : ""}
        </Text>
      </div>
      <div style={cellStyle}>
        <Text as="span" variant="bodySm">{order.currency} {Number(order.amount || 0).toFixed(2)}</Text>
      </div>
      <div style={cellStyle}>{paymentMethodBadge}</div>
      <div style={cellStyle}>{statusBadge}</div>
      <div style={cellStyle}>
        <Text as="span" variant="bodySm">{formatTimestamp(order.deliveryDate)}</Text>
      </div>
      <div style={cellStyle}>
        <Button size="slim" onClick={onViewDetails}>View order</Button>
      </div>
      <div style={{ gridColumn: "1 / -1" }}>
        <Collapsible open={expanded} id={`order-detail-${order.id}`} transition={{ duration: "150ms", timingFunction: "ease-in-out" }}>
          <OrderDetail order={order} formatTimestamp={formatTimestamp} onViewDetails={onViewDetails} />
        </Collapsible>
      </div>
    </>
  );
}

// Delivery-job detail: what's scheduled to be placed / was placed / failed.
function OrderDetail({
  order,
  formatTimestamp,
  onViewDetails,
}: {
  order: any;
  formatTimestamp: (t?: string | null) => string;
  onViewDetails: () => void;
}) {
  return (
    <div style={{ background: "var(--p-color-bg-surface-secondary)", padding: "16px", borderTop: "1px solid var(--p-color-border-subdued)" }}>
      <BlockStack gap="200">
        <InlineStack gap="200" blockAlign="center">
          {deliveryStatusBadge(order.jobStatus)}
          {paymentMethodLabel(order.paymentMethod)}
        </InlineStack>

        {order.jobStatus === "completed" ? (
          <Text as="span" variant="bodySm">
            {order.orderName ? `Order ${order.orderName}` : "Order created"}
            {order.processedAt ? ` · placed ${formatTimestamp(order.processedAt)}` : ""}
          </Text>
        ) : order.jobStatus === "failed" ? (
          <Text as="span" variant="bodySm" tone="critical">
            Failed{order.failedAt ? ` ${formatTimestamp(order.failedAt)}` : ""}{order.errorMessage ? ` — ${order.errorMessage}` : ""}
          </Text>
        ) : order.jobStatus === "cancelled" ? (
          <Text as="span" variant="bodySm" tone="subdued">
            Cancelled{order.cancellationReason ? ` — ${order.cancellationReason.replace(/_/g, " ")}` : ""}
          </Text>
        ) : (
          <Text as="span" variant="bodySm">
            Scheduled to run {formatTimestamp(order.scheduledToRunAt)} · delivery {formatTimestamp(order.deliveryDate)}
          </Text>
        )}

        {order.products?.length ? (
          <Text as="span" variant="bodySm" tone="subdued">
            {order.products.map((p: any) => p.title).filter(Boolean).join(", ")}
          </Text>
        ) : null}

        <Divider />
        <div>
          <Button size="slim" onClick={onViewDetails}>Open order details</Button>
        </div>
      </BlockStack>
    </div>
  );
}

function paymentMethodLabel(pm: string) {
  if (pm === "prepaid") return <Badge tone="success">Prepaid</Badge>;
  if (pm === "pay_as_you_go") return <Badge tone="info">Pay As You Go</Badge>;
  return null;
}
