/**
 * WhatsApp template management — global + shop merge pattern, mirroring
 * app/services/email-templates.server.ts. Global rows (shop = NULL) are seeded;
 * per-shop rows are created lazily on first edit and override the global.
 */

import { db } from "../../db.server";
import { whatsappTemplates, whatsappTemplateStatus } from "../../../drizzle/schema";
import { eq, and, desc, isNull } from "drizzle-orm";

type WhatsappTemplateRow = typeof whatsappTemplates.$inferSelect;

/** Per-shop Meta approval status for a template, by name + language. */
export async function getTemplateApprovalStatus(
  shop: string,
  providerTemplateName: string,
  language: string,
): Promise<string | null> {
  const [row] = await db
    .select({ status: whatsappTemplateStatus.status })
    .from(whatsappTemplateStatus)
    .where(
      and(
        eq(whatsappTemplateStatus.shop, shop),
        eq(whatsappTemplateStatus.provider_template_name, providerTemplateName),
        eq(whatsappTemplateStatus.language, language),
      ),
    )
    .limit(1);
  return row?.status ?? null;
}

/** Single template by id (used by the edit/preview routes). */
export async function getWhatsappTemplateById(id: number): Promise<WhatsappTemplateRow | undefined> {
  const [row] = await db.select().from(whatsappTemplates).where(eq(whatsappTemplates.id, id)).limit(1);
  return row;
}

/**
 * Effective template for an event: shop customization > global. Used by the
 * send path (resolveTemplate) and the edit prefill. Only returns active rows.
 */
export async function getActiveWhatsappTemplate(
  eventKey: string,
  shop: string,
): Promise<WhatsappTemplateRow | null> {
  const [globalRow] = await db
    .select()
    .from(whatsappTemplates)
    .where(and(eq(whatsappTemplates.event_key, eventKey), isNull(whatsappTemplates.shop), eq(whatsappTemplates.is_active, true)))
    .limit(1);

  if (!globalRow) return null;

  const [shopRow] = await db
    .select()
    .from(whatsappTemplates)
    .where(and(eq(whatsappTemplates.event_key, eventKey), eq(whatsappTemplates.shop, shop), eq(whatsappTemplates.is_active, true)))
    .limit(1);

  return shopRow ?? globalRow;
}

/**
 * All global templates with a per-shop customization flag + effective content,
 * for the WhatsApp tab list. Mirrors getTemplatesWithCustomizations.
 */
export async function getWhatsappTemplatesWithCustomizations(shop: string) {
  const globalTemplates = await db
    .select()
    .from(whatsappTemplates)
    .where(isNull(whatsappTemplates.shop))
    .orderBy(desc(whatsappTemplates.created_at));

  const shopTemplates = await db
    .select()
    .from(whatsappTemplates)
    .where(eq(whatsappTemplates.shop, shop));

  const statusRows = await db
    .select()
    .from(whatsappTemplateStatus)
    .where(eq(whatsappTemplateStatus.shop, shop));

  const shopByEvent = new Map(shopTemplates.map((t) => [t.event_key, t]));
  const statusByNameLang = new Map(
    statusRows.map((s) => [`${s.provider_template_name}|${s.language}`, s.status]),
  );

  return globalTemplates.map((g) => {
    const shopVersion = shopByEvent.get(g.event_key);
    const effective = shopVersion ?? g;
    return {
      ...g,
      hasShopCustomization: !!shopVersion,
      shopCustomizationId: shopVersion?.id ?? null,
      // Status of the row that would actually send (shop override > global),
      // looked up per-shop by the Meta template name + language.
      effectiveApprovalStatus:
        statusByNameLang.get(`${effective.provider_template_name}|${effective.language}`) ?? null,
    };
  });
}

/**
 * Pull every template's status from the provider and upsert per-shop status rows.
 * BSP-agnostic: uses adapter.listTemplates() — returns { supported:false } when the
 * shop has no config or the provider's adapter doesn't implement listTemplates.
 */
export async function syncWhatsappTemplateStatuses(shop: string): Promise<
  | { supported: false; reason: string }
  | { supported: true; synced: number; counts: { approved: number; pending: number; rejected: number; other: number } }
> {
  // Dynamic import: factory → config.server → templates.server is a static cycle.
  const { getAdapter } = await import("./factory");
  let adapter;
  try {
    adapter = await getAdapter(shop);
  } catch {
    return { supported: false, reason: "WhatsApp is not connected for this store." };
  }
  if (typeof adapter.listTemplates !== "function") {
    return { supported: false, reason: "Status sync is not supported for this provider yet." };
  }

  const remote = await adapter.listTemplates();
  const counts = { approved: 0, pending: 0, rejected: 0, other: 0 };

  for (const t of remote) {
    const status = String(t.status ?? "").toUpperCase();
    if (status === "APPROVED") counts.approved++;
    else if (status === "PENDING") counts.pending++;
    else if (status === "REJECTED") counts.rejected++;
    else counts.other++;

    await db
      .insert(whatsappTemplateStatus)
      .values({ shop, provider_template_name: t.name, language: t.language, status })
      .onConflictDoUpdate({
        target: [
          whatsappTemplateStatus.shop,
          whatsappTemplateStatus.provider_template_name,
          whatsappTemplateStatus.language,
        ],
        set: { status, last_synced_at: new Date(), updated_at: new Date() },
      });
  }

  return { supported: true, synced: remote.length, counts };
}

export interface WhatsappTemplateEdit {
  name?: string;
  header?: string;
  body?: string;
  cta_label?: string;
  provider_template_name?: string;
  language?: string;
  button_url_var?: string | null;
  is_enabled?: boolean;
}

/**
 * Write a per-shop override of a template (global untouched). Creates the shop
 * row by copying the global on first edit, then updates it. Mirrors
 * saveShopCustomization.
 */
export async function saveWhatsappShopCustomization(shop: string, eventKey: string, data: WhatsappTemplateEdit) {
  const [existing] = await db
    .select()
    .from(whatsappTemplates)
    .where(and(eq(whatsappTemplates.shop, shop), eq(whatsappTemplates.event_key, eventKey)))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(whatsappTemplates)
      .set({ ...data, updated_at: new Date() })
      .where(eq(whatsappTemplates.id, existing.id))
      .returning();
    return updated;
  }

  const [globalTemplate] = await db
    .select()
    .from(whatsappTemplates)
    .where(and(eq(whatsappTemplates.event_key, eventKey), isNull(whatsappTemplates.shop)))
    .limit(1);

  if (!globalTemplate) {
    throw new Error(`Global WhatsApp template not found for event: ${eventKey}`);
  }

  const [created] = await db
    .insert(whatsappTemplates)
    .values({
      template_key: null, // shop rows have no global key
      shop,
      event_key: globalTemplate.event_key,
      name: data.name ?? globalTemplate.name,
      header: data.header ?? globalTemplate.header,
      body: data.body ?? globalTemplate.body,
      category: globalTemplate.category,
      cta_label: data.cta_label ?? globalTemplate.cta_label,
      cta_url_type: globalTemplate.cta_url_type,
      variables_schema: globalTemplate.variables_schema,
      provider_template_name: data.provider_template_name ?? globalTemplate.provider_template_name,
      language: data.language ?? globalTemplate.language,
      variable_order: globalTemplate.variable_order,
      header_media_type: globalTemplate.header_media_type,
      button_url_var: data.button_url_var !== undefined ? data.button_url_var : globalTemplate.button_url_var,
      is_enabled: data.is_enabled ?? true,
      is_active: true,
      is_default: false,
      is_system: false,
    })
    .returning();
  return created;
}
