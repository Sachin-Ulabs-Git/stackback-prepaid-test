// app/routes/webhooks.app.fulfillment-orders-scheduled-fulfillment-order-ready.tsx
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { subscriptionDetailsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";

export const action = async ({ request }) => {
  const { admin, shop, topic, payload, session } = await authenticate.webhook(request);
  console.log(`🔔 Received ${topic} webhook for ${shop}`);

  try {
    const fulfillmentOrderId = payload?.fulfillment_order?.id;
    const status = payload?.fulfillment_order?.status;
    
    if (!fulfillmentOrderId) {
      console.error("❌ Missing fulfillment order ID");
      return new Response("Missing fulfillment order ID", { status: 400 });
    }

    console.log(`📦 Fulfillment order ${fulfillmentOrderId} is now ${status}`);

    // Find subscription with this fulfillment order ID in timeline
    const subscriptions = await db
      .select()
      .from(subscriptionDetailsTable)
      .where(eq(subscriptionDetailsTable.shop, shop));

    let updatedSubscription = null;
    
    for (const subscription of subscriptions) {
      const timeline = JSON.parse(subscription.details || "[]");
      let timelineUpdated = false;
      
      // Find the timeline entry with matching fulfillmentOrderId
      const updatedTimeline = timeline.map(entry => {
        if (entry.fulfillmentOrderId === fulfillmentOrderId) {
          console.log(`✅ Found matching timeline entry in subscription ${subscription.id}`);
          console.log(`   Delivery #${entry.deliveryNumber} - ${entry.productTitle || 'Unknown Product'}`);
          console.log(`   Previous status: ${entry.status}, updating to: 1 (completed)`);
          
          timelineUpdated = true;
          return {
            ...entry,
            status: 1, // Mark as completed
            fulfilledAt: new Date().toISOString(),
            fulfillmentStatus: status
          };
        }
        return entry;
      });
      
      if (timelineUpdated) {
        // Update subscription with modified timeline
        await db
          .update(subscriptionDetailsTable)
          .set({ details: JSON.stringify(updatedTimeline) })
          .where(eq(subscriptionDetailsTable.id, subscription.id));
        
        updatedSubscription = subscription;
        console.log(`✅ Updated subscription ${subscription.id} timeline`);
        break;
      }
    }
    
    if (!updatedSubscription) {
      console.log(`⚠️ No matching subscription found for fulfillment order ${fulfillmentOrderId}`);
    }

    return new Response("OK", { status: 200 });

  } catch (error) {
    console.error("❌ Error processing fulfillment order ready webhook:", error);
    return new Response("Internal Server Error", { status: 500 });
  }
};