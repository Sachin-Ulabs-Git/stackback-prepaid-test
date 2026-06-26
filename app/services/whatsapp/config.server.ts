/**
 * WhatsApp config + message-log data access.
 *
 * `whatsapp_configs` holds credentials only (encrypted). The channel enable
 * flag lives in `settings.notification_channels.whatsapp.enabled` — same gate
 * the dispatcher already reads.
 */

import { db } from "../../db.server";
import {
  whatsappConfigs,
  whatsappTemplates,
  whatsappMessageEvents,
  whatsappOptIns,
  notificationTemplateMap,
  settingsTable,
} from "../../../drizzle/schema";
import { and, eq, isNull, isNotNull } from "drizzle-orm";
import { encryptCredentials } from "./crypto";
import { getActiveWhatsappTemplate } from "./templates.server";
import type { WhatsAppProvider } from "./types";

export async function getShopConfig(shop: string) {
  const rows = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.shop, shop)).limit(1);
  return rows[0] ?? null;
}

/** Cloud API webhook is app-level: resolve the merchant by the WABA id in the payload. */
export async function getShopByWabaId(wabaId: string) {
  const rows = await db
    .select()
    .from(whatsappConfigs)
    .where(eq(whatsappConfigs.waba_id, wabaId))
    .limit(1);
  return rows[0] ?? null;
}

export interface UpsertConfigInput {
  provider: WhatsAppProvider;
  accessToken: string;
  phoneNumberId?: string;
  wabaId?: string;
  defaultLanguage?: string;
  defaultCountryCode?: string;
}

export async function upsertWhatsappConfig(shop: string, input: UpsertConfigInput) {
  const credentials = encryptCredentials({ accessToken: input.accessToken });
  const values = {
    provider: input.provider,
    credentials,
    phone_number_id: input.phoneNumberId ?? null,
    waba_id: input.wabaId ?? null,
    default_language: input.defaultLanguage ?? "en",
    default_country_code: input.defaultCountryCode ?? "IN",
    updated_at: new Date(),
  };
  const existing = await getShopConfig(shop);
  if (existing) {
    await db.update(whatsappConfigs).set(values).where(eq(whatsappConfigs.shop, shop));
  } else {
    await db.insert(whatsappConfigs).values({ shop, ...values });
  }
}

/** Set whatsapp:{enabled,provider} in settings.notification_channels, preserving other channels/overrides. */
export async function setWhatsappChannelEnabled(
  shop: string,
  enabled: boolean,
  provider: WhatsAppProvider = "cloud_api",
) {
  const rows = await db
    .select({ nc: settingsTable.notification_channels })
    .from(settingsTable)
    .where(eq(settingsTable.shop, shop))
    .limit(1);
  if (!rows.length) {
    console.warn(`[WA] No settings row for ${shop} — cannot set channel (run app setup first).`);
    return;
  }
  const current = (rows[0]?.nc as any) ?? {};
  const next = {
    ...current,
    whatsapp: { enabled, provider },
    event_overrides: current.event_overrides ?? {},
  };
  await db.update(settingsTable).set({ notification_channels: next }).where(eq(settingsTable.shop, shop));
}

/** Convenience: turn the WhatsApp channel ON. */
export async function enableWhatsappChannel(shop: string, provider: WhatsAppProvider = "cloud_api") {
  return setWhatsappChannelEnabled(shop, true, provider);
}

/**
 * Explicit event→template mapping (notification_template_map) takes precedence:
 * a shop-specific row wins over a global one. Returns the mapped enabled
 * whatsapp_templates row, or null to fall through to the legacy event_key lookup.
 */
async function resolveMappedWhatsappTemplate(shop: string, eventKey: string) {
  const [shopMap] = await db
    .select({ template_id: notificationTemplateMap.template_id })
    .from(notificationTemplateMap)
    .where(
      and(
        eq(notificationTemplateMap.event_key, eventKey),
        eq(notificationTemplateMap.channel, "whatsapp"),
        eq(notificationTemplateMap.shop, shop),
        eq(notificationTemplateMap.is_enabled, true),
      ),
    )
    .limit(1);

  let templateId = shopMap?.template_id;
  if (templateId === undefined) {
    const [globalMap] = await db
      .select({ template_id: notificationTemplateMap.template_id })
      .from(notificationTemplateMap)
      .where(
        and(
          eq(notificationTemplateMap.event_key, eventKey),
          eq(notificationTemplateMap.channel, "whatsapp"),
          isNull(notificationTemplateMap.shop),
          eq(notificationTemplateMap.is_enabled, true),
        ),
      )
      .limit(1);
    templateId = globalMap?.template_id;
  }

  if (templateId === undefined) return null;

  const [tpl] = await db
    .select()
    .from(whatsappTemplates)
    .where(and(eq(whatsappTemplates.id, templateId), eq(whatsappTemplates.is_enabled, true)))
    .limit(1);
  return tpl ?? null;
}

/**
 * Resolve the template to send for an event. An explicit notification_template_map
 * entry wins; otherwise the seeded content row, shop-override → global (mirrors
 * getActiveEmailTemplate). A disabled effective row (is_enabled=false) sends nothing.
 */
export async function resolveTemplate(shop: string, eventKey: string, _locale?: string) {
  const mapped = await resolveMappedWhatsappTemplate(shop, eventKey);
  if (mapped) return mapped;

  const tpl = await getActiveWhatsappTemplate(eventKey, shop);
  if (tpl && tpl.is_enabled) return tpl;
  return null;
}

export interface WaEventLog {
  shop: string;
  eventKey?: string;
  direction: "outbound" | "inbound";
  toPhone?: string;
  fromPhone?: string;
  status?: string;
  providerMessageId?: string;
  templateName?: string;
  errorCode?: string;
  errorMessage?: string;
  rawPayload?: unknown;
}

/** True if this number has opted out of WhatsApp (sent STOP) for the shop. */
export async function isOptedOut(shop: string, phone: string): Promise<boolean> {
  const rows = await db
    .select({ id: whatsappOptIns.id })
    .from(whatsappOptIns)
    .where(
      and(
        eq(whatsappOptIns.shop, shop),
        eq(whatsappOptIns.customer_phone, phone),
        isNotNull(whatsappOptIns.opted_out_at),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function logWaEvent(row: WaEventLog) {
  await db.insert(whatsappMessageEvents).values({
    shop: row.shop,
    event_key: row.eventKey ?? null,
    direction: row.direction,
    to_phone: row.toPhone ?? null,
    from_phone: row.fromPhone ?? null,
    status: row.status ?? null,
    provider_message_id: row.providerMessageId ?? null,
    template_name: row.templateName ?? null,
    error_code: row.errorCode ?? null,
    error_message: row.errorMessage ?? null,
    raw_payload: (row.rawPayload as any) ?? null,
  });
}

/**
 * Dev/sandbox seed: writes a cloud_api config from META_WA_DEV_* and flips the
 * channel on for the given shop. Templates come from the global seed
 * (initializeWhatsappTemplates); per-shop overrides via saveWhatsappShopCustomization.
 */
export async function seedDevWhatsappConfig(shop: string) {
  const accessToken = process.env.META_WA_DEV_ACCESS_TOKEN;
  const phoneNumberId = process.env.META_WA_DEV_PHONE_ID;
  const wabaId = process.env.META_WA_DEV_WABA_ID;
  if (!accessToken || !phoneNumberId || !wabaId) {
    throw new Error("META_WA_DEV_ACCESS_TOKEN / META_WA_DEV_PHONE_ID / META_WA_DEV_WABA_ID must be set");
  }
  await upsertWhatsappConfig(shop, { provider: "cloud_api", accessToken, phoneNumberId, wabaId });
  await enableWhatsappChannel(shop, "cloud_api");
}
