// app/routes/app.purchase-contracts.tsx - Combined subscription + bundle contracts
import { db } from "../db.server";
import {
  subscriptionDetailsTable,
  subscribeTable,
  bundleDetailsTable,
  bundleTable,
} from "../../drizzle/schema";
import { eq, desc, and, isNotNull } from "drizzle-orm";
import { authenticate } from "../shopify.server";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import {
  Page,
  Card,
  DataTable,
  Text,
  Badge,
  Button,
  BlockStack,
  InlineStack,
  TextField,
  Select,
  Tabs,
} from "@shopify/polaris";
import { EditIcon } from "@shopify/polaris-icons";
import { useState } from "react";

// ==========================================
// SHARED TIMELINE HELPERS (server-side)
// ==========================================
function computeOrderStats(details: string | null) {
  const stats = { completed: 0, scheduled: 0, total: 0 };
  try {
    const t = details ? JSON.parse(details) : [];
    // Timeline is [null, delivery1, ...] — index 0 is the null placeholder.
    stats.total = t.length > 0 ? t.length - 1 : 0;
    stats.completed = t.filter((o: any, i: number) => i !== 0 && o && o.status === 1).length;
    stats.scheduled = stats.total - stats.completed;
  } catch {
    /* malformed timeline */
  }
  return stats;
}

function firstPaymentMethod(details: string | null): string | null {
  try {
    const t = details ? JSON.parse(details) : [];
    for (let i = 1; i < t.length; i++) {
      if (t[i]?.payment_method) return t[i].payment_method;
    }
  } catch {
    /* malformed timeline */
  }
  return null;
}

// ==========================================
// LOADER
// ==========================================
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const [rawSubscriptions, rawBundles] = await Promise.all([
    db
      .select({
        id: subscriptionDetailsTable.id,
        subscriptionCode: subscriptionDetailsTable.subscriptionCode,
        customer: subscriptionDetailsTable.customer,
        customerEmail: subscriptionDetailsTable.customerEmail,
        productTitle: subscribeTable.title,
        details: subscriptionDetailsTable.details,
        planStatus: subscriptionDetailsTable.planStatus,
        cancellation_requested_at: subscriptionDetailsTable.cancellation_requested_at,
        cancellation_reason: subscriptionDetailsTable.cancellation_reason,
      })
      .from(subscriptionDetailsTable)
      .leftJoin(subscribeTable, eq(subscriptionDetailsTable.planId, subscribeTable.id))
      .where(and(eq(subscribeTable.shop, shop), eq(subscriptionDetailsTable.shop, shop)))
      .orderBy(desc(subscriptionDetailsTable.id)),

    db
      .select({
        id: bundleDetailsTable.id,
        bundleCode: bundleDetailsTable.bundleCode,
        bundleId: bundleDetailsTable.bundleId,
        customer: bundleDetailsTable.customer,
        customerEmail: bundleDetailsTable.customerEmail,
        status: bundleDetailsTable.status,
        parent_order_id: bundleDetailsTable.parent_order_id,
        plan_option_code: bundleDetailsTable.plan_option_code,
        cancellation_requested_at: bundleDetailsTable.cancellation_requested_at,
        createdAt: bundleDetailsTable.createdAt,
        details: bundleDetailsTable.details,
        bundleTitle: bundleTable.title,
        bundleType: bundleTable.bundle_type,
      })
      .from(bundleDetailsTable)
      .leftJoin(bundleTable, eq(bundleDetailsTable.bundleId, bundleTable.id))
      .where(and(eq(bundleDetailsTable.shop, shop), isNotNull(bundleDetailsTable.plan_option_code)))
      .orderBy(desc(bundleDetailsTable.createdAt)),
  ]);

  // Subscriptions: completion stats + payment type from the timeline.
  const subscriptions = rawSubscriptions.map((sub) => ({
    ...sub,
    orderStats: computeOrderStats(sub.details),
    paymentType: firstPaymentMethod(sub.details),
  }));

  // Bundles: one-time (no plan option) has no recurring timeline; otherwise enrich like subs.
  const bundleOrders = rawBundles.map((b) => {
    const isOneTime = b.plan_option_code === null;
    return {
      ...b,
      orderStats: isOneTime ? { completed: 0, scheduled: 0, total: 0 } : computeOrderStats(b.details),
      paymentType: isOneTime ? "one_time" : firstPaymentMethod(b.details),
    };
  });

  return json({ subscriptions, bundleOrders });
}

// ==========================================
// HELPERS
// ==========================================
function truncate(str, { length = 30 } = {}) {
  if (!str) return "N/A";
  if (str.length <= length) return str;
  return str.slice(0, length) + "…";
}

// Normalized status → one badge, shared by both tabs.
function contractStatusBadge(statusKey: string) {
  switch (statusKey) {
    case "active":
      return <Badge tone="success">Active</Badge>;
    case "paused":
      return <Badge tone="warning">Paused</Badge>;
    case "cancelled":
      return <Badge tone="critical">Cancelled</Badge>;
    case "completed":
      return <Badge tone="info">Completed</Badge>;
    case "cancellation_requested":
      return <Badge tone="attention">Cancellation Requested</Badge>;
    case "pending":
      return <Badge>Pending</Badge>;
    default:
      return <Badge>{statusKey || "Unknown"}</Badge>;
  }
}

function paymentTypeBadge(paymentType: string | null) {
  switch (paymentType) {
    case "prepaid":
      return <Badge tone="success">Prepaid</Badge>;
    case "pay_as_you_go":
      return <Badge tone="info">Pay As You Go</Badge>;
    case "one_time":
      return <Badge>One-Time</Badge>;
    default:
      return <Badge>—</Badge>;
  }
}

function subStatusKey(s: any): string {
  if (s.cancellation_requested_at) return "cancellation_requested";
  if (s.planStatus === "cancelled" || s.planStatus === "deleted") return "cancelled";
  if (s.planStatus === "paused") return "paused";
  if (s.orderStats.completed === s.orderStats.total && s.orderStats.total > 0) return "completed";
  if (s.orderStats.completed > 0) return "active";
  return "pending";
}

function bundleStatusKey(b: any): string {
  if (b.cancellation_requested_at) return "cancellation_requested";
  switch (b.status) {
    case "active":
      return "active";
    case "paused":
      return "paused";
    case "cancelled":
      return "cancelled";
    case "completed":
      return "completed";
    default:
      return b.status || "pending";
  }
}

// ==========================================
// COMPONENT
// ==========================================
export default function PurchaseContractsPage() {
  const { subscriptions, bundleOrders } = useLoaderData() as any;
  const navigate = useNavigate();

  const [mainTab, setMainTab] = useState(0);
  const mainTabs = [
    { id: "product-subscriptions", content: "Product Subscriptions" },
    { id: "bundle-subscriptions", content: "Bundle Subscriptions" },
  ];

  // --- Product Subscriptions state ---
  const [subQueryValue, setSubQueryValue] = useState("");
  const [subSortSelected, setSubSortSelected] = useState("date desc");
  const [subSelectedTab, setSubSelectedTab] = useState(0);
  const subTabs = [
    { id: "all", content: "All", panelID: "all-subs" },
    { id: "active", content: "Active", panelID: "active-subs" },
    { id: "paused", content: "Paused", panelID: "paused-subs" },
    { id: "cancelled", content: "Cancelled", panelID: "cancelled-subs" },
  ];

  // --- Bundle Subscriptions state ---
  const [bundleQueryValue, setBundleQueryValue] = useState("");
  const [bundleSortSelected, setBundleSortSelected] = useState("date desc");

  // ----- Shared render pieces (identical for both tabs) -----
  const sortOptions = [
    { label: "Date Created (Newest)", value: "date desc" },
    { label: "Date Created (Oldest)", value: "date asc" },
    { label: "Customer (A-Z)", value: "customer asc" },
    { label: "Customer (Z-A)", value: "customer desc" },
  ];

  const SummaryStat = ({ label, value, tone }: { label: string; value: number; tone?: any }) => (
    <Text as="span" variant="bodySm" tone="subdued">
      {label}:{" "}
      <Text as="span" variant="bodySm" fontWeight="semibold" tone={tone}>{value}</Text>
    </Text>
  );

  const renderSummary = (stats: { total: number; active: number; paused: number; cancelled: number }) => (
    <InlineStack gap="500" wrap>
      <SummaryStat label="Total" value={stats.total} />
      <SummaryStat label="Active" value={stats.active} tone="success" />
      <SummaryStat label="Paused" value={stats.paused} tone="warning" />
      <SummaryStat label="Cancelled" value={stats.cancelled} tone="critical" />
    </InlineStack>
  );

  const renderToolbar = (
    query: string,
    setQuery: (v: string) => void,
    sort: string,
    setSort: (v: string) => void,
    placeholder: string,
  ) => (
    <InlineStack gap="400" align="space-between" blockAlign="center">
      <div style={{ flexGrow: 1, maxWidth: "400px" }}>
        <TextField label="" labelHidden value={query} onChange={setQuery} placeholder={placeholder} clearButton onClearButtonClick={() => setQuery("")} autoComplete="off" />
      </div>
      <Select label="" labelHidden options={sortOptions} value={sort} onChange={setSort} />
    </InlineStack>
  );

  const completionCell = (orderStats: { completed: number; total: number; scheduled: number }) => {
    if (!orderStats || orderStats.total === 0) {
      return <Text variant="bodySm" tone="subdued" as="span">—</Text>;
    }
    return (
      <div>
        <Text variant="bodyMd" fontWeight="semibold" as="span">
          {orderStats.completed} / {orderStats.total}
        </Text>
        {orderStats.scheduled > 0 ? (
          <>
            <br />
            <Text variant="bodySm" tone="subdued" as="span">({orderStats.scheduled} pending)</Text>
          </>
        ) : null}
      </div>
    );
  };

  // The one shared table both tabs render through.
  const renderContractsTable = (rows: any[], totalCount: number, noun: string) => {
    if (rows.length === 0) {
      return (
        <div style={{ padding: "40px", textAlign: "center" }}>
          <Text variant="bodyMd" tone="subdued" as="p">No {noun} found matching your filters.</Text>
        </div>
      );
    }
    const tableRows = rows.map((r) => [
      <Text key={`code-${r.key}`} variant="bodyMd" fontWeight="semibold" as="span">{truncate(r.code, { length: 20 })}</Text>,
      <div key={`cust-${r.key}`}>
        <Text variant="bodyMd" as="span">{truncate(r.customerName)}</Text>
        <br />
        <Text variant="bodySm" tone="subdued" as="span">{truncate(r.customerEmail, { length: 25 })}</Text>
      </div>,
      <div key={`item-${r.key}`}>
        <Text variant="bodyMd" as="span">{truncate(r.itemTitle)}</Text>
        {r.itemSubtitle ? (
          <>
            <br />
            <Text variant="bodySm" tone="subdued" as="span">{r.itemSubtitle}</Text>
          </>
        ) : null}
      </div>,
      paymentTypeBadge(r.paymentType),
      completionCell(r.orderStats),
      contractStatusBadge(r.statusKey),
      <Button key={`act-${r.key}`} size="slim" icon={EditIcon} onClick={() => navigate(r.detailHref)}>
        View Details
      </Button>,
    ]);

    return (
      <DataTable
        columnContentTypes={["text", "text", "text", "text", "text", "text", "text"]}
        headings={["Code", "Customer", "Item", "Payment type", "Completion", "Status", "Actions"]}
        rows={tableRows}
        footerContent={`Showing ${rows.length} of ${totalCount} ${noun}`}
      />
    );
  };

  // ==========================================
  // PRODUCT SUBSCRIPTIONS TAB
  // ==========================================
  const renderProductSubscriptionsTab = () => {
    if (subscriptions.length === 0) {
      return (
        <Card>
          <div style={{ padding: "48px 20px", textAlign: "center", maxWidth: "420px", margin: "0 auto" }}>
            <Text as="h2" variant="headingMd" fontWeight="semibold">No subscriptions yet</Text>
            <div style={{ marginTop: "8px", marginBottom: "20px" }}>
              <Text variant="bodyMd" tone="subdued" as="p">
                Customer subscriptions appear here once orders are placed through your store.
              </Text>
            </div>
            <Button variant="primary" onClick={() => navigate("/app/purchase-options")}>Manage Subscription Plans</Button>
          </div>
        </Card>
      );
    }

    let filtered = subscriptions;
    if (subSelectedTab === 1) {
      filtered = filtered.filter((s) => s.planStatus === "active" || (s.planStatus !== "cancelled" && s.planStatus !== "paused" && s.orderStats.scheduled > 0));
    } else if (subSelectedTab === 2) {
      filtered = filtered.filter((s) => s.planStatus === "paused");
    } else if (subSelectedTab === 3) {
      filtered = filtered.filter((s) => s.planStatus === "cancelled" || s.planStatus === "deleted");
    }
    if (subQueryValue) {
      const qq = subQueryValue.toLowerCase();
      filtered = filtered.filter((s) =>
        (s.customer || "").toLowerCase().includes(qq) ||
        (s.customerEmail || "").toLowerCase().includes(qq) ||
        (s.subscriptionCode || "").toLowerCase().includes(qq) ||
        (s.productTitle || "").toLowerCase().includes(qq),
      );
    }
    filtered = [...filtered];
    if (subSortSelected === "date desc") filtered.sort((a, b) => b.id - a.id);
    else if (subSortSelected === "date asc") filtered.sort((a, b) => a.id - b.id);
    else if (subSortSelected === "customer asc") filtered.sort((a, b) => (a.customer || "").localeCompare(b.customer || ""));
    else if (subSortSelected === "customer desc") filtered.sort((a, b) => (b.customer || "").localeCompare(a.customer || ""));

    const stats = {
      total: subscriptions.length,
      active: subscriptions.filter((s) => s.planStatus === "active" || (s.planStatus !== "cancelled" && s.planStatus !== "paused" && s.orderStats.scheduled > 0)).length,
      paused: subscriptions.filter((s) => s.planStatus === "paused").length,
      cancelled: subscriptions.filter((s) => s.planStatus === "cancelled" || s.planStatus === "deleted").length,
    };

    const rows = filtered.map((s) => ({
      key: `sub-${s.id}`,
      code: s.subscriptionCode || `#${s.id}`,
      customerName: s.customer,
      customerEmail: s.customerEmail,
      itemTitle: s.productTitle || "Unknown Product",
      itemSubtitle: null,
      paymentType: s.paymentType,
      orderStats: s.orderStats,
      statusKey: subStatusKey(s),
      detailHref: `/app/subscribe-order/${s.id}`,
    }));

    return (
      <BlockStack gap="300">
        <Card>
          <BlockStack gap="300">
            {renderSummary(stats)}
            {renderToolbar(subQueryValue, setSubQueryValue, subSortSelected, setSubSortSelected, "Search by customer, email, code, or product")}
            <Tabs tabs={subTabs} selected={subSelectedTab} onSelect={setSubSelectedTab} />
          </BlockStack>
        </Card>
        <Card padding="0">{renderContractsTable(rows, subscriptions.length, "subscriptions")}</Card>
      </BlockStack>
    );
  };

  // ==========================================
  // BUNDLE SUBSCRIPTIONS TAB
  // ==========================================
  const renderBundleSubscriptionsTab = () => {
    let filtered = bundleOrders;
    if (bundleQueryValue) {
      const qq = bundleQueryValue.toLowerCase();
      filtered = filtered.filter((o) =>
        (o.customer || "").toLowerCase().includes(qq) ||
        (o.customerEmail || "").toLowerCase().includes(qq) ||
        (o.bundleCode || "").toLowerCase().includes(qq) ||
        (o.bundleTitle || "").toLowerCase().includes(qq),
      );
    }
    filtered = [...filtered];
    if (bundleSortSelected === "date desc") filtered.sort((a, b) => +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0));
    else if (bundleSortSelected === "date asc") filtered.sort((a, b) => +new Date(a.createdAt || 0) - +new Date(b.createdAt || 0));
    else if (bundleSortSelected === "customer asc") filtered.sort((a, b) => (a.customer || "").localeCompare(b.customer || ""));
    else if (bundleSortSelected === "customer desc") filtered.sort((a, b) => (b.customer || "").localeCompare(a.customer || ""));

    const stats = {
      total: bundleOrders.length,
      active: bundleOrders.filter((o) => o.status === "active").length,
      paused: bundleOrders.filter((o) => o.status === "paused").length,
      cancelled: bundleOrders.filter((o) => o.status === "cancelled").length,
    };

    const rows = filtered.map((b) => ({
      key: `bundle-${b.id}`,
      code: b.bundleCode || `#${b.id}`,
      customerName: b.customer,
      customerEmail: b.customerEmail,
      itemTitle: b.bundleTitle || "Bundle",
      itemSubtitle: b.bundleType === "fixed" ? "Fixed Bundle" : "Build Your Box",
      paymentType: b.paymentType,
      orderStats: b.orderStats,
      statusKey: bundleStatusKey(b),
      detailHref: `/app/bundle-order/${b.id}`,
    }));

    return (
      <BlockStack gap="300">
        <Card>
          <BlockStack gap="300">
            {renderSummary(stats)}
            {renderToolbar(bundleQueryValue, setBundleQueryValue, bundleSortSelected, setBundleSortSelected, "Search by customer, email, code, or bundle")}
          </BlockStack>
        </Card>
        <Card padding="0">{renderContractsTable(rows, bundleOrders.length, "bundle subscriptions")}</Card>
      </BlockStack>
    );
  };

  return (
    <Page title="Purchase Contracts" subtitle="Manage all subscription and bundle contracts" backAction={{ content: "Dashboard", url: "/app" }}>
      <BlockStack gap="400">
        <Tabs tabs={mainTabs} selected={mainTab} onSelect={setMainTab} />
        {mainTab === 0 ? renderProductSubscriptionsTab() : renderBundleSubscriptionsTab()}
      </BlockStack>
    </Page>
  );
}
