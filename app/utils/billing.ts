// Billing Utilities for Subscription App

import { unauthenticated } from "../shopify.server";
import { db } from "../db.server";
import { subscriptionUsageTable } from "../../drizzle/schema";
import { eq, and, sql } from "drizzle-orm";
import { PRICING_TIERS, calculateBilling, BILLING_TEST_MODE } from "../config/billing";
import { createUsageRecord, createTestUsageRecord } from "../services/shopify-billing.server";

/**
 * Check if a shop is a development store using Shopify API
 */
export async function checkIfDevelopmentStore(shop: string): Promise<boolean> {
  try {
    const { admin } = await unauthenticated.admin(shop);
    const response = await admin.graphql(`
      query {
        shop {
          plan {
            partnerDevelopment
          }
        }
      }
    `);
    
    // Parse response properly for newer Shopify clients
    let data;
    if (response.json) {
      const responseBody = await response.json();
      data = responseBody.data;
      console.log(`🔍 Development store check for ${shop}: partnerDevelopment = ${responseBody.data?.shop?.plan?.partnerDevelopment}`);
    } else {
      data = response.data;
      console.log(`🔍 Development store check for ${shop}: partnerDevelopment = ${response.data?.shop?.plan?.partnerDevelopment}`);
    }
    
    const isPartnerDevelopment = data?.shop?.plan?.partnerDevelopment || false;
    
    if (isPartnerDevelopment) {
      console.log(`🏪 Development store detected: ${shop}`);
    } else {
      console.log(`🏢 Production store detected: ${shop}`);
    }
    
    return isPartnerDevelopment;
  } catch (error) {
    console.warn(`⚠️ Could not determine store type for ${shop}:`, error);
    return false; // Default to billing enabled if unsure
  }
}

/**
 * Get current month as date string (YYYY-MM-01)
 */
export function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

/**
 * Track subscription usage for billing
 */
export async function trackSubscriptionUsage(shop: string): Promise<void> {
  const currentMonth = getCurrentMonth();
  const isDevelopmentStore = await checkIfDevelopmentStore(shop);

  // Skip billing tracking for development stores (unless in UAT test mode)
  if (isDevelopmentStore && !BILLING_TEST_MODE) {
    console.log(`📊 Skipping billing tracking for development store: ${shop}`);
    return;
  }

  if (isDevelopmentStore && BILLING_TEST_MODE) {
    console.log(`🧪 UAT MODE: Tracking usage for development store ${shop}`);
  }

  console.log(`📊 Tracking subscription usage for ${isDevelopmentStore ? 'development (UAT)' : 'production'} store: ${shop}`);

  try {
    // Increment monthly usage count using upsert (requires unique constraint on shop+month)
    const [usage] = await db.insert(subscriptionUsageTable)
      .values({
        shop: shop,
        month: currentMonth,
        subscription_count: 1,
        is_development_store: false
      })
      .onConflictDoUpdate({
        target: [subscriptionUsageTable.shop, subscriptionUsageTable.month],
        set: {
          subscription_count: sql`${subscriptionUsageTable.subscription_count} + 1`,
          updated_at: new Date()
        }
      })
      .returning();

    console.log(`📊 Shop ${shop} usage: ${usage.subscription_count} subscriptions this month`);

    // Check for overage billing
    await handleOverageBilling(shop, usage);
  } catch (error) {
    console.error(`❌ Error tracking subscription usage for ${shop}:`, error);
  }
}

/**
 * Handle overage billing when limits are exceeded
 */
export async function handleOverageBilling(shop: string, usage: any): Promise<void> {
  const shopTier = usage.current_tier || 'STARTER';
  const tier = PRICING_TIERS[shopTier];

  if (usage.subscription_count > tier.limit) {
    const overageCount = usage.subscription_count - tier.limit;
    const overageAmount = overageCount * tier.overageRate;
    
    console.log(`💰 Overage detected: ${shop} - ${overageCount} × $${tier.overageRate} = $${overageAmount}`);
    
    // Create usage record via Shopify GraphQL API
    if (usage.subscription_line_item_id) {
      try {
        // Use BILLING_TEST_MODE to determine if we should use test charges
        const result = BILLING_TEST_MODE
          ? await createTestUsageRecord(
              shop,
              usage.subscription_line_item_id,
              `[TEST] Overage: ${overageCount} additional subscriptions`,
              0.01 // Minimal test charge for UAT
            )
          : await createUsageRecord(
              shop,
              usage.subscription_line_item_id,
              `Overage billing: ${overageCount} additional subscriptions`,
              overageAmount,
              `${shop}-${usage.month}-overage-${Date.now()}`
            );
        
        if (result.success) {
          console.log(`✅ Shopify usage record created: $${overageAmount} for ${shop}`);
        } else {
          console.error(`❌ Failed to create Shopify usage record: ${result.error}`);
        }
      } catch (error) {
        console.error(`❌ Error creating Shopify usage record:`, error);
      }
    } else {
      console.warn(`⚠️ No subscription line item ID found for ${shop}, skipping Shopify billing`);
    }
    
    // Update local usage table with overage charges
    await db.update(subscriptionUsageTable)
      .set({
        overage_charges: sql`${subscriptionUsageTable.overage_charges} + ${overageAmount}`,
        total_billed: sql`${subscriptionUsageTable.base_charge} + ${subscriptionUsageTable.overage_charges} + ${overageAmount}`,
        updated_at: new Date()
      })
      .where(and(
        eq(subscriptionUsageTable.shop, shop),
        eq(subscriptionUsageTable.month, usage.month)
      ));
      
    // Admin notification
    try {
      const { createAdminNotification } = await import("../services/admin-notifications.server");
      await createAdminNotification(shop, 'plan_limit_reached', {
        limit_name: `${tier.limit} subscriptions (${shopTier} plan)`,
      });
    } catch (_) {}

    console.log(`📊 Updated local billing for ${shop}: +$${overageAmount} overage charge`);
  }
}

/**
 * Get current usage for a shop
 */
export async function getCurrentUsage(shop: string) {
  const currentMonth = getCurrentMonth();
  
  const [usage] = await db
    .select()
    .from(subscriptionUsageTable)
    .where(and(
      eq(subscriptionUsageTable.shop, shop),
      eq(subscriptionUsageTable.month, currentMonth)
    ))
    .limit(1);
    
  console.log(`📊 getCurrentUsage for ${shop} (month: ${currentMonth}):`, usage ? `Found tier: ${usage.current_tier}` : 'No record found');
    
  return usage || {
    subscription_count: 0,
    current_tier: 'NO_PLAN', // No subscription record exists
    base_charge: 0,
    overage_charges: 0,
    total_billed: 0,
    is_development_store: false
  };
}

/**
 * Get shop's current tier (could be stored in settings table later)
 */
export async function getShopTier(shop: string): Promise<string> {
  const usage = await getCurrentUsage(shop);
  
  console.log(`📊 getShopTier for ${shop}: tier=${usage.current_tier}, isDev=${usage.is_development_store}, status=${usage.subscription_status}`);
  
  // Check if subscription is active before returning the tier
  // Only return the tier if the subscription status is "ACTIVE"
  if (usage.current_tier && usage.current_tier !== 'NO_PLAN' && usage.subscription_status === "ACTIVE") {
    return usage.current_tier;
  }
  
  // For non-active subscriptions, return NO_PLAN to force re-billing
  if (usage.subscription_status === "CANCELLED" || usage.subscription_status === "EXPIRED" || usage.subscription_status === "FROZEN" || usage.subscription_status === "DECLINED") {
    console.log(`📊 Subscription is ${usage.subscription_status} for ${shop}, returning NO_PLAN`);
    return 'NO_PLAN';
  }
  
  // Only return DEVELOPMENT if no paid plan is selected and it's actually a dev store
  if (usage.is_development_store) {
    return 'DEVELOPMENT';
  }
  
  return 'NO_PLAN';
}

/**
 * Fix existing database records by updating development store detection
 * Call this once to fix all existing records
 */
export async function fixDevelopmentStoreRecords(shop: string): Promise<void> {
  try {
    const isDevelopmentStore = await checkIfDevelopmentStore(shop);
    const currentMonth = getCurrentMonth();
    
    console.log(`🔧 Fixing development store flag for ${shop}: ${isDevelopmentStore}`);
    
    await db.update(subscriptionUsageTable)
      .set({
        is_development_store: isDevelopmentStore,
        updated_at: new Date()
      })
      .where(eq(subscriptionUsageTable.shop, shop));
      
    console.log(`✅ Fixed development store records for ${shop}`);
  } catch (error) {
    console.error(`❌ Error fixing development store records for ${shop}:`, error);
  }
}

/**
 * Update the current billing tier for a shop
 */
export async function updateShopTier(shop: string, tierKey: string): Promise<void> {
  try {
    console.log(`💰 Updating billing tier for ${shop}: ${tierKey}`);
    
    const currentMonth = getCurrentMonth();
    
    // Get existing usage record or create one
    let [usage] = await db
      .select()
      .from(subscriptionUsageTable)
      .where(and(
        eq(subscriptionUsageTable.shop, shop),
        eq(subscriptionUsageTable.month, currentMonth)
      ))
      .limit(1);
    
    if (!usage) {
      // Create new usage record with the selected tier
      await db.insert(subscriptionUsageTable).values({
        shop,
        month: currentMonth,
        current_tier: tierKey,
        subscription_count: 0,
        base_charge: "0.00",
        overage_charges: "0.00",
        total_billed: "0.00",
        is_development_store: false,
        created_at: new Date(),
        updated_at: new Date()
      });
      console.log(`✅ Created new usage record for ${shop} with tier ${tierKey}`);
    } else {
      // Update existing record
      await db.update(subscriptionUsageTable)
        .set({
          current_tier: tierKey,
          updated_at: new Date()
        })
        .where(and(
          eq(subscriptionUsageTable.shop, shop),
          eq(subscriptionUsageTable.month, currentMonth)
        ));
      console.log(`✅ Updated billing tier for ${shop} to ${tierKey}`);
    }
  } catch (error) {
    console.error(`❌ Error updating billing tier for ${shop}:`, error);
    throw error;
  }
}