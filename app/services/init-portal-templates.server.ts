/**
 * Initialize default portal templates in the database
 * Run this ONCE globally to seed the portal_templates table
 * NOT per-shop - these templates are shared across all shops
 *
 * Component-Based Architecture:
 * Each template has 5 components: Global, Dashboard, Details, Drawer, Cart
 */

import { db } from "../db.server";
import { portalTemplatesTable } from "../../drizzle/schema";
import { DEFAULT_TEMPLATES } from "../constants/portal-templates";
import { eq, notInArray } from "drizzle-orm";

export async function initializePortalTemplates() {
  console.log("🎨 Initializing portal templates (GLOBAL - runs once)...");

  // Get all valid template keys from DEFAULT_TEMPLATES
  const validTemplateKeys = DEFAULT_TEMPLATES.map(t => t.template_key);

  // Delete templates that no longer exist in DEFAULT_TEMPLATES
  try {
    const deletedTemplates = await db
      .delete(portalTemplatesTable)
      .where(notInArray(portalTemplatesTable.template_key, validTemplateKeys))
      .returning({ template_key: portalTemplatesTable.template_key });

    if (deletedTemplates.length > 0) {
      console.log(`  🗑️  Removed ${deletedTemplates.length} obsolete template(s): ${deletedTemplates.map(t => t.template_key).join(', ')}`);
    }
  } catch (error) {
    console.error("  ❌ Error removing obsolete templates:", error);
  }

  // Insert or update templates from DEFAULT_TEMPLATES
  for (const template of DEFAULT_TEMPLATES) {
    try {
      // Check if template already exists
      const existing = await db
        .select()
        .from(portalTemplatesTable)
        .where(eq(portalTemplatesTable.template_key, template.template_key))
        .limit(1);

      if (existing.length > 0) {
        // Update existing template with new component structure
        await db
          .update(portalTemplatesTable)
          .set({
            name: template.name,
            description: template.description,
            preview_image: template.preview_image,
            is_system: template.is_system,
            is_active: template.is_active,

            // Global component
            global_settings_schema: template.global_settings_schema,
            global_default_settings: template.global_default_settings,

            // Shop component (renamed from dashboard in v2)
            shop_settings_schema: template.shop_settings_schema,
            shop_default_settings: template.shop_default_settings,

            // Widget component
            widget_settings_schema: template.widget_settings_schema,
            widget_default_settings: template.widget_default_settings,

            updated_at: new Date(),
          })
          .where(eq(portalTemplatesTable.template_key, template.template_key));

        console.log(`  ✅ Updated template: ${template.name}`);
      } else {
        // Insert new template with component structure
        await db.insert(portalTemplatesTable).values({
          template_key: template.template_key,
          name: template.name,
          description: template.description,
          preview_image: template.preview_image,
          is_system: template.is_system,
          is_active: template.is_active,

          // Global component
          global_settings_schema: template.global_settings_schema,
          global_default_settings: template.global_default_settings,

          // Shop component (renamed from dashboard in v2)
          shop_settings_schema: template.shop_settings_schema,
          shop_default_settings: template.shop_default_settings,

          // Widget component
          widget_settings_schema: template.widget_settings_schema,
          widget_default_settings: template.widget_default_settings,
        });

        console.log(`  ✅ Created template: ${template.name}`);
      }
    } catch (error) {
      console.error(`  ❌ Error with template ${template.name}:`, error);
    }
  }

  console.log("🎨 Portal templates initialization complete!");
}
