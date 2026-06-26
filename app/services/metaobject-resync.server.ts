/**
 * Metaobject Resync Service
 *
 * Orchestrates a full resync of all metaobjects for a shop.
 * Used when install ID changes, metaobject references become stale,
 * or after reinstall to recreate all metaobjects with correct handles.
 *
 * Dependency order:
 *   1. Clear variant purchase option metafields (removes stale GIDs)
 *   2. Sync subscribe plans (each upserts its own plan options + variant metafields)
 *   3. Sync bundles (each upserts its own plan options + variant metafields)
 *   4. Sync banner slides
 *   5. Sync portal metaobject (references bundles + banner slides)
 *   6. Update DB with new GIDs
 *   7. Clean up orphaned metaobjects
 */

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import { eq, and, isNull } from "drizzle-orm";
import { db } from "../db.server";
import {
  subscribeTable,
  subscribePlanOptionTable,
  subscribeProductTable,
  bundleTable,
  bundlePlanOptionTable,
  bundleProductTable,
  shopPortalSettingsTable,
  settingsTable,
} from "../../drizzle/schema";
import {
  syncAllSubscribesToMetaobjects,
  subscribeToHandle,
  planOptionToHandle,
  SUBSCRIBE_METAOBJECT_CONFIG,
  PLAN_OPTION_METAOBJECT_CONFIG,
  type SubscribeForMetaobject,
} from "./subscribe-metaobject.server";
import { resolveEffectivePlanShipping } from "../models/Subscribe.server";
import {
  syncAllBundlesToMetaobjects,
  bundleToHandle,
  BUNDLE_METAOBJECT_CONFIG,
  type BundleForMetaobject,
} from "./bundle-metaobject.server";
import {
  syncBannerSlidesToMetaobjects,
  bannerSlideToHandle,
} from "./portal-banner-slide.server";
import {
  flattenComponentSettings,
  upsertTemplateSettingsMetaobject,
  shopToHandle,
  TEMPLATE_METAOBJECT_CONFIGS,
} from "./portal-metaobject.server";
import {
  clearAllPurchaseOptionMetafields,
  listMetaobjectHandles,
  deleteMetaobjectByHandle,
  getMetaobjectByHandle,
  upsertMetaobject,
} from "../utils/shopify-metaobject.server";

// ==========================================
// TYPES
// ==========================================

interface ResyncResult {
  success: boolean;
  subscribePlans: { total: number; synced: number; failed: number; errors: string[] };
  bundles: { total: number; synced: number; failed: number; errors: string[] };
  bannerSlides: { synced: number };
  portal: { success: boolean; error?: string; strippedFields?: string[] };
  variantMetafields: { cleared: boolean };
  orphansDeleted: Record<string, number>;
  duration: number;
}

// ==========================================
// HELPERS
// ==========================================

// Legacy extractShippingFromProducts helper removed. Shipping is now resolved
// via resolveEffectivePlanShipping(row, shopShippingRules, shopShipping) —
// same path the admin save action uses. Matches the three-mode contract
// (sync/static/free) and emits shipping_static_rates alongside zones.

// ==========================================
// MAIN RESYNC FUNCTION
// ==========================================

export async function resyncAllMetaobjects(
  admin: AdminApiContext["admin"],
  shop: string,
  opts?: { rotateInstallId?: boolean }
): Promise<ResyncResult> {
  const startTime = Date.now();
  console.log(`🔄 Starting full metaobject resync for ${shop}...`);

  const result: ResyncResult = {
    success: true,
    subscribePlans: { total: 0, synced: 0, failed: 0, errors: [] },
    bundles: { total: 0, synced: 0, failed: 0, errors: [] },
    bannerSlides: { synced: 0 },
    portal: { success: false },
    variantMetafields: { cleared: false },
    orphansDeleted: {},
    duration: 0,
  };

  // ==========================================
  // STEP 1: Gather all data from DB
  // ==========================================
  console.log(`📊 Step 1: Gathering data from DB...`);

  // 8 parallel queries — kept at-or-below the pg pool's `max` to avoid
  // connectionTimeoutMillis on slow tables. installId is merged into
  // shopSettingsRows (same table) instead of its own round-trip.
  const [
    subscribePlans,
    subscribeOptions,
    subscribeProducts,
    bundles,
    bundleOptions,
    bundleProducts,
    portalSettingsRows,
    shopSettingsRows,
  ] = await Promise.all([
    db.select().from(subscribeTable).where(
      and(eq(subscribeTable.shop, shop), isNull(subscribeTable.deletedAt))
    ),
    db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.shop, shop)),
    db.select().from(subscribeProductTable).where(eq(subscribeProductTable.shop, shop)),
    db.select().from(bundleTable).where(
      and(eq(bundleTable.shop, shop), isNull(bundleTable.deletedAt))
    ),
    db.select().from(bundlePlanOptionTable).where(eq(bundlePlanOptionTable.shop, shop)),
    db.select().from(bundleProductTable).where(eq(bundleProductTable.shop, shop)),
    db.select().from(shopPortalSettingsTable).where(eq(shopPortalSettingsTable.shop, shop)).limit(1),
    db.select({
      shipping_rules: settingsTable.shipping_rules,
      shipping_sync: settingsTable.shipping_sync,
      installId: settingsTable.metaobject_install_id,
    }).from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1),
  ]);

  // Shop-level shipping context fed into resolveEffectivePlanShipping per row.
  // `shipping_rules` = merchant default_mode + static rate library.
  // `shipping_sync`  = cached delivery profiles (country/province pool).
  // If the merchant hasn't visited Shipping Zones + refreshed, shipping_sync
  // is null and the resolver returns empty countries — metaobjects get empty
  // shipping_zones but don't lie about having data. Merchants should refresh
  // shipping sync before hitting resync.
  const shopShippingRules = (shopSettingsRows[0]?.shipping_rules as any) ?? {};
  const shopShipping = (shopSettingsRows[0]?.shipping_sync as any) ?? null;
  let installId = shopSettingsRows[0]?.installId || "";

  // ==========================================
  // STEP 1.5: Rotate install id (orphan-metaobject recovery path)
  // ==========================================
  //
  // When a metaobject type definition is dropped from shopify.app.toml and
  // re-added on a later push, Shopify creates a *new* internal definition
  // and leaves the old instances orphaned at their `(type, handle)` slot.
  // The orphan blocks both `metaobjectUpsert` (UNDEFINED_OBJECT_TYPE) and
  // every read API (metaobjectByHandle, metaobjects(type:), metaobject(id:)
  // all return null). The orphan is unreachable — but only blocks its
  // specific handle.
  //
  // Recovery: rotate the install-id suffix so all writes go to fresh
  // handles. Existing live metaobjects (subscribe / bundle / portal /
  // banner) get re-upserted at new handles by the steps below and the old
  // ones picked up + deleted by step 6's orphan cleanup. Landing-page
  // ghost orphans stay forever inert (we can't reach them anyway), but
  // they no longer block our writes because we never touch their handle
  // again.
  if (opts?.rotateInstallId) {
    const { randomBytes } = await import("crypto");
    const newInstallId = randomBytes(4).toString("hex");
    const oldInstallId = installId;
    await db
      .update(settingsTable)
      .set({ metaobject_install_id: newInstallId })
      .where(eq(settingsTable.shop, shop));
    installId = newInstallId;
    console.log(`🔄 Rotated metaobject_install_id: ${oldInstallId || "(empty)"} → ${newInstallId}`);
  }

  console.log(`📊 Found: ${subscribePlans.length} plans, ${bundles.length} bundles, portal settings: ${portalSettingsRows.length > 0}, installId: ${installId || "(empty)"}`);

  // ==========================================
  // STEP 2: Clear variant purchase option metafields
  // ==========================================
  console.log(`🧹 Step 2: Clearing variant purchase option metafields...`);
  try {
    const clearResult = await clearAllPurchaseOptionMetafields(admin);
    result.variantMetafields.cleared = clearResult.success;
    console.log(`✅ Cleared ${clearResult.deletedCount} variant metafields`);
  } catch (error: any) {
    console.error(`❌ Failed to clear variant metafields:`, error.message);
  }

  // ==========================================
  // STEP 3: Sync subscribe plans
  // ==========================================
  console.log(`📦 Step 3: Syncing ${subscribePlans.length} subscribe plans...`);

  const subscribesForMetaobject: SubscribeForMetaobject[] = subscribePlans.map(plan => {
    const planProducts = subscribeProducts.filter(p => p.subscribeId === plan.id);
    const planOptions = subscribeOptions.filter(o => o.subscribeId === plan.id);
    const {
      mode: shippingType,
      countries: shippingCountries,
      staticRates: shippingStaticRates,
    } = resolveEffectivePlanShipping(plan as any, shopShippingRules, shopShipping);

    return {
      id: plan.id,
      subscribe_code: plan.subscribe_code,
      title: plan.title,
      internal_title: plan.internal_title,
      active: plan.active,
      shopify_selling_plan_group_id: plan.shopify_selling_plan_group_id,
      shipping_type: shippingType,
      shipping_countries: shippingCountries,
      shipping_static_rates: shippingStaticRates,
      products: planProducts.map(p => ({
        productVariantId: p.productVariantId,
        serialNumber: p.serialNumber || 1,
      })),
      options: planOptions.map(opt => ({
        optionCode: opt.optionCode,
        title: opt.title,
        planFreq: opt.planFreq as any,
        planDuration: opt.planDuration,
        discount: opt.discount as any,
        freebies: opt.freebies as any,
        tag: opt.tag as any,
        plan_type: opt.plan_type,
        subtype: opt.subtype,
        subtype_config: opt.subtype_config as any,
        image: opt.image as any,
      })),
    };
  });

  result.subscribePlans.total = subscribesForMetaobject.length;

  if (subscribesForMetaobject.length > 0) {
    const subscribeResult = await syncAllSubscribesToMetaobjects(admin, shop, subscribesForMetaobject);
    for (const r of subscribeResult.results) {
      if (r.success) {
        result.subscribePlans.synced++;
      } else {
        result.subscribePlans.failed++;
        result.subscribePlans.errors.push(`Plan ${r.planId}: ${r.error}`);
      }
    }
    console.log(`✅ Subscribe plans: ${result.subscribePlans.synced} synced, ${result.subscribePlans.failed} failed`);
  }

  // ==========================================
  // STEP 4: Sync bundles
  // ==========================================
  console.log(`📦 Step 4: Syncing ${bundles.length} bundles...`);

  const bundlesForMetaobject: BundleForMetaobject[] = bundles.map(bundle => {
    const bProducts = bundleProducts.filter(p => p.bundleId === bundle.id);
    const bOptions = bundleOptions.filter(o => o.bundleId === bundle.id);
    const {
      mode: shippingType,
      countries: shippingCountries,
      staticRates: shippingStaticRates,
    } = resolveEffectivePlanShipping(bundle as any, shopShippingRules, shopShipping);

    return {
      id: bundle.id,
      title: bundle.title,
      internal_title: bundle.internal_title,
      bundle_type: bundle.bundle_type,
      bundle_code: bundle.bundle_code,
      bundle_config: bundle.bundle_config as any,
      active: bundle.active,
      show_on_pdp: bundle.show_on_pdp,
      is_flash_sale_bundle: (bundle as any).is_flash_sale_bundle ?? false,
      shopify_selling_plan_group_id: bundle.shopify_selling_plan_group_id,
      shipping_type: shippingType,
      shipping_countries: shippingCountries,
      shipping_static_rates: shippingStaticRates,
      products: bProducts.map(p => ({
        productId: p.productId,
        productVariantId: p.productVariantId,
        quantity: p.quantity || 1,
        required: p.required ?? true,
        group: p.group || null,
        display_only: (p as any).display_only === true,
      })),
      options: bOptions.map(opt => ({
        optionCode: opt.optionCode,
        title: opt.title,
        planFreq: opt.planFreq as any,
        planDuration: opt.planDuration,
        discount: opt.discount as any,
        plan_type: opt.plan_type,
        subtype: opt.subtype,
        subtype_config: opt.subtype_config as any,
        mix_match_config: opt.mix_match_config as any,
        tag: opt.tag as any,
        freebies: opt.freebies as any,
        image: opt.image as any,
      })),
    };
  });

  result.bundles.total = bundlesForMetaobject.length;

  // Build a map of bundle_code → metaobject GID for reference resolution (used
  // by flash-sale/bundle-landing lookups downstream if needed).
  const bundleCodeToGidMap = new Map<number, string>();

  if (bundlesForMetaobject.length > 0) {
    const bundleResult = await syncAllBundlesToMetaobjects(admin, shop, bundlesForMetaobject);
    for (let i = 0; i < bundleResult.results.length; i++) {
      const r = bundleResult.results[i];
      if (r.success) {
        result.bundles.synced++;
        // Get the GID by looking up the metaobject by handle
        // The upsert returns success but not GID in syncAll, so we track by bundle_code
        const bundleCode = bundlesForMetaobject[i]?.bundle_code;
        if (bundleCode) {
          // We need the GID - fetch it from the upsert result
          // syncAllBundlesToMetaobjects doesn't return GIDs directly,
          // so we'll look them up after sync
        }
      } else {
        result.bundles.failed++;
        result.bundles.errors.push(`Bundle ${r.bundleCode}: ${r.error}`);
      }
    }
    console.log(`✅ Bundles: ${result.bundles.synced} synced, ${result.bundles.failed} failed`);
  }

  // ==========================================
  // STEP 5: Sync banner slides + portal metaobject
  // ==========================================
  console.log(`📦 Step 5: Syncing portal settings...`);

  const portalSettings = portalSettingsRows[0];
  const customSettings = (portalSettings?.custom_settings as Record<string, any>) || {};

  // Sync banner slides (v2: settings live under `shop`, renamed from `dashboard`)
  const shopSettings = customSettings.shop || {};
  const bannerSlides = shopSettings.banner_slides || [];
  let bannerSlideGids: string[] = [];

  if (Array.isArray(bannerSlides) && bannerSlides.length > 0) {
    try {
      const slideResult = await syncBannerSlidesToMetaobjects(admin, shop, bannerSlides, 0);
      bannerSlideGids = slideResult.slideIds;
      result.bannerSlides.synced = bannerSlideGids.length;
      console.log(`✅ Synced ${bannerSlideGids.length} banner slides`);
    } catch (error: any) {
      console.error(`❌ Failed to sync banner slides:`, error.message);
    }
  }

  // Build flat settings for portal metaobject
  const flatSettings = flattenComponentSettings(customSettings);

  // Replace banner_slides with new GIDs
  if (bannerSlideGids.length > 0) {
    flatSettings.banner_slides = bannerSlideGids;
  } else {
    delete flatSettings.banner_slides;
  }

  // v2 cleanup: drop legacy keys that no longer exist in the metaobject
  // definition. featured_bundle removed entirely; array keys collapsed to
  // singles — if any legacy data leaked through flattenComponentSettings we
  // strip it here so the upsert doesn't fail on unknown fields.
  delete flatSettings.featured_bundle;
  delete flatSettings.promo_banners;
  delete flatSettings.special_discount_codes;

  // Sync portal metaobject
  const templateKey = "modern"; // Currently only template
  try {
    const portalResult = await upsertTemplateSettingsMetaobject(admin, shop, templateKey, flatSettings);
    result.portal.success = portalResult.success;
    if (!portalResult.success) {
      result.portal.error = portalResult.error;

      // If failed due to INVALID references, retry without reference fields
      if (portalResult.error?.includes("INVALID")) {
        console.warn(`⚠️ Portal upsert failed with INVALID - retrying without reference fields...`);
        delete flatSettings.flash_sale_banner;
        delete flatSettings.banner_slides;
        delete flatSettings.trending_now;
        delete flatSettings.promo_banner;
        delete flatSettings.header_logo;

        const retryResult = await upsertTemplateSettingsMetaobject(admin, shop, templateKey, flatSettings);
        result.portal.success = retryResult.success;
        result.portal.error = retryResult.success ? undefined : retryResult.error;
        result.portal.strippedFields = ["flash_sale_banner", "banner_slides", "trending_now", "promo_banner", "header_logo"];
        if (retryResult.success) {
          console.log(`✅ Portal metaobject synced (stripped reference fields)`);
        }
      }
    } else {
      console.log(`✅ Portal metaobject synced`);
    }

    // Update DB with new portal metaobject info
    if (portalResult.success && portalResult.id && portalSettings) {
      const newHandle = shopToHandle(shop, installId);
      const updatedCustomSettings = { ...customSettings };

      await db.update(shopPortalSettingsTable)
        .set({
          metaobject_id: portalResult.id,
          metaobject_handle: newHandle,
          custom_settings: updatedCustomSettings,
          updated_at: new Date(),
        })
        .where(eq(shopPortalSettingsTable.shop, shop));
      console.log(`✅ Updated DB with new portal metaobject GID and handle`);
    }
  } catch (error: any) {
    console.error(`❌ Failed to sync portal metaobject:`, error.message);
    result.portal.error = error.message;
  }

  // ==========================================
  // STEP 6: Orphan cleanup
  // ==========================================
  console.log(`🧹 Step 6: Cleaning up orphaned metaobjects...`);

  const shopPrefix = shop.replace(".myshopify.com", "");

  // Compute expected handles for each type
  const expectedPortalHandles = new Set<string>();
  const portalConfig = TEMPLATE_METAOBJECT_CONFIGS["modern"];
  if (portalConfig) {
    expectedPortalHandles.add(shopToHandle(shop, installId));
  }

  const expectedSubscribeHandles = new Set<string>();
  const expectedPlanOptionHandles = new Set<string>();
  for (const plan of subscribePlans) {
    expectedSubscribeHandles.add(subscribeToHandle(shop, plan.id, installId));
    const planOpts = subscribeOptions.filter(o => o.subscribeId === plan.id);
    for (const opt of planOpts) {
      expectedPlanOptionHandles.add(planOptionToHandle(shop, plan.id, opt.optionCode, installId));
    }
  }

  const expectedBundleHandles = new Set<string>();
  for (const bundle of bundles) {
    if (bundle.bundle_code) {
      expectedBundleHandles.add(bundleToHandle(shop, bundle.bundle_code, installId));
      const bOpts = bundleOptions.filter(o => o.bundleId === bundle.id);
      for (const opt of bOpts) {
        // Bundle plan option handles
        const bundleOptHandle = `${shopPrefix}-bundle-${bundle.bundle_code}-opt-${opt.optionCode}${installId ? `-${installId}` : ""}`;
        expectedPlanOptionHandles.add(bundleOptHandle);
      }
    }
  }

  const expectedBannerHandles = new Set<string>();
  if (Array.isArray(bannerSlides)) {
    for (let i = 0; i < bannerSlides.length; i++) {
      expectedBannerHandles.add(bannerSlideToHandle(shop, i, installId));
    }
  }

  // For each type, list existing handles, filter to this shop, delete orphans
  const cleanupTypes: Array<{ type: string; expected: Set<string> }> = [
    { type: portalConfig?.type || "$app:portal_modern", expected: expectedPortalHandles },
    { type: SUBSCRIBE_METAOBJECT_CONFIG.type, expected: expectedSubscribeHandles },
    { type: BUNDLE_METAOBJECT_CONFIG.type, expected: expectedBundleHandles },
    { type: PLAN_OPTION_METAOBJECT_CONFIG.type, expected: expectedPlanOptionHandles },
    { type: "$app:portal_banner_slide", expected: expectedBannerHandles },
  ];

  for (const { type, expected } of cleanupTypes) {
    try {
      const existingHandles = await listMetaobjectHandles(admin, type);
      let deletedCount = 0;

      for (const handle of existingHandles) {
        // Only clean up handles belonging to this shop
        if (!handle.startsWith(shopPrefix)) continue;
        // Skip if handle is expected
        if (expected.has(handle)) continue;

        try {
          await deleteMetaobjectByHandle(admin, type, handle);
          deletedCount++;
          console.log(`🗑️ Deleted orphan: ${type}/${handle}`);
        } catch (err: any) {
          console.warn(`⚠️ Failed to delete orphan ${type}/${handle}:`, err.message);
        }
      }

      result.orphansDeleted[type] = deletedCount;
      if (deletedCount > 0) {
        console.log(`✅ Deleted ${deletedCount} orphaned ${type} metaobjects`);
      }
    } catch (error: any) {
      console.error(`❌ Failed to cleanup orphans for ${type}:`, error.message);
    }
  }

  // ==========================================
  // DONE
  // ==========================================
  result.duration = Date.now() - startTime;
  result.success = result.portal.success && result.subscribePlans.failed === 0 && result.bundles.failed === 0;

  console.log(`🔄 Metaobject resync completed for ${shop} in ${result.duration}ms:`, {
    subscribePlans: `${result.subscribePlans.synced}/${result.subscribePlans.total}`,
    bundles: `${result.bundles.synced}/${result.bundles.total}`,
    bannerSlides: result.bannerSlides.synced,
    portal: result.portal.success ? "OK" : result.portal.error,
    orphansDeleted: result.orphansDeleted,
  });

  return result;
}

// ==========================================
// LIGHTWEIGHT SHIPPING-ONLY RESYNC
// ==========================================
//
// Rewrites only the three shipping fields on each non-deleted, INHERITING
// plan + bundle metaobject. Everything else (title, variants, plan_options,
// portal, banner slides, orphans) is untouched — Shopify's metaobjectUpsert
// merges, so fields absent from the input stay at their prior value.
//
// SCOPE: only rows with `shipping_type IS NULL` are touched. Plans/bundles
// with an explicit override ("sync" | "static" | "free") are SKIPPED — the
// merchant opted out of inheritance, so we respect their snapshot. If they
// want those refreshed against the current shop rate library, they re-save
// the plan individually (or run the full Resync All button).
//
// Intended to run right after a settings-page save that changed
// `shipping_rules` (default_mode or static_rates). Fraction of the GraphQL
// cost of the full resync.

export interface ShippingResyncResult {
  success: boolean;
  duration: number;
  subscribePlans: { total: number; synced: number; failed: number; errors: string[] };
  bundles: { total: number; synced: number; failed: number; errors: string[] };
}

export async function resyncShippingOnly(
  admin: AdminApiContext["admin"],
  shop: string,
): Promise<ShippingResyncResult> {
  const start = Date.now();
  const out: ShippingResyncResult = {
    success: true,
    duration: 0,
    subscribePlans: { total: 0, synced: 0, failed: 0, errors: [] },
    bundles:        { total: 0, synced: 0, failed: 0, errors: [] },
  };

  const [subscribePlans, bundles, shopSettingsRows] = await Promise.all([
    db.select({
      id: subscribeTable.id,
      shipping_type: subscribeTable.shipping_type,
      shipping_static_overrides: subscribeTable.shipping_static_overrides,
    }).from(subscribeTable).where(
      and(
        eq(subscribeTable.shop, shop),
        isNull(subscribeTable.deletedAt),
        isNull(subscribeTable.shipping_type), // inheriting only — skip explicit overrides
      )
    ),
    db.select({
      id: bundleTable.id,
      bundle_code: bundleTable.bundle_code,
      shipping_type: bundleTable.shipping_type,
      shipping_static_overrides: bundleTable.shipping_static_overrides,
    }).from(bundleTable).where(
      and(
        eq(bundleTable.shop, shop),
        isNull(bundleTable.deletedAt),
        isNull(bundleTable.shipping_type), // inheriting only — skip explicit overrides
      )
    ),
    db.select({
      shipping_rules: settingsTable.shipping_rules,
      shipping_sync: settingsTable.shipping_sync,
      installId: settingsTable.metaobject_install_id,
    }).from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1),
  ]);

  const shopRules = (shopSettingsRows[0]?.shipping_rules as any) ?? {};
  const shopSync  = (shopSettingsRows[0]?.shipping_sync  as any) ?? null;
  const installId = shopSettingsRows[0]?.installId || "";

  out.subscribePlans.total = subscribePlans.length;
  out.bundles.total = bundles.length;

  const updateShippingFields = async (
    type: string,
    handle: string,
    row: { shipping_type: string | null; shipping_static_overrides: any },
  ) => {
    const { mode, countries, staticRates } = resolveEffectivePlanShipping(
      row as any, shopRules, shopSync
    );
    return upsertMetaobject(admin, type, handle, [
      { key: "shipping_type",         value: mode ?? "" },
      { key: "shipping_zones",        value: JSON.stringify(countries ?? []) },
      { key: "shipping_static_rates", value: JSON.stringify(staticRates ?? []) },
    ]);
  };

  for (const plan of subscribePlans) {
    const handle = subscribeToHandle(shop, plan.id, installId);
    try {
      const r = await updateShippingFields(SUBSCRIBE_METAOBJECT_CONFIG.type, handle, plan);
      if (r.success) {
        out.subscribePlans.synced++;
      } else {
        out.subscribePlans.failed++;
        out.subscribePlans.errors.push(`Plan ${plan.id}: ${r.error}`);
        out.success = false;
      }
    } catch (e: any) {
      out.subscribePlans.failed++;
      out.subscribePlans.errors.push(`Plan ${plan.id}: ${e.message}`);
      out.success = false;
    }
  }

  for (const bundle of bundles) {
    if (!bundle.bundle_code) continue;
    const handle = bundleToHandle(shop, bundle.bundle_code, installId);
    try {
      const r = await updateShippingFields(BUNDLE_METAOBJECT_CONFIG.type, handle, bundle);
      if (r.success) {
        out.bundles.synced++;
      } else {
        out.bundles.failed++;
        out.bundles.errors.push(`Bundle ${bundle.bundle_code}: ${r.error}`);
        out.success = false;
      }
    } catch (e: any) {
      out.bundles.failed++;
      out.bundles.errors.push(`Bundle ${bundle.bundle_code}: ${e.message}`);
      out.success = false;
    }
  }

  out.duration = Date.now() - start;
  console.log(`🚚 Shipping-only resync for ${shop} in ${out.duration}ms:`, {
    plans: `${out.subscribePlans.synced}/${out.subscribePlans.total}`,
    bundles: `${out.bundles.synced}/${out.bundles.total}`,
    errors: out.subscribePlans.errors.concat(out.bundles.errors),
  });
  return out;
}
