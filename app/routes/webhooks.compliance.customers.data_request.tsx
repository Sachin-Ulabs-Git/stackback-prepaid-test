// MANDATORY COMPLIANCE WEBHOOK: Customer Data Request
// https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance

import { json } from "@remix-run/node";
import { parseAndVerifyWebhook } from "../utils/webhook-verification";
import { exportCustomerData, logComplianceAction } from "../utils/compliance-data";

/**
 * Handle customer data request webhooks
 * Required for GDPR, CCPA, and other privacy law compliance
 */
export async function action({ request }: { request: Request }) {
  // Only accept POST requests
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    console.log("📋 COMPLIANCE: Received customer data request webhook");

    // Verify webhook signature for security
    const { payload } = await parseAndVerifyWebhook(request);
    
    // Extract customer information from payload
    const {
      shop_id,
      shop_domain,
      customer,
      orders_requested
    } = payload;

    console.log(`📋 Processing data request for customer:`, {
      shop: shop_domain,
      customer_id: customer?.id,
      customer_email: customer?.email,
      orders_count: orders_requested?.length || 0
    });

    // Export customer data
    const customerData = await exportCustomerData(
      customer?.id?.toString(),
      customer?.email,
      orders_requested?.map((order: any) => order.id?.toString()) || []
    );

    // Log compliance action for audit trail
    logComplianceAction('customer_data_request', {
      shop_domain,
      customer_id: customer?.id,
      customer_email: customer?.email,
      request_type: 'data_export',
      orders_requested: orders_requested?.length || 0,
      export_timestamp: new Date().toISOString()
    });

    // In a production environment, you would typically:
    // 1. Store the exported data in a secure location
    // 2. Send the data to the customer via secure email or portal
    // 3. Log the action in a compliance audit system
    // 4. Set a retention policy for the exported data

    console.log(`✅ COMPLIANCE: Customer data request processed successfully`);

    // Return 200 status to confirm webhook receipt
    return json({ 
      success: true,
      message: "Customer data request processed",
      timestamp: new Date().toISOString(),
      customer_id: customer?.id,
      records_exported: (customerData.data.subscriptions?.length || 0) + (customerData.data.subscription_plans?.length || 0)
    }, { status: 200 });

  } catch (error) {
    console.error("❌ COMPLIANCE: Error processing customer data request:", error);
    
    // If this is an HMAC validation error, return 401
    if (error instanceof Error && error.message === 'Invalid webhook signature') {
      console.error("❌ HMAC validation failed - returning 401");
      return json({ 
        error: "Unauthorized - Invalid webhook signature" 
      }, { status: 401 });
    }
    
    // Log the error for compliance monitoring
    logComplianceAction('customer_data_request_error', {
      error: error instanceof Error ? error.message : 'Unknown error',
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
export default function CustomerDataRequestWebhook() {
  // This component won't be rendered as this is a webhook endpoint
  return null;
}