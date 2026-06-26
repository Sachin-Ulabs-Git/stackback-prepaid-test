/**
 * One-shot data migration — portal template v2
 *
 * Rewrites `shop_portal_settings.custom_settings` to the v2 shape:
 *   - top-level key `dashboard` → `shop`
 *   - arrays `special_discount_codes` / `promo_banners` collapse to single
 *     `special_discount_code` / `promo_banner` (first entry or null)
 *   - `featured_bundle` key dropped entirely
 *   - `nav_visibility` added under `global` with sensible defaults if absent
 *
 * Run AFTER the Drizzle migration that renames `portal_templates.dashboard_*`
 * columns to `shop_*`.
 *
 * Usage: npx tsx scripts/migrate-portal-settings-v2.ts
 *
 * Safe: idempotent. Rows already in v2 shape are left unchanged.
 */

import { db } from "../app/db.server";
import { shopPortalSettingsTable } from "../drizzle/schema";
import { eq } from "drizzle-orm";

const DEFAULT_NAV_VISIBILITY = {
  shop: true,
  subscriptions_orders: true,
  all_bundles: true,
  all_subscriptions: true,
  flash_sale: false,
};

async function main() {
  console.log("🔄 Migrating shop_portal_settings.custom_settings to v2 shape...");

  const rows = await db
    .select({
      id: shopPortalSettingsTable.id,
      shop: shopPortalSettingsTable.shop,
      custom_settings: shopPortalSettingsTable.custom_settings,
    })
    .from(shopPortalSettingsTable);

  console.log(`  Found ${rows.length} shop(s) with portal settings`);

  let updated = 0;
  let skipped = 0;

  for (const row of rows) {
    const before = (row.custom_settings ?? {}) as Record<string, any>;

    const hasLegacyDashboard = "dashboard" in before;
    const legacyShop = (before.shop ?? {}) as Record<string, any>;
    const legacyDashboard = (before.dashboard ?? {}) as Record<string, any>;

    // Merge: shop (new) overrides dashboard (old). If only dashboard exists,
    // use dashboard. If only shop, untouched.
    const mergedShopInput = hasLegacyDashboard
      ? { ...legacyDashboard, ...legacyShop }
      : legacyShop;

    const shop: Record<string, any> = { ...mergedShopInput };

    // Array → single collapses
    if (Array.isArray(shop.special_discount_codes)) {
      shop.special_discount_code = shop.special_discount_codes[0] ?? null;
      delete shop.special_discount_codes;
    }
    if (Array.isArray(shop.promo_banners)) {
      shop.promo_banner = shop.promo_banners[0] ?? null;
      delete shop.promo_banners;
    }

    // featured_bundle removed — runtime carousel logic replaces it.
    if ("featured_bundle" in shop) {
      delete shop.featured_bundle;
    }

    // Initialize flash_sale_banner default if absent
    if (!("flash_sale_banner" in shop)) {
      shop.flash_sale_banner = null;
    }

    // Global: ensure nav_visibility defaults are present without overriding
    // any existing merchant choices.
    const global = { ...(before.global ?? {}) };
    if (!global.nav_visibility || typeof global.nav_visibility !== "object") {
      global.nav_visibility = { ...DEFAULT_NAV_VISIBILITY };
    } else {
      global.nav_visibility = { ...DEFAULT_NAV_VISIBILITY, ...global.nav_visibility };
    }

    const next: Record<string, any> = {
      ...before,
      global,
      shop,
    };
    delete next.dashboard; // drop legacy key entirely

    // Skip if nothing changed
    if (JSON.stringify(next) === JSON.stringify(before)) {
      skipped++;
      continue;
    }

    await db
      .update(shopPortalSettingsTable)
      .set({ custom_settings: next, updated_at: new Date() })
      .where(eq(shopPortalSettingsTable.id, row.id));

    updated++;
    console.log(`  ✅ ${row.shop}`);
  }

  console.log(`\n✨ Done. Updated ${updated}, skipped ${skipped} (already v2).`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("❌ Migration failed:", err);
    process.exit(1);
  });
