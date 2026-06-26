/**
 * Bundle Server Functions
 *
 * Handles bundle creation, management, and metafield synchronization.
 * Uses shared metafield infrastructure with subscriptions to support
 * multiple purchase types on the same product variant.
 *
 * USAGE EXAMPLE:
 *
 * // 1. Create bundle metafield data
 * const { variantData, bundleData } = createBundleVariantMetafieldJson(bundle, products, variantId);
 *
 * // 2. Get existing metafield from Shopify
 * const existingMetafield = await getVariantMetafield(admin, variantId);
 *
 * // 3. Merge with existing purchase options (preserves Subscription, OneTime, etc.)
 * const mergedMetafield = mergePurchaseOptionWithExistingMetafield(
 *   "Bundle",
 *   bundleData,
 *   existingMetafield,
 *   variantData
 * );
 *
 * // 4. Update Shopify metafield
 * await updateMetafield(admin, variantId, mergedMetafield);
 *
 * METAFIELD STRUCTURE (compact v2):
 * {
 *   purchase_options: {
 *     Subscriptions: { [code]: { ... } },  // ← Preserved if exists
 *     Bundles: { [code]: { ... } },        // ← Added/Updated
 *   }
 * }
 */

import { db } from "../db.server";
import { bundleTable, bundleProductTable, bundleDetailsTable, bundlePlanOptionTable } from "../../drizzle/schema";
import { eq, and, desc } from "drizzle-orm";
import type { AdminApiContext } from "node_modules/@shopify/shopify-app-remix/dist/ts/server/clients";
// Import shared metafield functions from Subscribe.server
import {
  updateMetafield,
  getVariantMetafield,
  clearMetafield,
  batchGetVariantMetafields,
  batchUpdateVariantMetafields,
} from "./Subscribe.server";
import {
  createSellingPlanGroup as createSubscriptionSellingPlanGroup,
  associateProductsWithSellingPlanGroup,
  deleteSellingPlanGroup,
} from "../services/subscription.server";
import {
  getBundleMetaobject,
  removeBundleMetaobject,
  syncBundleToMetaobject,
} from "../services/bundle-metaobject.server";
import { removeVariantPurchaseOption } from "../utils/shopify-metaobject.server";
import { deflateMetafield, normalizeMetafield } from "../utils/metafield-compact";

/**
 * Generic function to merge any purchase option type with existing metafield
 * Works for Subscription, Bundle, OneTime, PreOrder, etc.
 *
 * OPTIMIZED: No longer stores variant/shipping data (not used by cart transform or carrier service)
 *
 * For Bundles: Stores under "Bundles" object keyed by bundle_code to support multiple bundles per variant
 * For Subscriptions: Stores under "Subscriptions" object keyed by subscribe_code to support multiple subscriptions per variant
 * For other types: Stores directly under the type name (e.g., "OneTime")
 */
export function mergePurchaseOptionWithExistingMetafield(
  purchaseOptionType: string, // "Bundle", "Subscription", "OneTime", etc.
  newPurchaseOptionData: any,
  existingMetafieldData: any | null,
  identifierCode?: string | number // bundle_code for Bundle, subscribe_code for Subscription
) {
  // Normalize existing data to verbose format (handles both old and compact v2)
  const existing = existingMetafieldData ? normalizeMetafield(existingMetafieldData) : null;

  let verbose: any;

  // Special handling for Bundles - store in object keyed by bundle_code
  if (purchaseOptionType === "Bundle" && (identifierCode || newPurchaseOptionData?.bundle_code)) {
    const bundleCode = String(identifierCode || newPurchaseOptionData.bundle_code);

    if (!existing) {
      verbose = { purchase_options: { Bundles: { [bundleCode]: newPurchaseOptionData } } };
    } else {
      const existingBundles = existing.purchase_options?.Bundles || {};
      verbose = {
        purchase_options: {
          ...existing.purchase_options,
          Bundles: { ...existingBundles, [bundleCode]: newPurchaseOptionData },
        },
      };
    }
  }
  // Special handling for Subscriptions - store in object keyed by subscribe_code
  else if (purchaseOptionType === "Subscription" && identifierCode) {
    const subscribeCode = String(identifierCode);

    if (!existing) {
      verbose = { purchase_options: { Subscriptions: { [subscribeCode]: newPurchaseOptionData } } };
    } else {
      const existingSubscriptions = existing.purchase_options?.Subscriptions || {};
      verbose = {
        purchase_options: {
          ...existing.purchase_options,
          Subscriptions: { ...existingSubscriptions, [subscribeCode]: newPurchaseOptionData },
        },
      };
    }
  }
  // Generic types
  else if (!existing) {
    verbose = { purchase_options: { [purchaseOptionType]: newPurchaseOptionData } };
  } else {
    verbose = {
      purchase_options: { ...existing.purchase_options, [purchaseOptionType]: newPurchaseOptionData },
    };
  }

  // Deflate to compact v2 format before storing
  return deflateMetafield(verbose);
}

/**
 * Remove a bundle from metafield by bundle_code
 */
export function removeBundleFromMetafield(
  existingMetafieldData: any | null,
  bundleCode: number | string
) {
  // Normalize to verbose first (handles both old and compact v2)
  const existing = existingMetafieldData ? normalizeMetafield(existingMetafieldData) : null;

  if (!existing?.purchase_options?.Bundles) {
    return null;
  }

  const existingBundles = existing.purchase_options.Bundles;
  const { [String(bundleCode)]: removed, ...remainingBundles } = existingBundles;

  if (Object.keys(remainingBundles).length === 0) {
    const { Bundles: _, ...otherOptions } = existing.purchase_options;
    if (Object.keys(otherOptions).length === 0) {
      return null;
    }
    return deflateMetafield({ purchase_options: otherOptions });
  }

  return deflateMetafield({
    purchase_options: {
      ...existing.purchase_options,
      Bundles: remainingBundles,
    },
  });
}

/**
 * Creates variant-specific metafield JSON for Bundle purchase option
 * OPTIMIZED: Only includes fields needed by cart transform to reduce metafield size
 *
 * Cart transform reads:
 * - title (for display text)
 * - bundle_type
 * - bundle_config (pricing_type, min_products, max_products only — pricing computed by widget)
 * - payment_options (optionCode, planFreq, planDuration, discount)
 */
export function createBundleVariantMetafieldJson(
  bundleRow: any,
  products: any[],
  options: any[],
  variantId: string
) {
  // Find the specific variant's product data
  const variantProduct = products.find(p => p.productVariantId === variantId);

  if (!variantProduct) {
    console.warn(`No product found for variant ID: ${variantId}`);
    return null;
  }

  // Only scalar fields — variable-size pricing fields (static_price, percentage_off,
  // tiers, free_products, buy_products) stripped; pricing computed by widget
  const config = bundleRow.bundle_config || {};
  const bundleConfig = {
    pricing_type: config.pricing_type || null,
    min_products: config.min_products || null,
    max_products: config.max_products || null,
  };

  // Bundle data WITHOUT products — products now come from _selected_products cart property
  const bundleData = {
    bundle_code: bundleRow.bundle_code,
    title: bundleRow.title,
    bundle_type: bundleRow.bundle_type,
    bundle_config: bundleConfig,
    payment_options: options.map((opt) => ({
      optionCode: opt.optionCode,
      planFreq: opt.planFreq || null,
      planDuration: opt.planDuration || null,
      discount: opt.discount || null,
    })),
    // NO products array — sent via _selected_products cart property
  };

  return {
    bundleData,
  };
}

/**
 * Creates a Shopify Selling Plan Group for a bundle
 * Uses isAdminDisplay mode - no pricing or delivery effects, just groups products
 */
export async function createBundleSellingPlanGroup(
  admin: any,
  bundleData: {
    id: number;
    title: string;
    internal_title?: string;
  }
) {
  console.log(`📦 Creating selling plan group for bundle: ${bundleData.title} (ID: ${bundleData.id})`);

  // Create a single dummy selling plan using isAdminDisplay pattern
  // This groups products without affecting pricing or delivery
  const result = await createSubscriptionSellingPlanGroup(
    admin,
    {
      id: bundleData.id,
      title: bundleData.title,
      internal_title: bundleData.internal_title,
      options: [
        {
          title: "Bundle Option",
          optionCode: 1,
          planFreq: { value: 1, unit: "month" },
          planDuration: 1,
          discount: { type: "none", value: 0 }
        }
      ],
      isAdminDisplay: true // ← KEY: No pricing/delivery effects
    },
    'USD'
  );

  if (result.success) {
    console.log(`✅ Successfully created selling plan group for bundle: ${result.sellingPlanGroupId}`);
  } else {
    console.error(`❌ Failed to create selling plan group for bundle:`, result.error);
  }

  return result;
}

/**
 * Fetch all bundles for a shop
 */
export async function getBundles(shop: string) {
  const bundles = await db
    .select()
    .from(bundleTable)
    .where(eq(bundleTable.shop, shop))
    .orderBy(bundleTable.createdAt);

  // Fetch products and options for each bundle
  const bundlesWithData = await Promise.all(
    bundles.map(async (bundle) => {
      const products = await db
        .select()
        .from(bundleProductTable)
        .where(eq(bundleProductTable.bundleId, bundle.id))
        .orderBy(bundleProductTable.serialNumber);

      const options = await db
        .select()
        .from(bundlePlanOptionTable)
        .where(eq(bundlePlanOptionTable.bundleId, bundle.id));

      return {
        ...bundle,
        products,
        options,
      };
    })
  );

  return bundlesWithData;
}

/**
 * Fetch a single bundle by ID
 */
export async function getBundle(bundleId: number, shop: string) {
  const [bundle] = await db
    .select()
    .from(bundleTable)
    .where(and(eq(bundleTable.id, bundleId), eq(bundleTable.shop, shop)))
    .limit(1);

  if (!bundle) {
    return null;
  }

  const products = await db
    .select()
    .from(bundleProductTable)
    .where(eq(bundleProductTable.bundleId, bundleId))
    .orderBy(bundleProductTable.serialNumber);

  const options = await db
    .select()
    .from(bundlePlanOptionTable)
    .where(eq(bundlePlanOptionTable.bundleId, bundleId));

  return {
    ...bundle,
    products,
    options,
  };
}

/**
 * Create a new bundle
 */
export async function createBundle(data: {
  shop: string;
  title: string;
  internal_title?: string;
  bundle_type: string;
  discount_type?: string;
  discount_value?: any;
  active?: boolean;
}) {
  const [bundle] = await db
    .insert(bundleTable)
    .values({
      shop: data.shop,
      title: data.title,
      internal_title: data.internal_title,
      bundle_type: data.bundle_type,
      discount_type: data.discount_type,
      discount_value: data.discount_value,
      active: data.active ?? true,
    })
    .returning();

  return bundle;
}

/**
 * Update a bundle
 */
export async function updateBundle(
  bundleId: number,
  shop: string,
  data: Partial<{
    title: string;
    internal_title: string;
    bundle_type: string;
    discount_type: string;
    discount_value: any;
    active: boolean;
  }>
) {
  const [updated] = await db
    .update(bundleTable)
    .set(data)
    .where(and(eq(bundleTable.id, bundleId), eq(bundleTable.shop, shop)))
    .returning();

  return updated;
}

/**
 * Delete a bundle
 */
export async function deleteBundle(bundleId: number, shop: string) {
  await db
    .delete(bundleTable)
    .where(and(eq(bundleTable.id, bundleId), eq(bundleTable.shop, shop)));
}

/**
 * Add products to a bundle
 */
export async function addBundleProducts(bundleId: number, shop: string, products: any[]) {
  if (products.length === 0) return [];

  const insertData = products.map((prod, index) => ({
    bundleId,
    shop,
    productId: prod.productId,
    productHandle: prod.productHandle,
    productVariantId: prod.productVariantId,
    quantity: prod.quantity || 1,
    serialNumber: prod.serialNumber ?? index,
    required: prod.required ?? true,
    group: prod.group || null,
  }));

  const inserted = await db
    .insert(bundleProductTable)
    .values(insertData)
    .returning();

  return inserted;
}

/**
 * Remove all products from a bundle (for updating)
 */
export async function clearBundleProducts(bundleId: number) {
  await db
    .delete(bundleProductTable)
    .where(eq(bundleProductTable.bundleId, bundleId));
}

/**
 * Update bundle products (clear and re-insert)
 */
export async function updateBundleProducts(bundleId: number, shop: string, products: any[]) {
  await clearBundleProducts(bundleId);
  return addBundleProducts(bundleId, shop, products);
}

/**
 * Get used product variant IDs across all bundles (to prevent duplicates)
 */
export async function getUsedBundleProductIds(shop: string, excludeBundleId?: number) {
  let query = db
    .selectDistinct({ productVariantId: bundleProductTable.productVariantId })
    .from(bundleProductTable)
    .innerJoin(bundleTable, eq(bundleProductTable.bundleId, bundleTable.id))
    .where(eq(bundleTable.shop, shop));

  if (excludeBundleId) {
    query = query.where(and(
      eq(bundleTable.shop, shop),
      eq(bundleTable.id, excludeBundleId)
    ));
  }

  const results = await query;
  return results.map(r => r.productVariantId);
}

/**
 * Get the next available option code for a shop
 */
export async function getNextBundleOptionCode(shop: string): Promise<number> {
  // Get the highest existing option code FOR THIS SHOP
  const result = await db
    .select({ maxCode: bundlePlanOptionTable.optionCode })
    .from(bundlePlanOptionTable)
    .innerJoin(
      bundleTable,
      eq(bundlePlanOptionTable.bundleId, bundleTable.id)
    )
    .where(eq(bundleTable.shop, shop))
    .orderBy(desc(bundlePlanOptionTable.optionCode))
    .limit(1);

  if (result.length === 0 || !result[0].maxCode) {
    // No existing codes for this shop, start from 1001
    return 1001;
  }

  // Return next sequential number for this shop
  return result[0].maxCode + 1;
}

/**
 * Get the next available bundle code for a shop
 */
export async function getNextBundleCode(shop: string): Promise<number> {
  // Get the highest existing bundle code FOR THIS SHOP
  const result = await db
    .select({ maxCode: bundleTable.bundle_code })
    .from(bundleTable)
    .where(eq(bundleTable.shop, shop))
    .orderBy(desc(bundleTable.bundle_code))
    .limit(1);

  if (result.length === 0 || !result[0].maxCode) {
    // No existing bundle codes for this shop, start from 1001
    return 1001;
  }

  // Return next sequential number for this shop
  return result[0].maxCode + 1;
}

// ==========================================
// SHARED BUNDLE ACTIONS (used by app.bundle.$id, app.purchase-options)
// ==========================================

type BundleActionResult = { success: true; message: string } | { success: false; error: string };

/**
 * Soft-delete a bundle: strip all Shopify-side artifacts (SPG, variant
 * metafields, purchase_options references, theme metaobject) then mark the
 * bundle row with `deletedAt`. Child config tables (bundleProductTable,
 * bundlePlanOptionTable) and customer rows (bundleDetailsTable) are left
 * intact so existing customer contracts can still resolve their bundle on
 * recurring billing.
 */
export async function softDeleteBundle(
  bundleId: number,
  shop: string,
  admin: AdminApiContext
): Promise<BundleActionResult> {
  const [bundleResults, productsToDelete, optionsToDelete] = await Promise.all([
    db.select().from(bundleTable).where(eq(bundleTable.id, bundleId)).limit(1),
    db.select().from(bundleProductTable).where(eq(bundleProductTable.bundleId, bundleId)),
    db.select({ optionCode: bundlePlanOptionTable.optionCode }).from(bundlePlanOptionTable).where(eq(bundlePlanOptionTable.bundleId, bundleId)),
  ]);
  const bundleToDelete = bundleResults[0];
  if (!bundleToDelete) return { success: false, error: "Bundle not found" };
  const optionCodes = optionsToDelete.map(o => o.optionCode).filter(Boolean) as number[];

  try {
    // SPG delete + metaobject fetch in parallel (independent)
    const [, bundleMetaobject] = await Promise.all([
      bundleToDelete.shopify_selling_plan_group_id
        ? deleteSellingPlanGroup(admin.graphql, bundleToDelete.shopify_selling_plan_group_id)
        : Promise.resolve(),
      getBundleMetaobject(admin, shop, bundleToDelete.bundle_code),
    ]);
    const metaobjectId = bundleMetaobject?._metaobject_id;

    // Batch clear variant metafields (1 fetch + 1 update instead of N+N)
    const variantIds = productsToDelete.map(p => p.productVariantId);
    const existingMetafields = await batchGetVariantMetafields(admin, variantIds);

    const updates: Array<{ variantId: string; plansConfig: any }> = [];
    for (const product of productsToDelete) {
      const existing = existingMetafields.get(product.productVariantId) || null;
      const updatedMetafield = removeBundleFromMetafield(existing, bundleToDelete.bundle_code);
      updates.push({ variantId: product.productVariantId, plansConfig: updatedMetafield || null });
    }
    if (updates.length > 0) {
      await batchUpdateVariantMetafields(admin, updates);
    }

    // purchase_options cleanup — parallel per-variant calls
    if (metaobjectId) {
      await Promise.all(
        productsToDelete.map(product =>
          removeVariantPurchaseOption(admin, product.productVariantId, metaobjectId).catch(err =>
            console.error(`❌ Failed to remove purchase option for ${product.productVariantId}:`, err)
          )
        )
      );
    }

    // Remove metaobject for theme blocks
    if (bundleToDelete.bundle_code) {
      await removeBundleMetaobject(admin, shop, bundleToDelete.bundle_code, optionCodes);
    }
  } catch (error) {
    console.error("❌ Sync failed during bundle delete:", error);
    return {
      success: false,
      error: `Delete failed: ${error instanceof Error ? error.message : "Shopify sync error"}`,
    };
  }

  try {
    await db.update(bundleTable)
      .set({ deletedAt: new Date() })
      .where(eq(bundleTable.id, bundleId));
  } catch (error) {
    console.error("❌ Database soft-delete failed:", error);
    return {
      success: false,
      error: `Delete failed: ${error instanceof Error ? error.message : "Database error"}`,
    };
  }

  return { success: true, message: "Bundle deleted successfully" };
}

/**
 * Pause or resume a bundle. Updates `bundleTable.active` and syncs the theme
 * metaobject so the storefront widget reflects the new state. Bundle pause
 * does not touch variant metafields — bundle storefront visibility flows
 * through the metaobject.
 */
export async function setBundleActive(
  bundleId: number,
  shop: string,
  admin: AdminApiContext,
  isActive: boolean
): Promise<BundleActionResult> {
  await db.update(bundleTable)
    .set({ active: isActive })
    .where(eq(bundleTable.id, bundleId));

  // Fetch latest data for metaobject sync
  const [bundleRow] = await db
    .select()
    .from(bundleTable)
    .where(eq(bundleTable.id, bundleId))
    .limit(1);
  if (!bundleRow) return { success: false, error: "Bundle not found" };

  const products = await db
    .select()
    .from(bundleProductTable)
    .where(eq(bundleProductTable.bundleId, bundleId));

  const options = await db
    .select()
    .from(bundlePlanOptionTable)
    .where(eq(bundlePlanOptionTable.bundleId, bundleId));

  try {
    const bundleForMetaobject = {
      id: bundleRow.id,
      bundle_code: bundleRow.bundle_code,
      title: bundleRow.title,
      internal_title: bundleRow.internal_title,
      bundle_type: bundleRow.bundle_type,
      bundle_config: bundleRow.bundle_config,
      active: isActive,
      show_on_pdp: bundleRow.show_on_pdp,
      is_flash_sale_bundle: bundleRow.is_flash_sale_bundle ?? false,
      shopify_selling_plan_group_id: bundleRow.shopify_selling_plan_group_id,
      shipping_type: (bundleRow as any).shipping_type,
      shipping_countries: (bundleRow as any).shipping_countries,
      products: products.map(p => ({
        productId: p.productId,
        productVariantId: p.productVariantId,
        quantity: p.quantity || 1,
        required: p.required ?? true,
        group: p.group || null,
        display_only: (p as any).display_only === true,
      })),
      options: options.map(opt => ({
        optionCode: opt.optionCode,
        title: opt.title,
        planFreq: opt.planFreq,
        planDuration: opt.planDuration,
        discount: opt.discount,
        plan_type: opt.plan_type,
        subtype: opt.subtype,
        subtype_config: opt.subtype_config,
        tag: opt.tag,
        freebies: opt.freebies,
        image: opt.image,
      })),
    };

    await syncBundleToMetaobject(admin, shop, bundleForMetaobject);
    console.log(`✅ Bundle metaobject synced for ${isActive ? 'resume' : 'pause'}`);
  } catch (error) {
    console.error(`❌ Failed to sync bundle metaobject:`, error);
    // Note: matches existing behavior in app.bundle.$id.tsx — metaobject sync
    // failure is logged but does NOT fail the pause/resume action.
  }

  return {
    success: true,
    message: `Bundle ${isActive ? 'resumed' : 'paused'} successfully`,
  };
}
