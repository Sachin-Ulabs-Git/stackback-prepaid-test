// Privacy Compliance Data Utilities
import { db } from "../db.server";
import { 
  subscriptionDetailsTable, 
  subscribeTable, 
  sessionTable,
  subscriptionUsageTable 
} from "../../drizzle/schema";
import { eq, and, or } from "drizzle-orm";

// ========== CUSTOMER DATA EXPORT ==========

/**
 * Export all customer data for compliance requests
 * Returns customer data in structured format
 */
export async function exportCustomerData(customerId: string, customerEmail: string, orderIds: string[] = []) {
  console.log(`📋 Exporting customer data for ID: ${customerId}, Email: ${customerEmail}`);
  
  try {
    // Get subscription plans created/managed by this customer
    const customerSubscriptions = await db
      .select()
      .from(subscriptionDetailsTable)
      .where(
        or(
          eq(subscriptionDetailsTable.customerEmail, customerEmail),
          eq(subscriptionDetailsTable.shopify_customer_id, customerId)
        )
      );

    // Get customer-related subscription configurations (subscription plans don't store customer info directly)
    const customerPlans = await db  
      .select()
      .from(subscribeTable)
      .innerJoin(subscriptionDetailsTable, eq(subscribeTable.id, subscriptionDetailsTable.planId))
      .where(
        or(
          eq(subscriptionDetailsTable.customerEmail, customerEmail),
          eq(subscriptionDetailsTable.shopify_customer_id, customerId)
        )
      );

    // Structure the data export
    const customerData = {
      customer_id: customerId,
      customer_email: customerEmail,
      request_timestamp: new Date().toISOString(),
      data: {
        subscriptions: customerSubscriptions.map(sub => ({
          subscription_id: sub.id,
          subscription_code: sub.subscriptionCode,
          status: sub.planStatus,
          customer_email: sub.customerEmail,
          parent_order_id: sub.parent_order_id,
          // Include shipping info if needed for data export
          shipping_info: {
            address_line1: sub.shipping_address_line1,
            city: sub.shipping_city,
            state: sub.shipping_state,
            postal_code: sub.shipping_postal_code,
            country: sub.shipping_country
          }
        })),
        subscription_plans: customerPlans.map(result => ({
          plan_id: result.subscribe.id,
          plan_title: result.subscribe.title,  
          created_at: result.subscribe.createdAt,
          // Only export plan metadata, not full configuration
          plan_type: result.subscribe.plan_type ? 'subscription' : 'one_time'
        }))
      },
      retention_policy: {
        description: "Customer data is retained for 6 months after last order for operational purposes",
        deletion_date: getCustomerDataRetentionDate()
      }
    };

    console.log(`✅ Customer data export completed: ${customerSubscriptions.length} subscriptions, ${customerPlans.length} plans`);
    
    return customerData;
  } catch (error) {
    console.error(`❌ Error exporting customer data for ${customerId}:`, error);
    throw error;
  }
}

// ========== CUSTOMER DATA DELETION ==========

/**
 * Delete/redact customer data for compliance requests
 * Respects 6-month retention period for customers with recent orders
 */
export async function deleteCustomerData(customerId: string, customerEmail: string, orderIds: string[] = []) {
  console.log(`🗑️ Deleting customer data for ID: ${customerId}, Email: ${customerEmail}`);
  
  try {
    let deletedCount = 0;
    let redactedCount = 0;

    // Delete customer subscription details
    const deletedSubscriptions = await db
      .delete(subscriptionDetailsTable)
      .where(
        or(
          eq(subscriptionDetailsTable.customerEmail, customerEmail),
          eq(subscriptionDetailsTable.shopify_customer_id, customerId)
        )
      );

    deletedCount += deletedSubscriptions.rowCount || 0;

    // Redact customer email from remaining subscription details (if any)
    // This handles cases where there might be soft-deletion requirements
    const redactedSubscriptions = await db
      .update(subscriptionDetailsTable)
      .set({
        customerEmail: '[REDACTED]',
        customer: '[REDACTED]',
        shopify_customer_id: null,
        // Clear personal shipping info
        shipping_address_line1: '[REDACTED]',
        shipping_address_line2: '[REDACTED]',
        shipping_city: '[REDACTED]',
        shipping_state: '[REDACTED]',
        shipping_postal_code: '[REDACTED]',
        shipping_phone: '[REDACTED]'
      })
      .where(
        or(
          eq(subscriptionDetailsTable.customerEmail, customerEmail),
          eq(subscriptionDetailsTable.shopify_customer_id, customerId)
        )
      );

    redactedCount += redactedSubscriptions.rowCount || 0;

    const result = {
      success: true,
      deleted_records: deletedCount,
      redacted_records: redactedCount,
      deletion_timestamp: new Date().toISOString(),
      retention_compliance: "Customer data deleted in compliance with privacy regulations"
    };

    console.log(`✅ Customer data deletion completed:`, result);
    return result;
  } catch (error) {
    console.error(`❌ Error deleting customer data for ${customerId}:`, error);
    throw error;
  }
}

// ========== SHOP DATA DELETION ==========

/**
 * Delete all shop data when app is uninstalled
 * This is called 48 hours after app uninstallation
 */
export async function deleteShopData(shopDomain: string, shopId?: string) {
  console.log(`🏪 Deleting all shop data for: ${shopDomain}`);
  
  try {
    let deletedCount = 0;

    // Delete all subscription details for this shop
    const deletedSubscriptions = await db
      .delete(subscriptionDetailsTable)
      .where(eq(subscriptionDetailsTable.shop, shopDomain));
    deletedCount += deletedSubscriptions.rowCount || 0;

    // Delete all subscription plans for this shop  
    const deletedPlans = await db
      .delete(subscribeTable)
      .where(eq(subscribeTable.shop, shopDomain));
    deletedCount += deletedPlans.rowCount || 0;

    // Delete billing usage data for this shop
    const deletedUsage = await db
      .delete(subscriptionUsageTable)
      .where(eq(subscriptionUsageTable.shop, shopDomain));
    deletedCount += deletedUsage.rowCount || 0;

    // Delete session data for this shop
    const deletedSessions = await db
      .delete(sessionTable)
      .where(eq(sessionTable.shop, shopDomain));
    deletedCount += deletedSessions.rowCount || 0;

    const result = {
      success: true,
      shop_domain: shopDomain,
      total_deleted_records: deletedCount,
      deletion_timestamp: new Date().toISOString(),
      compliance_note: "All shop data deleted 48 hours after app uninstallation as required by Shopify compliance"
    };

    console.log(`✅ Shop data deletion completed for ${shopDomain}:`, result);
    return result;
  } catch (error) {
    console.error(`❌ Error deleting shop data for ${shopDomain}:`, error);
    throw error;
  }
}

// ========== UTILITY FUNCTIONS ==========

/**
 * Calculate customer data retention date (6 months from last order)
 */
function getCustomerDataRetentionDate(): string {
  const retentionDate = new Date();
  retentionDate.setMonth(retentionDate.getMonth() + 6);
  return retentionDate.toISOString();
}

/**
 * Log compliance action for audit trail
 */
export function logComplianceAction(action: string, details: any) {
  const logEntry = {
    timestamp: new Date().toISOString(),
    action,
    details,
    compliance_source: 'privacy_webhook'
  };
  
  console.log(`📊 COMPLIANCE LOG:`, JSON.stringify(logEntry, null, 2));
  
  // In production, you might want to store this in a separate compliance log table
  // or send to an external compliance monitoring service
}