// MANDATORY COMPLIANCE WEBHOOK: Customer Data Redaction
// https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance

import { json } from "@remix-run/node";
import { parseAndVerifyWebhook } from "../utils/webhook-verification";
import { deleteCustomerData, logComplianceAction } from "../utils/compliance-data";

/**
 * Handle customer data redaction webhooks
 * Required for GDPR "right to be forgotten" and similar privacy laws
 * Note: Shopify respects 6-month retention period for customers with recent orders
 */
export async function action({ request }: { request: Request }) {
  // Only accept POST requests
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    console.log("🗑️ COMPLIANCE: Received customer redaction webhook");

    // Verify webhook signature for security
    const { payload } = await parseAndVerifyWebhook(request);
    
    // Extract customer information from payload
    const {
      shop_id,
      shop_domain,
      customer,
      orders_to_redact
    } = payload;

    console.log(`🗑️ Processing redaction request for customer:`, {
      shop: shop_domain,
      customer_id: customer?.id,
      customer_email: customer?.email,
      orders_to_redact: orders_to_redact?.length || 0
    });

    // Check if we should proceed with deletion
    // (Shopify handles the 6-month retention logic, but we can add additional checks)
    const shouldProceed = await shouldProceedWithDeletion(customer, orders_to_redact);
    
    if (!shouldProceed) {
      console.log("⏳ COMPLIANCE: Deletion deferred due to retention requirements");
      
      logComplianceAction('customer_redaction_deferred', {
        shop_domain,
        customer_id: customer?.id,
        customer_email: customer?.email,
        reason: 'retention_period_active',
        timestamp: new Date().toISOString()
      });

      return json({ 
        success: true,
        message: "Customer redaction deferred due to retention requirements",
        timestamp: new Date().toISOString()
      }, { status: 200 });
    }

    // Proceed with customer data deletion/redaction
    const deletionResult = await deleteCustomerData(
      customer?.id?.toString(),
      customer?.email,
      orders_to_redact?.map((order: any) => order.id?.toString()) || []
    );

    // Log compliance action for audit trail
    logComplianceAction('customer_redaction_completed', {
      shop_domain,
      customer_id: customer?.id,
      customer_email: customer?.email,
      deletion_result: deletionResult,
      orders_affected: orders_to_redact?.length || 0,
      timestamp: new Date().toISOString()
    });

    console.log(`✅ COMPLIANCE: Customer redaction completed successfully`);

    // Return 200 status to confirm webhook receipt
    return json({ 
      success: true,
      message: "Customer data redaction completed",
      timestamp: new Date().toISOString(),
      customer_id: customer?.id,
      records_deleted: deletionResult.deleted_records,
      records_redacted: deletionResult.redacted_records
    }, { status: 200 });

  } catch (error) {
    console.error("❌ COMPLIANCE: Error processing customer redaction:", error);
    
    // If this is an HMAC validation error, return 401
    if (error instanceof Error && error.message === 'Invalid webhook signature') {
      console.error("❌ HMAC validation failed - returning 401");
      return json({ 
        error: "Unauthorized - Invalid webhook signature" 
      }, { status: 401 });
    }
    
    // Log the error for compliance monitoring
    logComplianceAction('customer_redaction_error', {
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString()
    });

    // For other errors, still return 200 to acknowledge webhook receipt
    return json({ 
      success: false,
      error: "Internal processing error",
      timestamp: new Date().toISOString()
    }, { status: 200 });
  }
}

/**
 * Determine if we should proceed with customer data deletion
 * Additional business logic can be added here
 */
async function shouldProceedWithDeletion(customer: any, orders: any[]): Promise<boolean> {
  // Shopify handles the 6-month retention period automatically
  // If we receive this webhook, it means the retention period has passed
  
  // Add any additional business logic here, such as:
  // - Checking for active subscriptions
  // - Legal holds
  // - Outstanding disputes
  
  // For now, we trust Shopify's retention logic
  return true;
}

// Export the action as the default export for the route
export default function CustomerRedactWebhook() {
  // This component won't be rendered as this is a webhook endpoint
  return null;
}