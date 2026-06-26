// MANDATORY COMPLIANCE WEBHOOK: Shop Data Redaction
// https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance

import { json } from "@remix-run/node";
import { parseAndVerifyWebhook } from "../utils/webhook-verification";
import { deleteShopData, logComplianceAction } from "../utils/compliance-data";
import { cleanupShopQueue } from "../services/queue/shop-queue-manager";

/**
 * Handle shop data redaction webhooks
 * Triggered 48 hours after app uninstallation
 * Must delete ALL shop-related data from the app
 */
export async function action({ request }: { request: Request }) {
  // Only accept POST requests
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    console.log("🏪 COMPLIANCE: Received shop redaction webhook");

    // Verify webhook signature for security
    const { payload } = await parseAndVerifyWebhook(request);
    
    // Extract shop information from payload
    const {
      shop_id,
      shop_domain
    } = payload;

    console.log(`🏪 Processing shop redaction for:`, {
      shop_id,
      shop_domain,
      trigger: 'app_uninstallation_48h_delay'
    });

    // Validate that we have the required shop information
    if (!shop_domain && !shop_id) {
      throw new Error("Shop domain or ID is required for redaction");
    }

    // Use shop_domain if available, otherwise use shop_id
    const shopIdentifier = shop_domain || shop_id;

    // Delete ALL shop data from database
    const deletionResult = await deleteShopData(shopIdentifier, shop_id);

    // Clear any remaining Redis jobs (redundant safety check)
    try {
      await cleanupShopQueue(shopIdentifier);
      console.log(`✅ Final Redis queue cleanup completed for ${shopIdentifier}`);
    } catch (redisError) {
      console.warn(`⚠️ Redis final cleanup failed for ${shopIdentifier}:`, redisError);
      // Don't fail compliance webhook if Redis cleanup fails
    }

    // Log compliance action for audit trail
    logComplianceAction('shop_redaction_completed', {
      shop_id,
      shop_domain,
      deletion_result: deletionResult,
      trigger: 'app_uninstallation',
      delay_period: '48_hours',
      timestamp: new Date().toISOString()
    });

    console.log(`✅ COMPLIANCE: Shop redaction completed successfully for ${shopIdentifier}`);

    // Return 200 status to confirm webhook receipt
    return json({ 
      success: true,
      message: "Shop data redaction completed",
      timestamp: new Date().toISOString(),
      shop_domain: shop_domain,
      shop_id: shop_id,
      total_records_deleted: deletionResult.total_deleted_records,
      compliance_note: "All shop data deleted 48 hours after app uninstallation"
    }, { status: 200 });

  } catch (error) {
    console.error("❌ COMPLIANCE: Error processing shop redaction:", error);
    
    // If this is an HMAC validation error, return 401
    if (error instanceof Error && error.message === 'Invalid webhook signature') {
      console.error("❌ HMAC validation failed - returning 401");
      return json({ 
        error: "Unauthorized - Invalid webhook signature" 
      }, { status: 401 });
    }
    
    // Log the error for compliance monitoring
    logComplianceAction('shop_redaction_error', {
      error: error instanceof Error ? error.message : 'Unknown error',
      shop_id: (request as any).payload?.shop_id,
      shop_domain: (request as any).payload?.shop_domain,
      timestamp: new Date().toISOString()
    });

    // For other errors, still return 200 to acknowledge webhook receipt
    // Shopify expects a 200 response even if processing fails
    return json({ 
      success: false,
      error: "Internal processing error",
      timestamp: new Date().toISOString()
    }, { status: 200 });
  }
}

// Export the action as the default export for the route
export default function ShopRedactWebhook() {
  // This component won't be rendered as this is a webhook endpoint
  return null;
}