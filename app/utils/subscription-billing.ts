import { db } from "../db.server";
import { subscriptionUsageTable } from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { checkIfDevelopmentStore } from "./billing";

export type SubscriptionStatus = "PENDING" | "ACTIVE" | "CANCELLED" | "EXPIRED" | "FROZEN";

export interface AppSubscription {
  id: number;
  shop: string;
  shopify_subscription_id: string | null;
  plan_name: string | null;
  subscription_status: SubscriptionStatus | null;
  subscription_activated_at: Date | null;
  subscription_cancelled_at: Date | null;
  month: Date;
  subscription_count: number;
  created_at: Date;
  updated_at: Date;
}

/**
 * Get current subscription for a shop
 */
export async function getActiveSubscription(shop: string): Promise<AppSubscription | null> {
  try {
    const [subscription] = await db
      .select()
      .from(subscriptionUsageTable)
      .where(
        and(
          eq(subscriptionUsageTable.shop, shop),
          eq(subscriptionUsageTable.subscription_status, "ACTIVE")
        )
      )
      .limit(1);

    return subscription || null;
  } catch (error) {
    console.error("Error fetching active subscription:", error);
    return null;
  }
}

/**
 * Create or update subscription record
 */
export async function upsertSubscription(data: {
  shop: string;
  shopify_subscription_id: string;
  plan_name: string;
  subscription_status: SubscriptionStatus;
  subscription_activated_at?: Date;
  subscription_cancelled_at?: Date;
  subscription_line_item_id?: string; // Usage line item ID for overage billing
}): Promise<void> {
  try {
    // Get first day of current month as a proper date
    const now = new Date();
    const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    // Check if record exists for this shop/month
    const [existing] = await db
      .select()
      .from(subscriptionUsageTable)
      .where(
        and(
          eq(subscriptionUsageTable.shop, data.shop),
          eq(subscriptionUsageTable.month, currentMonth)
        )
      )
      .limit(1);

    if (existing) {
      // Update existing record
      const updateData: any = {
        shopify_subscription_id: data.shopify_subscription_id,
        plan_name: data.plan_name,
        subscription_status: data.subscription_status,
        subscription_activated_at: data.subscription_activated_at,
        subscription_cancelled_at: data.subscription_cancelled_at,
        is_development_store: false,
        updated_at: new Date(),
      };

      // Only update current_tier and line_item_id if subscription is ACTIVE
      if (data.subscription_status === "ACTIVE") {
        updateData.current_tier = data.plan_name;
        if (data.subscription_line_item_id) {
          updateData.subscription_line_item_id = data.subscription_line_item_id;
        }
      }

      await db
        .update(subscriptionUsageTable)
        .set(updateData)
        .where(eq(subscriptionUsageTable.id, existing.id));
    } else {
      // Create new record
      const insertData: any = {
        shop: data.shop,
        month: currentMonth,
        shopify_subscription_id: data.shopify_subscription_id,
        plan_name: data.plan_name,
        subscription_status: data.subscription_status,
        subscription_activated_at: data.subscription_activated_at,
        subscription_cancelled_at: data.subscription_cancelled_at,
        subscription_count: 0,
        base_charge: "0.00",
        overage_charges: "0.00",
        total_billed: "0.00",
        is_development_store: false,
      };

      // Only set current_tier and line_item_id if subscription is ACTIVE
      if (data.subscription_status === "ACTIVE") {
        insertData.current_tier = data.plan_name;
        if (data.subscription_line_item_id) {
          insertData.subscription_line_item_id = data.subscription_line_item_id;
        }
      }

      await db.insert(subscriptionUsageTable).values(insertData);
    }

    console.log(`✅ Subscription record updated for shop: ${data.shop}, plan: ${data.plan_name}, status: ${data.subscription_status}`);
  } catch (error) {
    console.error("Error upserting subscription:", error);
    throw error;
  }
}

/**
 * Cancel subscription
 */
export async function cancelSubscription(shop: string): Promise<void> {
  try {
    const now = new Date();
    const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    await db
      .update(subscriptionUsageTable)
      .set({
        subscription_status: "CANCELLED",
        subscription_cancelled_at: new Date(),
        updated_at: new Date(),
      })
      .where(
        and(
          eq(subscriptionUsageTable.shop, shop),
          eq(subscriptionUsageTable.month, currentMonth)
        )
      );

    console.log(`✅ Subscription cancelled for shop: ${shop}`);
  } catch (error) {
    console.error("Error cancelling subscription:", error);
    throw error;
  }
}

/**
 * Check if shop has active billing
 */
export async function hasActiveBilling(shop: string): Promise<boolean> {
  try {
    const subscription = await getActiveSubscription(shop);
    return subscription?.subscription_status === "ACTIVE";
  } catch (error) {
    console.error("Error checking active billing:", error);
    return false;
  }
}

/**
 * Update subscription count for usage billing
 */
export async function updateSubscriptionUsage(shop: string, count: number): Promise<void> {
  try {
    const now = new Date();
    const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    await db
      .update(subscriptionUsageTable)
      .set({
        subscription_count: count,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(subscriptionUsageTable.shop, shop),
          eq(subscriptionUsageTable.month, currentMonth)
        )
      );

    console.log(`✅ Updated subscription usage for ${shop}: ${count} subscriptions`);
  } catch (error) {
    console.error("Error updating subscription usage:", error);
    throw error;
  }
}