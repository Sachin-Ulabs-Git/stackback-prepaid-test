/**
 * Bundle Metaobject Service
 *
 * Manages bundle plans via Shopify Metaobjects for theme block selection.
 * Database remains the source of truth - metaobjects are synced one-way (DB → Metaobject).
 *
 * This enables themes to use metaobject pickers to select bundles directly,
 * instead of having to map products and extract metafields.
 *
 * NESTED METAOBJECTS (shares plan_option with subscribe):
 * - bundle: Main bundle metaobject
 * - plan_option: Shared plan options (same metaobject type as subscribe)
 *
 * Uses global metaobject utilities from app/utils/shopify-metaobject.server.ts
 */

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import { and, eq } from "drizzle-orm";
import { db } from "../db.server";
import { settingsTable, bundleTable, bundleProductTable, bundlePlanOptionTable } from "../../drizzle/schema";
import {
  type MetaobjectFieldDefinition,
  type MetaobjectFieldType,
  getMetaobjectDefinition,
  createMetaobjectDefinition as createDefinition,
  addFieldsToDefinition,
  removeFieldsFromDefinition,
  updateDefinitionCapabilities,
  getMetaobjectByHandle,
  upsertMetaobject,
  deleteMetaobjectByHandle,
  fromMetaobjectValue,
  addVariantPurchaseOption,
  batchAddVariantPurchaseOptions,
} from "../utils/shopify-metaobject.server";
// Import shared plan option functions from subscribe service
import {
  PLAN_OPTION_METAOBJECT_CONFIG,
  planOptionToHandle,
  syncPlanOptionMetaobjectDefinition,
  upsertPlanOptionMetaobject,
  deletePlanOptionMetaobject,
  getInternalPlanOptionType,
} from "./subscribe-metaobject.server";

// Re-export types for convenience
export type { MetaobjectFieldDefinition, MetaobjectFieldType };

// ==========================================
// TYPES
// ==========================================

export interface MetaobjectConfig {
  type: string;
  name: string;
  fields: MetaobjectFieldDefinition[];
}

export interface BundlePlanOptionForMetaobject {
  optionCode: number;
  title: string;
  planFreq: { value: number; unit: string } | null;
  planDuration: number | null;
  discount: { type: string; value: number } | null;
  plan_type: boolean; // false = fixed, true = customer choice
  subtype: string | null; // prepaid, pay_as_you_go, both
  subtype_config: Record<string, any> | null;
  tag: { label: string; color: string } | null;
  freebies: Array<{
    nthOrder: number;
    productId: string;
    variantId: string;
    productTitle?: string;
    productHandle?: string;
    productImage?: string;
  }> | null;
  image: { url: string; fileId: string } | null;
  // Custom-checkout adapter: per-option subscription discount record
  // { id, code, title, method, type, value, createdAt } | null.
  dummy_discount?: any;
}

export interface BundleForMetaobject {
  id: number;
  title: string;
  internal_title: string | null;
  bundle_type: string;
  bundle_code: number | null;
  bundle_config: Record<string, any> | null;
  active: boolean;
  show_on_pdp: boolean;
  is_flash_sale_bundle: boolean;
  shopify_selling_plan_group_id: string | null;
  // Shipping data — resolved from settings and bundle-level overrides.
  shipping_type?: string; // "sync" | "static" | "free"
  shipping_countries?: Array<{
    code: string;
    name: string;
    provinces?: Array<{ code: string; name: string }>;
  }>;
  // Effective static rates (shop library merged with bundle-level price overrides).
  // Populated only when shipping_type === "static"; empty array otherwise.
  // Array order = evaluation priority (first match wins).
  shipping_static_rates?: Array<{
    id: string;
    name: string;
    price: number;
    conditions: {
      states?: Record<string, string[]>;
      zip_patterns?: string[];
      min_value?: number;
      max_value?: number;
    };
    // Custom-checkout adapter: the shared shipping product's variant for this rate.
    variantId?: string | null;
  }>;
  products: Array<{
    productId: string;
    productVariantId: string;
    quantity: number;
    required: boolean;
    group: string | null;
    display_only?: boolean;
    // Custom-checkout adapter: this member's variant in the bundle dummy product.
    dummy_variant_id?: string | null;
  }>;
  options: BundlePlanOptionForMetaobject[];
  // Custom-checkout adapter: bundle-level dummy product + discount record.
  dummy_product_id?: string | null;
  dummy_discount?: any;
  // Custom-checkout adapter on/off switch (embedded in bundle_config). Default true.
  custom_checkout_active?: boolean;
}

// ==========================================
// BUNDLE METAOBJECT CONFIGURATION
// ==========================================

// Note: Plan options use the shared PLAN_OPTION_METAOBJECT_CONFIG from subscribe-metaobject.server.ts

/**
 * Bundle plan metaobject base field definitions (without plan_options - added dynamically)
 * Plan options field is added with proper validation after plan_option definition exists
 */
const BUNDLE_BASE_FIELDS: MetaobjectFieldDefinition[] = [
  // Core identification
  { key: "bundle_code", name: "Bundle Code", type: "number_integer", description: "Unique bundle code for cart transform matching" },
  { key: "bundle_id", name: "Bundle ID", type: "number_integer", description: "Database bundle ID for reference" },
  { key: "title", name: "Title", type: "single_line_text_field", description: "Display title for the bundle" },
  { key: "internal_title", name: "Internal Title", type: "single_line_text_field", description: "Internal reference name" },

  // Bundle type and status
  { key: "bundle_type", name: "Bundle Type", type: "single_line_text_field", description: "fixed or mix_and_match" },
  { key: "active", name: "Active", type: "boolean", description: "Is bundle currently active" },
  { key: "show_on_pdp", name: "Show on PDP", type: "boolean", description: "Show bundle on product detail pages" },
  { key: "is_flash_sale_bundle", name: "Is Flash Sale Bundle", type: "boolean", description: "When true, this bundle is only surfaced inside flash-sale landing pages and filtered out of regular bundle lists" },

  // Variants - list of variant references for theme access (supports multiple variants of same product)
  { key: "variants", name: "Variants", type: "list.variant_reference", description: "Product variants in this bundle" },

  // Products JSON - detailed product info including variants and quantities
  { key: "products_json", name: "Products JSON", type: "json", description: "Detailed product info: variantId, quantity, required, group" },

  // Configuration
  { key: "bundle_config", name: "Bundle Config", type: "json", description: "Pricing config: pricing_type, static_price, percentage_off, min_products, max_products, tiers" },

  // Shopify integration
  { key: "selling_plan_group_id", name: "Selling Plan Group ID", type: "single_line_text_field", description: "Shopify selling plan group ID" },

  // Shipping
  { key: "shipping_type", name: "Shipping Type", type: "single_line_text_field", description: "Shipping mode: sync, static, or free" },
  { key: "shipping_zones", name: "Shipping Zones", type: "json", description: "Available countries and provinces. Populated for sync and static modes, empty for free." },
  { key: "shipping_static_rates", name: "Shipping Static Rates", type: "json", description: "Effective static rates (shop library with bundle-level price overrides applied). Array order = evaluation priority." },

  // Custom-checkout adapter state lives INSIDE existing JSON fields (no new Shopify metaobject fields):
  //   - bundle.bundle_config.dummy_product_id      : bundle-level dummy product GID
  //   - bundle.bundle_config.dummy_discount        : bundle-level Shopify discount record
  //   - bundle.bundle_config.option_discounts[code]: per-option Shopify discount records
  //   - bundle.products_json[*].dummy_variant_id   : per-member dummy variant GID
  // This mirrors the single-product pattern (subscribe.products_json[*].dummyVariants).
];

/**
 * Get bundle fields with plan_options validation
 * The plan_options field requires the plan option definition ID for validation
 */
function getBundleFieldsWithValidation(planOptionDefinitionId: string): MetaobjectFieldDefinition[] {
  return [
    ...BUNDLE_BASE_FIELDS,
    // Plan options - nested metaobject references with validation
    {
      key: "plan_options",
      name: "Plan Options",
      type: "list.metaobject_reference",
      description: "Bundle subscription plan options",
      validations: [
        { name: "metaobject_definition_id", value: planOptionDefinitionId }
      ]
    },
  ];
}

export const BUNDLE_METAOBJECT_CONFIG: MetaobjectConfig = {
  type: "$app:bundle",
  name: "Bundle",
  fields: BUNDLE_BASE_FIELDS, // Base fields without plan_options
};

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

/**
 * Convert bundle code to metaobject handle
 * Format: {shop_handle}-bundle-{bundle_code}
 */
export function bundleToHandle(shop: string, bundleCode: number, installId: string = ""): string {
  const shopHandle = shop.replace(".myshopify.com", "");
  const suffix = installId ? `-${installId}` : "";
  return `${shopHandle}-bundle-${bundleCode}${suffix}`;
}

/**
 * Extract shop and bundle code from handle
 */
export function handleToBundle(handle: string): { shopHandle: string; bundleCode: number } | null {
  const match = handle.match(/^(.+)-bundle-(\d+)$/);
  if (!match) return null;
  return {
    shopHandle: match[1],
    bundleCode: parseInt(match[2], 10),
  };
}

// ==========================================
// PLAN OPTION HELPERS (uses shared plan_option metaobject)
// ==========================================

/**
 * Create handle for bundle plan option (uses shared plan_option type)
 * Format: {shop}-bundle-{bundleCode}-opt-{optionCode}
 */
export function bundlePlanOptionHandle(shop: string, bundleCode: number, optionCode: number, installId: string = ""): string {
  const shopHandle = shop.replace(".myshopify.com", "");
  const suffix = installId ? `-${installId}` : "";
  return `${shopHandle}-bundle-${bundleCode}-opt-${optionCode}${suffix}`;
}

/**
 * Upsert a bundle's plan option using the shared plan_option metaobject type
 */
async function upsertBundleOptionMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundleCode: number,
  option: BundlePlanOptionForMetaobject,
  installId: string = ""
): Promise<{ success: boolean; id?: string; error?: string }> {
  // Convert to the format expected by shared upsertPlanOptionMetaobject
  // We use a synthetic planId based on bundleCode to create unique handles
  const syntheticPlanId = bundleCode * 10000; // Offset to avoid collision with subscribe plan IDs

  const planOptionData = {
    optionCode: option.optionCode,
    title: option.title,
    planFreq: option.planFreq,
    planDuration: option.planDuration,
    plan_type: option.plan_type,
    discount: option.discount,
    subtype: option.subtype,
    subtype_config: option.subtype_config,
    tag: option.tag,
    freebies: option.freebies,
    image: option.image,
  };

  // Per-option dummy_discount is NOT written onto plan_option metaobject. The
  // bundle write merges all options' dummy_discount values into
  // bundle_config.option_discounts (keyed by optionCode). See upsertBundleMetaobject.

  // Use a custom handle for bundle options to differentiate from subscribe options
  const handle = bundlePlanOptionHandle(shop, bundleCode, option.optionCode, installId);

  // Call the shared upsert with custom handle override. Cast bridges a
  // pre-existing nullability mismatch between BundlePlanOptionForMetaobject
  // (planFreq/planDuration/etc. allowed null) and SubscribeForMetaobject's
  // option shape (non-null). The upsert tolerates nulls at runtime.
  return upsertPlanOptionMetaobject(admin, shop, syntheticPlanId, planOptionData as any, handle, installId);
}

/**
 * Delete a bundle's plan option metaobject
 */
export async function deleteBundleOptionMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundleCode: number,
  optionCode: number,
  installId: string = ""
): Promise<{ success: boolean; error?: string }> {
  const syntheticPlanId = bundleCode * 10000;
  const handle = bundlePlanOptionHandle(shop, bundleCode, optionCode, installId);
  return deletePlanOptionMetaobject(admin, shop, syntheticPlanId, optionCode, handle, installId);
}

// ==========================================
// BUNDLE PLAN METAOBJECT FUNCTIONS
// ==========================================

/**
 * Check if bundle metaobject definition exists
 */
export async function checkBundleDefinitionExists(
  admin: AdminApiContext["admin"]
): Promise<boolean> {
  const existingDef = await getMetaobjectDefinition(admin, BUNDLE_METAOBJECT_CONFIG.type);
  return !!existingDef;
}

/**
 * Create bundle metaobject definition
 * @param planOptionDefinitionId - Required to set up the plan_options field validation
 */
export async function createBundleMetaobjectDefinition(
  admin: AdminApiContext["admin"],
  planOptionDefinitionId?: string
): Promise<{ success: boolean; id?: string; error?: string }> {
  // Use base fields if no plan option definition ID is provided
  // Otherwise use full fields with plan_options validation
  const fields = planOptionDefinitionId
    ? getBundleFieldsWithValidation(planOptionDefinitionId)
    : BUNDLE_BASE_FIELDS;

  return createDefinition(admin, {
    type: BUNDLE_METAOBJECT_CONFIG.type,
    name: BUNDLE_METAOBJECT_CONFIG.name,
    access: {
      admin: "MERCHANT_READ",
      storefront: "PUBLIC_READ",
    },
    capabilities: {
      publishable: { enabled: true },
    },
    fieldDefinitions: fields,
  });
}

/**
 * Get the internal metaobject type name from Shopify for a given app type
 */
async function getInternalMetaobjectType(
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
    return null;
  }

  return data.metaobjectDefinitionByType.type;
}

/**
 * Get the internal metaobject type for bundle plan
 */
export async function getInternalBundleType(
  admin: AdminApiContext["admin"]
): Promise<string | null> {
  return getInternalMetaobjectType(admin, BUNDLE_METAOBJECT_CONFIG.type);
}

// Note: For plan option type, use getInternalPlanOptionType from subscribe-metaobject.server.ts

/**
 * Sync bundle metaobject definition with current config
 * Also syncs the shared plan option definition since it's a dependency
 * Returns definition IDs and internal types for storage in database (like portal pattern)
 */
export async function syncBundleMetaobjectDefinition(
  admin: AdminApiContext["admin"]
): Promise<{
  success: boolean;
  created?: boolean;
  added?: string[];
  removed?: string[];
  // Internal type strings (for Liquid templates)
  internalType?: string;
  planOptionType?: string;
  // Definition IDs (GIDs, for list.metaobject_reference validation)
  planOptionDefinitionId?: string;
  bundleDefinitionId?: string;
  error?: string;
}> {
  // First, sync the shared plan option definition (used by both subscribe and bundle)
  await syncPlanOptionMetaobjectDefinition(admin);

  // Get the plan option definition ID for validation
  const planOptionDef = await getMetaobjectDefinition(admin, PLAN_OPTION_METAOBJECT_CONFIG.type);
  const planOptionDefinitionId = planOptionDef?.id;

  if (!planOptionDefinitionId) {
    return { success: false, error: "Failed to get plan option definition ID" };
  }

  // Get the plan option internal type
  const planOptionType = await getInternalPlanOptionType(admin);

  const config = BUNDLE_METAOBJECT_CONFIG;

  const existingDef = await getMetaobjectDefinition(admin, config.type);

  if (!existingDef) {
    // Create new definition with plan_options field including validation
    const createResult = await createBundleMetaobjectDefinition(admin, planOptionDefinitionId);
    if (createResult.success) {
      const internalType = await getInternalBundleType(admin);
      // Get the newly created bundle definition ID
      const newBundleDef = await getMetaobjectDefinition(admin, config.type);
      return {
        success: true,
        created: true,
        internalType: internalType || undefined,
        planOptionType: planOptionType || undefined,
        planOptionDefinitionId,
        bundleDefinitionId: newBundleDef?.id,
      };
    }
    return { success: false, error: createResult.error };
  }

  // Ensure capabilities
  await updateDefinitionCapabilities(admin, config.type, {
    publishable: { enabled: true },
  });

  // Get full fields including plan_options with validation
  const fullFields = getBundleFieldsWithValidation(planOptionDefinitionId);

  // Sync fields
  const existingFieldKeys = new Set(existingDef.fieldDefinitions.map(f => f.key));
  const configFieldKeys = new Set(fullFields.map(f => f.key));

  const fieldsToAdd = fullFields.filter(f => !existingFieldKeys.has(f.key));
  const keysToRemove = [...existingFieldKeys].filter(key => !configFieldKeys.has(key));

  const added: string[] = [];
  const removed: string[] = [];

  if (fieldsToAdd.length > 0) {
    const addResult = await addFieldsToDefinition(admin, config.type, fieldsToAdd);
    if (addResult.success) {
      added.push(...fieldsToAdd.map(f => f.key));
    }
  }

  if (keysToRemove.length > 0) {
    const removeResult = await removeFieldsFromDefinition(admin, config.type, keysToRemove);
    if (removeResult.success) {
      removed.push(...keysToRemove);
    }
  }

  const internalType = await getInternalBundleType(admin);
  return {
    success: true,
    added,
    removed,
    internalType: internalType || undefined,
    planOptionType: planOptionType || undefined,
    planOptionDefinitionId,
    bundleDefinitionId: existingDef.id,
  };
}

/**
 * Get bundle metaobject by bundle code
 */
export async function getBundleMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundleCode: number
): Promise<Record<string, any> | null> {
  const storedInfo = await getStoredBundleMetaobjectInfo(shop);
  const handle = bundleToHandle(shop, bundleCode, storedInfo.installId);
  const metaobject = await getMetaobjectByHandle(admin, BUNDLE_METAOBJECT_CONFIG.type, handle);

  if (!metaobject) return null;

  // Convert fields to typed values
  const bundle: Record<string, any> = {
    _metaobject_id: metaobject.id,
    _handle: handle,
  };

  // Handle base fields
  for (const fieldDef of BUNDLE_BASE_FIELDS) {
    const rawValue = metaobject.fields[fieldDef.key];
    bundle[fieldDef.key] = fromMetaobjectValue(rawValue, fieldDef.type);
  }

  // Handle plan_options field (list of metaobject references)
  const planOptionsRaw = metaobject.fields["plan_options"];
  if (planOptionsRaw) {
    bundle["plan_options"] = fromMetaobjectValue(planOptionsRaw, "list.metaobject_reference");
  }

  return bundle;
}

/**
 * Upsert bundle metaobject from database bundle data
 * Also syncs all plan options as nested metaobjects
 */
/**
 * Pure builder for the bundle metaobject field array. Shared by the writer
 * (`upsertBundleMetaobject`) and the drift detector so the "expected" payload is
 * exactly what the writer sends. `optionIds` (the GIDs of this bundle's option
 * metaobjects) is the only impure input — the writer resolves it by upserting,
 * the detector resolves it from the live option metaobjects.
 */
export function buildBundleFields(
  bundle: BundleForMetaobject,
  ctx: { optionIds: string[] },
): { key: string; value: string }[] {
  const { optionIds } = ctx;
  const fields: { key: string; value: string }[] = [];

  // Bundle code
  fields.push({ key: "bundle_code", value: String(bundle.bundle_code) });

  // Bundle ID
  fields.push({ key: "bundle_id", value: String(bundle.id) });

  // Title — always pushed so cleared titles propagate.
  fields.push({ key: "title", value: bundle.title ?? "" });

  // Internal title — always pushed so clearing propagates.
  fields.push({ key: "internal_title", value: bundle.internal_title ?? "" });

  // Bundle type
  fields.push({ key: "bundle_type", value: bundle.bundle_type || "fixed" });

  // Active status
  fields.push({ key: "active", value: bundle.active ? "true" : "false" });

  // Show on PDP
  fields.push({ key: "show_on_pdp", value: bundle.show_on_pdp ? "true" : "false" });

  // Is flash-sale bundle — filters bundle out of regular surfaces when true
  fields.push({ key: "is_flash_sale_bundle", value: bundle.is_flash_sale_bundle ? "true" : "false" });

  // Variants + products_json — always pushed so removing all products clears
  // the lists on the metaobject instead of leaving the previous variants.
  const bundleProducts = bundle.products ?? [];
  fields.push({
    key: "variants",
    value: JSON.stringify(bundleProducts.map(p => p.productVariantId)),
  });
  fields.push({
    key: "products_json",
    value: JSON.stringify(
      bundleProducts.map(p => ({
        productId: p.productId,
        variantId: p.productVariantId,
        quantity: p.quantity,
        required: p.required,
        group: p.group,
        display_only: p.display_only === true,
        // Custom-checkout adapter: this member's dummy variant GID (null until adapted).
        dummy_variant_id: p.dummy_variant_id ?? null,
      })),
    ),
  });

  // Bundle config — always pushed so clearing the config blob propagates.
  // bundle_config carries pricing config PLUS the custom-checkout adapter state.
  // Embedding (rather than separate metaobject fields) avoids requiring a
  // `shopify app deploy` for new field definitions and matches the
  // single-product pattern (subscribe.products_json[*].dummyVariants).
  const bundleConfigWithAdapter = {
    ...(bundle.bundle_config ?? {}),
    dummy_product_id: bundle.dummy_product_id ?? null,
    dummy_discount: bundle.dummy_discount ?? null,
    option_discounts: Object.fromEntries(
      (bundle.options ?? []).map(o => [String(o.optionCode), o.dummy_discount ?? null]),
    ),
    custom_checkout_active: bundle.custom_checkout_active ?? true,
  };
  fields.push({
    key: "bundle_config",
    value: JSON.stringify(bundleConfigWithAdapter),
  });

  // Plan options - reference to nested metaobjects (always set, even if empty to clear old options)
  fields.push({ key: "plan_options", value: JSON.stringify(optionIds) });

  // Selling plan group ID (always set, empty string to clear when no longer a subscription)
  fields.push({ key: "selling_plan_group_id", value: bundle.shopify_selling_plan_group_id || "" });

  // Shipping type — always pushed so clearing the mode propagates.
  fields.push({ key: "shipping_type", value: bundle.shipping_type ?? "" });

  // Shipping zones (countries with provinces). Always pushed — flipping to
  // free mode or clearing countries needs to clear the metaobject too.
  fields.push({
    key: "shipping_zones",
    value: JSON.stringify(bundle.shipping_countries ?? []),
  });

  // Effective static rates (populated only when mode === "static"). Always
  // pushed so flipping back to sync/free clears stale rates on the storefront.
  fields.push({
    key: "shipping_static_rates",
    value: JSON.stringify(
      Array.isArray(bundle.shipping_static_rates) ? bundle.shipping_static_rates : [],
    ),
  });

  // Custom-checkout adapter state (dummy_product_id, dummy_discount, option_discounts)
  // is embedded inside bundle_config — see the bundleConfigWithAdapter block above.

  return fields;
}

export async function upsertBundleMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundle: BundleForMetaobject
): Promise<{ success: boolean; id?: string; error?: string }> {
  if (!bundle.bundle_code) {
    return { success: false, error: "Bundle code is required for metaobject sync" };
  }

  const storedInfo = await getStoredBundleMetaobjectInfo(shop);
  const installId = storedInfo.installId;

  // First, upsert all plan option metaobjects (using shared plan_option type)
  const optionIds: string[] = [];

  if (bundle.options && bundle.options.length > 0) {
    const optionResults = await Promise.all(
      bundle.options.map(option =>
        upsertBundleOptionMetaobject(admin, shop, bundle.bundle_code, option, installId)
      )
    );
    for (let i = 0; i < optionResults.length; i++) {
      const result = optionResults[i];
      if (result.success && result.id) {
        optionIds.push(result.id);
      }
    }
  }

  const handle = bundleToHandle(shop, bundle.bundle_code, installId);
  const fields = buildBundleFields(bundle, { optionIds });

  const result = await upsertMetaobject(admin, BUNDLE_METAOBJECT_CONFIG.type, handle, fields);

  if (result.success && result.id) {
    // Batch sync variant metafields with metaobject reference (2 API calls instead of 2×N)
    if (bundle.products && bundle.products.length > 0) {
      const pairs = bundle.products
        .filter(p => p.productVariantId)
        .map(p => ({ variantId: p.productVariantId, metaobjectId: result.id }));
      await batchAddVariantPurchaseOptions(admin, pairs);
    }
  }

  return result;
}

/**
 * Delete bundle metaobject and all its plan option metaobjects
 */
export async function deleteBundleMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundleCode: number,
  optionCodes?: number[]
): Promise<{ success: boolean; error?: string }> {
  const storedInfo = await getStoredBundleMetaobjectInfo(shop);
  const installId = storedInfo.installId;

  // Delete plan option metaobjects if option codes are provided
  if (optionCodes && optionCodes.length > 0) {
    for (const optionCode of optionCodes) {
      await deleteBundleOptionMetaobject(admin, shop, bundleCode, optionCode, installId);
    }
  }

  const handle = bundleToHandle(shop, bundleCode, installId);
  return deleteMetaobjectByHandle(admin, BUNDLE_METAOBJECT_CONFIG.type, handle);
}

// ==========================================
// DATABASE HELPER FUNCTIONS
// ==========================================

/**
 * Get install ID from settings for metaobject handle generation
 */
async function getStoredBundleMetaobjectInfo(shop: string): Promise<{
  installId: string;
}> {
  try {
    const settings = await db
      .select({
        installId: settingsTable.metaobject_install_id,
      })
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    if (settings.length === 0) {
      return { installId: "" };
    }

    return {
      installId: settings[0].installId || "",
    };
  } catch {
    return { installId: "" };
  }
}

// ==========================================
// SYNC FUNCTIONS
// ==========================================

/**
 * Sync single bundle to metaobject (one-way: DB → Metaobject)
 * Always syncs definitions to ensure all fields exist (adds missing fields to existing definitions)
 */
export async function syncBundleToMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundle: BundleForMetaobject
): Promise<{ success: boolean; error?: string }> {
  // TOML MIGRATION: Definitions are now managed via shopify.app.toml
  // Old entries are cleaned up on reinstall via runFirstTimeSetupIfNeeded() in shopify.server.ts

  return upsertBundleMetaobject(admin, shop, bundle);
}

/**
 * Custom-checkout adapter: push per-member dummy variant GIDs into the bundle
 * metaobject's products_json field via a partial upsert (merge — every other
 * field, including plan_options and the option metaobjects, is left untouched).
 *
 * Mirrors syncDummyVariantsToMetaobject (subscribe-metaobject.server.ts): the
 * whole products_json array is rebuilt straight from bundleProductTable (the
 * source of truth for every field it carries) and ONLY products_json is written.
 * The shape MUST stay identical to upsertBundleMetaobject's products_json builder.
 */
export async function syncBundleDummyVariantsToMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundleId: number,
): Promise<{ success: boolean; error?: string }> {
  const [bundle] = await db
    .select()
    .from(bundleTable)
    .where(and(eq(bundleTable.id, bundleId), eq(bundleTable.shop, shop)))
    .limit(1);
  if (!bundle?.bundle_code) {
    return { success: false, error: "Bundle not found or missing bundle_code" };
  }

  // Raw table read, ordered by serialNumber to match getBundle / the canonical save.
  const rows = await db
    .select()
    .from(bundleProductTable)
    .where(eq(bundleProductTable.bundleId, bundleId))
    .orderBy(bundleProductTable.serialNumber);

  // Shape MUST match upsertBundleMetaobject's products_json builder byte-for-byte.
  const productsJson = rows.map(p => ({
    productId: p.productId,
    variantId: p.productVariantId,
    quantity: p.quantity,
    required: p.required,
    group: p.group,
    display_only: p.display_only === true,
    dummy_variant_id: p.dummy_variant_id ?? null,
  }));

  const { installId } = await getStoredBundleMetaobjectInfo(shop);
  const handle = bundleToHandle(shop, bundle.bundle_code, installId);

  const result = await upsertMetaobject(
    admin,
    BUNDLE_METAOBJECT_CONFIG.type,
    handle,
    [{ key: "products_json", value: JSON.stringify(productsJson) }],
  );

  return { success: result.success, error: result.error };
}

/**
 * Custom-checkout adapter: push the bundle's adapter state into the bundle
 * metaobject's bundle_config field via a partial upsert (merge — every other
 * field, including plan_options and the option metaobjects, is left untouched).
 *
 * The adapter state embedded in bundle_config is dummy_product_id (build action),
 * dummy_discount (bundle-level discount), and option_discounts[optionCode]
 * (per-plan-option subscription discounts). The whole bundle_config object is
 * rebuilt straight from bundleTable + bundlePlanOptionTable (the source of truth
 * for every key it carries) and ONLY bundle_config is written. The shape MUST stay
 * identical to upsertBundleMetaobject's bundleConfigWithAdapter builder.
 */
export async function syncBundleAdapterConfigToMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundleId: number,
): Promise<{ success: boolean; error?: string }> {
  const [bundle] = await db
    .select()
    .from(bundleTable)
    .where(and(eq(bundleTable.id, bundleId), eq(bundleTable.shop, shop)))
    .limit(1);
  if (!bundle?.bundle_code) {
    return { success: false, error: "Bundle not found or missing bundle_code" };
  }

  const options = await db
    .select()
    .from(bundlePlanOptionTable)
    .where(eq(bundlePlanOptionTable.bundleId, bundleId));

  // Shape MUST match upsertBundleMetaobject's bundleConfigWithAdapter builder.
  const bundleConfigWithAdapter = {
    ...((bundle.bundle_config as any) ?? {}),
    dummy_product_id: bundle.dummy_product_id ?? null,
    dummy_discount: bundle.dummy_discount ?? null,
    option_discounts: Object.fromEntries(
      options.map(o => [String(o.optionCode), o.dummy_discount ?? null]),
    ),
    custom_checkout_active: bundle.custom_checkout_active ?? true,
  };

  const { installId } = await getStoredBundleMetaobjectInfo(shop);
  const handle = bundleToHandle(shop, bundle.bundle_code, installId);

  const result = await upsertMetaobject(
    admin,
    BUNDLE_METAOBJECT_CONFIG.type,
    handle,
    [{ key: "bundle_config", value: JSON.stringify(bundleConfigWithAdapter) }],
  );

  return { success: result.success, error: result.error };
}

/**
 * Sync all bundles for a shop to metaobjects
 */
export async function syncAllBundlesToMetaobjects(
  admin: AdminApiContext["admin"],
  shop: string,
  bundles: BundleForMetaobject[]
): Promise<{ success: boolean; results: Array<{ bundleCode: number; success: boolean; error?: string }> }> {
  // TOML MIGRATION: Definitions are now managed via shopify.app.toml
  // Old entries are cleaned up on reinstall via runFirstTimeSetupIfNeeded() in shopify.server.ts

  const results: Array<{ bundleCode: number; success: boolean; error?: string }> = [];
  let allSuccess = true;

  for (const bundle of bundles) {
    if (!bundle.bundle_code) {
      results.push({ bundleCode: 0, success: false, error: "Missing bundle code" });
      allSuccess = false;
      continue;
    }

    const result = await upsertBundleMetaobject(admin, shop, bundle);
    results.push({
      bundleCode: bundle.bundle_code,
      success: result.success,
      error: result.error,
    });

    if (!result.success) {
      allSuccess = false;
    }
  }

  return { success: allSuccess, results };
}

/**
 * Remove metaobject for deleted bundle
 */
export async function removeBundleMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  bundleCode: number,
  optionCodes?: number[]
): Promise<{ success: boolean; error?: string }> {
  return deleteBundleMetaobject(admin, shop, bundleCode, optionCodes);
}
