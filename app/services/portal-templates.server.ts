import { db } from "../db.server";
import { portalTemplatesTable, shopPortalSettingsTable, settingsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import {
  createMetaobjectDefinition,
  upsertTemplateSettingsMetaobject,
  getTemplateConfig,
  shopToHandle,
} from "./portal-metaobject.server";

// ==========================================
// TYPES
// ==========================================

// Component-specific settings structure (v2: dashboard → shop)
export interface ComponentSettings {
  global?: any; // Brand chrome + nav visibility
  shop?: any; // Shop tab + portal page config (was `dashboard` in v1)
  widget?: any; // Purchase options widget
  details?: any; // Timeline, actions display
  drawer?: any; // Drawer position, animation
  cart?: any; // Cart drawer settings
}

export interface PortalTemplate {
  id: number;
  template_key: string;
  name: string;
  description: string | null;
  preview_image: string | null;
  is_system: boolean;
  is_active: boolean;

  // Global component
  global_settings_schema: any;
  global_default_settings: any;

  // Shop component (renamed from dashboard in v2)
  shop_settings_schema: any;
  shop_default_settings: any;

  // Widget component (not read in this service but kept in shape for typing).
  widget_settings_schema?: any;
  widget_default_settings?: any;

  created_at: Date;
  updated_at: Date;
}

export interface ShopPortalSettings {
  id: number;
  shop: string;
  active_template_id: number | null;
  custom_settings: ComponentSettings | null; // Now component-based
  custom_css: string | null;
  custom_domain: string | null;
  is_enabled: boolean;
  metaobject_id: string | null; // Shopify metaobject GID
  metaobject_handle: string | null; // Metaobject handle
  created_at: Date;
  updated_at: Date;
}

// ==========================================
// TEMPLATE FUNCTIONS
// ==========================================

/**
 * Get all active portal templates
 */
export async function getPortalTemplates(): Promise<PortalTemplate[]> {
  const templates = await db
    .select()
    .from(portalTemplatesTable)
    .where(eq(portalTemplatesTable.is_active, true));

  return templates as PortalTemplate[];
}

/**
 * Get a specific portal template by ID
 */
export async function getPortalTemplate(id: number): Promise<PortalTemplate | null> {
  const templates = await db
    .select()
    .from(portalTemplatesTable)
    .where(eq(portalTemplatesTable.id, id))
    .limit(1);

  return templates.length > 0 ? (templates[0] as PortalTemplate) : null;
}

/**
 * Get a specific portal template by key
 */
export async function getPortalTemplateByKey(key: string): Promise<PortalTemplate | null> {
  const templates = await db
    .select()
    .from(portalTemplatesTable)
    .where(eq(portalTemplatesTable.template_key, key))
    .limit(1);

  return templates.length > 0 ? (templates[0] as PortalTemplate) : null;
}

// ==========================================
// SHOP PORTAL SETTINGS FUNCTIONS
// ==========================================

/**
 * Get shop's portal settings (creates default if doesn't exist)
 * Also ensures metaobject entry exists if admin client is provided
 * @param shop - Shop domain
 * @param admin - Optional admin client for creating metaobject if missing
 */
export async function getShopPortalSettings(
  shop: string,
  admin?: AdminApiContext["admin"]
): Promise<ShopPortalSettings> {
  let settings = await db
    .select()
    .from(shopPortalSettingsTable)
    .where(eq(shopPortalSettingsTable.shop, shop))
    .limit(1);

  // Create default settings if doesn't exist
  if (settings.length === 0) {
    const defaultTemplate = await getPortalTemplateByKey("modern");

    const newSettings = await db
      .insert(shopPortalSettingsTable)
      .values({
        shop,
        active_template_id: defaultTemplate?.id || null,
        custom_settings: null,
        custom_css: null,
        is_enabled: true,
      })
      .returning();

    settings = newSettings;
  }

  const shopSettings = settings[0] as ShopPortalSettings;

  // Check if metaobject entry exists, create if missing and admin is provided
  if (admin && !shopSettings.metaobject_id) {
    const template = shopSettings.active_template_id
      ? await getPortalTemplate(shopSettings.active_template_id)
      : await getPortalTemplateByKey("modern");

    if (template) {
      const templateKey = template.template_key;
      const templateConfig = getTemplateConfig(templateKey);

      if (templateConfig) {
        try {
          // Ensure definition exists
          await createMetaobjectDefinition(admin, templateKey);

          // Create instance with current settings or defaults
          const settingsToSync = shopSettings.custom_settings
            ? flattenComponentSettingsLocal(shopSettings.custom_settings)
            : templateConfig.defaults;

          const result = await upsertTemplateSettingsMetaobject(
            admin,
            shop,
            templateKey,
            settingsToSync
          );

          if (result.success && result.id) {
            // Fetch install ID for handle generation
            const installIdRow = await db.select({ installId: settingsTable.metaobject_install_id }).from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
            const handle = shopToHandle(shop, installIdRow[0]?.installId || "");

            // Update DB with metaobject info
            await db
              .update(shopPortalSettingsTable)
              .set({
                metaobject_id: result.id,
                metaobject_handle: handle,
                updated_at: new Date(),
              })
              .where(eq(shopPortalSettingsTable.shop, shop));

            // Update local object
            shopSettings.metaobject_id = result.id;
            shopSettings.metaobject_handle = handle;

            console.log(`✅ Created metaobject entry for ${shop}: ${result.id}`);
          }
        } catch (error) {
          console.warn(`⚠️ Failed to create metaobject for ${shop}:`, error);
          // Don't fail - portal can still work from DB settings
        }
      }
    }
  }

  return shopSettings;
}

/**
 * Flatten component settings to single object for metaobject sync
 */
function flattenComponentSettingsLocal(componentSettings: ComponentSettings | null): Record<string, any> {
  if (!componentSettings) return {};

  const flattened: Record<string, any> = {};

  for (const [, settings] of Object.entries(componentSettings)) {
    if (typeof settings === "object" && settings !== null) {
      Object.assign(flattened, settings);
    }
  }

  return flattened;
}

/**
 * Update shop's portal settings
 */
export async function updateShopPortalSettings(
  shop: string,
  updates: Partial<ShopPortalSettings>
): Promise<ShopPortalSettings> {
  const updated = await db
    .update(shopPortalSettingsTable)
    .set({
      ...updates,
      updated_at: new Date(),
    })
    .where(eq(shopPortalSettingsTable.shop, shop))
    .returning();

  return updated[0] as ShopPortalSettings;
}

// ==========================================
// TEMPLATE COMPILATION FUNCTIONS
// ==========================================

/**
 * Merge component settings (deep merge for nested objects)
 */
export function mergeComponentSettings(
  defaultSettings: any,
  customSettings: any | null
): any {
  if (!customSettings) {
    return defaultSettings;
  }

  // Deep merge
  const merged = { ...defaultSettings };
  Object.keys(customSettings).forEach(key => {
    if (typeof customSettings[key] === 'object' && !Array.isArray(customSettings[key])) {
      merged[key] = { ...(merged[key] || {}), ...customSettings[key] };
    } else {
      merged[key] = customSettings[key];
    }
  });

  return merged;
}

/**
 * Compile CSS/HTML template with actual setting values
 * Replaces <%=key%> with actual values
 * (Uses <%= %> syntax to avoid conflicts with Shopify Liquid {{ }} syntax)
 */
export function compileTemplate(
  template: string,
  settings: any
): string {
  let compiled = template;

  // Replace all <%=key%> style placeholders
  const replaceVariables = (obj: any, prefix: string = '') => {
    Object.entries(obj).forEach(([key, value]) => {
      if (typeof value === 'object' && !Array.isArray(value) && value !== null) {
        replaceVariables(value, prefix ? `${prefix}.${key}` : key);
      } else {
        const fullKey = prefix ? `${prefix}.${key}` : key;
        // Match <%=variable%> syntax (with optional spaces)
        const placeholder = new RegExp(`<%=\\s*${fullKey}\\s*%>`, 'g');
        compiled = compiled.replace(placeholder, String(value));
      }
    });
  };

  replaceVariables(settings);
  return compiled;
}

/**
 * Get compiled portal configuration for a specific page.
 *
 * Returns merged settings (shop custom + template defaults) for the three
 * live surfaces — global, page (dashboard|details), widget — plus
 * shop-level custom CSS and enabled flag. HTML/CSS templates from the
 * template row are no longer returned; React drives all rendering, and
 * the on-template HTML/CSS blobs have been emptied.
 */
export async function getCompiledPortalConfig(
  shop: string,
  // Legacy param — the only live page type is 'dashboard'. Kept as an optional
  // positional arg so existing callers (`getCompiledPortalConfig(shop, 'dashboard')`)
  // don't need to be updated in one sweep. Ignored internally.
  _pageType: 'dashboard' = 'dashboard'
): Promise<{
  template: PortalTemplate;
  globalSettings: any;
  pageSettings: any;
  widgetSettings: any;
  customCSS: string | null;
  isEnabled: boolean;
}> {
  // Get shop's portal settings
  const shopSettings = await getShopPortalSettings(shop);

  // Get active template
  let template: PortalTemplate | null = null;
  if (shopSettings.active_template_id) {
    template = await getPortalTemplate(shopSettings.active_template_id);
  }

  // Fallback to modern template if no active template
  if (!template) {
    template = await getPortalTemplateByKey("modern");
  }

  if (!template) {
    throw new Error("No portal template available");
  }

  // Merge settings for each component
  const shopCustom = shopSettings.custom_settings || {};

  const globalSettings = mergeComponentSettings(
    template.global_default_settings || {},
    shopCustom.global || null
  );

  const pageSettings = mergeComponentSettings(
    template.shop_default_settings || {},
    shopCustom.shop || null
  );

  const widgetSettings = mergeComponentSettings(
    template.widget_default_settings || {},
    shopCustom.widget || null
  );

  return {
    template,
    globalSettings,
    pageSettings,
    widgetSettings,
    customCSS: shopSettings.custom_css,
    isEnabled: shopSettings.is_enabled,
  };
}

/**
 * Legacy function for backward compatibility
 * TODO: Remove after migrating all code to use getCompiledPortalConfig
 */
export function mergeSettings(defaultSettings: any, customSettings: any): any {
  return mergeComponentSettings(defaultSettings, customSettings);
}
