import { json } from "@remix-run/node";
import type { LoaderFunction } from "@remix-run/node";
import { processScheduledOrders } from "../utils/scheduler";
import { unauthenticated } from "../shopify.server";

export const loader: LoaderFunction = async ({ request }) => {
  try {
    // Get the shop domain - in a real Shopify app, this would typically come from the session
    const { admin } = await unauthenticated.admin("testingrse.myshopify.com");

    // Process the scheduled orders
    await processScheduledOrders(admin);

    return json({ success: true, message: "Scheduled orders processed successfully" });
  } catch (error: any) {
    console.error("Error processing scheduled orders:", error);
    return json(
      { error: "Failed to process scheduled orders", details: error.message },
      { status: 500 }
    );
  }
}; 