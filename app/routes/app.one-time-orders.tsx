// app/routes/app.one-time-orders.tsx - One-time bundle purchases (not recurring contracts).
import { db } from "../db.server";
import { bundleDetailsTable, bundleTable } from "../../drizzle/schema";
import { eq, desc, and, isNull } from "drizzle-orm";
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
} from "@shopify/polaris";
import { EditIcon } from "@shopify/polaris-icons";
import { useState } from "react";

export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const rawOrders = await db
    .select({
      id: bundleDetailsTable.id,
      bundleCode: bundleDetailsTable.bundleCode,
      customer: bundleDetailsTable.customer,
      customerEmail: bundleDetailsTable.customerEmail,
      status: bundleDetailsTable.status,
      createdAt: bundleDetailsTable.createdAt,
      details: bundleDetailsTable.details,
      bundleTitle: bundleTable.title,
      bundleType: bundleTable.bundle_type,
    })
    .from(bundleDetailsTable)
    .leftJoin(bundleTable, eq(bundleDetailsTable.bundleId, bundleTable.id))
    .where(and(eq(bundleDetailsTable.shop, shop), isNull(bundleDetailsTable.plan_option_code)))
    .orderBy(desc(bundleDetailsTable.createdAt));

  // Pull the placed Shopify order (name + id) from the timeline entry, mirroring the
  // bundle-order detail page's table linkage: text = orderName, redirect id = orderNumber || shopify_order_id.
  const orders = rawOrders.map((o) => {
    let orderName: string | null = null;
    let orderId: string | null = null;
    try {
      const t = o.details ? JSON.parse(o.details) : [];
      const entry = t.find((e: any, i: number) => i !== 0 && e && (e.orderName || e.orderNumber || e.shopify_order_id));
      if (entry) {
        orderName = entry.orderName || null;
        orderId = entry.orderNumber || entry.shopify_order_id || null;
      }
    } catch {
      /* malformed timeline */
    }
    const { details, ...rest } = o;
    return { ...rest, orderName, orderId };
  });

  return json({ orders, shop });
}

function truncate(str, { length = 30 } = {}) {
  if (!str) return "N/A";
  if (str.length <= length) return str;
  return str.slice(0, length) + "…";
}

function statusBadge(status: string) {
  switch (status) {
    case "completed":
      return <Badge tone="info">Completed</Badge>;
    case "cancelled":
      return <Badge tone="critical">Cancelled</Badge>;
    case "active":
      return <Badge tone="success">Active</Badge>;
    default:
      return <Badge>{status || "—"}</Badge>;
  }
}

export default function OneTimeOrdersPage() {
  const { orders, shop } = useLoaderData() as any;
  const navigate = useNavigate();

  // Open the actual Shopify order — same redirect pattern as the bundle-order detail page.
  const openShopifyOrder = (orderId: string) => {
    const orderUrl = `https://${shop}/admin/orders/${String(orderId).split("/").pop()}`;
    try {
      if (window.parent && window.parent !== window) {
        window.parent.location.href = orderUrl;
      } else {
        window.location.href = orderUrl;
      }
    } catch (error) {
      console.error("Order redirect failed:", error);
      window.open(orderUrl, "_blank");
    }
  };

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("date desc");

  let filtered = orders;
  if (query) {
    const qq = query.toLowerCase();
    filtered = filtered.filter((o: any) =>
      (o.customer || "").toLowerCase().includes(qq) ||
      (o.customerEmail || "").toLowerCase().includes(qq) ||
      (o.bundleCode || "").toLowerCase().includes(qq) ||
      (o.bundleTitle || "").toLowerCase().includes(qq),
    );
  }
  filtered = [...filtered];
  if (sort === "date desc") filtered.sort((a: any, b: any) => +new Date(b.createdAt || 0) - +new Date(a.createdAt || 0));
  else if (sort === "date asc") filtered.sort((a: any, b: any) => +new Date(a.createdAt || 0) - +new Date(b.createdAt || 0));
  else if (sort === "customer asc") filtered.sort((a: any, b: any) => (a.customer || "").localeCompare(b.customer || ""));
  else if (sort === "customer desc") filtered.sort((a: any, b: any) => (b.customer || "").localeCompare(a.customer || ""));

  const stats = {
    total: orders.length,
    completed: orders.filter((o: any) => o.status === "completed").length,
    cancelled: orders.filter((o: any) => o.status === "cancelled").length,
  };

  const SummaryStat = ({ label, value, tone }: { label: string; value: number; tone?: any }) => (
    <Text as="span" variant="bodySm" tone="subdued">
      {label}: <Text as="span" variant="bodySm" fontWeight="semibold" tone={tone}>{value}</Text>
    </Text>
  );

  const rows = filtered.map((o: any) => [
    <Text key={`code-${o.id}`} variant="bodyMd" fontWeight="semibold" as="span">{truncate(o.bundleCode || `#${o.id}`, { length: 20 })}</Text>,
    <div key={`cust-${o.id}`}>
      <Text variant="bodyMd" as="span">{truncate(o.customer)}</Text>
      <br />
      <Text variant="bodySm" tone="subdued" as="span">{truncate(o.customerEmail, { length: 25 })}</Text>
    </div>,
    <div key={`bundle-${o.id}`}>
      <Text variant="bodyMd" as="span">{truncate(o.bundleTitle || "Bundle")}</Text>
      <br />
      <Text variant="bodySm" tone="subdued" as="span">{o.bundleType === "fixed" ? "Fixed Bundle" : "Build Your Box"}</Text>
    </div>,
    statusBadge(o.status),
    <Text key={`date-${o.id}`} variant="bodySm" as="span">{o.createdAt ? new Date(o.createdAt).toLocaleDateString() : "—"}</Text>,
    o.orderName && o.orderId ? (
      <button
        key={`order-${o.id}`}
        onClick={() => openShopifyOrder(o.orderId)}
        style={{ background: "none", border: "none", color: "#1976d2", textDecoration: "underline", cursor: "pointer", padding: 0, font: "inherit" }}
      >
        {o.orderName}
      </button>
    ) : (
      <Text key={`order-${o.id}`} variant="bodySm" tone="subdued" as="span">—</Text>
    ),
    <Button key={`act-${o.id}`} size="slim" icon={EditIcon} onClick={() => navigate(`/app/bundle-order/${o.id}`)}>
      View Details
    </Button>,
  ]);

  return (
    <Page title="One-Time Orders" subtitle="One-time bundle purchases" backAction={{ content: "Dashboard", url: "/app" }}>
      <BlockStack gap="400">
        <Card>
          <BlockStack gap="300">
            <InlineStack gap="500" wrap>
              <SummaryStat label="Total" value={stats.total} />
              <SummaryStat label="Completed" value={stats.completed} tone="success" />
              <SummaryStat label="Cancelled" value={stats.cancelled} tone="critical" />
            </InlineStack>
            <InlineStack gap="400" align="space-between" blockAlign="center">
              <div style={{ flexGrow: 1, maxWidth: "400px" }}>
                <TextField label="" labelHidden value={query} onChange={setQuery} placeholder="Search by customer, email, code, or bundle" clearButton onClearButtonClick={() => setQuery("")} autoComplete="off" />
              </div>
              <Select
                label=""
                labelHidden
                options={[
                  { label: "Date Created (Newest)", value: "date desc" },
                  { label: "Date Created (Oldest)", value: "date asc" },
                  { label: "Customer (A-Z)", value: "customer asc" },
                  { label: "Customer (Z-A)", value: "customer desc" },
                ]}
                value={sort}
                onChange={setSort}
              />
            </InlineStack>
          </BlockStack>
        </Card>

        <Card padding="0">
          {orders.length === 0 ? (
            <div style={{ padding: "48px 20px", textAlign: "center" }}>
              <Text as="p" variant="bodyMd" tone="subdued">No one-time bundle orders yet.</Text>
            </div>
          ) : rows.length === 0 ? (
            <div style={{ padding: "40px", textAlign: "center" }}>
              <Text as="p" variant="bodyMd" tone="subdued">No orders found matching your search.</Text>
            </div>
          ) : (
            <DataTable
              columnContentTypes={["text", "text", "text", "text", "text", "text", "text"]}
              headings={["Code", "Customer", "Bundle", "Status", "Created", "Shopify Order", "Actions"]}
              rows={rows}
              footerContent={`Showing ${rows.length} of ${orders.length} orders`}
            />
          )}
        </Card>
      </BlockStack>
    </Page>
  );
}
