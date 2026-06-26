/**
 * Subscribe Metaobject Service
 *
 * Manages single product subscription plans via Shopify Metaobjects for theme block selection.
 * Database remains the source of truth - metaobjects are synced one-way (DB → Metaobject).
 *
 * This enables themes to use metaobject pickers to select subscription plans directly,
 * instead of having to map products and extract metafields.
 *
 * NESTED METAOBJECTS:
 * - subscribe_plan: Main subscription plan metaobject
 * - subscribe_plan_option: Individual plan options (referenced by subscribe_plan)
 *
 * Uses global metaobject utilities from app/utils/shopify-metaobject.server.ts
 */

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import { eq } from "drizzle-orm";
import { db } from "../db.server";
import { settingsTable, subscribeTable, subscribeProductTable, subscribePlanOptionTable } from "../../drizzle/schema";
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
  addVariantPurchaseOption,
  removeVariantPurchaseOption,
  batchAddVariantPurchaseOptions,
} from "../utils/shopify-metaobject.server";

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

export interface PlanOptionForMetaobject {
  optionCode: number;
  title: string;
  planFreq: { value: number; unit: string };
  planDuration: number | null;
  planDurationMin: number | null;
  planDurationMax: number | null;
  discount: { type: string; value: number } | null;
  freebies: Array<{
    nthOrder: number;
    productId: string;
    variantId: string;
    productTitle?: string;
    productHandle?: string;
    productImage?: string;
  }> | null;
  plan_type: boolean; // false = fixed, true = customer choice (range)
  subtype: string | null; // prepaid, pay_as_you_go, both
}

export interface SubscribeForMetaobject {
  id: number;
  subscribe_code: number | null;
  title: string;
  internal_title: string | null;
  active: boolean;
  shopify_selling_plan_group_id: string | null;
  // Shipping data — resolved by resolveEffectivePlanShipping() at save time.
  shipping_type?: string; // "sync" | "static" | "free"
  shipping_countries?: Array<{
    code: string;
    name: string;
    provinces?: Array<{ code: string; name: string }>;
  }>;
  // Effective static rates (shop library merged with plan-level price overrides).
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
    // Custom-checkout adapter: the shared shipping product's variant for this
    // rate at this plan's effective price. Lets the storefront cart add the
    // shipping line. Preserved across plan-save from subscribe.dummy_shipping_variants.
    variantId?: string | null;
  }>;
  products: Array<{
    productVariantId: string;
    serialNumber: number;
    // Custom-checkout adapter (full-price model): per-plan-option entry keyed by
    // option code → { variantId: this source variant's single FULL-PRICE dummy
    // variant, code: the option's subscription discount code }. The variantId is
    // the same across options; the code differs. Rebuilt from DB on every write
    // (see buildAdapterDummyVariantsMap), so callers need not pass it.
    dummyVariants?: Record<string, { variantId: string; code: string | null }> | null;
  }>;
  options: Array<{
    optionCode: number;
    title: string;
    planFreq: { value: number; unit: string };
    planDuration: number | null;
    discount: Record<string, any> | null;
    freebies: Record<string, any> | null;
    tag: Record<string, any> | null;
    plan_type: boolean;
    subtype: string | null;
    subtype_config: Record<string, any> | null;
    // Image stored as { url, fileId } - url for display, fileId for metaobject
    image: { url: string; fileId: string } | null;
  }>;
}

// ==========================================
// PLAN OPTION METAOBJECT CONFIGURATION
// ==========================================

/**
 * Plan option metaobject field definitions
 * This is a nested metaobject referenced by subscribe_plan
 */
const PLAN_OPTION_FIELDS: MetaobjectFieldDefinition[] = [
  // Core identification
  { key: "option_code", name: "Option Code", type: "number_integer", description: "Unique option code" },
  { key: "title", name: "Title", type: "single_line_text_field", description: "Display title for this option" },

  // Frequency
  { key: "freq_value", name: "Frequency Value", type: "number_integer", description: "Frequency number (e.g., 1)" },
  { key: "freq_unit", name: "Frequency Unit", type: "single_line_text_field", description: "Frequency unit: days, weeks, months" },

  // Duration - supports both fixed and range (customer picks)
  { key: "duration_type", name: "Duration Type", type: "single_line_text_field", description: "fixed or range" },
  { key: "duration_min", name: "Duration Min", type: "number_integer", description: "Minimum deliveries (or fixed value)" },
  { key: "duration_max", name: "Duration Max", type: "number_integer", description: "Maximum deliveries (range only)" },

  // Discount
  { key: "discount_type", name: "Discount Type", type: "single_line_text_field", description: "none, percentage, or fixed" },
  { key: "discount_value", name: "Discount Value", type: "number_decimal", description: "Discount amount" },

  // Subscription subtype
  { key: "subtype", name: "Subtype", type: "single_line_text_field", description: "prepaid, pay_as_you_go, or both" },

  // Tag for display
  { key: "tag_label", name: "Tag Label", type: "single_line_text_field", description: "Tag label (e.g., Best Value)" },
  { key: "tag_color", name: "Tag Color", type: "color", description: "Tag color" },

  // Freebies - legacy list.product_reference kept only so the definition-sync
  // doesn't try to drop the existing field on stores where it was provisioned.
  // Writers target freebies2 instead.
  { key: "freebies", name: "Freebies (deprecated)", type: "list.product_reference", description: "Legacy field. Do not use for new writes. See freebies2." },
  // Freebies v2 - JSON array of { nthOrder, productId, variantId, productTitle, productHandle, productImage }.
  // Lives under a new key because Shopify won't allow changing the existing freebies field's type.
  { key: "freebies2", name: "Freebies", type: "json", description: "Freebie items: [{ nthOrder, productId, variantId, productTitle, productHandle, productImage }]" },

  // Image - file reference for option display image
  { key: "image", name: "Image", type: "file_reference", description: "Display image for this plan option" },

  // Per-option custom-checkout discount records are NOT stored on plan_option.
  // For bundle adapter flows they live in bundle.bundle_config.option_discounts
  // keyed by optionCode — see bundle-metaobject.server.ts.
];

export const PLAN_OPTION_METAOBJECT_CONFIG: MetaobjectConfig = {
  type: "$app:subscribe_plan_option",
  name: "Subscription Plan Option",
  fields: PLAN_OPTION_FIELDS,
};

// ==========================================
// SUBSCRIBE PLAN METAOBJECT CONFIGURATION
// ==========================================

/**
 * Subscribe plan metaobject field definitions (without plan_options - added dynamically)
 * Plan options field is added with proper validation after plan_option definition exists
 */
const SUBSCRIBE_BASE_FIELDS: MetaobjectFieldDefinition[] = [
  // Core identification
  { key: "plan_id", name: "Plan ID", type: "number_integer", description: "Database plan ID for reference" },
  { key: "subscribe_code", name: "Subscribe Code", type: "number_integer", description: "Unique subscribe code for multi-subscription support" },
  { key: "title", name: "Title", type: "single_line_text_field", description: "Display title for the subscription plan" },
  { key: "internal_title", name: "Internal Title", type: "single_line_text_field", description: "Internal reference name" },

  // Status
  { key: "active", name: "Active", type: "boolean", description: "Is subscription plan currently active" },

  // Variants - list of variant references (Shopify resolves to full variant objects with price, product, image)
  { key: "variants", name: "Variants", type: "list.variant_reference", description: "Product variants in this plan" },

  // Products JSON - detailed product info including serialNumber for multi-product plans
  { key: "products_json", name: "Products JSON", type: "json", description: "Product info with serialNumber: [{ variantId, serialNumber }]" },

  // Shopify integration
  { key: "selling_plan_group_id", name: "Selling Plan Group ID", type: "single_line_text_field", description: "Shopify selling plan group ID" },

  // Shipping
  { key: "shipping_type", name: "Shipping Type", type: "single_line_text_field", description: "Shipping mode: sync, static, or free" },
  { key: "shipping_zones", name: "Shipping Zones", type: "json", description: "Available countries and provinces, deduped from the shop's Shopify delivery profiles. Populated for all modes (free included) so the widget can render the address form for the tax estimate." },
  { key: "shipping_static_rates", name: "Shipping Static Rates", type: "json", description: "Effective static rates (shop library with plan-level price overrides applied). Array order = evaluation priority." },
];

/**
 * Get subscribe fields with plan_options validation
 * The plan_options field requires the plan option definition ID for validation
 */
function getSubscribeFieldsWithValidation(planOptionDefinitionId: string): MetaobjectFieldDefinition[] {
  return [
    ...SUBSCRIBE_BASE_FIELDS,
    // Plan options - nested metaobject references with validation
    {
      key: "plan_options",
      name: "Plan Options",
      type: "list.metaobject_reference",
      description: "Subscription plan options",
      validations: [
        { name: "metaobject_definition_id", value: planOptionDefinitionId }
      ]
    },
  ];
}

export const SUBSCRIBE_METAOBJECT_CONFIG: MetaobjectConfig = {
  type: "$app:subscribe_plan",
  name: "Subscription Plan",
  fields: SUBSCRIBE_BASE_FIELDS, // Base fields without plan_options
};

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

/**
 * Convert subscribe plan ID to metaobject handle
 */
export function subscribeToHandle(shop: string, planId: number, installId: string = ""): string {
  const shopHandle = shop.replace(".myshopify.com", "");
  const suffix = installId ? `-${installId}` : "";
  return `${shopHandle}-subscribe-${planId}${suffix}`;
}

/**
 * Convert plan option to metaobject handle
 */
export function planOptionToHandle(shop: string, planId: number, optionCode: number, installId: string = ""): string {
  const shopHandle = shop.replace(".myshopify.com", "");
  const suffix = installId ? `-${installId}` : "";
  return `${shopHandle}-subscribe-${planId}-opt-${optionCode}${suffix}`;
}

/**
 * Extract shop and plan ID from handle
 */
export function handleToSubscribe(handle: string): { shopHandle: string; planId: number } | null {
  const match = handle.match(/^(.+)-subscribe-(\d+)$/);
  if (!match) return null;
  return {
    shopHandle: match[1],
    planId: parseInt(match[2], 10),
  };
}

// ==========================================
// PLAN OPTION METAOBJECT FUNCTIONS
// ==========================================

/**
 * Check if plan option metaobject definition exists
 */
export async function checkPlanOptionDefinitionExists(
  admin: AdminApiContext["admin"]
): Promise<boolean> {
  const { exists } = await metaobjectDefinitionExists(admin, PLAN_OPTION_METAOBJECT_CONFIG.type);
  return exists;
}

/**
 * Create plan option metaobject definition
 */
export async function createPlanOptionMetaobjectDefinition(
  admin: AdminApiContext["admin"]
): Promise<{ success: boolean; id?: string; error?: string }> {
  return createDefinition(admin, {
    type: PLAN_OPTION_METAOBJECT_CONFIG.type,
    name: PLAN_OPTION_METAOBJECT_CONFIG.name,
    access: {
      admin: "MERCHANT_READ",
      storefront: "PUBLIC_READ",
    },
    capabilities: {
      publishable: { enabled: true },
    },
    fieldDefinitions: PLAN_OPTION_METAOBJECT_CONFIG.fields,
  });
}

/**
 * Sync plan option metaobject definition
 */
export async function syncPlanOptionMetaobjectDefinition(
  admin: AdminApiContext["admin"]
): Promise<{ success: boolean; created?: boolean; added?: string[]; removed?: string[]; error?: string }> {
  const config = PLAN_OPTION_METAOBJECT_CONFIG;

  const existingDef = await getMetaobjectDefinition(admin, config.type);

  if (!existingDef) {
    const createResult = await createPlanOptionMetaobjectDefinition(admin);
    if (createResult.success) {
      return { success: true, created: true };
    }
    return { success: false, error: createResult.error };
  }

  // Ensure capabilities
  await updateDefinitionCapabilities(admin, config.type, {
    publishable: { enabled: true },
  });

  // Sync fields
  const existingFieldKeys = new Set(existingDef.fieldDefinitions.map(f => f.key));
  const configFieldKeys = new Set(config.fields.map(f => f.key));

  const fieldsToAdd = config.fields.filter(f => !existingFieldKeys.has(f.key));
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

  return { success: true, added, removed };
}

/**
 * Pure builder for the subscribe_plan_option metaobject field array. Shared by the
 * writer (`upsertPlanOptionMetaobject`) and the drift detector. No GID/DB inputs —
 * a single plan-option row fully determines its fields.
 */
export function buildPlanOptionFields(
  option: SubscribeForMetaobject["options"][0],
): { key: string; value: string }[] {
  const fields: { key: string; value: string }[] = [];

  // Option code
  fields.push({ key: "option_code", value: String(option.optionCode) });

  // Title — always pushed so cleared titles propagate.
  fields.push({ key: "title", value: option.title ?? "" });

  // Frequency — always pushed; null planFreq clears via "0" + "".
  fields.push({ key: "freq_value", value: option.planFreq ? String(option.planFreq.value) : "0" });
  fields.push({ key: "freq_unit", value: option.planFreq?.unit ?? "" });

  // Duration - handle both fixed and range (customer picks)
  const isRange = option.plan_type === true;
  fields.push({ key: "duration_type", value: isRange ? "range" : "fixed" });

  if (isRange && option.subtype_config) {
    // Customer picks duration - use min/max from subtype_config
    const minDuration = (option.subtype_config as any)?.min_duration || option.planDuration || 1;
    const maxDuration = (option.subtype_config as any)?.max_duration || option.planDuration || 12;
    fields.push({ key: "duration_min", value: String(minDuration) });
    fields.push({ key: "duration_max", value: String(maxDuration) });
  } else {
    // Fixed duration — max cleared so a range→fixed switch doesn't leave stale max.
    fields.push({ key: "duration_min", value: String(option.planDuration || 1) });
    fields.push({ key: "duration_max", value: "" });
  }

  // Discount
  if (option.discount) {
    const discountType = (option.discount as any)?.type || "none";
    const discountValue = (option.discount as any)?.value || 0;
    fields.push({ key: "discount_type", value: discountType });
    fields.push({ key: "discount_value", value: String(discountValue) });
  } else {
    fields.push({ key: "discount_type", value: "none" });
    fields.push({ key: "discount_value", value: "0" });
  }

  // Subtype - derive from subtype_config if not directly available.
  // Always pushed (empty string when nothing resolves) so clearing propagates.
  let subtype = option.subtype;
  if (!subtype && option.subtype_config) {
    const prepaid = (option.subtype_config as any).prepaid;
    const payAsYouGo = (option.subtype_config as any).pay_as_you_go;
    if (prepaid && payAsYouGo) {
      subtype = "both";
    } else if (prepaid) {
      subtype = "prepaid";
    } else if (payAsYouGo) {
      subtype = "pay_as_you_go";
    }
  }
  fields.push({ key: "subtype", value: subtype ?? "" });

  // Tag — always pushed; removing the tag clears label + color.
  const tag = (option.tag ?? {}) as any;
  fields.push({ key: "tag_label", value: tag.label ?? "" });
  fields.push({ key: "tag_color", value: tag.color ?? "" });

  // Freebies - write the full enriched objects so nthOrder (delivery slot) and
  // display fields reach the storefront. Always pushed so clearing propagates.
  const freebiesList = Array.isArray(option.freebies) ? option.freebies : [];
  fields.push({ key: "freebies2", value: JSON.stringify(freebiesList) });

  // Image - extract fileId from { url, fileId } object (like portal pattern).
  // Always pushed so removing the image clears the metaobject field.
  const imageFileId =
    option.image && typeof option.image === "object"
      ? ((option.image as any)?.fileId ?? "")
      : (option.image ?? "");
  fields.push({ key: "image", value: imageFileId });

  // Per-option custom-checkout discount is NOT stored here. The bundle adapter
  // writes it into bundle.bundle_config.option_discounts keyed by optionCode.

  return fields;
}

/**
 * Upsert a single plan option metaobject
 * @param customHandle - Optional custom handle override (used by bundles)
 */
export async function upsertPlanOptionMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  planId: number,
  option: SubscribeForMetaobject["options"][0],
  customHandle?: string,
  installId: string = ""
): Promise<{ success: boolean; id?: string; error?: string }> {
  const handle = customHandle || planOptionToHandle(shop, planId, option.optionCode, installId);

  const fields = buildPlanOptionFields(option);

  console.log('[META] upsertPlanOptionMetaobject input:', JSON.stringify({
    handle,
    shop,
    planId,
    optionCode: option.optionCode,
    fieldCount: fields.length,
    fields: fields.reduce((acc: any, f) => { acc[f.key] = f.value; return acc; }, {}),
  }, null, 2));

  const result = await upsertMetaobject(admin, PLAN_OPTION_METAOBJECT_CONFIG.type, handle, fields);

  console.log('[META] upsertPlanOptionMetaobject result:', JSON.stringify({
    handle,
    optionCode: option.optionCode,
    success: result.success,
    id: result.id,
    error: result.error,
  }, null, 2));

  return result;
}

/**
 * Delete a plan option metaobject
 * @param customHandle - Optional custom handle override (used by bundles)
 */
export async function deletePlanOptionMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  planId: number,
  optionCode: number,
  customHandle?: string,
  installId: string = ""
): Promise<{ success: boolean; error?: string }> {
  const handle = customHandle || planOptionToHandle(shop, planId, optionCode, installId);
  return deleteMetaobjectByHandle(admin, PLAN_OPTION_METAOBJECT_CONFIG.type, handle);
}

// ==========================================
// SUBSCRIBE PLAN METAOBJECT FUNCTIONS
// ==========================================

/**
 * Check if subscribe metaobject definition exists
 */
export async function checkSubscribeDefinitionExists(
  admin: AdminApiContext["admin"]
): Promise<boolean> {
  const { exists } = await metaobjectDefinitionExists(admin, SUBSCRIBE_METAOBJECT_CONFIG.type);
  return exists;
}

/**
 * Create subscribe metaobject definition
 * @param planOptionDefinitionId - Required to set up the plan_options field validation
 */
export async function createSubscribeMetaobjectDefinition(
  admin: AdminApiContext["admin"],
  planOptionDefinitionId?: string
): Promise<{ success: boolean; id?: string; error?: string }> {
  // Use base fields if no plan option definition ID is provided
  // Otherwise use full fields with plan_options validation
  const fields = planOptionDefinitionId
    ? getSubscribeFieldsWithValidation(planOptionDefinitionId)
    : SUBSCRIBE_BASE_FIELDS;

  return createDefinition(admin, {
    type: SUBSCRIBE_METAOBJECT_CONFIG.type,
    name: SUBSCRIBE_METAOBJECT_CONFIG.name,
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
 * Get the internal metaobject type for subscribe plan
 */
export async function getInternalSubscribeType(
  admin: AdminApiContext["admin"]
): Promise<string | null> {
  return getInternalMetaobjectType(admin, SUBSCRIBE_METAOBJECT_CONFIG.type);
}

/**
 * Get the internal metaobject type for plan option
 */
export async function getInternalPlanOptionType(
  admin: AdminApiContext["admin"]
): Promise<string | null> {
  return getInternalMetaobjectType(admin, PLAN_OPTION_METAOBJECT_CONFIG.type);
}

/**
 * Sync subscribe metaobject definition with current config
 * Also syncs the plan option definition since it's a dependency
 * Returns definition IDs and internal types for storage in database (like portal pattern)
 */
export async function syncSubscribeMetaobjectDefinition(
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
  subscribeDefinitionId?: string;
  error?: string;
}> {
  // First, sync the plan option definition (dependency)
  await syncPlanOptionMetaobjectDefinition(admin);

  // Get the plan option definition ID for validation
  const planOptionDef = await getMetaobjectDefinition(admin, PLAN_OPTION_METAOBJECT_CONFIG.type);
  const planOptionDefinitionId = planOptionDef?.id;

  if (!planOptionDefinitionId) {
    return { success: false, error: "Failed to get plan option definition ID" };
  }

  // Get the plan option internal type
  const planOptionType = await getInternalPlanOptionType(admin);

  const config = SUBSCRIBE_METAOBJECT_CONFIG;

  const existingDef = await getMetaobjectDefinition(admin, config.type);

  if (!existingDef) {
    // Create new definition with plan_options field including validation
    const createResult = await createSubscribeMetaobjectDefinition(admin, planOptionDefinitionId);
    if (createResult.success) {
      const internalType = await getInternalSubscribeType(admin);
      // Get the newly created subscribe definition ID
      const newSubscribeDef = await getMetaobjectDefinition(admin, config.type);
      return {
        success: true,
        created: true,
        internalType: internalType || undefined,
        planOptionType: planOptionType || undefined,
        planOptionDefinitionId,
        subscribeDefinitionId: newSubscribeDef?.id,
      };
    }
    return { success: false, error: createResult.error };
  }

  // Ensure capabilities
  await updateDefinitionCapabilities(admin, config.type, {
    publishable: { enabled: true },
  });

  // Get full fields including plan_options with validation
  const fullFields = getSubscribeFieldsWithValidation(planOptionDefinitionId);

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

  const internalType = await getInternalSubscribeType(admin);
  return {
    success: true,
    added,
    removed,
    internalType: internalType || undefined,
    planOptionType: planOptionType || undefined,
    planOptionDefinitionId,
    subscribeDefinitionId: existingDef.id,
  };
}

/**
 * Get subscribe metaobject by plan ID
 */
export async function getSubscribeMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  planId: number
): Promise<Record<string, any> | null> {
  const storedInfo = await getStoredMetaobjectInfo(shop);
  const handle = subscribeToHandle(shop, planId, storedInfo.installId);
  const metaobject = await getMetaobjectByHandle(admin, SUBSCRIBE_METAOBJECT_CONFIG.type, handle);

  if (!metaobject) return null;

  const subscribe: Record<string, any> = {
    _metaobject_id: metaobject.id,
    _handle: handle,
  };

  // Handle base fields
  for (const fieldDef of SUBSCRIBE_BASE_FIELDS) {
    const rawValue = metaobject.fields[fieldDef.key];
    subscribe[fieldDef.key] = fromMetaobjectValue(rawValue, fieldDef.type);
  }

  // Handle plan_options field (list of metaobject references)
  const planOptionsRaw = metaobject.fields["plan_options"];
  if (planOptionsRaw) {
    subscribe["plan_options"] = fromMetaobjectValue(planOptionsRaw, "list.metaobject_reference");
  }

  return subscribe;
}

/**
 * Upsert subscribe metaobject from database subscribe data
 * Also syncs all plan options as nested metaobjects
 */
/**
 * Pure builder for the subscribe_plan metaobject field array. Shared by the
 * writer (`upsertSubscribeMetaobject`) and the read-only drift detector so the
 * "expected" payload is exactly what the writer sends — no divergence.
 *
 * Impure inputs are passed in via `ctx`:
 *  - `optionIds`: the GIDs of this plan's option metaobjects (writer resolves them
 *     by upserting; detector resolves them from the live option metaobjects).
 *  - `dummyMap`: the custom-checkout adapter map from `buildAdapterDummyVariantsMap`.
 */
export function buildSubscribeFields(
  subscribe: SubscribeForMetaobject,
  ctx: { optionIds: string[]; dummyMap: Awaited<ReturnType<typeof buildAdapterDummyVariantsMap>> },
): { key: string; value: string }[] {
  const { optionIds, dummyMap } = ctx;
  const fields: { key: string; value: string }[] = [];

  // Plan ID
  fields.push({ key: "plan_id", value: String(subscribe.id) });

  // Subscribe Code (for multi-subscription support). Always pushed so 0 /
  // null collapses to "0" rather than leaving a stale code.
  fields.push({ key: "subscribe_code", value: String(subscribe.subscribe_code ?? 0) });

  // Title — always pushed so cleared titles propagate.
  fields.push({ key: "title", value: subscribe.title ?? "" });

  // Internal title — always pushed so clearing propagates.
  fields.push({ key: "internal_title", value: subscribe.internal_title ?? "" });

  // Active status
  fields.push({ key: "active", value: subscribe.active ? "true" : "false" });

  // Variants + products_json — always pushed so removing all products clears
  // the lists on the metaobject instead of leaving the previous variants.
  // The custom-checkout `dummyVariants` map is rebuilt from the DB (not from the
  // passed-in products) so a plain plan edit never wipes the adapter state.
  const subscribeProducts = subscribe.products ?? [];
  fields.push({
    key: "variants",
    value: JSON.stringify(subscribeProducts.map(p => p.productVariantId)),
  });
  fields.push({
    key: "products_json",
    value: JSON.stringify(
      subscribeProducts.map(p => ({
        variantId: p.productVariantId,
        serialNumber: p.serialNumber,
        dummyVariants: dummyMap.get(p.productVariantId) ?? null,
      })),
    ),
  });

  // Plan options - reference to nested metaobjects. Always pushed so
  // deleting all options clears the parent's references.
  fields.push({ key: "plan_options", value: JSON.stringify(optionIds) });

  // Selling plan group ID — always pushed so unlinking clears the field.
  fields.push({
    key: "selling_plan_group_id",
    value: subscribe.shopify_selling_plan_group_id ?? "",
  });

  // Shipping type — always pushed so clearing the mode propagates.
  fields.push({ key: "shipping_type", value: subscribe.shipping_type ?? "" });

  // Shipping zones (countries with provinces). Always pushed — flipping to
  // free mode or clearing countries needs to clear the metaobject too.
  fields.push({
    key: "shipping_zones",
    value: JSON.stringify(subscribe.shipping_countries ?? []),
  });

  // Effective static rates (populated only when mode === "static"). Always
  // pushed so flipping back to sync/free clears stale rates on the storefront.
  fields.push({
    key: "shipping_static_rates",
    value: JSON.stringify(
      Array.isArray(subscribe.shipping_static_rates) ? subscribe.shipping_static_rates : [],
    ),
  });

  return fields;
}

export async function upsertSubscribeMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  subscribe: SubscribeForMetaobject
): Promise<{ success: boolean; id?: string; error?: string }> {
  if (!subscribe.id) {
    return { success: false, error: "Plan ID is required for metaobject sync" };
  }

  const storedInfo = await getStoredMetaobjectInfo(shop);
  const installId = storedInfo.installId;

  // First, upsert all plan option metaobjects
  const optionIds: string[] = [];

  if (subscribe.options && subscribe.options.length > 0) {
    const optionResults = await Promise.all(
      subscribe.options.map(option =>
        upsertPlanOptionMetaobject(admin, shop, subscribe.id, option, undefined, installId)
      )
    );
    for (let i = 0; i < optionResults.length; i++) {
      const result = optionResults[i];
      if (result.success && result.id) {
        optionIds.push(result.id);
      }
    }
  }

  const handle = subscribeToHandle(shop, subscribe.id, installId);
  // products_json's custom-checkout `dummyVariants` map is rebuilt from the DB
  // (not the passed-in products) so a plain plan edit never wipes adapter state.
  const dummyMap = await buildAdapterDummyVariantsMap(subscribe.id);
  const fields = buildSubscribeFields(subscribe, { optionIds, dummyMap });

  console.log('[META] upsertSubscribeMetaobject input:', JSON.stringify({
    shop,
    planId: subscribe.id,
    handle,
    type: SUBSCRIBE_METAOBJECT_CONFIG.type,
    optionIdCount: optionIds.length,
    optionIds,
    fieldCount: fields.length,
    fields: fields.reduce((acc: any, f) => {
      const v = f.value.length > 200 ? f.value.slice(0, 200) + '…' : f.value;
      acc[f.key] = v;
      return acc;
    }, {}),
  }, null, 2));

  const result = await upsertMetaobject(admin, SUBSCRIBE_METAOBJECT_CONFIG.type, handle, fields);

  console.log('[META] upsertSubscribeMetaobject result:', JSON.stringify({
    shop,
    planId: subscribe.id,
    handle,
    success: result.success,
    id: result.id,
    error: result.error,
  }, null, 2));

  if (result.success && result.id) {
    // Batch sync variant metafields with metaobject reference (2 API calls instead of 2×N)
    if (subscribe.products && subscribe.products.length > 0) {
      const pairs = subscribe.products
        .filter(p => p.productVariantId)
        .map(p => ({ variantId: p.productVariantId, metaobjectId: result.id }));
      await batchAddVariantPurchaseOptions(admin, pairs);
    }
  }

  return result;
}

/**
 * Delete subscribe metaobject and all its plan option metaobjects
 */
export async function deleteSubscribeMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  planId: number,
  optionCodes?: number[]
): Promise<{ success: boolean; error?: string }> {
  const storedInfo = await getStoredMetaobjectInfo(shop);
  const installId = storedInfo.installId;

  // Delete plan option metaobjects if option codes are provided
  if (optionCodes && optionCodes.length > 0) {
    for (const optionCode of optionCodes) {
      await deletePlanOptionMetaobject(admin, shop, planId, optionCode, undefined, installId);
    }
  }

  const handle = subscribeToHandle(shop, planId, installId);
  return deleteMetaobjectByHandle(admin, SUBSCRIBE_METAOBJECT_CONFIG.type, handle);
}

// ==========================================
// DATABASE HELPER FUNCTIONS
// ==========================================

/**
 * Get stored definition IDs and internal types from database
 * Returns cached values if available, avoiding Shopify API calls
 */
async function getStoredMetaobjectInfo(shop: string): Promise<{
  planOptionDefinitionId: string | null;
  subscribeDefinitionId: string | null;
  planOptionType: string | null;
  subscribeType: string | null;
  installId: string;
}> {
  try {
    const settings = await db
      .select({
        planOptionDefinitionId: settingsTable.subscribe_plan_option_definition_id,
        subscribeDefinitionId: settingsTable.subscribe_plan_definition_id,
        planOptionType: settingsTable.subscribe_plan_option_type,
        subscribeType: settingsTable.subscribe_plan_type,
        installId: settingsTable.metaobject_install_id,
      })
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    if (settings.length === 0) {
      return { planOptionDefinitionId: null, subscribeDefinitionId: null, planOptionType: null, subscribeType: null, installId: "" };
    }

    return {
      planOptionDefinitionId: settings[0].planOptionDefinitionId,
      subscribeDefinitionId: settings[0].subscribeDefinitionId,
      planOptionType: settings[0].planOptionType,
      subscribeType: settings[0].subscribeType,
      installId: settings[0].installId || "",
    };
  } catch {
    return { planOptionDefinitionId: null, subscribeDefinitionId: null, planOptionType: null, subscribeType: null, installId: "" };
  }
}

// ==========================================
// SYNC FUNCTIONS
// ==========================================

/**
 * Sync single subscribe plan to metaobject (one-way: DB → Metaobject)
 * Uses cached definition IDs from DB when available
 */
export async function syncSubscribeToMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  subscribe: SubscribeForMetaobject
): Promise<{ success: boolean; error?: string }> {
  // Try to get cached definition IDs from DB first (like portal pattern)
  const storedInfo = await getStoredMetaobjectInfo(shop);
  let planOptionDefinitionId = storedInfo.planOptionDefinitionId || undefined;

  // TOML MIGRATION: Definitions are now managed via shopify.app.toml
  // Old entries are cleaned up on reinstall via runFirstTimeSetupIfNeeded() in shopify.server.ts
  /*
  const [planOptDefExists, subscribeDefExists] = await Promise.all([
    checkPlanOptionDefinitionExists(admin),
    checkSubscribeDefinitionExists(admin),
  ]);

  if (!planOptDefExists) {
    const createResult = await createPlanOptionMetaobjectDefinition(admin);
    if (!createResult.success && createResult.error !== "Definition already exists") {
      return { success: false, error: `Failed to create plan option definition: ${createResult.error}` };
    }
    planOptionDefinitionId = createResult.id;
  }

  if (!planOptionDefinitionId) {
    const planOptionDef = await getMetaobjectDefinition(admin, PLAN_OPTION_METAOBJECT_CONFIG.type);
    planOptionDefinitionId = planOptionDef?.id;
  }

  if (!subscribeDefExists) {
    const createResult = await createSubscribeMetaobjectDefinition(admin, planOptionDefinitionId);
    if (!createResult.success && createResult.error !== "Definition already exists") {
      return { success: false, error: `Failed to create subscribe definition: ${createResult.error}` };
    }
  }
  */

  return upsertSubscribeMetaobject(admin, shop, subscribe);
}

/**
 * Custom-checkout adapter: push the dummy variant map into the subscribe
 * metaobject's products_json field via a partial upsert (merge — other fields
 * untouched). Reads the per-variant maps straight from subscribeProductTable.
 *
 * Uses the stored installId so the handle matches the existing metaobject
 * rather than creating a duplicate.
 */
export async function syncDummyVariantsToMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  planId: number
): Promise<{ success: boolean; error?: string }> {
  const rows = await db
    .select()
    .from(subscribeProductTable)
    .where(eq(subscribeProductTable.subscribeId, planId));

  const dummyMap = await buildAdapterDummyVariantsMap(planId);
  const productsJson = rows.map(r => ({
    variantId: r.productVariantId,
    serialNumber: r.serialNumber,
    dummyVariants: dummyMap.get(r.productVariantId) ?? null,
  }));

  const { installId } = await getStoredMetaobjectInfo(shop);
  const handle = subscribeToHandle(shop, planId, installId);

  const result = await upsertMetaobject(
    admin,
    SUBSCRIBE_METAOBJECT_CONFIG.type,
    handle,
    [{ key: "products_json", value: JSON.stringify(productsJson) }],
  );

  return { success: result.success, error: result.error };
}

/**
 * Custom-checkout adapter (full-price model): build the products_json `dummyVariants`
 * map straight from the DB — one entry per (source variant × plan option):
 *   { [optionCode]: { variantId: <source variant's full-price dummy variant>, code: <option discount code | null> } }.
 * The dummy variant id is the SAME across options (full-price); only `code` differs.
 * Centralized so plan-save AND the adapter sync produce identical output and never
 * wipe each other's state.
 */
export async function buildAdapterDummyVariantsMap(
  planId: number,
): Promise<Map<string, Record<string, { variantId: string; code: string | null; active: boolean }>>> {
  const [planRow, prodRows, optRows] = await Promise.all([
    db.select({ active: subscribeTable.custom_checkout_active }).from(subscribeTable).where(eq(subscribeTable.id, planId)).limit(1),
    db.select().from(subscribeProductTable).where(eq(subscribeProductTable.subscribeId, planId)),
    db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.subscribeId, planId)),
  ]);
  // Adapter on/off for this plan — embedded per entry so the widget gates at runtime
  // (the cart-add branch is skipped when false → normal checkout). Plan-level flag.
  const ccActive = planRow[0]?.active ?? true;
  const optionEntries = optRows.map(o => ({
    code: String(o.optionCode),
    discountCode: ((o.dummy_discount as any)?.code ?? null) as string | null,
  }));
  const map = new Map<string, Record<string, { variantId: string; code: string | null; active: boolean }>>();
  for (const r of prodRows) {
    if (!r.dummy_variant_id) continue;
    const perOption: Record<string, { variantId: string; code: string | null; active: boolean }> = {};
    for (const o of optionEntries) {
      perOption[o.code] = { variantId: r.dummy_variant_id, code: o.discountCode, active: ccActive };
    }
    map.set(r.productVariantId, perOption);
  }
  return map;
}

/**
 * Custom-checkout adapter: partial-upsert the subscribe metaobject's
 * shipping_static_rates field with the given rates (each carrying its shipping
 * `variantId`). Merge — other fields untouched. The caller (sync.server) builds
 * the enriched rate list (effective rates + variantId).
 */
export async function syncShippingVariantsToMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  planId: number,
  shippingStaticRates: any[],
): Promise<{ success: boolean; error?: string }> {
  const { installId } = await getStoredMetaobjectInfo(shop);
  const handle = subscribeToHandle(shop, planId, installId);

  const result = await upsertMetaobject(
    admin,
    SUBSCRIBE_METAOBJECT_CONFIG.type,
    handle,
    [{ key: "shipping_static_rates", value: JSON.stringify(shippingStaticRates ?? []) }],
  );

  return { success: result.success, error: result.error };
}

/**
 * Sync all subscribe plans for a shop to metaobjects
 */
export async function syncAllSubscribesToMetaobjects(
  admin: AdminApiContext["admin"],
  shop: string,
  subscribes: SubscribeForMetaobject[]
): Promise<{ success: boolean; results: Array<{ planId: number; success: boolean; error?: string }> }> {
  // TOML MIGRATION: Definitions are now managed via shopify.app.toml
  // await syncSubscribeMetaobjectDefinition(admin);

  const results: Array<{ planId: number; success: boolean; error?: string }> = [];
  let allSuccess = true;

  for (const subscribe of subscribes) {
    if (!subscribe.id) {
      results.push({ planId: 0, success: false, error: "Missing plan ID" });
      allSuccess = false;
      continue;
    }

    const result = await upsertSubscribeMetaobject(admin, shop, subscribe);
    results.push({
      planId: subscribe.id,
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
 * Remove metaobject for deleted subscribe plan
 */
export async function removeSubscribeMetaobject(
  admin: AdminApiContext["admin"],
  shop: string,
  planId: number,
  optionCodes?: number[]
): Promise<{ success: boolean; error?: string }> {
  return deleteSubscribeMetaobject(admin, shop, planId, optionCodes);
}
