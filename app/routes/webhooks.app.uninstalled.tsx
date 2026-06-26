import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { 
  sessionTable, 
  subscriptionDetailsTable, 
  settingsTable,
  subscriptionUsageTable 
} from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { logComplianceAction } from "../utils/compliance-data";
import { cleanupShopQueue } from "../services/queue/shop-queue-manager";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  console.log(`🚨 APP UNINSTALLED: Received ${topic} webhook for ${shop}`);

  try {
    // ===== IMMEDIATE CLEANUP (T+0) =====
    
    // 1. Mark shop as uninstalled in settings (don't delete yet - needed for compliance webhook)
    await db.update(settingsTable)
      .set({
        uninstalled_at: new Date(),
        order_placement_enabled: false, // Stop all scheduled orders
        setup_completed_at: null, // Reset setup flag for potential reinstalls
        metaobject_install_id: null, // Reset so reinstall generates fresh ID (avoids orphan collisions)
      })
      .where(eq(settingsTable.shop, shop));

    // 2. Cancel/pause all active subscriptions (don't delete - compliance will handle that)
    await db.update(subscriptionDetailsTable)
      .set({
        planStatus: 'cancelled' // Max 16 chars - detailed reason in uninstalled_at timestamp
      })
      .where(eq(subscriptionDetailsTable.shop, shop));

    // 3. Cancel app subscription in billing table
    await db.update(subscriptionUsageTable)
      .set({
        subscription_status: 'CANCELLED',
        subscription_cancelled_at: new Date(),
        updated_at: new Date()
      })
      .where(eq(subscriptionUsageTable.shop, shop));

    // 4. Delete session tokens immediately (security - no longer needed)
    if (session) {
      await db.delete(sessionTable).where(eq(sessionTable.shop, shop));
      console.log(`✅ Session tokens deleted for ${shop}`);
    }

    // 5. Clear all Redis scheduled jobs for this shop
    try {
      await cleanupShopQueue(shop);
      console.log(`✅ Redis queue cleared for ${shop} - all scheduled orders cancelled`);
    } catch (redisError) {
      console.error(`⚠️ Redis queue cleanup failed for ${shop}:`, redisError);
      // Don't fail the entire webhook if Redis cleanup fails
    }

    // 6. Log the uninstallation for compliance audit trail
    logComplianceAction('app_uninstalled', {
      shop_domain: shop,
      uninstall_timestamp: new Date().toISOString(),
      compliance_note: 'Shop data will be deleted in 48 hours via compliance webhook',
      immediate_actions: [
        'subscriptions_cancelled',
        'app_subscription_cancelled',
        'order_placement_disabled',
        'session_tokens_deleted',
        'redis_scheduled_orders_cancelled'
      ]
    });

    console.log(`✅ IMMEDIATE CLEANUP COMPLETED for ${shop}`);
    console.log(`ℹ️  COMPLIANCE: Shop data will be permanently deleted in 48 hours`);

    return new Response("OK", { status: 200 });

  } catch (error) {
    console.error(`❌ Error processing app uninstallation for ${shop}:`, error);
    
    // Log error but still return 200 to acknowledge webhook
    logComplianceAction('app_uninstall_error', {
      shop_domain: shop,
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString()
    });

    return new Response("Error processed", { status: 200 });
  }
};
