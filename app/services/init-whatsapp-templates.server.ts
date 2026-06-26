/**
 * Initialize default WhatsApp templates in the database.
 * Run ONCE globally to seed the whatsapp_templates table — these are global
 * templates (shop = NULL) shared across all shops, mirroring the email seed.
 *
 * Pattern:
 * - Global templates have shop = NULL and is_system = true
 * - Shop customizations have shop set and override the global template
 */

import { db } from "../db.server";
import { whatsappTemplates } from "../../drizzle/schema";
import { DEFAULT_WHATSAPP_TEMPLATES } from "../constants/whatsapp-templates";
import { eq, and, isNull, notInArray } from "drizzle-orm";

export async function initializeWhatsappTemplates() {
  console.log("💬 Initializing WhatsApp templates (GLOBAL - runs once)...");

  const validTemplateKeys = DEFAULT_WHATSAPP_TEMPLATES.map((t) => t.template_key);

  // Delete obsolete global templates no longer in DEFAULT_WHATSAPP_TEMPLATES.
  try {
    const deleted = await db
      .delete(whatsappTemplates)
      .where(and(isNull(whatsappTemplates.shop), notInArray(whatsappTemplates.template_key, validTemplateKeys)))
      .returning({ template_key: whatsappTemplates.template_key });
    if (deleted.length > 0) {
      console.log(`  🗑️  Removed ${deleted.length} obsolete template(s): ${deleted.map((t) => t.template_key).join(", ")}`);
    }
  } catch (error) {
    console.error("  ❌ Error removing obsolete templates:", error);
  }

  for (const template of DEFAULT_WHATSAPP_TEMPLATES) {
    try {
      const existing = await db
        .select()
        .from(whatsappTemplates)
        .where(and(eq(whatsappTemplates.template_key, template.template_key), isNull(whatsappTemplates.shop)))
        .limit(1);

      const content = {
        event_key: template.event_key,
        name: template.name,
        header: template.header,
        body: template.body,
        category: template.category,
        cta_label: template.cta_label,
        cta_url_type: template.cta_url_type,
        variables_schema: template.variables_schema,
        provider_template_name: template.provider_template_name,
        variable_order: template.variable_order,
        button_url_var: template.button_url_var,
        is_active: true,
        is_default: true,
        is_system: template.is_system,
      };

      if (existing.length > 0) {
        await db
          .update(whatsappTemplates)
          .set({ ...content, updated_at: new Date() })
          .where(and(eq(whatsappTemplates.template_key, template.template_key), isNull(whatsappTemplates.shop)));
        console.log(`  ✅ Updated template: ${template.name}`);
      } else {
        await db.insert(whatsappTemplates).values({
          template_key: template.template_key,
          shop: null, // Global template
          language: "en",
          ...content,
        });
        console.log(`  ✅ Created template: ${template.name}`);
      }
    } catch (error) {
      console.error(`  ❌ Error with template ${template.name}:`, error);
    }
  }

  console.log("💬 WhatsApp templates initialization complete!");
}

/**
 * Idempotent upsert of global WhatsApp templates — safe to call repeatedly.
 * Mirrors ensureGlobalEmailTemplates.
 */
export async function ensureGlobalWhatsappTemplates(): Promise<void> {
  await initializeWhatsappTemplates();
}
