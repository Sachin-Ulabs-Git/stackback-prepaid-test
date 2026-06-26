/**
 * Email template management service
 */

import { db } from "../db.server";
import { emailTemplatesTable, emailLogsTable, notificationTemplateMap } from "../../drizzle/schema";
import { eq, and, desc, isNull } from "drizzle-orm";

/**
 * Get a single template by ID
 */
export async function getTemplateById(id: number) {
  const [template] = await db
    .select()
    .from(emailTemplatesTable)
    .where(eq(emailTemplatesTable.id, id))
    .limit(1);

  return template;
}

/**
 * Get email logs for a shop
 */
export async function getEmailLogs(shop: string, limit: number = 50) {
  const logs = await db
    .select()
    .from(emailLogsTable)
    .where(eq(emailLogsTable.shop, shop))
    .orderBy(desc(emailLogsTable.sent_at))
    .limit(limit);

  return logs;
}

/**
 * Get email logs for a specific template
 */
export async function getTemplateEmailLogs(templateId: number, limit: number = 50) {
  const logs = await db
    .select()
    .from(emailLogsTable)
    .where(eq(emailLogsTable.template_id, templateId))
    .orderBy(desc(emailLogsTable.sent_at))
    .limit(limit);

  return logs;
}

// Re-export from constants for server-side use
export { DEFAULT_TEMPLATE_VARIABLES } from "../constants/email-templates-v2";

// ============================================================================
// NEW: Global + Shop Merge Pattern Functions
// ============================================================================

/**
 * Resolve an email template via the explicit notification_template_map.
 * Returns the mapped, active template (shop-specific row preferred over global),
 * or null when no enabled mapping exists for this event — callers then fall back
 * to the legacy `template_type == eventKey` convention.
 */
async function resolveMappedEmailTemplate(
  eventKey: string,
  shop: string
): Promise<typeof emailTemplatesTable.$inferSelect | null> {
  // Shop-specific mapping wins, then global (shop IS NULL).
  const [shopMap] = await db
    .select({ template_id: notificationTemplateMap.template_id })
    .from(notificationTemplateMap)
    .where(and(
      eq(notificationTemplateMap.event_key, eventKey),
      eq(notificationTemplateMap.channel, "email"),
      eq(notificationTemplateMap.shop, shop),
      eq(notificationTemplateMap.is_enabled, true),
    ))
    .limit(1);

  let templateId = shopMap?.template_id;
  if (templateId === undefined) {
    const [globalMap] = await db
      .select({ template_id: notificationTemplateMap.template_id })
      .from(notificationTemplateMap)
      .where(and(
        eq(notificationTemplateMap.event_key, eventKey),
        eq(notificationTemplateMap.channel, "email"),
        isNull(notificationTemplateMap.shop),
        eq(notificationTemplateMap.is_enabled, true),
      ))
      .limit(1);
    templateId = globalMap?.template_id;
  }

  if (templateId === undefined) return null;

  const [template] = await db
    .select()
    .from(emailTemplatesTable)
    .where(and(
      eq(emailTemplatesTable.id, templateId),
      eq(emailTemplatesTable.is_active, true),
    ))
    .limit(1);

  return template ?? null;
}

/**
 * Get active email template for a type, merging global + shop customizations
 * Priority: Shop customization > Global template
 */
export async function getActiveEmailTemplate(
  templateType: string,
  shop: string
): Promise<typeof emailTemplatesTable.$inferSelect | null> {
  // 0. Explicit event→template mapping (DB-driven selection) takes precedence.
  //    The incoming `templateType` is treated as the event key. A shop-specific
  //    map row wins over a global one; if neither exists we fall through to the
  //    legacy `template_type == eventKey` convention below (zero behavior change).
  const mapped = await resolveMappedEmailTemplate(templateType, shop);
  if (mapped) return mapped;

  // 1. Get global template
  const [globalTemplate] = await db
    .select()
    .from(emailTemplatesTable)
    .where(and(
      eq(emailTemplatesTable.template_type, templateType),
      isNull(emailTemplatesTable.shop),
      eq(emailTemplatesTable.is_active, true)
    ))
    .limit(1);

  if (!globalTemplate) return null;

  // 2. Get shop customization (if exists)
  const [shopCustomization] = await db
    .select()
    .from(emailTemplatesTable)
    .where(and(
      eq(emailTemplatesTable.template_type, templateType),
      eq(emailTemplatesTable.shop, shop),
      eq(emailTemplatesTable.is_active, true)
    ))
    .limit(1);

  // 3. Return shop customization if exists, otherwise global
  if (shopCustomization) {
    return shopCustomization;
  }

  return globalTemplate;
}

/**
 * Get all templates for a shop, organized by template_type
 * Returns global templates with shop customization status
 */
export async function getTemplatesWithCustomizations(shop: string) {
  // Get all global templates
  const globalTemplates = await db
    .select()
    .from(emailTemplatesTable)
    .where(isNull(emailTemplatesTable.shop))
    .orderBy(desc(emailTemplatesTable.created_at));

  // Get shop-specific templates
  const shopTemplates = await db
    .select()
    .from(emailTemplatesTable)
    .where(eq(emailTemplatesTable.shop, shop))
    .orderBy(desc(emailTemplatesTable.created_at));

  // Create a map of shop customizations by template_type
  const shopCustomizations = new Map(
    shopTemplates.map(t => [t.template_type, t])
  );

  // Merge: for each global template, check if there's a shop customization
  return globalTemplates.map(globalTemplate => {
    const shopVersion = shopCustomizations.get(globalTemplate.template_type);
    return {
      ...globalTemplate,
      hasShopCustomization: !!shopVersion,
      shopCustomizationId: shopVersion?.id || null,
      // Use shop version's content if exists
      effectiveSubject: shopVersion?.subject || globalTemplate.subject,
      effectiveHtmlContent: shopVersion?.html_content || globalTemplate.html_content,
      effectiveTextContent: shopVersion?.text_content || globalTemplate.text_content,
    };
  });
}

/**
 * Save a shop-specific customization of a template
 * Creates a new shop-specific row that overrides the global template
 */
export async function saveShopCustomization(
  shop: string,
  templateType: string,
  data: {
    subject?: string;
    html_content?: string;
    text_content?: string;
    name?: string;
  }
) {
  // Check if shop customization already exists
  const [existing] = await db
    .select()
    .from(emailTemplatesTable)
    .where(and(
      eq(emailTemplatesTable.shop, shop),
      eq(emailTemplatesTable.template_type, templateType)
    ))
    .limit(1);

  if (existing) {
    // Update existing shop customization
    const [updated] = await db
      .update(emailTemplatesTable)
      .set({
        ...data,
        updated_at: new Date(),
      })
      .where(eq(emailTemplatesTable.id, existing.id))
      .returning();

    return updated;
  }

  // Get global template to copy base data
  const [globalTemplate] = await db
    .select()
    .from(emailTemplatesTable)
    .where(and(
      eq(emailTemplatesTable.template_type, templateType),
      isNull(emailTemplatesTable.shop)
    ))
    .limit(1);

  if (!globalTemplate) {
    throw new Error(`Global template not found for type: ${templateType}`);
  }

  // Create new shop customization
  const [created] = await db
    .insert(emailTemplatesTable)
    .values({
      shop,
      template_key: null, // Shop customizations don't have template_key
      template_type: templateType,
      name: data.name || `${globalTemplate.name} (Customized)`,
      description: globalTemplate.description,
      subject: data.subject || globalTemplate.subject,
      html_content: data.html_content || globalTemplate.html_content,
      text_content: data.text_content || globalTemplate.text_content,
      variables: globalTemplate.variables,
      variables_schema: globalTemplate.variables_schema,
      is_active: true,
      is_default: false,
      is_system: false,
    })
    .returning();

  return created;
}

/**
 * Reset shop template to global default
 * Deletes the shop-specific customization
 */
export async function resetToGlobalTemplate(shop: string, templateType: string) {
  const result = await db
    .delete(emailTemplatesTable)
    .where(and(
      eq(emailTemplatesTable.shop, shop),
      eq(emailTemplatesTable.template_type, templateType)
    ))
    .returning();

  return result.length > 0;
}

