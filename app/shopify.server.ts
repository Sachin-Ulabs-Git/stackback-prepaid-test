import "@shopify/shopify-app-remix/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  DeliveryMethod,
  shopifyApp,
} from "@shopify/shopify-app-remix/server";
import {DrizzleSessionStoragePostgres} from '@shopify/shopify-app-session-storage-drizzle';
import {db} from './db.server';
import {sessionTable} from '../drizzle/schema';
import {
  getMetafield,
  createMetafield,
  checkProduct,
  // ===== NEW IMPORTS FOR SETUP =====
  ensureSubscriptionShippingSetup,
  getShopSettings,
  createOrUpdateShopSettings,
  markSetupComplete,
  refreshShippingSync,
  fetchAndSaveBrandSettings,
} from "./models/Subscribe.server";
// Email templates are now global - seeded via scripts/seed-email-templates.ts
import { createAllMetaobjectDefinitions } from "./services/portal-metaobject.server";
import { clearAllPurchaseOptionMetafields } from "./utils/shopify-metaobject.server";

const storage = new DrizzleSessionStoragePostgres(db, sessionTable);

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.October25,
  scopes: process.env.SCOPES?.split(","),
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage: storage,
  distribution: AppDistribution.AppStore,
  useOnlineTokens: true,
  isEmbeddedApp: true,

  webhooks: {
    APP_UNINSTALLED: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks/app/uninstalled",
    },

    ORDERS_CREATE: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks/app/orders-create",
    },
    SUBSCRIPTION_CONTRACTS_CREATE: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks/app/subscription-contracts-create",
    },
    SELLING_PLAN_GROUPS_UPDATE: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks/app/selling-plan-groups-update",
    },

    // ===== MANDATORY COMPLIANCE WEBHOOKS =====
    CUSTOMERS_DATA_REQUEST: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks/compliance/customers/data_request",
    },
    CUSTOMERS_REDACT: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks/compliance/customers/redact",
    },
    SHOP_REDACT: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks/compliance/shop/redact",
    },

  },

hooks: {
  afterAuth: async ({ admin, session }) => {
    try {
      console.log(`🔐 afterAuth started for ${session.shop}`);
      
      const result = await shopify.registerWebhooks({ session });
      console.log("✅ Webhook registration completed:", Object.keys(result).length, "webhooks");

      // TEMPORARILY DISABLED: Metafield definitions are now managed via shopify.app.toml
      // TODO: Remove this commented code once TOML-based definitions are confirmed working
      /*
      try {
        // 1. Ensure metafield exists
        const metafield = await getMetafield(admin);
        if (!metafield) {
          await createMetafield(admin);
          console.log("✅ Metafield definition created");
        } else {
          console.log("✅ Metafield definition already exists");
        }
      } catch (metafieldError) {
        console.error("⚠️ Metafield setup failed (non-critical):", metafieldError.message);
      }
      */

      // ===== NEW: RUN FIRST-TIME SETUP IF NEEDED =====
      // Run setup in background, don't await to avoid blocking authentication
      runFirstTimeSetupIfNeeded(admin, session.shop).catch(error => {
        console.error(`❌ Background setup error for ${session.shop}:`, error.message);
      });

      // Email templates are now global - no per-shop creation needed
      // Run: npx tsx scripts/seed-email-templates.ts to seed global templates

      // ===== REFRESH SHIPPING SYNC (markets + delivery profiles) =====
      // Run in background to cache shipping sync data for admin settings page.
      refreshShippingSync(admin, session.shop).catch(error => {
        console.error(`❌ Failed to refresh shipping sync for ${session.shop}:`, error.message);
      });

      // ===== FETCH AND SAVE BRAND SETTINGS =====
      // Run in background to fetch merchant info for email templates
      fetchAndSaveBrandSettings(admin, session.shop).catch(error => {
        console.error(`❌ Failed to fetch brand settings for ${session.shop}:`, error.message);
      });

      // TEMPORARILY DISABLED: Portal metaobject definitions are now managed via shopify.app.toml
      // TODO: Remove this commented code once TOML-based definitions are confirmed working
      /*
      createAllMetaobjectDefinitions(admin).then(result => {
        if (result.success) {
          console.log(`✅ Portal metaobject definitions ready for ${session.shop}`);
        } else {
          console.log(`⚠️ Some portal metaobject definitions failed:`, result.results);
        }
      }).catch(error => {
        console.error(`❌ Failed to create portal metaobject definitions for ${session.shop}:`, error.message);
      });
      */

      console.log(`✅ afterAuth completed for ${session.shop}`);

    } catch (error: any) {
      console.error(`❌ Critical error in afterAuth for ${session.shop}:`, error);
      
      if ("graphQLErrors" in error) {
        console.error("GraphQL errors:", error.graphQLErrors);
      }
      
      // Don't throw - allow authentication to continue
      console.warn("⚠️ Continuing with authentication despite afterAuth errors");
    }
  },
},
  future: {
    unstable_newEmbeddedAuthStrategy: true,
    expiringOfflineAccessTokens: true,
  },
});

// ===== NEW: FIRST-TIME SETUP FUNCTION =====
/**
 * Run first-time setup in background if needed
 * Called automatically after authentication
 */
async function runFirstTimeSetupIfNeeded(admin, shop) {
  try {
    console.log(`🔍 Checking setup status for ${shop}...`);

    // Quick check - has setup been completed?
    let settings;
    try {
      settings = await getShopSettings(shop);
    } catch (dbError) {
      console.error(`❌ Database error getting shop settings for ${shop}:`, dbError.message);
      return; // Skip setup if we can't access database
    }
    
    const isSetupComplete = !!settings?.setup_completed_at;

    if (isSetupComplete) {
      console.log(`✅ Setup already complete for ${shop}, skipping setup to prevent duplicates`);
      return;
    }

    // Check if setup is already in progress (within last 5 minutes)
    const setupInProgress = settings?.setup_attempted_at && 
                           !settings?.setup_completed_at &&
                           (Date.now() - new Date(settings.setup_attempted_at).getTime()) < 300000;

    if (setupInProgress) {
      console.log(`⏳ Setup already in progress for ${shop}`);
      return;
    }

    console.log(`🚀 Running setup verification/creation for ${shop}...`);

    // Mark setup as attempted to prevent concurrent runs
    await createOrUpdateShopSettings(shop, {
      setup_attempted_at: new Date(),
    });

    // Generate unique install ID for metaobject handles (avoids orphan collisions on reinstall)
    // Existing stores (setup_completed_at was set before this deploy) get empty string to preserve old handles
    const existingInstallId = settings?.metaobject_install_id;
    if (existingInstallId === null || existingInstallId === undefined) {
      const crypto = await import("crypto");
      const installId = crypto.randomBytes(4).toString("hex");
      await createOrUpdateShopSettings(shop, { metaobject_install_id: installId });
      console.log(`🔑 Generated metaobject install ID for ${shop}: ${installId}`);
    }

    // Clear orphaned variant purchase option metafields from previous install
    // These contain metaobject GIDs that reference deleted definitions and block new writes
    try {
      await clearAllPurchaseOptionMetafields(admin);
    } catch (clearError) {
      console.error(`⚠️ Failed to clear purchase option metafields for ${shop}:`, clearError.message);
    }

    console.log(`📋 Starting ensureSubscriptionShippingSetup for ${shop}...`);
    
    // Run the comprehensive setup
    const setupResult = await ensureSubscriptionShippingSetup(admin, shop);

    console.log(`📊 Setup result for ${shop}:`, JSON.stringify({
      success: setupResult.success,
      hasResults: !!setupResult.results,
      errors: setupResult.errors || [],
      resultsKeys: setupResult.results ? Object.keys(setupResult.results) : []
    }, null, 2));

    if (setupResult.success) {
      // Mark as completed
      await markSetupComplete(shop);
      console.log(`🎉 Setup verification/creation completed successfully for ${shop}`);
      
      // Log what was found vs created
      if (setupResult.results) {
        console.log(`📋 Setup resources status for ${shop}:`);
        if (setupResult.results.deliveryProfile) {
          console.log(`  📦 Delivery Profile: ${setupResult.results.deliveryProfile.id}`);
        }
        if (setupResult.results.shippingZone) {
          console.log(`  🌍 Shipping Zone: Created/verified`);
        }
      }
    } else {
      // Log errors but don't throw (don't break auth)
      await createOrUpdateShopSettings(shop, {
        setup_errors: JSON.stringify(setupResult.errors || []),
        last_setup_attempt: new Date(),
      });
      console.error(`❌ Setup verification/creation failed for ${shop}:`, setupResult.errors);
    }

  } catch (error) {
    console.error(`❌ Error in first-time setup for ${shop}:`, error);
    
    // Log error to database for debugging
    try {
      await createOrUpdateShopSettings(shop, {
        setup_errors: JSON.stringify([error.message]),
        last_setup_attempt: new Date(),
      });
    } catch (dbError) {
      console.error(`❌ Failed to log setup error to database:`, dbError);
    }
    
    // Don't throw - we don't want to break authentication
  }
}

export default shopify;
export const apiVersion = ApiVersion.October24;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;

// ===== EXPORT THE SETUP FUNCTION (optional, for manual use) =====
export { runFirstTimeSetupIfNeeded };