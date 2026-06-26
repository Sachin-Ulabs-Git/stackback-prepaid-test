import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { upsertSubscription, getActiveSubscription } from "../utils/subscription-billing";
import type { SubscriptionStatus } from "../utils/subscription-billing";

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const { topic, shop, session, payload } = await authenticate.webhook(request);

    console.log(`📧 App Subscription webhook received: ${topic} for shop: ${shop}`);
    console.log(`📦 Payload:`, JSON.stringify(payload, null, 2));

    if (!payload) {
      console.error("❌ No payload received");
      return new Response("No payload", { status: 400 });
    }

    // Extract subscription details from payload
    const subscription = payload.app_subscription;
    const subscriptionId = subscription?.admin_graphql_api_id;
    const status = subscription?.status?.toUpperCase() as SubscriptionStatus;
    const name = subscription?.name || "";

    // Extract plan name from subscription name (assumes format like "Growth Plan Subscription")
    let planName = null;
    if (name.includes("Starter")) planName = "STARTER";
    else if (name.includes("Growth")) planName = "GROWTH";
    else if (name.includes("Professional")) planName = "PROFESSIONAL";
    else if (name.includes("Enterprise")) planName = "ENTERPRISE";

    // Extract usage line item ID for overage billing
    // Shopify webhook payload includes line_items array
    let usageLineItemId: string | undefined;
    const lineItems = subscription?.line_items || [];
    for (const item of lineItems) {
      // Usage pricing line items have a capped_amount field
      if (item.pricing_details?.capped_amount) {
        usageLineItemId = item.id ? `gid://shopify/AppSubscriptionLineItem/${item.id}` : undefined;
        console.log(`📊 Found usage line item ID: ${usageLineItemId}`);
        break;
      }
    }

    console.log(`💰 Processing subscription update: ID=${subscriptionId}, Status=${status}, Plan=${planName}, UsageLineItem=${usageLineItemId || 'N/A'}`);

    // Update our database with the subscription status
    if (subscriptionId && status && planName) {
      // Special handling for DECLINED payments
      if (status === "DECLINED") {
        // Check if there's already an ACTIVE subscription
        const existingSubscription = await getActiveSubscription(shop);
        
        if (existingSubscription && existingSubscription.subscription_status === "ACTIVE") {
          console.log(`💰 Payment DECLINED but existing ACTIVE subscription found for ${shop}, keeping current plan: ${existingSubscription.plan_name}`);
          console.log(`🚫 Skipping database update to preserve existing ACTIVE subscription`);
          return new Response("OK - Preserved existing active subscription", { status: 200 });
        } else {
          console.log(`💰 Payment DECLINED and no existing ACTIVE subscription for ${shop}, creating DECLINED entry`);
        }
      }

      // Process all other statuses (ACTIVE, CANCELLED, etc.) or DECLINED with no existing active plan
      await upsertSubscription({
        shop,
        shopify_subscription_id: subscriptionId,
        plan_name: planName,
        subscription_status: status,
        subscription_activated_at: status === "ACTIVE" ? new Date() : undefined,
        subscription_cancelled_at: status === "CANCELLED" ? new Date() : undefined,
        subscription_line_item_id: usageLineItemId, // For overage billing
      });

      console.log(`✅ Subscription updated in database for shop: ${shop}`);
    } else {
      console.error(`❌ Missing required subscription data: ID=${subscriptionId}, Status=${status}, Plan=${planName}`);
    }

    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("❌ App subscription webhook error:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
};