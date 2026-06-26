// app/routes/app.customer.$id.tsx
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import {
  getCustomerByShopifyId,
  getCustomerSubscriptions,
} from "../models/Subscribe.server";
import { db } from "../db.server";
import { bundleDetailsTable } from "../../drizzle/schema";
import { and, eq } from "drizzle-orm";
import {
  Page,
  Card,
  DataTable,
  Text,
  Badge,
  Button,
  BlockStack,
  InlineStack,
  Avatar,
  Divider,
  Link,
  Layout,
  EmptyState,
} from "@shopify/polaris";
import { PhoneIcon } from "@shopify/polaris-icons";

function deriveBundlePlanStatus(bundle: any): string {
  if (bundle.cancellation_requested_at) return "cancelled";
  if (bundle.paused_at && !bundle.active) return "paused";
  return "active";
}

export async function loader({ request, params }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const customerId = params.id;

  if (!customerId) {
    throw new Response("Customer ID is required", { status: 400 });
  }

  try {
    // Customer row + subs + bundles in parallel.
    const [customer, subscriptions, bundles] = await Promise.all([
      getCustomerByShopifyId(customerId),
      getCustomerSubscriptions(customerId, shop),
      db
        .select()
        .from(bundleDetailsTable)
        .where(
          and(
            eq(bundleDetailsTable.shopify_customer_id, customerId),
            eq(bundleDetailsTable.shop, shop),
          ),
        ),
    ]);

    if (!customer) {
      throw new Response("Customer not found", { status: 404 });
    }

    const bundleStats = bundles.map((bundle) => {
      let orderStats = { completed: 0, total: 0, scheduled: 0, nextDelivery: null as string | null };
      let productTitle = "Bundle";
      try {
        const details = JSON.parse(bundle.details || "[]");
        const entries = details.filter((d: any) => d !== null);
        orderStats.total = entries.length;
        orderStats.completed = entries.filter((d: any) => d.status === 1).length;
        orderStats.scheduled = orderStats.total - orderStats.completed;

        // Next delivery from the earliest pending entry.
        const nextOrder = entries
          .filter((d: any) => d.status === 0)
          .sort(
            (a: any, b: any) =>
              new Date(a.datetime).getTime() - new Date(b.datetime).getTime(),
          )[0];
        if (nextOrder) orderStats.nextDelivery = nextOrder.datetime;

        // Product title from first delivery's `products` array (bundle_products is dead — see MEMORY.md).
        const firstDelivery = entries.find((d: any) => d.products);
        const products = firstDelivery?.products;
        if (products?.[0]?.productTitle) {
          productTitle = products[0].productTitle;
          if (products.length > 1) productTitle += ` + ${products.length - 1} more`;
        }
      } catch {
        // keep defaults on parse failure
      }
      return {
        ...bundle,
        planStatus: deriveBundlePlanStatus(bundle),
        orderStats,
        productTitle,
      };
    });

    const allSubscriptions = [...subscriptions, ...bundleStats];

    const subscriptionStats = {
      total: allSubscriptions.length,
      active: allSubscriptions.filter((s) => s.planStatus === "active").length,
      paused: allSubscriptions.filter((s) => s.planStatus === "paused").length,
      cancelled: allSubscriptions.filter((s) => s.planStatus === "cancelled").length,
      completed: allSubscriptions.filter(
        (s) => s.orderStats?.total > 0 && s.orderStats?.completed === s.orderStats?.total,
      ).length,
    };

    const orderStats = allSubscriptions.reduce(
      (acc, sub) => {
        if (sub.orderStats) {
          acc.totalOrders += sub.orderStats.total || 0;
          acc.completedOrders += sub.orderStats.completed || 0;
          acc.scheduledOrders += sub.orderStats.scheduled || 0;
        }
        return acc;
      },
      { totalOrders: 0, completedOrders: 0, scheduledOrders: 0 },
    );

    const nextDelivery = allSubscriptions
      .filter((s) => s.orderStats?.nextDelivery)
      .map((s) => s.orderStats!.nextDelivery as string)
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];

    return json({
      customer,
      subscriptions: allSubscriptions,
      subscriptionStats,
      orderStats,
      nextDelivery,
      shop,
    });
  } catch (error: any) {
    // Re-throw Response objects (404/400) so Remix surfaces them to the parent error boundary.
    if (error instanceof Response) throw error;
    console.error("Error loading customer details:", error);
    throw new Response("Failed to load customer details", { status: 500 });
  }
}

export default function CustomerDetailsPage() {
  const { customer, subscriptions, subscriptionStats, orderStats, nextDelivery } =
    useLoaderData<typeof loader>() as any;

  const navigate = useNavigate();

  const formatCustomerName = (c: any) => {
    if (c.first_name && c.last_name) return `${c.first_name} ${c.last_name}`;
    return c.first_name || c.last_name || "Unknown Customer";
  };

  const formatDate = (dateString: string | null | undefined) => {
    if (!dateString) return "N/A";
    return new Date(dateString).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  const getSubscriptionStatusBadge = (planStatus: string, stats: any) => {
    if (planStatus === "cancelled") return <Badge tone="critical">Cancelled</Badge>;
    if (planStatus === "paused") return <Badge tone="warning">Paused</Badge>;
    if (stats?.total > 0 && stats?.completed === stats?.total) {
      return <Badge tone="success">Completed</Badge>;
    }
    if (stats?.completed > 0) return <Badge tone="info">Active</Badge>;
    return <Badge>Pending</Badge>;
  };

  const formatNextDelivery = (stats: any) => {
    if (stats?.nextDelivery) return new Date(stats.nextDelivery).toLocaleDateString();
    return stats?.scheduled > 0 ? "Scheduled" : "No upcoming";
  };

  const getSubscriptionType = (subscription: any) => {
    if (subscription.bundleCode) return <Badge tone="info">Bundle</Badge>;
    return <Badge>Single Product</Badge>;
  };

  const getPaymentType = (subscription: any) => {
    try {
      const details = JSON.parse(subscription.details || "[]");
      const firstDelivery = details.find((d: any) => d && d.payment_method);
      if (firstDelivery?.payment_method === "pay_as_you_go") {
        return <Badge tone="warning">Pay-as-you-go</Badge>;
      }
    } catch {
      // fall through
    }
    return <Badge tone="success">Prepaid</Badge>;
  };

  const rows = subscriptions.map((subscription: any) => [
    <Text key={`code-${subscription.id}`} as="p" variant="bodyMd" fontWeight="semibold">
      {subscription.subscriptionCode || subscription.bundleCode || "N/A"}
    </Text>,
    <Text key={`product-${subscription.id}`} as="p" variant="bodyMd">
      {subscription.planTitle || subscription.productTitle || "Bundle"}
    </Text>,
    getSubscriptionType(subscription),
    getPaymentType(subscription),
    <div key={`orders-${subscription.id}`}>
      <Text as="p" variant="bodyMd" fontWeight="medium">
        {`${subscription.orderStats?.completed || 0} / ${subscription.orderStats?.total || 0}`}
      </Text>
      {subscription.orderStats?.scheduled > 0 && (
        <Text as="p" variant="bodySm" tone="subdued">
          {`(${subscription.orderStats.scheduled} pending)`}
        </Text>
      )}
    </div>,
    getSubscriptionStatusBadge(subscription.planStatus, subscription.orderStats),
    <Text key={`delivery-${subscription.id}`} as="p" variant="bodySm" tone="subdued">
      {formatNextDelivery(subscription.orderStats)}
    </Text>,
    <Button
      key={`action-${subscription.id}`}
      size="slim"
      onClick={() =>
        navigate(
          subscription.bundleCode
            ? `/app/bundle-order/${subscription.id}`
            : `/app/subscribe-order/${subscription.id}`,
        )
      }
    >
      View Details
    </Button>,
  ]);

  return (
    <Page
      backAction={{ content: "Customers", url: "/app/customers" }}
      title={formatCustomerName(customer)}
      subtitle={customer.email}
    >
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            {/* Customer Details Card */}
            <Card>
              <BlockStack gap="400">
                <InlineStack gap="400" align="start">
                  <Avatar customer size="lg" name={formatCustomerName(customer)} />
                  <BlockStack gap="200">
                    {/* Single Shopify-admin link on the customer name — redundant email link removed. */}
                    <Link url={`shopify:admin/customers/${customer.shopify_customer_id}`}>
                      <Text as="h1" variant="headingLg">
                        {formatCustomerName(customer)}
                      </Text>
                    </Link>
                    <BlockStack gap="100">
                      {customer.email && (
                        <Text as="p" variant="bodyMd">
                          {customer.email}
                        </Text>
                      )}
                      {customer.phone && (
                        <InlineStack gap="200" align="center">
                          <PhoneIcon />
                          <Text as="p" variant="bodyMd">
                            {customer.phone}
                          </Text>
                        </InlineStack>
                      )}
                    </BlockStack>
                  </BlockStack>
                </InlineStack>

                <Divider />

                <BlockStack gap="200">
                  <Text as="h2" variant="headingMd">
                    Customer Information
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    <strong>Shopify Customer ID:</strong> {customer.shopify_customer_id}
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    <strong>Member Since:</strong> {formatDate(customer.created_at)}
                  </Text>
                </BlockStack>
              </BlockStack>
            </Card>

            {/* Subscriptions List */}
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Subscriptions & Bundles
                </Text>

                {subscriptions.length === 0 ? (
                  <EmptyState heading="No subscriptions yet" image="">
                    <Text as="p">This customer has no subscriptions or bundles on file.</Text>
                  </EmptyState>
                ) : (
                  <DataTable
                    columnContentTypes={[
                      "text",
                      "text",
                      "text",
                      "text",
                      "text",
                      "text",
                      "text",
                      "text",
                    ]}
                    headings={[
                      "Code",
                      "Product",
                      "Type",
                      "Payment Type",
                      "Orders (Completed/Total)",
                      "Status",
                      "Next Delivery",
                      "Actions",
                    ]}
                    rows={rows}
                    footerContent={`Showing ${subscriptions.length} subscription${subscriptions.length !== 1 ? "s" : ""}`}
                  />
                )}
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>

        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            {/* Summary Card */}
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Summary
                </Text>

                <BlockStack gap="100">
                  <Text as="p" variant="bodySm" tone="subdued">
                    Total Subscriptions
                  </Text>
                  <Text as="p" variant="headingLg" tone="success">
                    {String(subscriptionStats.total)}
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    {`Active: ${subscriptionStats.active} | Paused: ${subscriptionStats.paused}`}
                  </Text>
                </BlockStack>

                <Divider />

                <BlockStack gap="100">
                  <Text as="p" variant="bodySm" tone="subdued">
                    Total Orders
                  </Text>
                  <Text as="p" variant="headingLg">
                    {String(orderStats.totalOrders)}
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    {`Completed: ${orderStats.completedOrders}`}
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    {`Scheduled: ${orderStats.scheduledOrders}`}
                  </Text>
                </BlockStack>

                <Divider />

                <BlockStack gap="100">
                  <Text as="p" variant="bodySm" tone="subdued">
                    Next Delivery
                  </Text>
                  <Text as="p" variant="bodyMd" fontWeight="semibold" tone={nextDelivery ? "success" : "subdued"}>
                    {nextDelivery ? formatDate(nextDelivery) : "No upcoming deliveries"}
                  </Text>
                </BlockStack>
              </BlockStack>
            </Card>

            {/* Status Breakdown */}
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Status Breakdown
                </Text>

                <InlineStack align="space-between">
                  <Text as="p" variant="bodySm">
                    Active
                  </Text>
                  <Badge tone="success">{String(subscriptionStats.active)}</Badge>
                </InlineStack>

                <InlineStack align="space-between">
                  <Text as="p" variant="bodySm">
                    Paused
                  </Text>
                  <Badge tone="warning">{String(subscriptionStats.paused)}</Badge>
                </InlineStack>

                <InlineStack align="space-between">
                  <Text as="p" variant="bodySm">
                    Cancelled
                  </Text>
                  <Badge tone="critical">{String(subscriptionStats.cancelled)}</Badge>
                </InlineStack>

                <InlineStack align="space-between">
                  <Text as="p" variant="bodySm">
                    Completed
                  </Text>
                  <Badge tone="info">{String(subscriptionStats.completed)}</Badge>
                </InlineStack>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}

// Error boundary is intentionally omitted — the parent `app.tsx` route boundary
// (uses Shopify's `boundary.error(useRouteError())`) handles 404/500 uniformly.
