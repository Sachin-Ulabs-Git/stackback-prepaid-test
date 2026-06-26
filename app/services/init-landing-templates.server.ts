/**
 * Initialize default landing page templates in the database
 * Run this ONCE globally to seed the landing_templates table
 * NOT per-shop — these templates are shared across all shops
 */

import { db } from "../db.server";
import { landingTemplatesTable } from "../../drizzle/schema";
import { DEFAULT_LANDING_TEMPLATES } from "../constants/landing-templates";
import { eq, notInArray } from "drizzle-orm";

export async function initializeLandingTemplates() {
  console.log("📄 Initializing landing page templates (GLOBAL - runs once)...");

  const validTemplateKeys = DEFAULT_LANDING_TEMPLATES.map((t) => t.template_key);

  // Delete templates that no longer exist in DEFAULT_LANDING_TEMPLATES
  try {
    const deletedTemplates = await db
      .delete(landingTemplatesTable)
      .where(notInArray(landingTemplatesTable.template_key, validTemplateKeys))
      .returning({ template_key: landingTemplatesTable.template_key });

    if (deletedTemplates.length > 0) {
      console.log(
        `  🗑️  Removed ${deletedTemplates.length} obsolete template(s): ${deletedTemplates.map((t) => t.template_key).join(", ")}`,
      );
    }
  } catch (error) {
    console.error("  ❌ Error removing obsolete templates:", error);
  }

  for (const template of DEFAULT_LANDING_TEMPLATES) {
    try {
      const existing = await db
        .select()
        .from(landingTemplatesTable)
        .where(eq(landingTemplatesTable.template_key, template.template_key))
        .limit(1);

      if (existing.length > 0) {
        await db
          .update(landingTemplatesTable)
          .set({
            type: template.type,
            name: template.name,
            description: template.description,
            preview_image: template.preview_image,
            is_system: template.is_system,
            is_active: template.is_active,
            settings_schema: template.settings_schema,
            default_settings: template.default_settings,
            updated_at: new Date(),
          })
          .where(eq(landingTemplatesTable.template_key, template.template_key));
        console.log(`  ✅ Updated template: ${template.name}`);
      } else {
        await db.insert(landingTemplatesTable).values({
          template_key: template.template_key,
          type: template.type,
          name: template.name,
          description: template.description,
          preview_image: template.preview_image,
          is_system: template.is_system,
          is_active: template.is_active,
          settings_schema: template.settings_schema,
          default_settings: template.default_settings,
        });
        console.log(`  ✅ Created template: ${template.name}`);
      }
    } catch (error) {
      console.error(`  ❌ Error with template ${template.name}:`, error);
    }
  }

  console.log("📄 Landing page templates initialization complete!");
}
