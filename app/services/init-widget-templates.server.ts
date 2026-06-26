/**
 * Initialize default widget templates (widget TYPE catalog) in the DB.
 * Run ONCE globally to seed widget_templates — shared across all shops.
 */

import { db } from "../db.server";
import { widgetTemplatesTable } from "../../drizzle/schema";
import { DEFAULT_WIDGET_TEMPLATES } from "../constants/widget-templates";
import { eq, notInArray } from "drizzle-orm";

export async function initializeWidgetTemplates() {
  console.log("🧩 Initializing widget templates (GLOBAL - runs once)...");

  const validKeys = DEFAULT_WIDGET_TEMPLATES.map((t) => t.template_key);

  try {
    const deleted = await db
      .delete(widgetTemplatesTable)
      .where(notInArray(widgetTemplatesTable.template_key, validKeys))
      .returning({ template_key: widgetTemplatesTable.template_key });
    if (deleted.length > 0) {
      console.log(`  🗑️  Removed obsolete widget template(s): ${deleted.map((t) => t.template_key).join(", ")}`);
    }
  } catch (error) {
    console.error("  ❌ Error removing obsolete widget templates:", error);
  }

  for (const t of DEFAULT_WIDGET_TEMPLATES) {
    try {
      const existing = await db
        .select()
        .from(widgetTemplatesTable)
        .where(eq(widgetTemplatesTable.template_key, t.template_key))
        .limit(1);

      if (existing.length > 0) {
        await db
          .update(widgetTemplatesTable)
          .set({
            name: t.name,
            description: t.description,
            preview_image: t.preview_image,
            category: t.category,
            settings_schema: t.settings_schema,
            default_settings: t.default_settings,
            is_system: t.is_system,
            is_active: t.is_active,
            updated_at: new Date(),
          })
          .where(eq(widgetTemplatesTable.template_key, t.template_key));
        console.log(`  ✅ Updated widget template: ${t.name}`);
      } else {
        await db.insert(widgetTemplatesTable).values({
          template_key: t.template_key,
          name: t.name,
          description: t.description,
          preview_image: t.preview_image,
          category: t.category,
          settings_schema: t.settings_schema,
          default_settings: t.default_settings,
          is_system: t.is_system,
          is_active: t.is_active,
        });
        console.log(`  ✅ Created widget template: ${t.name}`);
      }
    } catch (error) {
      console.error(`  ❌ Error with widget template ${t.name}:`, error);
    }
  }

  console.log("🧩 Widget templates initialization complete!");
}
