// Create file: app/routes/customer.dashboard.tsx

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
} from "@shopify/polaris";
import { getSession } from "../session";
import { 
  getCustomerByShopifyId,
  getCustomerSubscriptions 
} from "../models/Subscribe.server";

export async function loader({ request }) {
  const session = await getSession(request.headers.get("Cookie"));
  const url = new URL(request.url);
  const isProxy = url.searchParams.get("proxy") === "true";
  const proxyCustomerId = url.searchParams.get("customer_id");
  
  const customerId = session.get("customerId") || proxyCustomerId;
  const shop = session.get("shop") || url.searchParams.get("shop");
  const supabaseUserId = session.get("supabaseUserId");
  const authenticatedAt = session.get("authenticatedAt");

  if (!customerId || !shop) {
    // Redirect to login if not authenticated
    const loginUrl = isProxy 
      ? `/customer/login?shop=${shop}&proxy=true` 
      : `/customer/login?shop=${shop}`;
    return redirect(loginUrl);
  }
  
  // For proxy access, we might not have supabaseUserId, so skip that check for proxy
  if (!isProxy && !supabaseUserId) {
    const loginUrl = `/customer/login?shop=${shop}`;
    return redirect(loginUrl);
  }

  // Check if session is expired (24 hours)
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

    // Get customer's subscriptions using your existing function
    const subscriptions = await getCustomerSubscriptions(customerId, shop);

    return json({
      customer,
      subscriptions,
      shop,
      authenticatedAt,
      isProxy,
      sessionInfo: {
        supabaseUserId,
        customerEmail: session.get("customerEmail"),
      }
    });

  } catch (error) {
    console.error("❌ Dashboard error:", error);
    return redirect(`/customer/login?shop=${shop}`);
  }
}

export default function CustomerDashboard() {
  const { customer, subscriptions, shop, authenticatedAt, isProxy, sessionInfo } = useLoaderData();
  const navigate = useNavigate();

  const resourceName = {
    singular: 'subscription',
    plural: 'subscriptions',
  };

  const { selectedResources, allResourcesSelected, handleSelectionChange } =
    useIndexResourceState(subscriptions);

  const formatStatus = (status) => {
    switch (status) {
      case 'active':
        return <Badge tone="success">Active</Badge>;
      case 'paused':
        return <Badge tone="warning">Paused</Badge>;
      case 'cancelled':
        return <Badge tone="critical">Cancelled</Badge>;
      default:
        return <Badge>{status}</Badge>;
    }
  };

  const formatNextDelivery = (orderStats) => {
    if (orderStats?.nextDelivery) {
      // Force consistent UTC date display without timezone conversion
      const date = new Date(orderStats.nextDelivery);
      const utcYear = date.getUTCFullYear();
      const utcMonth = date.getUTCMonth() + 1;
      const utcDay = date.getUTCDate();
      return `${utcMonth}/${utcDay}/${utcYear}`;
    }
    return orderStats?.scheduled > 0 ? 'Scheduled' : 'No upcoming deliveries';
  };

  const formatAddress = (subscription) => {
    if (subscription.formattedAddress && subscription.formattedAddress !== 'No address provided') {
      return subscription.formattedAddress;
    }
    return 'Address not set';
  };

  const subscriptionRows = subscriptions.map((sub) => [
    sub.subscriptionCode || `SUB-${sub.id}`,
    sub.productTitle || 'Subscription Plan',
    formatStatus(sub.planStatus),
    `${sub.orderStats?.completed || 0}/${sub.orderStats?.total || 0}`,
    formatNextDelivery(sub.orderStats),
    <Button 
      size="slim" 
      onClick={() => navigate(`/customer/subscription/${sub.id}?shop=${shop}${isProxy ? '&proxy=true' : ''}`)}
    >
      View Details
    </Button>
  ]);

  return (
    <Page 
      title={`Welcome, ${customer.first_name || 'Customer'}! 👋`}
      subtitle="Manage your subscriptions and delivery preferences"
      secondaryActions={[
        {
          content: 'Sign Out',
          url: '/customer/logout',
          destructive: true,
        }
      ]}
    >
      <BlockStack gap="500">
        
        {/* Welcome Banner */}
        <Banner title="🎉 Successfully signed in with Supabase!" tone="success">
          <BlockStack gap="200">
            <Text as="p">
              Signed in as <strong>{customer.email}</strong> for <strong>{shop}</strong>
            </Text>
            <Text as="p" tone="subdued">
              Authentication powered by Supabase • 
              Authenticated at {new Date(authenticatedAt).toLocaleString()}
            </Text>
          </BlockStack>
        </Banner>

        {/* Customer Info Card */}
        <Card>
          <BlockStack gap="400">
            <InlineStack align="space-between">
              <Text as="h2" variant="headingMd">Account Information</Text>
              <Badge tone="info">Supabase User</Badge>
            </InlineStack>
            
            <InlineStack gap="800">
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Name</Text>
                <Text>{customer.first_name} {customer.last_name}</Text>
              </Box>
              
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Email</Text>
                <Text>{customer.email}</Text>
              </Box>
              
              <Box>
                <Text variant="bodyMd" fontWeight="semibold">Subscriptions</Text>
                <Text>{customer.number_of_subscriptions} active</Text>
              </Box>
              
              {customer.last_login_at && (
                <Box>
                  <Text variant="bodyMd" fontWeight="semibold">Last Login</Text>
                  <Text>{new Date(customer.last_login_at).toLocaleDateString()}</Text>
                </Box>
              )}
            </InlineStack>
          </BlockStack>
        </Card>

        {/* Subscriptions List */}
        <Card>
          <BlockStack gap="400">
            <InlineStack align="space-between">
              <Text as="h2" variant="headingMd">Your Subscriptions</Text>
              {subscriptions.length > 0 && (
                <Text variant="bodySm" tone="subdued">
                  {subscriptions.length} subscription{subscriptions.length !== 1 ? 's' : ''}
                </Text>
              )}
            </InlineStack>

            {subscriptions.length === 0 ? (
              <Box padding="800" background="bg-surface-secondary">
                <BlockStack gap="300" align="center">
                  <Text as="h3" variant="headingMd">No Subscriptions Yet</Text>
                  <Text variant="bodyMd" tone="subdued" alignment="center">
                    You don't have any active subscriptions at the moment.
                    Contact the store to set up your first subscription.
                  </Text>
                  <Button primary url={`https://${shop}`} external>
                    Visit Store
                  </Button>
                </BlockStack>
              </Box>
            ) : (
              <IndexTable
                resourceName={resourceName}
                itemCount={subscriptions.length}
                selectedItemsCount={
                  allResourcesSelected ? 'All' : selectedResources.length
                }
                onSelectionChange={handleSelectionChange}
                headings={[
                  { title: 'Subscription ID' },
                  { title: 'Product' },
                  { title: 'Status' },
                  { title: 'Orders (Completed/Total)' },
                  { title: 'Next Delivery' },
                  { title: 'Actions' },
                ]}
              >
                {subscriptionRows.map((row, index) => (
                  <IndexTable.Row
                    id={subscriptions[index].id}
                    key={subscriptions[index].id}
                    selected={selectedResources.includes(subscriptions[index].id)}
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


        {/* Security Info */}
        <Card>
          <BlockStack gap="300">
            <Text as="h3" variant="headingSm">🔒 Security & Session Info</Text>
            <Text variant="bodySm" tone="subdued">
              • Authentication managed by Supabase (enterprise-grade security)<br/>
              • Your session will automatically expire after 24 hours<br/>
              • Always sign out when using shared computers<br/>
              • Magic links expire after 1 hour for your protection<br/>
              • Supabase User ID: {sessionInfo.supabaseUserId.slice(0, 8)}...
            </Text>
          </BlockStack>
        </Card>

      </BlockStack>
    </Page>
  );
}