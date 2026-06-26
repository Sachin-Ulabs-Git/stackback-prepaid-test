/**
 * Portal Banner Slide Metaobject Service
 *
 * Manages banner slide metaobjects for the customer portal slideshow.
 * Each banner slide is a separate metaobject referenced by the portal settings.
 *
 * Pattern follows subscribe-metaobject.server.ts for nested metaobject references.
 */

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import { eq } from "drizzle-orm";
import { db } from "../db.server";
import { settingsTable } from "../../drizzle/schema";
import {
  upsertMetaobject,
  deleteMetaobjectByHandle,
} from "../utils/shopify-metaobject.server";

// ==========================================
// TYPES
// ==========================================

export interface BannerSlideData {
  title?: string;
  subtitle?: string;
  desktop_banner?: {
    url: string;
    fileId: string;
  } | null;
  mobile_banner?: {
    url: string;
    fileId: string;
  } | null;
  cta_text?: string;
  cta_link?: string;
}

// ==========================================
// CONSTANTS
// ==========================================

export const BANNER_SLIDE_TYPE = "$app:portal_banner_slide";

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

/**
 * Convert shop and index to metaobject handle
 * Format: {shop-handle}-banner-{index}[-{installId}]
 */
export function bannerSlideToHandle(shop: string, index: number, installId: string = ""): string {
  const shopHandle = shop.replace(".myshopify.com", "");
  const suffix = installId ? `-${installId}` : "";
  return `${shopHandle}-banner-${index}${suffix}`;
}

/**
 * Get install ID from settings for metaobject handle generation
 */
async function getInstallId(shop: string): Promise<string> {
  try {
    const settings = await db
      .select({ installId: settingsTable.metaobject_install_id })
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);
    return settings[0]?.installId || "";
  } catch {
    return "";
  }
}

// ==========================================
// METAOBJECT CRUD FUNCTIONS
// ==========================================

/**
 * Pure builder for a banner-slide metaobject field array. Shared by the writer
 * (`upsertBannerSlideMetaobject`) and the drift detector. A single slide fully
 * determines its fields. Every field is always pushed (empty string clears) so
 * removing a title, CTA, or mobile banner propagates instead of leaving stale
 * values behind.
 */
export function buildBannerSlideFields(
  slide: BannerSlideData,
): { key: string; value: string }[] {
  return [
    { key: "title", value: slide.title ?? "" },
    { key: "subtitle", value: slide.subtitle ?? "" },
    { key: "desktop_banner", value: slide.desktop_banner?.fileId ?? "" },
    { key: "mobile_banner", value: slide.mobile_banner?.fileId ?? "" },
    { key: "cta_text", value: slide.cta_text ?? "" },
    { key: "cta_link", value: slide.cta_link ?? "" },
  ];
}

/**
 * Upsert a single banner slide metaobject
 */
export async function upsertBannerSlideMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  index: number,
  slide: BannerSlideData
): Promise<{ success: boolean; id?: string; error?: string }> {
  const installId = await getInstallId(shop);
  const handle = bannerSlideToHandle(shop, index, installId);

  const fields = buildBannerSlideFields(slide);

  console.log(`📦 Upserting banner slide metaobject: ${handle}`, {
    hasTitle: !!slide.title,
    hasSubtitle: !!slide.subtitle,
    hasDesktopBanner: !!slide.desktop_banner?.fileId,
    hasMobileBanner: !!slide.mobile_banner?.fileId,
    hasCta: !!slide.cta_text && !!slide.cta_link,
  });

  const result = await upsertMetaobject(admin, BANNER_SLIDE_TYPE, handle, fields);

  if (result.success) {
    console.log(`✅ Upserted banner slide metaobject: ${handle} -> ${result.id}`);
  } else {
    console.error(`❌ Failed to upsert banner slide metaobject: ${handle}`, result.error);
  }

  return result;
}

/**
 * Delete a banner slide metaobject
 */
export async function deleteBannerSlideMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  index: number
): Promise<{ success: boolean; error?: string }> {
  const installId = await getInstallId(shop);
  const handle = bannerSlideToHandle(shop, index, installId);
  console.log(`🗑️ Deleting banner slide metaobject: ${handle}`);
  return deleteMetaobjectByHandle(admin, BANNER_SLIDE_TYPE, handle);
}

// ==========================================
// SYNC FUNCTION
// ==========================================

/**
 * Sync all banner slides to metaobjects
 *
 * Creates/updates each slide as a separate metaobject and returns their GIDs.
 * Also cleans up any removed slides if previousCount is provided.
 *
 * @param admin - Shopify admin API context
 * @param shop - Shop domain
 * @param slides - Array of banner slide data
 * @param previousCount - Previous number of slides (for cleanup)
 * @returns Array of metaobject GIDs for the slides
 */
export async function syncBannerSlidesToMetaobjects(
  admin: AdminApiContext["admin"],
  shop: string,
  slides: BannerSlideData[],
  previousCount?: number
): Promise<{ success: boolean; slideIds: string[]; error?: string }> {
  const slideIds: string[] = [];

  // Create/update each slide
  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];

    // Skip slides without a desktop banner (required field)
    if (!slide.desktop_banner?.fileId) {
      console.warn(`⚠️ Skipping slide ${i} - no desktop banner`);
      continue;
    }

    const result = await upsertBannerSlideMetaobject(admin, shop, i, slide);
    if (result.success && result.id) {
      slideIds.push(result.id);
    } else {
      console.error(`❌ Failed to sync slide ${i}:`, result.error);
    }
  }

  // Delete any slides that were removed (if we know previous count)
  if (previousCount !== undefined && previousCount > slides.length) {
    console.log(`🧹 Cleaning up ${previousCount - slides.length} removed slides`);
    for (let i = slides.length; i < previousCount; i++) {
      const deleteResult = await deleteBannerSlideMetaobject(admin, shop, i);
      if (deleteResult.success) {
        console.log(`✅ Deleted old slide ${i}`);
      } else {
        console.warn(`⚠️ Failed to delete old slide ${i}:`, deleteResult.error);
      }
    }
  }

  console.log(`✅ Synced ${slideIds.length} banner slides to metaobjects`);
  return { success: true, slideIds };
}

// ==========================================
// FLASH SALE BANNER — single-slide singleton (v2)
// ==========================================

/**
 * Singleton handle for the shop's flash-sale banner. Same $app:portal_banner_slide
 * metaobject type as the indexed slideshow, but under a dedicated handle so
 * upserts don't clash with banner_slides[0..N].
 */
export function flashSaleBannerHandle(shop: string, installId: string = ""): string {
  const shopHandle = shop.replace(".myshopify.com", "");
  const suffix = installId ? `-${installId}` : "";
  return `${shopHandle}-flash-sale-banner${suffix}`;
}

/**
 * Upsert the singleton flash-sale banner metaobject. Returns the metaobject
 * GID — stored as a single metaobject_reference on the parent portal_modern.
 */
export async function upsertFlashSaleBannerMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  slide: BannerSlideData
): Promise<{ success: boolean; id?: string; error?: string }> {
  const installId = await getInstallId(shop);
  const handle = flashSaleBannerHandle(shop, installId);

  // Always push every field (empty string clears) — see upsertBannerSlideMetaobject.
  const fields: { key: string; value: string }[] = [
    { key: "title", value: slide.title ?? "" },
    { key: "subtitle", value: slide.subtitle ?? "" },
    { key: "desktop_banner", value: slide.desktop_banner?.fileId ?? "" },
    { key: "mobile_banner", value: slide.mobile_banner?.fileId ?? "" },
    { key: "cta_text", value: slide.cta_text ?? "" },
    { key: "cta_link", value: slide.cta_link ?? "" },
  ];

  console.log(`📦 Upserting flash-sale banner metaobject: ${handle}`, {
    hasTitle: !!slide.title,
    hasDesktopBanner: !!slide.desktop_banner?.fileId,
    hasMobileBanner: !!slide.mobile_banner?.fileId,
    hasCta: !!slide.cta_text && !!slide.cta_link,
  });

  const result = await upsertMetaobject(admin, BANNER_SLIDE_TYPE, handle, fields);
  if (result.success) {
    console.log(`✅ Upserted flash-sale banner: ${handle} -> ${result.id}`);
  } else {
    console.error(`❌ Failed to upsert flash-sale banner: ${handle}`, result.error);
  }
  return result;
}

/**
 * Delete the singleton flash-sale banner metaobject. Best-effort — missing
 * handles are not treated as errors.
 */
export async function deleteFlashSaleBannerMetaobject(
  admin: AdminApiContext["admin"],
  shop: string
): Promise<{ success: boolean; error?: string }> {
  const installId = await getInstallId(shop);
  const handle = flashSaleBannerHandle(shop, installId);
  console.log(`🗑️ Deleting flash-sale banner metaobject: ${handle}`);
  return deleteMetaobjectByHandle(admin, BANNER_SLIDE_TYPE, handle);
}

/**
 * Delete all banner slides for a shop
 *
 * @param admin - Shopify admin API context
 * @param shop - Shop domain
 * @param count - Number of slides to delete
 */
export async function deleteAllBannerSlides(
  admin: AdminApiContext["admin"],
  shop: string,
  count: number
): Promise<{ success: boolean; error?: string }> {
  console.log(`🗑️ Deleting all ${count} banner slides for ${shop}`);

  for (let i = 0; i < count; i++) {
    await deleteBannerSlideMetaobject(admin, shop, i);
  }

  return { success: true };
}
