/**
 * Portal Metaobject Service
 *
 * Manages portal settings via Shopify Metaobjects for Liquid/Storefront access.
 * Database remains the source of truth - metaobjects are synced one-way (DB → Metaobject).
 *
 * Uses global metaobject utilities from app/utils/shopify-metaobject.server.ts
 */

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import { eq } from "drizzle-orm";
import { db } from "../db.server";
import { settingsTable } from "../../drizzle/schema";
import {
  type MetaobjectFieldDefinition,
  type MetaobjectFieldType,
  metaobjectDefinitionExists,
  getMetaobjectDefinition,
  createMetaobjectDefinition as createDefinition,
  addFieldsToDefinition,
  removeFieldsFromDefinition,
  updateDefinitionCapabilities,
  getMetaobjectByHandle,
  upsertMetaobject,
  deleteMetaobjectByHandle,
  toMetaobjectValue,
  fromMetaobjectValue,
} from "../utils/shopify-metaobject.server";

// Re-export types for convenience
export type { MetaobjectFieldDefinition, MetaobjectFieldType };

// ==========================================
// TYPES
// ==========================================

export interface TemplateMetaobjectConfig {
  type: string;
  name: string;
  fields: MetaobjectFieldDefinition[];
  defaults: Record<string, any>;
}

// ==========================================
// TEMPLATE METAOBJECT CONFIGURATIONS
// ==========================================

/**
 * Modern template metaobject field definitions
 *
 * Uses JSON fields to group related settings and stay under Shopify's 40-field limit.
 * Fields will be added incrementally as tabs are defined.
 */
const MODERN_FIELDS: MetaobjectFieldDefinition[] = [
  // ===================
  // GLOBAL TAB SETTINGS
  // ===================

  // Fonts - stored as JSON { body_font, header_font }
  { key: "fonts", name: "Fonts", type: "json", description: "Font settings: body_font, header_font" },

  // Colors - stored as JSON { primary_brand_color, primary_button_color, primary_button_text_color }
  { key: "colors", name: "Colors", type: "json", description: "Color settings: primary_brand_color, primary_button_color, primary_button_text_color" },

  // Announcement Bar - stored as JSON { background_color, text_color, text, show }
  { key: "announcement_bar", name: "Announcement Bar", type: "json", description: "Announcement settings: background_color, text_color, text, show" },

  // Header Logo - file reference (image)
  { key: "header_logo", name: "Header Logo", type: "file_reference", description: "Logo image for portal header" },

  // Nav visibility - JSON object of per-tab booleans
  { key: "nav_visibility", name: "Nav Visibility", type: "json", description: "Per-tab visibility flags: shop, subscriptions_orders, all_bundles, all_subscriptions, flash_sale" },

  // =================
  // SHOP TAB SETTINGS (renamed from Dashboard in v2)
  // =================

  // Special Discount Code - single JSON object (was an array in v1)
  // { name, badge_text, expires_on, title_callout, subtitle, discount_code } or null
  { key: "special_discount_code", name: "Special Discount Code", type: "json", description: "Single discount code object surfaced on the portal" },

  // Promo Banner - single file reference (was list in v1)
  { key: "promo_banner", name: "Promo Banner", type: "file_reference", description: "Single promotional banner image" },

  // Trending Now Collection - collection reference
  { key: "trending_now", name: "Trending Now Collection", type: "collection_reference", description: "Collection shown as the featured products carousel" },

  // Banner Slides - list of metaobject references
  { key: "banner_slides", name: "Banner Slides", type: "list.metaobject_reference", description: "Banner slides for the slideshow" },

  // Flash Sale Banner - single metaobject reference. Reuses $app:portal_banner_slide.
  { key: "flash_sale_banner", name: "Flash Sale Banner", type: "metaobject_reference", description: "Single banner slide wired to a flash-sale landing page" },

  // ===================
  // WIDGET TAB SETTINGS
  // ===================

  // Widget Settings - stored as JSON { group_bundle_variants, direct_checkout, theme }
  { key: "widget_settings", name: "Widget Settings", type: "json", description: "Purchase options widget settings: group_bundle_variants, direct_checkout, theme" },
];

const MODERN_DEFAULTS: Record<string, any> = {
  // Global Tab
  fonts: {
    body_font: "Inter",
    header_font: "Inter",
  },
  colors: {
    primary_brand_color: "#041101",
    primary_button_color: "#041101",
    primary_button_text_color: "#ffffff",
  },
  announcement_bar: {
    background_color: "#bafb6d",
    text_color: "#041101",
    text: "Welcome to your customer portal!",
    show: false,
  },
  header_logo: null,
  nav_visibility: {
    shop: true,
    subscriptions_orders: true,
    all_bundles: true,
    all_subscriptions: true,
    flash_sale: false,
  },

  // Shop Tab (renamed from Dashboard in v2)
  special_discount_code: null, // Single { name, badge_text, expires_on, title_callout, subtitle, discount_code }
  promo_banner: null, // Single file reference (MediaImage GID)
  trending_now: null, // Collection GID
  banner_slides: [], // Array of metaobject GIDs for banner slides
  flash_sale_banner: null, // Single banner_slide metaobject GID

  // Widget Tab
  widget_settings: {
    group_bundle_variants: false,
    direct_checkout: false,
    theme: {
      colors: { primary: "#0f172a", subscriptionAccent: "#7c3aed", savings: "#16a34a" },
      surfaces: { widgetBackground: "#ffffff", mutedSurface: "#f8fafc", inputBackground: "#ffffff" },
      borders: { default: "#e2e8f0", strong: "#0f172a" },
      text: { primary: "#0f172a", secondary: "#64748b", muted: "#94a3b8" },
      shape: { radius: 12 },
      chrome: { borderVisible: true, borderColor: "#e2e8f0", shadow: "subtle" },
      components: { ctaButton: "solid", discountBadge: "filled", selectedCardState: "border-and-fill", tabStyle: "pill" },
    },
  },
};

// ==========================================
// TEMPLATE REGISTRY
// ==========================================

// To add a new template, add its config here with fields (max 40) and defaults
// See .claude/ADDING-NEW-PORTAL-TEMPLATES.md for detailed instructions
export const TEMPLATE_METAOBJECT_CONFIGS: Record<string, TemplateMetaobjectConfig> = {
  modern: {
    type: "$app:portal_modern",
    name: "Portal Settings - Modern",
    fields: MODERN_FIELDS,
    defaults: MODERN_DEFAULTS,
  },
};

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

/**
 * Convert shop domain to metaobject handle
 */
export function shopToHandle(shop: string, installId: string = ""): string {
  const base = shop.replace(".myshopify.com", "");
  const suffix = installId ? `-${installId}` : "";
  return `${base}${suffix}`;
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

/**
 * Get template config by key
 */
export function getTemplateConfig(templateKey: string): TemplateMetaobjectConfig | null {
  return TEMPLATE_METAOBJECT_CONFIGS[templateKey] || null;
}

/**
 * Get all available template keys
 */
export function getAllTemplateKeys(): string[] {
  return Object.keys(TEMPLATE_METAOBJECT_CONFIGS);
}

// ==========================================
// METAOBJECT DEFINITION FUNCTIONS
// ==========================================

/**
 * Check if metaobject definition exists
 */
export async function checkMetaobjectDefinitionExists(
  admin: AdminApiContext["admin"],
  type: string
): Promise<boolean> {
  const { exists } = await metaobjectDefinitionExists(admin, type);
  return exists;
}

/**
 * Validate which metaobject definitions exist
 */
export async function validateMetaobjectDefinitions(
  admin: AdminApiContext["admin"]
): Promise<{ valid: boolean; missing: string[]; existing: string[] }> {
  const missing: string[] = [];
  const existing: string[] = [];

  for (const [templateKey, config] of Object.entries(TEMPLATE_METAOBJECT_CONFIGS)) {
    const { exists } = await metaobjectDefinitionExists(admin, config.type);
    if (exists) {
      existing.push(templateKey);
    } else {
      missing.push(templateKey);
    }
  }

  return {
    valid: missing.length === 0,
    missing,
    existing,
  };
}

/**
 * Create metaobject definition for a specific template
 */
export async function createMetaobjectDefinition(
  admin: AdminApiContext["admin"],
  templateKey: string
): Promise<{ success: boolean; id?: string; error?: string }> {
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) {
    return { success: false, error: `Unknown template: ${templateKey}` };
  }

  return createDefinition(admin, {
    type: config.type,
    name: config.name,
    access: {
      admin: "MERCHANT_READ",
      storefront: "PUBLIC_READ",
    },
    capabilities: {
      publishable: { enabled: true },
    },
    fieldDefinitions: config.fields,
  });
}

/**
 * Add fields to template metaobject definition
 */
export async function addFieldsToTemplateDefinition(
  admin: AdminApiContext["admin"],
  templateKey: string,
  fields: MetaobjectFieldDefinition[]
): Promise<{ success: boolean; error?: string }> {
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) {
    return { success: false, error: `Unknown template: ${templateKey}` };
  }

  return addFieldsToDefinition(admin, config.type, fields);
}

/**
 * Remove fields from template metaobject definition
 */
export async function removeFieldsFromTemplateDefinition(
  admin: AdminApiContext["admin"],
  templateKey: string,
  fieldKeys: string[]
): Promise<{ success: boolean; error?: string }> {
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) {
    return { success: false, error: `Unknown template: ${templateKey}` };
  }

  return removeFieldsFromDefinition(admin, config.type, fieldKeys);
}

/**
 * Create all metaobject definitions
 */
export async function createAllMetaobjectDefinitions(
  admin: AdminApiContext["admin"]
): Promise<{ success: boolean; results: Record<string, { success: boolean; error?: string }> }> {
  const results: Record<string, { success: boolean; error?: string }> = {};
  let allSuccess = true;

  for (const templateKey of Object.keys(TEMPLATE_METAOBJECT_CONFIGS)) {
    const result = await createMetaobjectDefinition(admin, templateKey);
    results[templateKey] = { success: result.success, error: result.error };
    if (!result.success && result.error !== "Definition already exists") {
      allSuccess = false;
    }
  }

  return { success: allSuccess, results };
}

// ==========================================
// METAOBJECT INSTANCE FUNCTIONS
// ==========================================

/**
 * Get metaobject instance by handle and type
 */
export async function getTemplateSettingsMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  templateKey: string
): Promise<Record<string, any> | null> {
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) return null;

  const installId = await getInstallId(shop);
  const handle = shopToHandle(shop, installId);
  const metaobject = await getMetaobjectByHandle(admin, config.type, handle);

  if (!metaobject) return null;

  // Convert fields to typed values
  const settings: Record<string, any> = {
    _metaobject_id: metaobject.id,
  };

  for (const fieldDef of config.fields) {
    const rawValue = metaobject.fields[fieldDef.key];
    settings[fieldDef.key] = fromMetaobjectValue(rawValue, fieldDef.type);
  }

  return settings;
}

/**
 * Create or update metaobject instance with settings
 */
/**
 * Pure builder for a portal template-settings metaobject field array. Shared by
 * the writer (`upsertTemplateSettingsMetaobject`) and the drift detector. Fully
 * determined by the template `config` and the flattened `settings` — no GID/DB
 * inputs (caller pre-resolves banner GIDs into `settings` before calling).
 */
export function buildTemplateSettingsFields(
  config: TemplateMetaobjectConfig,
  settings: Record<string, any>,
): { key: string; value: string }[] {
  const fields: { key: string; value: string }[] = [];

  for (const fieldDef of config.fields) {
    let value = settings[fieldDef.key];

    // Use default if not provided
    if (value === undefined) {
      value = config.defaults[fieldDef.key];
    }

    // Reference-type fields: always push (empty string / empty array clears).
    // Skipping here would leave stale values in the metaobject when a merchant
    // removes a previously-set image/product/collection/etc.

    if (fieldDef.type === "file_reference") {
      const fileId = typeof value === "object" ? value?.fileId : value;
      fields.push({ key: fieldDef.key, value: fileId || "" });
      continue;
    }

    if (fieldDef.type === "list.file_reference") {
      const fileIds = Array.isArray(value)
        ? value
            .map((item: any) => (typeof item === "object" ? item?.fileId : item))
            .filter(Boolean)
        : [];
      fields.push({ key: fieldDef.key, value: JSON.stringify(fileIds) });
      continue;
    }

    if (fieldDef.type === "list.metaobject_reference") {
      const gids = Array.isArray(value)
        ? value.filter((item: any) => typeof item === "string" && item.startsWith("gid://"))
        : [];
      fields.push({ key: fieldDef.key, value: JSON.stringify(gids) });
      continue;
    }

    if (fieldDef.type === "collection_reference") {
      const collectionId = typeof value === "object" ? value?.id : value;
      fields.push({ key: fieldDef.key, value: collectionId || "" });
      continue;
    }

    if (fieldDef.type === "product_reference") {
      const productId = typeof value === "object" ? value?.id : value;
      fields.push({ key: fieldDef.key, value: productId || "" });
      continue;
    }

    if (fieldDef.type === "metaobject_reference") {
      const metaobjectId = typeof value === "object" ? value?.id : value;
      fields.push({ key: fieldDef.key, value: metaobjectId || "" });
      continue;
    }

    const stringValue = toMetaobjectValue(value, fieldDef.type);
    fields.push({ key: fieldDef.key, value: stringValue });
  }

  return fields;
}

export async function upsertTemplateSettingsMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  templateKey: string,
  settings: Record<string, any>
): Promise<{ success: boolean; id?: string; error?: string }> {
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) {
    return { success: false, error: `Unknown template: ${templateKey}` };
  }

  const installId = await getInstallId(shop);
  const handle = shopToHandle(shop, installId);

  const fields = buildTemplateSettingsFields(config, settings);

  console.log(`📦 Upserting metaobject for ${shop} (${templateKey}):`, {
    type: config.type,
    handle,
    fields: fields.map(f => ({ key: f.key, valueLength: f.value?.length })),
  });

  const result = await upsertMetaobject(admin, config.type, handle, fields);

  if (result.success) {
    console.log(`✅ Upserted metaobject for ${shop} (${templateKey}): ${result.id}`);
    return result;
  }

  // If upsert failed due to invalid reference fields (stale GIDs from reinstall),
  // strip the offending fields and retry
  const referenceFieldTypes = ["metaobject_reference", "list.metaobject_reference", "collection_reference", "product_reference", "file_reference", "list.file_reference"];
  const referenceFieldKeys = new Set(
    config.fields.filter(f => referenceFieldTypes.includes(f.type)).map(f => f.key)
  );
  const hasReferenceFields = fields.some(f => referenceFieldKeys.has(f.key));

  if (hasReferenceFields && result.error?.includes("INVALID")) {
    const strippedKeys = fields.filter(f => referenceFieldKeys.has(f.key)).map(f => f.key);
    console.warn(`⚠️ Retrying metaobject upsert for ${shop} without reference fields (${strippedKeys.join(", ")})...`);
    const fieldsWithoutRefs = fields.filter(f => !referenceFieldKeys.has(f.key));
    const retryResult = await upsertMetaobject(admin, config.type, handle, fieldsWithoutRefs);
    if (retryResult.success) {
      console.log(`✅ Upserted metaobject for ${shop} (${templateKey}) on retry (stripped: ${strippedKeys.join(", ")}): ${retryResult.id}`);
    } else {
      console.error(`❌ Failed to upsert metaobject for ${shop} (${templateKey}) even after stripping references:`, retryResult.error);
    }
    return retryResult;
  }

  console.error(`❌ Failed to upsert metaobject for ${shop} (${templateKey}):`, result.error);
  return result;
}

/**
 * Delete metaobject instance
 */
export async function deleteTemplateSettingsMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  templateKey: string
): Promise<{ success: boolean; error?: string }> {
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) {
    return { success: false, error: `Unknown template: ${templateKey}` };
  }

  const installId = await getInstallId(shop);
  const handle = shopToHandle(shop, installId);
  return deleteMetaobjectByHandle(admin, config.type, handle);
}

// ==========================================
// SYNC FUNCTIONS
// ==========================================

/**
 * Sync database settings to metaobject (one-way: DB → Metaobject)
 */
export async function syncSettingsToMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  templateKey: string,
  dbSettings: Record<string, any>
): Promise<{ success: boolean; error?: string }> {
  // First ensure the definition exists
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) {
    return { success: false, error: `Unknown template: ${templateKey}` };
  }

  const definitionExists = await checkMetaobjectDefinitionExists(admin, config.type);
  if (!definitionExists) {
    // Try to create it
    const createResult = await createMetaobjectDefinition(admin, templateKey);
    if (!createResult.success && createResult.error !== "Definition already exists") {
      return { success: false, error: `Failed to create definition: ${createResult.error}` };
    }
  }

  // Now upsert the instance
  return upsertTemplateSettingsMetaobject(admin, shop, templateKey, dbSettings);
}

/**
 * Flatten component settings to single object
 * Converts: { global: { show_announcement: true }, cart: { cart_title: "Cart" } }
 * To: { show_announcement: true, cart_title: "Cart" }
 */
export function flattenComponentSettings(componentSettings: Record<string, any> | null): Record<string, any> {
  if (!componentSettings) return {};

  const flattened: Record<string, any> = {};

  for (const [component, settings] of Object.entries(componentSettings)) {
    if (typeof settings === "object" && settings !== null) {
      Object.assign(flattened, settings);
    }
  }

  return flattened;
}

/**
 * Unflatten settings back to component structure
 * This is useful when converting metaobject settings back to DB format
 *
 * With the new JSON-based field structure, most settings are already grouped.
 * This function maps metaobject fields to their respective components.
 */
export function unflattenToComponentSettings(
  flatSettings: Record<string, any>,
  templateKey: string
): Record<string, any> {
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) return {};

  // Map field keys to components
  // Global tab fields go to 'global' component
  const fieldToComponent: Record<string, string> = {
    // Global tab
    fonts: "global",
    colors: "global",
    announcement_bar: "global",
    header_logo: "global",
    nav_visibility: "global",
    // Shop tab (renamed from dashboard in v2)
    special_discount_code: "shop",
    promo_banner: "shop",
    trending_now: "shop",
    banner_slides: "shop",
    flash_sale_banner: "shop",
    // Widget tab
    widget_settings: "widget",
  };

  const result: Record<string, Record<string, any>> = {
    global: {},
    shop: {},
    drawer: {},
    cart: {},
  };

  for (const [key, value] of Object.entries(flatSettings)) {
    if (key.startsWith("_")) continue; // Skip internal keys

    const component = fieldToComponent[key] || "global";
    result[component][key] = value;
  }

  return result;
}

// ==========================================
// INTERNAL TYPE QUERY FUNCTIONS
// ==========================================

/**
 * Get the internal metaobject type name from Shopify
 *
 * App-owned metaobjects use $app:type_name format when creating,
 * but internally Shopify stores them as app--{app_id}--type_name.
 * This function queries the actual internal type for use in Liquid templates.
 */
export async function getInternalMetaobjectType(
  admin: AdminApiContext["admin"],
  appType: string
): Promise<string | null> {
  const response = await admin.graphql(`
    query getMetaobjectDefinition($type: String!) {
      metaobjectDefinitionByType(type: $type) {
        id
        type
      }
    }
  `, {
    variables: { type: appType },
  });

  const { data, errors } = await response.json() as {
    data?: { metaobjectDefinitionByType?: { id: string; type: string } };
    errors?: any[];
  };

  if (errors?.length || !data?.metaobjectDefinitionByType) {
    console.error("❌ Failed to get internal metaobject type:", errors);
    return null;
  }

  return data.metaobjectDefinitionByType.type;
}

// ==========================================
// DEFINITION SYNC FUNCTIONS
// ==========================================

/**
 * Sync metaobject definition fields with current config
 * - Creates definition if it doesn't exist
 * - Adds new fields that exist in config but not in Shopify
 * - Removes fields that exist in Shopify but not in config
 * - Returns the internal type for storage in DB
 */
export async function syncMetaobjectDefinition(
  admin: AdminApiContext["admin"],
  templateKey: string
): Promise<{ success: boolean; created?: boolean; added?: string[]; removed?: string[]; internalType?: string; error?: string }> {
  const config = TEMPLATE_METAOBJECT_CONFIGS[templateKey];
  if (!config) {
    return { success: false, error: `Unknown template: ${templateKey}` };
  }

  // Check if definition exists
  const existingDef = await getMetaobjectDefinition(admin, config.type);

  if (!existingDef) {
    // Create new definition
    const createResult = await createMetaobjectDefinition(admin, templateKey);
    if (createResult.success) {
      console.log(`✅ Created metaobject definition for ${templateKey}`);
      // Get the internal type after creation
      const internalType = await getInternalMetaobjectType(admin, config.type);
      return { success: true, created: true, internalType: internalType || undefined };
    }
    return { success: false, error: createResult.error };
  }

  // Definition exists - ensure capabilities are set (publishable: enabled)
  const capabilitiesResult = await updateDefinitionCapabilities(admin, config.type, {
    publishable: { enabled: true },
  });
  if (capabilitiesResult.success) {
    console.log(`✅ Ensured publishable capability for ${templateKey}`);
  } else {
    console.error(`❌ Failed to update capabilities for ${templateKey}: ${capabilitiesResult.error}`);
  }

  // Check for field differences
  const existingFieldKeys = new Set(existingDef.fieldDefinitions.map(f => f.key));
  const configFieldKeys = new Set(config.fields.map(f => f.key));

  // Find fields to add (in config but not in Shopify)
  const fieldsToAdd = config.fields.filter(f => !existingFieldKeys.has(f.key));

  // Find fields to remove (in Shopify but not in config)
  const keysToRemove = [...existingFieldKeys].filter(key => !configFieldKeys.has(key));

  const added: string[] = [];
  const removed: string[] = [];

  // Add new fields
  if (fieldsToAdd.length > 0) {
    const addResult = await addFieldsToDefinition(admin, config.type, fieldsToAdd);
    if (addResult.success) {
      added.push(...fieldsToAdd.map(f => f.key));
      console.log(`✅ Added fields to ${templateKey}: ${added.join(", ")}`);
    } else {
      console.error(`❌ Failed to add fields to ${templateKey}: ${addResult.error}`);
    }
  }

  // Remove obsolete fields
  if (keysToRemove.length > 0) {
    const removeResult = await removeFieldsFromDefinition(admin, config.type, keysToRemove);
    if (removeResult.success) {
      removed.push(...keysToRemove);
      console.log(`✅ Removed fields from ${templateKey}: ${removed.join(", ")}`);
    } else {
      console.error(`❌ Failed to remove fields from ${templateKey}: ${removeResult.error}`);
    }
  }

  const hasChanges = added.length > 0 || removed.length > 0;
  if (!hasChanges) {
    console.log(`✅ Metaobject definition for ${templateKey} is up to date`);
  }

  // Get the internal type for storage in DB
  const internalType = await getInternalMetaobjectType(admin, config.type);

  return { success: true, added, removed, internalType: internalType || undefined };
}

/**
 * Sync all template metaobject definitions
 * Call this on app load to ensure definitions are up to date
 */
export async function syncAllMetaobjectDefinitions(
  admin: AdminApiContext["admin"]
): Promise<{ success: boolean; results: Record<string, any> }> {
  const results: Record<string, any> = {};
  let allSuccess = true;

  for (const templateKey of Object.keys(TEMPLATE_METAOBJECT_CONFIGS)) {
    try {
      const result = await syncMetaobjectDefinition(admin, templateKey);
      results[templateKey] = result;
      if (!result.success) {
        allSuccess = false;
      }
    } catch (error) {
      results[templateKey] = { success: false, error: String(error) };
      allSuccess = false;
    }
  }

  return { success: allSuccess, results };
}
