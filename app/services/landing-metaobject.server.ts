/**
 * Landing Page Metaobject Service
 *
 * Syncs landing-page settings from DB → Shopify metaobjects so Liquid/Storefront
 * can resolve file references (image_url filter) and product fields at render time.
 *
 * DB (shop_landing_pages.custom_settings) remains the source of truth.
 * Sync is one-way and happens on save in the admin customize route.
 *
 * Metaobject types used:
 *   - $app:portal_banner_slide         — reused from the portal (already defined in shopify.app.toml)
 *   - $app:landing_og_subscription     — declared in shopify.app.toml for this template
 */

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import { eq } from "drizzle-orm";
import { db } from "../db.server";
import { settingsTable } from "../../drizzle/schema";
import {
  upsertMetaobject,
  deleteMetaobjectByHandle,
  getMetaobjectByHandle,
} from "../utils/shopify-metaobject.server";

// ==========================================
// TYPES
// ==========================================

export type BannerKey = "banner_one" | "banner_two";

export interface BannerSettings {
  desktop_banner?: { url?: string; fileId?: string } | null;
  mobile_banner?: { url?: string; fileId?: string } | null;
}

interface LandingTypeConfig {
  type: string; // e.g. "$app:landing_og_subscription"
  name: string;
}

// ==========================================
// TEMPLATE REGISTRY
// ==========================================

export const LANDING_TYPES: Record<string, LandingTypeConfig> = {
  "og-subscription": {
    type: "$app:landing_og_subscription",
    name: "Landing - OG Subscription",
  },
  "bundle-builder": {
    type: "$app:landing_bundle_builder",
    name: "Landing - Bundle Builder",
  },
};

const BANNER_SLIDE_TYPE = "$app:portal_banner_slide";

// ==========================================
// HANDLE HELPERS
// ==========================================

// Extract a handle-safe identifier from product GID or bundle identifier.
// Shopify handles allow lowercase alphanumeric + hyphens only.
function itemIdForHandle(gid: string): string {
  if (gid.startsWith("gid://shopify/Product/")) return gid.replace(/^gid:\/\/shopify\/Product\//, "");
  if (gid.startsWith("bundle:")) return `b${gid.replace("bundle:", "")}`;
  return gid.replace(/[^a-z0-9-]/gi, "-");
}

export function landingParentHandle(productGid: string, installId: string): string {
  const pid = itemIdForHandle(productGid);
  const suffix = installId ? `-${installId}` : "";
  return `${pid}${suffix}`;
}

export function landingBannerHandle(
  productGid: string,
  bannerKey: BannerKey,
  installId: string,
): string {
  const pid = itemIdForHandle(productGid);
  const suffix = installId ? `-${installId}` : "";
  return `lp-${pid}-${bannerKey}${suffix}`;
}

export async function getInstallId(shop: string): Promise<string> {
  try {
    const rows = await db
      .select({ installId: settingsTable.metaobject_install_id })
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);
    return rows[0]?.installId || "";
  } catch {
    return "";
  }
}

// ==========================================
// BANNER (CHILD) CRUD
// ==========================================

/**
 * Upsert a single $app:portal_banner_slide instance owned by a landing page.
 * Only desktop_banner / mobile_banner are set here — other fields (title,
 * subtitle, cta_text, cta_link) are intentionally left unset in this template.
 *
 * Throws on Shopify error so the caller surfaces it.
 */
export async function upsertLandingBannerMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  productGid: string,
  bannerKey: BannerKey,
  slide: BannerSettings,
): Promise<string> {
  const installId = await getInstallId(shop);
  const handle = landingBannerHandle(productGid, bannerKey, installId);

  // Always push both fields (empty string clears) so removing one propagates
  // to the metaobject instead of leaving the old file reference behind.
  const fields: { key: string; value: string }[] = [
    { key: "desktop_banner", value: slide.desktop_banner?.fileId ?? "" },
    { key: "mobile_banner", value: slide.mobile_banner?.fileId ?? "" },
  ];

  console.log('[LANDING-SYNC] upsertLandingBannerMetaobject:call', JSON.stringify({
    shop,
    productGid,
    bannerKey,
    handle,
    type: BANNER_SLIDE_TYPE,
    desktopFileId: slide.desktop_banner?.fileId ?? null,
    mobileFileId: slide.mobile_banner?.fileId ?? null,
  }));

  const result = await upsertMetaobject(admin, BANNER_SLIDE_TYPE, handle, fields);
  console.log('[LANDING-SYNC] upsertLandingBannerMetaobject:result', JSON.stringify({
    handle,
    success: result.success,
    id: result.id ?? null,
    error: result.error ?? null,
  }));
  if (!result.success || !result.id) {
    throw new Error(
      `Failed to upsert banner metaobject (${handle}): ${result.error || "unknown error"}`,
    );
  }
  return result.id;
}

export async function deleteLandingBannerMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  productGid: string,
  bannerKey: BannerKey,
): Promise<void> {
  const installId = await getInstallId(shop);
  const handle = landingBannerHandle(productGid, bannerKey, installId);
  const result = await deleteMetaobjectByHandle(admin, BANNER_SLIDE_TYPE, handle);
  // If the metaobject never existed, Shopify returns success or a "not found" style
  // result. Only throw on a real error (caller can decide to swallow if desired).
  if (!result.success && result.error && !/not.*found/i.test(result.error)) {
    throw new Error(
      `Failed to delete banner metaobject (${handle}): ${result.error}`,
    );
  }
}

// ==========================================
// PARENT CRUD
// ==========================================

export async function upsertLandingPageMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  templateKey: string,
  productGid: string,
  refs: { bannerOneGid: string | null; bannerTwoGid: string | null },
  nextSettings: Record<string, any>,
): Promise<string> {
  const cfg = LANDING_TYPES[templateKey];
  if (!cfg) throw new Error(`Unknown landing template key: ${templateKey}`);

  const installId = await getInstallId(shop);
  const handle = landingParentHandle(productGid, installId);

  console.log('[LANDING-SYNC] upsertLandingPageMetaobject:enter', JSON.stringify({
    shop,
    templateKey,
    productGid,
    installId: installId || "(empty)",
    cfgType: cfg.type,
    handle,
    refs,
    nextSettingsKeys: Object.keys(nextSettings || {}),
  }));

  const fields: { key: string; value: string }[] = [];

  if (templateKey === "bundle-builder" && productGid.startsWith("bundle:")) {
    // Resolve bundle code → bundle metaobject GID via handle lookup
    const bundleCode = productGid.replace("bundle:", "");
    const shopBase = shop.replace(".myshopify.com", "");
    const bundleHandle = installId ? `${shopBase}-bundle-${bundleCode}-${installId}` : `${shopBase}-bundle-${bundleCode}`;
    const bundleMo = await getMetaobjectByHandle(admin, "$app:bundle", bundleHandle);
    console.log('[LANDING-SYNC] upsertLandingPageMetaobject:bundle-ref-lookup', JSON.stringify({
      bundleCode,
      bundleHandle,
      foundId: bundleMo?.id ?? null,
    }));
    if (bundleMo?.id) {
      fields.push({ key: "bundle_ref", value: bundleMo.id });
    }
  } else {
    // OG subscription — product reference + banners + json fields
    fields.push({ key: "product", value: productGid });
    if (refs.bannerOneGid) fields.push({ key: "banner_one", value: refs.bannerOneGid });
    if (refs.bannerTwoGid) fields.push({ key: "banner_two", value: refs.bannerTwoGid });

    const pd = nextSettings?.product_details?.items;
    if (Array.isArray(pd)) {
      fields.push({ key: "product_details", value: JSON.stringify(pd) });
    }
    const faq = nextSettings?.faq?.items;
    if (Array.isArray(faq)) {
      fields.push({ key: "faq", value: JSON.stringify(faq) });
    }
  }

  console.log('[LANDING-SYNC] upsertLandingPageMetaobject:fields-built', JSON.stringify({
    cfgType: cfg.type,
    handle,
    fieldKeys: fields.map(f => f.key),
    fieldPreview: fields.map(f => ({
      key: f.key,
      valueType: f.value?.startsWith("gid://") ? "gid" : (f.value?.startsWith("{") || f.value?.startsWith("[") ? "json" : "string"),
      valueLen: f.value?.length ?? 0,
      valueSample: f.value?.slice(0, 80) ?? "",
    })),
  }));

  const result = await upsertMetaobject(admin, cfg.type, handle, fields);
  console.log('[LANDING-SYNC] upsertLandingPageMetaobject:upsert-result', JSON.stringify({
    cfgType: cfg.type,
    handle,
    success: result.success,
    id: result.id ?? null,
    error: result.error ?? null,
  }));
  if (!result.success || !result.id) {
    throw new Error(
      `Failed to upsert landing metaobject (${cfg.type}/${handle}): ${result.error || "unknown error"}`,
    );
  }
  return result.id;
}

// ==========================================
// ORCHESTRATOR
// ==========================================

/**
 * Sync a landing page's settings to Shopify metaobjects.
 * Strict: throws on any sub-call failure.
 */
export async function syncLandingPageToMetaobjects(
  admin: AdminApiContext["admin"],
  shop: string,
  templateKey: string,
  productGid: string,
  previousSettings: Record<string, any>,
  nextSettings: Record<string, any>,
): Promise<{ bannerOneGid: string | null; bannerTwoGid: string | null; parentGid: string }> {
  console.log('[LANDING-SYNC] syncLandingPageToMetaobjects:enter', JSON.stringify({
    shop,
    templateKey,
    productGid,
    prevSettingsKeys: Object.keys(previousSettings || {}),
    nextSettingsKeys: Object.keys(nextSettings || {}),
    sameRef: previousSettings === nextSettings,
  }));

  const bannerKeys: BannerKey[] = ["banner_one", "banner_two"];
  const gids: Record<BannerKey, string | null> = { banner_one: null, banner_two: null };

  for (const key of bannerKeys) {
    const next: BannerSettings | undefined = nextSettings?.banners?.[key];
    const prev: BannerSettings | undefined = previousSettings?.banners?.[key];
    const hasNext = !!next?.desktop_banner?.fileId;
    const hadPrev = !!prev?.desktop_banner?.fileId;

    console.log('[LANDING-SYNC] syncLandingPageToMetaobjects:banner-decide', JSON.stringify({
      bannerKey: key,
      hasNext,
      hadPrev,
      branch: hasNext ? "upsert" : hadPrev ? "delete" : "skip",
    }));

    if (hasNext) {
      gids[key] = await upsertLandingBannerMetaobject(admin, shop, productGid, key, next!);
      console.log('[LANDING-SYNC] syncLandingPageToMetaobjects:banner-upserted', JSON.stringify({
        bannerKey: key,
        gid: gids[key],
      }));
    } else if (hadPrev) {
      await deleteLandingBannerMetaobject(admin, shop, productGid, key);
      gids[key] = null;
      console.log('[LANDING-SYNC] syncLandingPageToMetaobjects:banner-deleted', JSON.stringify({ bannerKey: key }));
    } else {
      gids[key] = null;
    }
  }

  const parentGid = await upsertLandingPageMetaobject(
    admin,
    shop,
    templateKey,
    productGid,
    { bannerOneGid: gids.banner_one, bannerTwoGid: gids.banner_two },
    nextSettings,
  );

  console.log('[LANDING-SYNC] syncLandingPageToMetaobjects:done', JSON.stringify({
    shop,
    templateKey,
    productGid,
    bannerOneGid: gids.banner_one,
    bannerTwoGid: gids.banner_two,
    parentGid,
  }));

  return { bannerOneGid: gids.banner_one, bannerTwoGid: gids.banner_two, parentGid };
}
