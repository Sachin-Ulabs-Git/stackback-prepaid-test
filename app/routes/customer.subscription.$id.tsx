import { json, redirect } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import {
  Page,
  Card,
  BlockStack,
  Text,
  Badge,
  Button,
  InlineStack,
  Box,
  IndexTable,
  useIndexResourceState,
  Banner,
  Divider,
  ProgressBar,
  InlineGrid,
} from "@shopify/polaris";
import { ArrowLeftIcon } from "@shopify/polaris-icons";
import { getSession } from "../session";
import { 
  getCustomerByShopifyId,
  getSubscriptionById,
  getSubscriptionOrders 
} from "../models/Subscribe.server";

export async function loader({ request, params }) {
  const session = await getSession(request.headers.get("Cookie"));
  const customerId = session.get("customerId");
  const shop = session.get("shop");
  const supabaseUserId = session.get("supabaseUserId");
  const subscriptionId = params.id;

  if (!customerId || !shop || !supabaseUserId) {
    const url = new URL(request.url);
    const currentShop = url.searchParams.get("shop") || shop || "";
    return redirect(`/customer/login?shop=${currentShop}`);
  }

  // Check session expiry
  const authenticatedAt = session.get("authenticatedAt");
  if (authenticatedAt) {
    const sessionAge = Date.now() - new Date(authenticatedAt).getTime();
    const maxAge = 24 * 60 * 60 * 1000; // 24 hours
    
    if (sessionAge > maxAge) {
      return redirect(`/customer/login?shop=${shop}`);
    }
  }

  try {
    // Get customer details
    const customer = await getCustomerByShopifyId(customerId);
    
    if (!customer) {
      return redirect(`/customer/login?shop=${shop}`);
    }

    // Get subscription details
    const subscription = await getSubscriptionById(subscriptionId);
    
    if (!subscription || subscription.shopifyId !== customerId) {
      // Subscription doesn't exist or doesn't belong to this customer
      return redirect(`/customer/dashboard?shop=${shop}`);
    }

    // Get subscription orders/timeline
    const orders = await getSubscriptionOrders(subscriptionId);

    return json({
      customer,
      subscription,
      orders,
      shop,
    });

  } catch (error) {
    console.error("❌ Subscription details error:", error);
    return redirect(`/customer/dashboard?shop=${shop}`);
  }
}

export default function CustomerSubscriptionDetails() {
  const { customer, subscription, orders, shop } = useLoaderData();
  const navigate = useNavigate();

  const resourceName = {
    singular: 'order',
    plural: 'orders',
  };

  const { selectedResources, allResourcesSelected, handleSelectionChange } =
    useIndexResourceState(orders);

  const formatStatus = (status) => {
    switch (status) {
      case 'active':
        return <Badge tone="success">Active</Badge>;
      case 'paused':
        return <Badge tone="warning">Paused</Badge>;
      case 'cancelled':
        return <Badge tone="critical">Cancelled</Badge>;
      case 'completed':
        return <Badge tone="info">Completed</Badge>;
      default:
        return <Badge>{status}</Badge>;
    }
  };

  const formatOrderStatus = (status) => {
    switch (status) {
      case 'completed':
        return <Badge tone="success">Delivered</Badge>;
      case 'pending':
        return <Badge tone="warning">Pending</Badge>;
      case 'processing':
        return <Badge tone="info">Processing</Badge>;
      case 'shipped':
        return <Badge tone="info">Shipped</Badge>;
      case 'cancelled':
        return <Badge tone="critical">Cancelled</Badge>;
      default:
        return <Badge>{status}</Badge>;
    }
  };

  const calculateProgress = () => {
    const completed = subscription.orderStats?.completed || 0;
    const total = subscription.orderStats?.total || 0;
    return total > 0 ? (completed / total) * 100 : 0;
  };

  const formatAddress = (subscription) => {
    if (subscription.formattedAddress && subscription.formattedAddress !== 'No address provided') {
      return subscription.formattedAddress;
    }
    return 'Address not set';
  };

  const formatNextDelivery = (orderStats) => {
    if (orderStats?.nextDelivery) {
      return new Date(orderStats.nextDelivery).toLocaleDateString();
    }
    return orderStats?.scheduled > 0 ? 'Scheduled' : 'No upcoming deliveries';
  };

  const orderRows = orders.map((order) => [
    `#${order.orderNumber || order.id}`,
    new Date(order.scheduledDate || order.createdAt).toLocaleDateString(),
    formatOrderStatus(order.status),
    order.totalPrice ? parseFloat(order.totalPrice).toFixed(2) : 'N/A',
  ]);

  return (
    <Page 
      title={`Subscription Details`}
      subtitle={`${subscription.productTitle || 'Subscription Plan'} • ${subscription.subscriptionCode || `SUB-${subscription.id}`}`}
      primaryAction={{
        content: 'Back to Dashboard',
        icon: ArrowLeftIcon,
        onAction: () => navigate(`/customer/dashboard?shop=${shop}`)
      }}
    >
      <BlockStack gap="500">
        
        {/* Subscription Overview */}
        <Card>
          <BlockStack gap="400">
            <InlineStack align="space-between">
              <Text as="h2" variant="headingMd">Subscription Overview</Text>
              {formatStatus(subscription.planStatus)}
            </InlineStack>
            
            <InlineGrid columns={{ xs: 1, sm: 2, lg: 4 }} gap="400">
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Product</Text>
                <Text>{subscription.productTitle || 'Subscription Plan'}</Text>
              </Box>
              
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Frequency</Text>
                <Text>Every {subscription.intervalCount || 1} {subscription.intervalUnit || 'month'}(s)</Text>
              </Box>
              
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Duration</Text>
                <Text>{subscription.duration || 'Ongoing'} deliveries</Text>
              </Box>
              
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Price per Delivery</Text>
                <Text>{(parseFloat(subscription.price || 0) * (subscription.quantity || 1)).toFixed(2)}</Text>
              </Box>
            </InlineGrid>

            <Divider />

            <InlineGrid columns={{ xs: 1, sm: 2 }} gap="400">
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Next Delivery</Text>
                <Text>{formatNextDelivery(subscription.orderStats)}</Text>
              </Box>
              
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Delivery Address</Text>
                <Text>{formatAddress(subscription)}</Text>
              </Box>
            </InlineGrid>
          </BlockStack>
        </Card>

        {/* Progress Card */}
        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">Delivery Progress</Text>
            
            <BlockStack gap="200">
              <ProgressBar 
                progress={calculateProgress()} 
                tone={subscription.planStatus === 'active' ? 'success' : 'subdued'}
              />
              <InlineStack align="space-between">
                <Text variant="bodyMd">
                  {subscription.orderStats?.completed || 0} of {subscription.orderStats?.total || 0} deliveries completed
                </Text>
                <Text variant="bodyMd" tone="subdued">
                  {Math.round(calculateProgress())}% complete
                </Text>
              </InlineStack>
            </BlockStack>

            <InlineGrid columns={{ xs: 2, sm: 4 }} gap="400">
              <Box background="bg-surface-secondary" padding="300" borderRadius="200">
                <Text variant="headingMd" tone="success">{subscription.orderStats?.completed || 0}</Text>
                <Text variant="bodySm" tone="subdued">Delivered</Text>
              </Box>
              
              <Box background="bg-surface-secondary" padding="300" borderRadius="200">
                <Text variant="headingMd" tone="warning">{subscription.orderStats?.scheduled || 0}</Text>
                <Text variant="bodySm" tone="subdued">Scheduled</Text>
              </Box>
              
              <Box background="bg-surface-secondary" padding="300" borderRadius="200">
                <Text variant="headingMd" tone="info">{subscription.orderStats?.pending || 0}</Text>
                <Text variant="bodySm" tone="subdued">Processing</Text>
              </Box>
              
              <Box background="bg-surface-secondary" padding="300" borderRadius="200">
                <Text variant="headingMd">{subscription.orderStats?.total || 0}</Text>
                <Text variant="bodySm" tone="subdued">Total</Text>
              </Box>
            </InlineGrid>
          </BlockStack>
        </Card>

        {/* Order History */}
        <Card>
          <BlockStack gap="400">
            <InlineStack align="space-between">
              <Text as="h2" variant="headingMd">Order History</Text>
              {orders.length > 0 && (
                <Text variant="bodySm" tone="subdued">
                  {orders.length} order{orders.length !== 1 ? 's' : ''}
                </Text>
              )}
            </InlineStack>

            {orders.length === 0 ? (
              <Box padding="800" background="bg-surface-secondary">
                <BlockStack gap="300" align="center">
                  <Text as="h3" variant="headingMd">No Orders Yet</Text>
                  <Text variant="bodyMd" tone="subdued" alignment="center">
                    Your first delivery will appear here once it's processed.
                  </Text>
                </BlockStack>
              </Box>
            ) : (
              <IndexTable
                resourceName={resourceName}
                itemCount={orders.length}
                selectedItemsCount={
                  allResourcesSelected ? 'All' : selectedResources.length
                }
                onSelectionChange={handleSelectionChange}
                headings={[
                  { title: 'Order #' },
                  { title: 'Delivery Date' },
                  { title: 'Status' },
                  { title: 'Amount' },
                ]}
              >
                {orderRows.map((row, index) => (
                  <IndexTable.Row
                    id={orders[index].id}
                    key={orders[index].id}
                    selected={selectedResources.includes(orders[index].id)}
                    position={index}
                  >
                    {row.map((cell, cellIndex) => (
                      <IndexTable.Cell key={cellIndex}>{cell}</IndexTable.Cell>
                    ))}
                  </IndexTable.Row>
                ))}
              </IndexTable>
            )}
          </BlockStack>
        </Card>

        {/* Quick Actions */}
        <Card>
          <BlockStack gap="400">
            <Text as="h2" variant="headingMd">Need Help?</Text>
            
            <InlineStack gap="300">
              <Button url={`mailto:support@${shop}`} external>
                Contact Support
              </Button>
            </InlineStack>
          </BlockStack>
        </Card>

        {/* Subscription Details */}
        <Card>
          <BlockStack gap="300">
            <Text as="h3" variant="headingSm">📋 Subscription Information</Text>
            <InlineGrid columns={{ xs: 1, sm: 2, lg: 3 }} gap="300">
              <Box>
                <Text variant="bodySm" tone="subdued">Created</Text>
                <Text variant="bodyMd">{new Date(subscription.createdAt).toLocaleDateString()}</Text>
              </Box>
              
              <Box>
                <Text variant="bodySm" tone="subdued">Subscription ID</Text>
                <Text variant="bodyMd">{subscription.subscriptionCode || `SUB-${subscription.id}`}</Text>
              </Box>
              
              <Box>
                <Text variant="bodySm" tone="subdued">Customer ID</Text>
                <Text variant="bodyMd">{subscription.shopifyId}</Text>
              </Box>
              
              {subscription.lastOrderDate && (
                <Box>
                  <Text variant="bodySm" tone="subdued">Last Delivery</Text>
                  <Text variant="bodyMd">{new Date(subscription.lastOrderDate).toLocaleDateString()}</Text>
                </Box>
              )}
              
              {subscription.nextOrderDate && (
                <Box>
                  <Text variant="bodySm" tone="subdued">Next Delivery</Text>
                  <Text variant="bodyMd">{new Date(subscription.nextOrderDate).toLocaleDateString()}</Text>
                </Box>
              )}
              
              <Box>
                <Text variant="bodySm" tone="subdued">Total Spent</Text>
                <Text variant="bodyMd">
                  {((subscription.orderStats?.completed || 0) * parseFloat(subscription.price || 0) * (subscription.quantity || 1)).toFixed(2)}
                </Text>
              </Box>
            </InlineGrid>
          </BlockStack>
        </Card>

      </BlockStack>
    </Page>
  );
}