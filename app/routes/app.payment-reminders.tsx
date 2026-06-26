// app/routes/app.payment-reminders.tsx
// Payment Reminders = the PAYG reminder activity log. Indexed on scheduledJobsTable
// `payg_email`/`payg_reminder` jobs (filter/sort/paginate in SQL), enriched per-page from
// the timeline. Ordered by scheduled_to_run_at (the send time). Cancelled reminders mean the
// delivery was paid, so they're excluded.
import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useNavigate, useSearchParams, useNavigation } from "@remix-run/react";
import {
  Page,
  Card,
  DataTable,
  Badge,
  Button,
  Text,
  BlockStack,
  InlineStack,
  Pagination,
  TextField,
  Select,
  DatePicker,
  Popover,
  Tabs,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { useState, useEffect, useCallback } from "react";
import { db } from "../db.server";
import { subscriptionDetailsTable, bundleDetailsTable, scheduledJobsTable, customerTable } from "../../drizzle/schema";
import { eq, and, or, ilike, gte, lte, asc, desc, inArray, notInArray, sql } from "drizzle-orm";

const PAGE_SIZE = 50;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const url = new URL(request.url);
  const tab = url.searchParams.get("tab") === "bundle" ? "bundle" : "subscription";
  const status = url.searchParams.get("status") || "all";
  const q = (url.searchParams.get("q") || "").trim();
  const from = url.searchParams.get("from") || "";
  const to = url.searchParams.get("to") || "";
  const sort = url.searchParams.get("sort") === "scheduled-asc" ? "scheduled-asc" : "scheduled-desc";
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1") || 1);

  try {
    const detailsTable = tab === "bundle" ? bundleDetailsTable : subscriptionDetailsTable;
    const codeCol = tab === "bundle" ? bundleDetailsTable.bundleCode : subscriptionDetailsTable.subscriptionCode;

    // Index on reminder jobs. Exclude superseded (rescheduled) and obsolete/paid (cancelled) rows.
    const conds: any[] = [
      eq(scheduledJobsTable.shop, shop),
      inArray(scheduledJobsTable.job_type, ["payg_email", "payg_reminder"]),
      eq(scheduledJobsTable.purchase_option, tab),
      notInArray(scheduledJobsTable.status, ["rescheduled", "cancelled"]),
    ];
    if (status === "scheduled") conds.push(inArray(scheduledJobsTable.status, ["pending", "active"]));
    else if (status === "sent") conds.push(eq(scheduledJobsTable.status, "completed"));
    else if (status === "failed") conds.push(eq(scheduledJobsTable.status, "failed"));
    if (q) conds.push(or(ilike(codeCol, `%${q}%`), ilike(detailsTable.customer, `%${q}%`))!);
    if (from) conds.push(gte(scheduledJobsTable.scheduled_to_run_at, new Date(`${from}T00:00:00`)));
    if (to) {
      const end = new Date(`${to}T00:00:00`);
      end.setHours(23, 59, 59, 999);
      conds.push(lte(scheduledJobsTable.scheduled_to_run_at, end));
    }
    const whereExpr = and(...conds);

    const [cnt] = await db
      .select({ value: sql<number>`count(*)` })
      .from(scheduledJobsTable)
      .innerJoin(detailsTable, eq(detailsTable.id, scheduledJobsTable.subscription_id))
      .where(whereExpr);
    const total = Number(cnt?.value ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);

    const jobRows = await db
      .select({
        jobId: scheduledJobsTable.job_id,
        status: scheduledJobsTable.status,
        orderIndex: scheduledJobsTable.order_index,
        deliveryNumber: scheduledJobsTable.delivery_number,
        scheduledToRunAt: scheduledJobsTable.scheduled_to_run_at,
        completedAt: scheduledJobsTable.completed_at,
        reminderType: scheduledJobsTable.reminder_type,
        jobData: scheduledJobsTable.job_data,
        emailDeliveredAt: scheduledJobsTable.email_delivered_at,
        emailOpenedAt: scheduledJobsTable.email_opened_at,
        emailBouncedAt: scheduledJobsTable.email_bounced_at,
        subscriptionId: scheduledJobsTable.subscription_id,
        code: codeCol,
        customer: detailsTable.customer,
        customerEmail: customerTable.email,
        mobile: customerTable.phone,
        details: detailsTable.details,
      })
      .from(scheduledJobsTable)
      .innerJoin(detailsTable, eq(detailsTable.id, scheduledJobsTable.subscription_id))
      .leftJoin(customerTable, eq(customerTable.shopify_customer_id, detailsTable.shopify_customer_id))
      .where(whereExpr)
      .orderBy(sort === "scheduled-asc" ? asc(scheduledJobsTable.scheduled_to_run_at) : desc(scheduledJobsTable.scheduled_to_run_at))
      .limit(PAGE_SIZE)
      .offset((safePage - 1) * PAGE_SIZE);

    const iso = (d: any) => (d ? new Date(d).toISOString() : null);
    const rows = jobRows.map((j) => {
      let entry: any = null;
      let totalDeliveries = 0;
      try {
        const timeline = j.details ? JSON.parse(j.details) : [];
        entry = timeline[j.orderIndex as number] || null;
        totalDeliveries = timeline.filter(Boolean).length; // exclude the null at index 0
      } catch {
        /* malformed timeline */
      }
      const jd = (j.jobData as any) || {};
      const reminderNumber = jd.reminderNumber ?? (j.reminderType === "second" ? 2 : 1);
      return {
        id: j.jobId,
        type: tab,
        subscriptionId: j.subscriptionId,
        deliveryIndex: j.orderIndex,
        code: j.code || "N/A",
        customer: j.customer || "Unknown",
        customerEmail: j.customerEmail || "",
        mobile: j.mobile || "",
        deliveryNumber: j.deliveryNumber || j.orderIndex,
        totalDeliveries,
        reminderNumber,
        status: j.status,
        scheduledAt: iso(j.scheduledToRunAt),
        sentAt: iso(j.completedAt),
        deliveredAt: iso(j.emailDeliveredAt),
        openedAt: iso(j.emailOpenedAt),
        bouncedAt: iso(j.emailBouncedAt),
        amountDue: entry?.totalAmount ?? entry?.price ?? entry?.bundle_price ?? 0,
        currency: entry?.currency || "USD",
      };
    });

    return json({ rows, total, totalPages, page: safePage, pageSize: PAGE_SIZE, tab, status, q, from, to, sort });
  } catch (error: any) {
    console.error("❌ Error fetching payment reminders:", error);
    return json({ rows: [], total: 0, totalPages: 1, page: 1, pageSize: PAGE_SIZE, tab, status, q, from, to, sort, error: error.message });
  }
};

export default function PaymentRemindersPage() {
  const data = useLoaderData<typeof loader>() as any;
  const { rows, total, totalPages, page, pageSize, tab, status, q, from, to, sort, error } = data;
  const navigate = useNavigate();
  const navigation = useNavigation();
  const [searchParams, setSearchParams] = useSearchParams();

  const loading = navigation.state !== "idle";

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

  const [searchInput, setSearchInput] = useState(q || "");
  useEffect(() => {
    const t = setTimeout(() => {
      if ((searchInput || "") !== (q || "")) setParam({ q: searchInput || null });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const today = new Date();
  const [month, setMonth] = useState(today.getMonth());
  const [year, setYear] = useState(today.getFullYear());
  const [popoverActive, setPopoverActive] = useState(false);
  const [range, setRange] = useState<{ start: Date; end: Date } | null>(
    from && to ? { start: new Date(`${from}T00:00:00`), end: new Date(`${to}T00:00:00`) } : null,
  );
  const toDateParam = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const dateRangeLabel = range ? `${range.start.toLocaleDateString()} - ${range.end.toLocaleDateString()}` : "Select date range";

  const formatTimestamp = (timestamp?: string | null) => {
    if (!timestamp) return "—";
    const date = new Date(timestamp);
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    const hh = String(date.getHours()).padStart(2, "0");
    const min = String(date.getMinutes()).padStart(2, "0");
    return `${mm}/${dd}/${date.getFullYear()}, ${hh}:${min}`;
  };

  const statusBadge = (s: string) => {
    switch (s) {
      case "completed":
        return <Badge tone="success">Sent</Badge>;
      case "pending":
      case "active":
        return <Badge tone="info">Scheduled</Badge>;
      case "failed":
        return <Badge tone="critical">Failed</Badge>;
      default:
        return <Badge>{s || "Unknown"}</Badge>;
    }
  };

  const tableRows = rows.map((r: any) => [
    <Text key={`code-${r.id}`} variant="bodyMd" fontWeight="semibold" as="span">{r.code}</Text>,
    <Text key={`cust-${r.id}`} variant="bodySm" as="span">{r.customer}</Text>,
    <Text key={`custemail-${r.id}`} variant="bodySm" as="span">{r.customerEmail || "—"}</Text>,
    <Text key={`mobile-${r.id}`} variant="bodySm" as="span">{r.mobile || "—"}</Text>,
    <Text key={`del-${r.id}`} variant="bodySm" as="span">#{r.deliveryNumber}{r.totalDeliveries ? ` / ${r.totalDeliveries}` : ""}</Text>,
    <Text key={`rem-${r.id}`} variant="bodySm" as="span">#{r.reminderNumber}</Text>,
    statusBadge(r.status),
    <Text key={`when-${r.id}`} variant="bodySm" as="span">
      {formatTimestamp(r.status === "completed" ? r.sentAt : r.scheduledAt)}
    </Text>,
    <InlineStack key={`email-${r.id}`} gap="100">
      {r.bouncedAt ? <Badge tone="critical">Bounced</Badge> : null}
      {r.deliveredAt ? <Badge tone="success">Delivered</Badge> : null}
      {r.openedAt ? <Badge tone="info">Opened</Badge> : null}
      {!r.bouncedAt && !r.deliveredAt && !r.openedAt ? <Text variant="bodySm" tone="subdued" as="span">—</Text> : null}
    </InlineStack>,
    <Text key={`amt-${r.id}`} variant="bodySm" as="span">{r.currency} {Number(r.amountDue || 0).toFixed(2)}</Text>,
    <Button key={`act-${r.id}`} size="slim" onClick={() => navigate(`/app/timeline-order-v3/${r.type}/${r.subscriptionId}/${r.deliveryIndex}`)}>
      View order
    </Button>,
  ]);

  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = Math.min(page * pageSize, total);

  return (
    <Page
      title="Payment Reminders"
      subtitle="Pay-as-you-go payment reminders — scheduled, sent, or failed."
      backAction={{ content: "Dashboard", url: "/app" }}
    >
      <BlockStack gap="400">
        {error && (
          <Card>
            <Text as="p" tone="critical">Error loading reminders: {error}</Text>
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
                  { label: "Send time: Latest First", value: "scheduled-desc" },
                  { label: "Send time: Soonest First", value: "scheduled-asc" },
                ]}
                value={sort}
                onChange={(v) => setParam({ sort: v })}
              />
              <Select
                label="Status"
                options={[
                  { label: "All Statuses", value: "all" },
                  { label: "Scheduled", value: "scheduled" },
                  { label: "Sent", value: "sent" },
                  { label: "Failed", value: "failed" },
                ]}
                value={status}
                onChange={(v) => setParam({ status: v === "all" ? null : v })}
              />
              <div>
                <Text variant="bodySm" as="p" fontWeight="medium">Send Date</Text>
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
                        month={month}
                        year={year}
                        onChange={(r) => setRange(r)}
                        onMonthChange={(m, y) => { setMonth(m); setYear(y); }}
                        selected={range || undefined}
                        allowRange
                      />
                      <div style={{ marginTop: "12px", display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                        <Button size="slim" onClick={() => { setRange(null); setPopoverActive(false); setParam({ from: null, to: null }); }}>
                          Clear
                        </Button>
                        <Button size="slim" variant="primary" onClick={() => { setPopoverActive(false); if (range) setParam({ from: toDateParam(range.start), to: toDateParam(range.end) }); }}>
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
              <Text as="p" variant="bodyMd" tone="subdued">No payment reminders found.</Text>
            </div>
          ) : (
            <>
              <div style={{ opacity: loading ? 0.6 : 1, transition: "opacity 120ms" }}>
                <DataTable
                  columnContentTypes={["text", "text", "text", "text", "text", "text", "text", "text", "text", "numeric", "text"]}
                  headings={["Code", "Customer", "Customer Email", "Mobile Number", "Delivery #", "Reminder #", "Status", "Scheduled / Sent", "Email delivery", "Amount due", "Action"]}
                  rows={tableRows}
                />
              </div>
              <div style={{ padding: "12px 16px", borderTop: "1px solid var(--p-color-border-subdued)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Text as="span" variant="bodySm" tone="subdued">
                  Showing {firstRow}–{lastRow} of {total} reminder{total !== 1 ? "s" : ""}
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
