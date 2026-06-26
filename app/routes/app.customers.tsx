// app/routes/app.customers.tsx
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate, useSearchParams } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import {
  customerTable,
  subscriptionDetailsTable,
  bundleDetailsTable,
} from "../../drizzle/schema";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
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
  Avatar,
  EmptyState,
  Banner,
  Box,
} from "@shopify/polaris";
import { EditIcon } from "@shopify/polaris-icons";
import { useMemo, useState } from "react";

const PAGE_SIZE = 50;

// Bundles don't carry a planStatus column — derive from the active/paused/cancelled fields.
function deriveBundlePlanStatus(bundle: any): string {
  if (bundle.cancellation_requested_at) return "cancelled";
  if (bundle.paused_at && !bundle.active) return "paused";
  return "active";
}

function parseOrderStats(detailsJson: string | null): { total: number; completed: number } {
  try {
    const details = JSON.parse(detailsJson || "[]");
    const entries = details.filter((d: any) => d !== null);
    return {
      total: entries.length,
      completed: entries.filter((d: any) => d?.status === 1).length,
    };
  } catch {
    return { total: 0, completed: 0 };
  }
}

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
  const offset = (page - 1) * PAGE_SIZE;

  try {
    // One paginated customers query + three shop-wide aggregate counts in parallel.
    const [customers, [customerCountRow], allSubsForShop, allBundlesForShop] = await Promise.all([
      db
        .select()
        .from(customerTable)
        .where(eq(customerTable.shop, shop))
        .orderBy(desc(customerTable.created_at))
        .limit(PAGE_SIZE)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(customerTable)
        .where(eq(customerTable.shop, shop)),
      // Shop-wide stats: minimal columns needed to compute active/paused totals across ALL customers.
      db
        .select({
          shopify_customer_id: subscriptionDetailsTable.shopify_customer_id,
          planStatus: subscriptionDetailsTable.planStatus,
          subscriptionCode: subscriptionDetailsTable.subscriptionCode,
          details: subscriptionDetailsTable.details,
        })
        .from(subscriptionDetailsTable)
        .where(eq(subscriptionDetailsTable.shop, shop)),
      db
        .select({
          shopify_customer_id: bundleDetailsTable.shopify_customer_id,
          active: bundleDetailsTable.active,
          paused_at: bundleDetailsTable.paused_at,
          cancellation_requested_at: bundleDetailsTable.cancellation_requested_at,
          bundleCode: bundleDetailsTable.bundleCode,
          details: bundleDetailsTable.details,
        })
        .from(bundleDetailsTable)
        .where(eq(bundleDetailsTable.shop, shop)),
    ]);

    const totalCustomers = Number(customerCountRow?.count ?? 0);

    // Group subs + bundles by customer id for fast per-row joining.
    const subsByCustomer = new Map<string, typeof allSubsForShop>();
    for (const s of allSubsForShop) {
      const key = s.shopify_customer_id;
      if (!key) continue;
      const arr = subsByCustomer.get(key) ?? [];
      arr.push(s);
      subsByCustomer.set(key, arr);
    }

    const bundlesByCustomer = new Map<string, typeof allBundlesForShop>();
    for (const b of allBundlesForShop) {
      const key = b.shopify_customer_id;
      if (!key) continue;
      const arr = bundlesByCustomer.get(key) ?? [];
      arr.push(b);
      bundlesByCustomer.set(key, arr);
    }

    const enhancedCustomers = customers.map((customer) => {
      const subs = (subsByCustomer.get(customer.shopify_customer_id) ?? []).map((s) => ({
        ...s,
        orderStats: parseOrderStats(s.details),
      }));
      const bundles = (bundlesByCustomer.get(customer.shopify_customer_id) ?? []).map((b) => ({
        ...b,
        planStatus: deriveBundlePlanStatus(b),
        orderStats: parseOrderStats(b.details),
      }));
      const allSubscriptions = [...subs, ...bundles];
      const subscriptionStats = {
        total: allSubscriptions.length,
        active: allSubscriptions.filter((s) => s.planStatus === "active").length,
        paused: allSubscriptions.filter((s) => s.planStatus === "paused").length,
        completed: allSubscriptions.filter(
          (s) => s.orderStats.total > 0 && s.orderStats.completed === s.orderStats.total,
        ).length,
      };
      return { ...customer, subscriptions: allSubscriptions, subscriptionStats };
    });

    // Shop-wide totals (not page-scoped) — merchants expect stats to reflect the whole shop.
    const shopStats = {
      totalCustomers,
      totalSubscriptions: allSubsForShop.length + allBundlesForShop.length,
      totalBundles: allBundlesForShop.length,
      activeCustomers: new Set(
        [
          ...allSubsForShop.filter((s) => s.planStatus === "active").map((s) => s.shopify_customer_id),
          ...allBundlesForShop
            .filter((b) => !b.cancellation_requested_at && !(b.paused_at && !b.active))
            .map((b) => b.shopify_customer_id),
        ].filter(Boolean),
      ).size,
      pausedCustomers: new Set(
        [
          ...allSubsForShop.filter((s) => s.planStatus === "paused").map((s) => s.shopify_customer_id),
          ...allBundlesForShop
            .filter((b) => b.paused_at && !b.active)
            .map((b) => b.shopify_customer_id),
        ].filter(Boolean),
      ).size,
    };

    return json({
      customers: enhancedCustomers,
      page,
      pageSize: PAGE_SIZE,
      shopStats,
    });
  } catch (error: any) {
    console.error("Error loading customers:", error);
    return json({
      customers: [],
      page: 1,
      pageSize: PAGE_SIZE,
      shopStats: null,
      error: error.message,
    });
  }
}

// --- helpers ---
function truncate(str: string | null | undefined, length = 30) {
  if (!str) return "N/A";
  if (str.length <= length) return str;
  return str.slice(0, length) + "…";
}

function formatCustomerName(customer: any) {
  if (customer.first_name && customer.last_name) {
    return `${customer.first_name} ${customer.last_name}`;
  }
  return customer.first_name || customer.last_name || "Unknown Customer";
}

function formatJoinDate(dateString: string | null | undefined) {
  if (!dateString) return "N/A";
  return new Date(dateString).toLocaleDateString("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default function CustomersPage() {
  const { customers, page, pageSize, shopStats, error } = useLoaderData<typeof loader>() as any;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [queryValue, setQueryValue] = useState("");
  const [sortSelected, setSortSelected] = useState("recent");
  const [selectedTab, setSelectedTab] = useState(0);

  const tabs = [
    { id: "all", content: "All", accessibilityLabel: "All customers", panelID: "all-customers" },
    { id: "active", content: "Active Subscriptions", panelID: "active-customers" },
    { id: "paused", content: "Paused Subscriptions", panelID: "paused-customers" },
    { id: "no-subs", content: "No Subscriptions", panelID: "no-subs-customers" },
  ];

  const getSubscriptionStatusBadge = (stats: any) => {
    if (stats.total === 0) return <Badge>No subscriptions</Badge>;
    if (stats.active > 0) return <Badge tone="success">{`${stats.active} Active`}</Badge>;
    if (stats.paused > 0) return <Badge tone="warning">{`${stats.paused} Paused`}</Badge>;
    if (stats.completed > 0) return <Badge tone="info">{`${stats.completed} Completed`}</Badge>;
    return <Badge>No subscriptions</Badge>;
  };

  // Filter + sort derived from loader data. Memoized so sort/filter churn
  // doesn't re-run on every unrelated render.
  const filteredCustomers = useMemo(() => {
    let list = customers as any[];
    if (selectedTab === 1) list = list.filter((c) => c.subscriptionStats.active > 0);
    else if (selectedTab === 2) list = list.filter((c) => c.subscriptionStats.paused > 0);
    else if (selectedTab === 3) list = list.filter((c) => c.subscriptionStats.total === 0);

    if (queryValue) {
      const q = queryValue.toLowerCase();
      list = list.filter(
        (c) =>
          (c.first_name || "").toLowerCase().includes(q) ||
          (c.last_name || "").toLowerCase().includes(q) ||
          (c.email || "").toLowerCase().includes(q) ||
          formatCustomerName(c).toLowerCase().includes(q),
      );
    }

    const sorted = [...list];
    if (sortSelected === "recent") {
      sorted.sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
      );
    } else if (sortSelected === "oldest") {
      sorted.sort(
        (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
      );
    } else if (sortSelected === "name-asc") {
      sorted.sort((a, b) => formatCustomerName(a).localeCompare(formatCustomerName(b)));
    } else if (sortSelected === "name-desc") {
      sorted.sort((a, b) => formatCustomerName(b).localeCompare(formatCustomerName(a)));
    } else if (sortSelected === "subs-desc") {
      sorted.sort((a, b) => b.subscriptionStats.total - a.subscriptionStats.total);
    }
    return sorted;
  }, [customers, selectedTab, queryValue, sortSelected]);

  const goToPage = (nextPage: number) => {
    const params = new URLSearchParams(searchParams);
    if (nextPage <= 1) params.delete("page");
    else params.set("page", String(nextPage));
    setSearchParams(params);
  };

  const totalPages = shopStats ? Math.max(1, Math.ceil(shopStats.totalCustomers / pageSize)) : 1;
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  const rows = filteredCustomers.map((customer) => [
    <InlineStack key={`c-${customer.shopify_customer_id}`} gap="300" align="center">
      <Avatar customer size="sm" name={formatCustomerName(customer)} />
      <div>
        <Text as="p" variant="bodyMd" fontWeight="semibold">
          {truncate(formatCustomerName(customer), 25)}
        </Text>
        {customer.phone && (
          <Text as="p" variant="bodySm" tone="subdued">
            {customer.phone}
          </Text>
        )}
      </div>
    </InlineStack>,
    truncate(customer.email || "No email", 30),
    <Box key={`n-${customer.shopify_customer_id}`}>
      <Text as="p" variant="bodyMd" fontWeight="semibold">
        {customer.subscriptionStats.total}
      </Text>
    </Box>,
    getSubscriptionStatusBadge(customer.subscriptionStats),
    formatJoinDate(customer.created_at),
    <Button
      key={`a-${customer.shopify_customer_id}`}
      size="slim"
      icon={EditIcon}
      onClick={() => navigate(`/app/customer/${customer.shopify_customer_id}`)}
    >
      View Details
    </Button>,
  ]);

  // Surface loader errors as a banner before anything else — empty state is only for "shop has no customers".
  if (error) {
    return (
      <Page title="Customers" backAction={{ content: "Dashboard", url: "/app" }}>
        <Banner tone="critical" title="Failed to load customers">
          <Text as="p">{error}</Text>
        </Banner>
      </Page>
    );
  }

  if ((shopStats?.totalCustomers ?? 0) === 0) {
    return (
      <Page title="Customers" backAction={{ content: "Dashboard", url: "/app" }}>
        <Card>
          <EmptyState
            heading="No customers yet"
            action={{
              content: "View purchase contracts",
              onAction: () => navigate("/app/purchase-contracts"),
            }}
            image=""
          >
            <Text as="p">
              Customers will appear here as they create subscriptions through your store. Customer
              data syncs automatically from Shopify when a subscription is created.
            </Text>
          </EmptyState>
        </Card>
      </Page>
    );
  }

  const statCard = (label: string, value: string | number) => (
    <Box minWidth="140px" padding="300" background="bg-surface" borderRadius="200" borderColor="border" borderWidth="025">
      <BlockStack gap="050" align="center" inlineAlign="center">
        <Text as="p" variant="headingMd" fontWeight="semibold">
          {String(value)}
        </Text>
        <Text as="p" variant="bodySm" tone="subdued">
          {label}
        </Text>
      </BlockStack>
    </Box>
  );

  return (
    <Page
      title="Customers"
      subtitle={`${shopStats?.totalCustomers ?? 0} customer${(shopStats?.totalCustomers ?? 0) !== 1 ? "s" : ""} with subscription data`}
      backAction={{ content: "Dashboard", url: "/app" }}
      primaryAction={{
        content: "View purchase contracts",
        onAction: () => navigate("/app/purchase-contracts"),
      }}
    >
      <BlockStack gap="400">
        {/* Shop-wide stats — reflect the whole shop, not just this page. */}
        {shopStats && (
          <InlineStack gap="300" wrap>
            {statCard("Total Customers", shopStats.totalCustomers)}
            {statCard("Total Subscriptions", shopStats.totalSubscriptions)}
            {statCard("Total Bundles", shopStats.totalBundles)}
            {statCard("With Active", shopStats.activeCustomers)}
            {statCard("With Paused", shopStats.pausedCustomers)}
          </InlineStack>
        )}

        {/* Search + sort + tabs + table in a single card to avoid visual fragmentation. */}
        <Card padding="0">
          <Box padding="400">
            <InlineStack gap="400" align="space-between" blockAlign="center" wrap>
              <div style={{ flexGrow: 1, maxWidth: 400 }}>
                <TextField
                  label="Search customers"
                  labelHidden
                  value={queryValue}
                  onChange={setQueryValue}
                  placeholder="Search by name or email"
                  clearButton
                  onClearButtonClick={() => setQueryValue("")}
                  autoComplete="off"
                />
              </div>
              <Select
                label="Sort"
                labelHidden
                options={[
                  { label: "Recently joined", value: "recent" },
                  { label: "Oldest first", value: "oldest" },
                  { label: "Name (A–Z)", value: "name-asc" },
                  { label: "Name (Z–A)", value: "name-desc" },
                  { label: "Most subscriptions", value: "subs-desc" },
                ]}
                value={sortSelected}
                onChange={setSortSelected}
              />
            </InlineStack>
          </Box>

          <Tabs tabs={tabs} selected={selectedTab} onSelect={setSelectedTab}>
            {filteredCustomers.length > 0 ? (
              <DataTable
                columnContentTypes={["text", "text", "text", "text", "text", "text"]}
                headings={["Customer", "Email", "Subscriptions", "Status", "Joined", "Actions"]}
                rows={rows}
                footerContent={`Showing ${filteredCustomers.length} of ${customers.length} on this page · Page ${page} of ${totalPages}`}
              />
            ) : (
              <Box padding="500">
                <Text as="p" alignment="center" tone="subdued">
                  No customers match the current filters on this page.
                </Text>
              </Box>
            )}
          </Tabs>
        </Card>

        {/* Pagination controls — URL-driven (?page=N). */}
        {totalPages > 1 && (
          <InlineStack align="center" gap="200">
            <Button disabled={!hasPrev} onClick={() => goToPage(page - 1)}>
              Previous
            </Button>
            <Text as="p" variant="bodySm" tone="subdued">
              Page {page} of {totalPages}
            </Text>
            <Button disabled={!hasNext} onClick={() => goToPage(page + 1)}>
              Next
            </Button>
          </InlineStack>
        )}
      </BlockStack>
    </Page>
  );
}
