// app/routes/order-redirect.tsx
import { json, type LoaderFunction } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { subscriptionDetailsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";

export const loader: LoaderFunction = async ({ request }) => {
  try {
    const { admin } = await authenticate.admin(request);
    const url = new URL(request.url);
    const orderId = url.searchParams.get("orderId");

    if (!orderId) {
      return json({ error: "Order ID is required" }, { status: 400 });
    }

    console.log(`🔍 Processing order-redirect request for order: ${orderId}`);

    // Query Shopify for order details including tags
    const orderQuery = `
      query GetOrderTags($orderId: ID!) {
        order(id: $orderId) {
          id
          name
          tags
          createdAt
        }
      }
    `;

    const orderResponse = await admin.graphql(orderQuery, {
      variables: { orderId }
    });

    const orderData = await orderResponse.json();
    
    if (!orderData.data?.order) {
      return json({ error: "Order not found" }, { status: 404 });
    }

    const order = orderData.data.order;
    const tags = order.tags || [];
    
    console.log(`📋 Order ${order.name} tags:`, tags);

    // Parse tags to find subscription information
    const subscriptionInfo = await parseOrderTags(tags, order.name);

    if (subscriptionInfo.length === 0) {
      return json({ 
        message: "No subscription information found for this order",
        isSubscriptionOrder: false,
        order: {
          id: order.id,
          name: order.name,
          createdAt: order.createdAt
        }
      });
    }

    return json({
      isSubscriptionOrder: true,
      order: {
        id: order.id,
        name: order.name,
        createdAt: order.createdAt,
        tags: tags
      },
      subscriptions: subscriptionInfo
    });

  } catch (error) {
    console.error("❌ Error in order-redirect:", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
};

// Parse order tags and lookup subscription details
async function parseOrderTags(tags: string[], orderName: string) {
  const subscriptionInfo = [];
  
  // Check if this is a subscription order (has parent or child tag)
  const isParent = tags.includes("parent");
  const isChild = tags.includes("child");
  
  if (!isParent && !isChild) {
    return subscriptionInfo;
  }

  // Extract subscription IDs from tags (format: id-{subscriptionId})
  const subscriptionIds = tags
    .filter(tag => tag.startsWith("id-"))
    .map(tag => tag.replace("id-", ""))
    .filter(id => !isNaN(parseInt(id)))
    .map(id => parseInt(id));

  console.log(`🔍 Found subscription IDs in tags:`, subscriptionIds);

  // Lookup each subscription in database
  for (const subscriptionId of subscriptionIds) {
    try {
      const [subscription] = await db
        .select()
        .from(subscriptionDetailsTable)
        .where(eq(subscriptionDetailsTable.id, subscriptionId))
        .limit(1);

      if (subscription) {
        // Parse timeline details to find delivery information
        let timelineDetails = [];
        let deliveryNumber = null;
        let deliveryStatus = "unknown";
        
        try {
          timelineDetails = JSON.parse(subscription.details || "[]");
          
          if (isChild) {
            // For child orders, find which delivery this order represents
            const matchingDelivery = timelineDetails.find(delivery => 
              delivery.orderName === orderName || 
              delivery.orderNumber === orderName
            );
            
            if (matchingDelivery) {
              deliveryNumber = matchingDelivery.deliveryNumber;
              deliveryStatus = matchingDelivery.status === 1 ? "completed" : "pending";
            }
          } else if (isParent) {
            // For parent orders, this is the original subscription order
            deliveryNumber = 1; // Parent is always delivery #1
            deliveryStatus = "completed"; // Parent orders are always completed
          }
        } catch (parseError) {
          console.error(`❌ Failed to parse timeline for subscription ${subscriptionId}:`, parseError);
        }

        subscriptionInfo.push({
          subscriptionId: subscription.id,
          subscriptionCode: subscription.subscriptionCode,
          customer: subscription.customer,
          customerEmail: subscription.customerEmail,
          planStatus: subscription.planStatus,
          type: isParent ? "parent" : "child",
          deliveryNumber: deliveryNumber,
          deliveryStatus: deliveryStatus,
          totalDeliveries: timelineDetails.length + 1, // +1 for parent order
          redirectUrl: `/app/subscribe-order/${subscription.id}`,
          createdAt: subscription.created_at
        });

        console.log(`✅ Found subscription ${subscriptionId}: ${subscription.subscriptionCode} - Delivery #${deliveryNumber}`);
      } else {
        console.warn(`⚠️ Subscription ${subscriptionId} not found in database`);
      }
    } catch (error) {
      console.error(`❌ Error looking up subscription ${subscriptionId}:`, error);
    }
  }

  return subscriptionInfo;
}

// Handle POST requests for direct redirection
export const action = async ({ request }) => {
  try {
    const { admin } = await authenticate.admin(request);
    const formData = await request.formData();
    const orderId = formData.get("orderId");
    const subscriptionId = formData.get("subscriptionId");

    if (subscriptionId) {
      // Direct redirect to subscription page
      return Response.redirect(`/app/subscribe-order/${subscriptionId}`, 302);
    }

    if (orderId) {
      // Process order tags and redirect to first found subscription
      const url = new URL(`${request.url}?orderId=${orderId}`);
      const loaderRequest = new Request(url.toString(), { method: "GET" });
      const loaderResponse = await loader({ request: loaderRequest });
      const data = await loaderResponse.json();

      if (data.subscriptions && data.subscriptions.length > 0) {
        const firstSubscription = data.subscriptions[0];
        return Response.redirect(`/app/subscribe-order/${firstSubscription.subscriptionId}`, 302);
      }
    }

    return json({ error: "No subscription found to redirect to" }, { status: 404 });

  } catch (error) {
    console.error("❌ Error in order-redirect action:", error);
    return json({ error: "Internal server error" }, { status: 500 });
  }
};