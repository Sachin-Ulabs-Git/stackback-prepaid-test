// app/routes/subscriptions.tsx - Subscription Link Extension Handler
import { redirect } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { subscriptionDetailsTable } from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  
  // Extract contract_id from URL parameters
  const contractId = url.searchParams.get("id");
  const customerId = url.searchParams.get("customer_id");
  const shop = url.searchParams.get("shop");
  
  console.log(`🔗 Subscription link accessed:`, { contractId, customerId, shop });
  
  if (!contractId) {
    throw new Response("Missing contract ID", { status: 400 });
  }
  
  try {
    // Find subscription by contract ID
    const [subscription] = await db
      .select()
      .from(subscriptionDetailsTable)
      .where(and(
        eq(subscriptionDetailsTable.shopify_contract_id, contractId),
        eq(subscriptionDetailsTable.shop, session.shop)
      ))
      .limit(1);
    
    if (!subscription) {
      console.error(`❌ No subscription found for contract ID: ${contractId}`);
      throw new Response("Subscription not found", { status: 404 });
    }
    
    console.log(`✅ Found subscription ${subscription.id} for contract ${contractId}`);
    
    // Redirect to the subscription management page with embedded app context preserved
    const currentUrl = new URL(request.url);
    const redirectUrl = new URL(`/app/subscribe-order/${subscription.id}`, currentUrl.origin);
    
    // Preserve embedded app parameters
    const embeddedParams = ['embedded', 'hmac', 'host', 'id_token', 'locale', 'session', 'shop', 'timestamp'];
    embeddedParams.forEach(param => {
      const value = currentUrl.searchParams.get(param);
      if (value) {
        redirectUrl.searchParams.set(param, value);
      }
    });
    
    console.log(`🔄 Redirecting to: ${redirectUrl.toString()}`);
    return redirect(redirectUrl.toString());
    
  } catch (error) {
    console.error("❌ Error processing subscription link:", error);
    throw new Response("Internal Server Error", { status: 500 });
  }
};