/**
 * Centralized Brand Settings Sync
 *
 * Syncs brand settings (logo, colors) to all 3 storage locations:
 * 1. shop_portal_settings.custom_settings (Portal DB)
 * 2. Shopify Metaobject (for Liquid templates)
 * 3. settings.brand_settings (for email templates)
 *
 * Logo semantics:
 *   logoUrl === undefined → leave the existing logo untouched
 *   logoUrl === null      → explicitly clear the logo
 *   logoUrl === string    → set the logo to this URL
 */

import { db } from "../db.server";
import { shopPortalSettingsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { syncSettingsToMetaobject, flattenComponentSettings } from "../services/portal-metaobject.server";
import { getShopSettings, createOrUpdateShopSettings } from "../models/Subscribe.server";

interface BrandData {
  logoUrl?: string | null;
  logoFileId?: string;
  primaryColor?: string;
  secondaryColor?: string;
}

export interface SyncBrandResult {
  success: boolean;
  error?: string;
  details: {
    portalSettings: boolean;
    metaobject: boolean;
    emailSettings: boolean;
  };
  partialFailures: string[];
}

export async function syncBrandSettings(
  admin: any,
  shop: string,
  brandData: BrandData,
): Promise<SyncBrandResult> {
  const details = {
    portalSettings: false,
    metaobject: false,
    emailSettings: false,
  };

  try {
    const [currentPortalSettings] = await db
      .select({ custom_settings: shopPortalSettingsTable.custom_settings })
      .from(shopPortalSettingsTable)
      .where(eq(shopPortalSettingsTable.shop, shop))
      .limit(1);

    const currentSettings = (currentPortalSettings?.custom_settings || {}) as Record<string, any>;

    const updatedPortalSettings = {
      ...currentSettings,
      global: {
        ...(currentSettings.global || {}),
        // Logo: undefined = don't touch, null = clear, string = set.
        ...(brandData.logoUrl !== undefined && {
          header_logo:
            brandData.logoUrl === null
              ? null
              : { url: brandData.logoUrl, fileId: brandData.logoFileId },
        }),
        ...((brandData.primaryColor !== undefined || brandData.secondaryColor !== undefined) && {
          colors: {
            ...(currentSettings.global?.colors || {}),
            ...(brandData.primaryColor !== undefined && {
              primary_brand_color: brandData.primaryColor,
              primary_button_color: brandData.primaryColor,
            }),
            ...(brandData.secondaryColor !== undefined && {
              secondary_color: brandData.secondaryColor,
            }),
          },
        }),
      },
    };

    try {
      if (currentPortalSettings) {
        await db
          .update(shopPortalSettingsTable)
          .set({
            custom_settings: updatedPortalSettings,
            updated_at: new Date(),
          })
          .where(eq(shopPortalSettingsTable.shop, shop));
      } else {
        await db
          .insert(shopPortalSettingsTable)
          .values({
            shop,
            custom_settings: updatedPortalSettings,
            is_enabled: true,
          });
      }
      details.portalSettings = true;
    } catch (portalError) {
      console.error(`[brand-sync] portal_settings write failed for ${shop}:`, portalError);
    }

    try {
      const flatSettings = flattenComponentSettings(updatedPortalSettings);
      await syncSettingsToMetaobject(admin, shop, "modern", flatSettings);
      details.metaobject = true;
    } catch (syncError) {
      console.error(`[brand-sync] metaobject sync failed for ${shop}:`, syncError);
    }

    try {
      const currentShopSettings = await getShopSettings(shop);
      const existingBrand = (currentShopSettings?.brand_settings as Record<string, any>) || {};

      const updatedBrandSettings: Record<string, any> = {
        ...existingBrand,
        updated_at: new Date().toISOString(),
      };

      if (brandData.logoUrl !== undefined) {
        updatedBrandSettings.brand_logo_url = brandData.logoUrl || "";
      }
      if (brandData.primaryColor !== undefined) {
        updatedBrandSettings.brand_primary_color = brandData.primaryColor;
      }
      if (brandData.secondaryColor !== undefined) {
        updatedBrandSettings.brand_secondary_color = brandData.secondaryColor;
      }

      await createOrUpdateShopSettings(shop, {
        brand_settings: updatedBrandSettings,
      });
      details.emailSettings = true;
    } catch (brandError) {
      console.error(`[brand-sync] email brand_settings write failed for ${shop}:`, brandError);
    }

    const partialFailures: string[] = [];
    if (!details.portalSettings) partialFailures.push("portal_settings");
    if (!details.metaobject) partialFailures.push("metaobject");
    if (!details.emailSettings) partialFailures.push("email_brand_settings");

    // Consider the sync successful if portal DB landed — it's the canonical source.
    // Metaobject/email failures are surfaced via partialFailures so the caller can warn.
    const success = details.portalSettings;

    return {
      success,
      details,
      partialFailures,
      ...(success ? {} : { error: "Failed to save to portal settings" }),
    };
  } catch (error: any) {
    console.error(`[brand-sync] unexpected error for ${shop}:`, error);
    return {
      success: false,
      error: error.message,
      details,
      partialFailures: ["portal_settings", "metaobject", "email_brand_settings"],
    };
  }
}
