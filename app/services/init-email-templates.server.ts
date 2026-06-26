/**
 * Initialize default email templates in the database
 * Run this ONCE globally to seed the email_templates table
 * NOT per-shop - these are global templates shared across all shops
 *
 * Pattern:
 * - Global templates have shop=NULL and is_system=true
 * - Shop customizations have shop set and override global templates
 */

import { db } from "../db.server";
import { emailTemplatesTable } from "../../drizzle/schema";
import { DEFAULT_EMAIL_TEMPLATES } from "../constants/email-templates-v2";
import { eq, and, isNull, notInArray } from "drizzle-orm";

export async function initializeEmailTemplates() {
  console.log("📧 Initializing email templates (GLOBAL - runs once)...");

  // Get all valid template keys from DEFAULT_EMAIL_TEMPLATES
  const validTemplateKeys = DEFAULT_EMAIL_TEMPLATES.map(t => t.template_key);

  // Delete obsolete global templates that no longer exist in DEFAULT_EMAIL_TEMPLATES
  try {
    const deletedTemplates = await db
      .delete(emailTemplatesTable)
      .where(and(
        isNull(emailTemplatesTable.shop),
        notInArray(emailTemplatesTable.template_key, validTemplateKeys)
      ))
      .returning({ template_key: emailTemplatesTable.template_key });

    if (deletedTemplates.length > 0) {
      console.log(`  🗑️  Removed ${deletedTemplates.length} obsolete template(s): ${deletedTemplates.map(t => t.template_key).join(', ')}`);
    }
  } catch (error) {
    console.error("  ❌ Error removing obsolete templates:", error);
  }

  // Insert or update templates from DEFAULT_EMAIL_TEMPLATES
  for (const template of DEFAULT_EMAIL_TEMPLATES) {
    try {
      // Check if global template already exists
      const existing = await db
        .select()
        .from(emailTemplatesTable)
        .where(and(
          eq(emailTemplatesTable.template_key, template.template_key),
          isNull(emailTemplatesTable.shop)
        ))
        .limit(1);

      if (existing.length > 0) {
        // Update existing global template
        await db
          .update(emailTemplatesTable)
          .set({
            template_type: template.template_type,
            name: template.name,
            description: template.description,
            subject: template.subject,
            html_content: template.html_content,
            text_content: template.text_content,
            variables_schema: template.variables_schema,
            is_system: template.is_system,
            is_active: true,
            is_default: true,
            updated_at: new Date(),
          })
          .where(and(
            eq(emailTemplatesTable.template_key, template.template_key),
            isNull(emailTemplatesTable.shop)
          ));

        console.log(`  ✅ Updated template: ${template.name}`);
      } else {
        // Insert new global template
        await db.insert(emailTemplatesTable).values({
          template_key: template.template_key,
          shop: null, // Global template
          template_type: template.template_type,
          name: template.name,
          description: template.description,
          subject: template.subject,
          html_content: template.html_content,
          text_content: template.text_content,
          variables: {},
          variables_schema: template.variables_schema,
          is_active: true,
          is_default: true,
          is_system: template.is_system,
        });

        console.log(`  ✅ Created template: ${template.name}`);
      }
    } catch (error) {
      console.error(`  ❌ Error with template ${template.name}:`, error);
    }
  }

  console.log("📧 Email templates initialization complete!");
}

/**
 * Ensure global email templates exist and are up-to-date.
 * Called on afterAuth - runs the upsert so any template HTML/text/schema
 * changes shipped in code reach the DB without operators needing to run
 * the seed script manually after deploy.
 *
 * initializeEmailTemplates is idempotent (UPSERT on (template_key, shop)
 * with shop=null), so calling it on each install/reauth is cheap and
 * keeps the global templates in sync with the source of truth in
 * constants/email-templates-v2.ts.
 */
export async function ensureGlobalEmailTemplates(): Promise<void> {
  await initializeEmailTemplates();
}
