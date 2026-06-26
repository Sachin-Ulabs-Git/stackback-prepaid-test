/**
 * WhatsApp queue processors. Exported as plain async fns (not module-scope
 * Workers) so importing this file is side-effect-free; ensureWhatsappWorkers()
 * binds them to Workers.
 */

import type { Job } from "bullmq";
import { db } from "../../db.server";
import { whatsappMessageEvents, whatsappOptIns, whatsappTemplateStatus } from "../../../drizzle/schema";
import { eq } from "drizzle-orm";
import { getAdapter } from "./factory";
import { resolveTemplate, logWaEvent, isOptedOut } from "./config.server";
import { mapEventPayload } from "./event-mappers";
import { WhatsAppCloudApiError } from "./adapters/cloud-api";
import type { WaSendJob, WaWebhookJob } from "./queue";

export async function processSend(job: Job<WaSendJob>): Promise<void> {
  const { shop, eventType, phone, payload, locale } = job.data;
  console.log(`[WA send] ${eventType} → ${phone} (${shop}) — processing`);

  // Honor STOP/UNSUBSCRIBE — never message an opted-out number (any category).
  if (await isOptedOut(shop, phone)) {
    console.warn(`[WA send] ${eventType} → ${phone}: SKIPPED — opted out (STOP). Clear whatsapp_opt_ins to re-test.`);
    await logWaEvent({ shop, eventKey: eventType, direction: "outbound", toPhone: phone, status: "skipped_opted_out" });
    return;
  }

  const tpl = await resolveTemplate(shop, eventType, locale);
  if (!tpl) {
    console.warn(`[WA send] ${eventType} → ${phone}: SKIPPED — no template mapping for this event.`);
    await logWaEvent({ shop, eventKey: eventType, direction: "outbound", toPhone: phone, status: "skipped_no_mapping" });
    return;
  }

  const context = mapEventPayload(eventType, payload);
  const bodyVariables = (tpl.variable_order as string[]).map((field) => context[field] ?? "");

  // Dynamic URL button (CTA): the approved template's button base ends in {{1}};
  // we send only the suffix that completes it (e.g. "subscription/123/4").
  const buttonVariables = tpl.button_url_var
    ? [{ index: 0, value: context[tpl.button_url_var] ?? "" }]
    : undefined;

  console.log(
    `[WA send] ${eventType} → ${phone}: template='${tpl.provider_template_name}' lang='${tpl.language}' vars=${JSON.stringify(bodyVariables)}${buttonVariables ? ` button=${JSON.stringify(buttonVariables[0].value)}` : ""}`,
  );

  try {
    const adapter = await getAdapter(shop);
    const result = await adapter.sendTemplate({
      to: phone,
      templateName: tpl.provider_template_name,
      language: tpl.language,
      bodyVariables,
      ...(buttonVariables ? { buttonVariables } : {}),
    });
    console.log(`[WA send] ${eventType} → ${phone}: ✅ accepted by Meta, messageId=${result.messageId}`);
    await logWaEvent({
      shop,
      eventKey: eventType,
      direction: "outbound",
      toPhone: phone,
      status: "sent",
      providerMessageId: result.messageId,
      templateName: tpl.provider_template_name,
      rawPayload: result.providerResponse,
    });
  } catch (err) {
    if (err instanceof WhatsAppCloudApiError) {
      console.error(
        `[WA send] ${eventType} → ${phone}: ❌ Meta error code=${err.code} subcode=${err.subcode} "${err.message}" terminal=${err.isTerminal}`,
        err.raw,
      );
      if (err.isTerminal) {
        // Permanent failure — record and swallow so BullMQ doesn't retry.
        await logWaEvent({
          shop,
          eventKey: eventType,
          direction: "outbound",
          toPhone: phone,
          status: "failed",
          errorCode: String(err.code),
          errorMessage: err.message,
        });
        return;
      }
    } else {
      console.error(`[WA send] ${eventType} → ${phone}: ❌ non-Meta error:`, err);
    }
    throw err; // retryable / unknown → BullMQ retries per job attempts
  }
}

export async function processWebhook(job: Job<WaWebhookJob>): Promise<void> {
  const { shop, event } = job.data;

  // Delivery/read/failed status for an outbound message we already logged.
  if (event.type === "status" && event.messageId) {
    console.log(`[WA inbound] status '${event.status}' for msg ${event.messageId}`);
    await db
      .update(whatsappMessageEvents)
      .set({
        status: event.status ?? null,
        error_code: event.errorCode != null ? String(event.errorCode) : null,
        error_message: event.errorMessage ?? null,
      })
      .where(eq(whatsappMessageEvents.provider_message_id, event.messageId));
    return;
  }

  // Inbound customer message — log it, and honor STOP/UNSUBSCRIBE opt-outs.
  if (event.type === "message") {
    console.log(`[WA inbound] message from ${event.from}: "${event.text ?? ""}"`);
    await db.insert(whatsappMessageEvents).values({
      shop,
      direction: "inbound",
      provider_message_id: event.messageId ?? null,
      from_phone: event.from ?? null,
      raw_payload: (event.raw as any) ?? null,
    });
    const body = (event.text ?? "").trim().toUpperCase();
    if (event.from && (body === "STOP" || body === "UNSUBSCRIBE")) {
      console.log(`[WA inbound] 🛑 opt-out recorded for ${event.from}`);
      await db
        .insert(whatsappOptIns)
        .values({
          shop,
          customer_phone: event.from,
          opted_out_at: new Date(),
          opted_in_source: "inbound_stop",
        })
        .onConflictDoUpdate({
          target: [whatsappOptIns.shop, whatsappOptIns.customer_phone],
          set: { opted_out_at: new Date() },
        });
    }
    return;
  }

  // Meta approval state change — record per-shop status keyed by (name, language).
  if (event.type === "template_status_update" && event.templateName && event.templateStatus) {
    const language = event.templateLanguage ?? "en";
    console.log(`[WA inbound] template '${event.templateName}' (${language}) → ${event.templateStatus}`);
    await db
      .insert(whatsappTemplateStatus)
      .values({
        shop,
        provider_template_name: event.templateName,
        language,
        status: event.templateStatus,
      })
      .onConflictDoUpdate({
        target: [
          whatsappTemplateStatus.shop,
          whatsappTemplateStatus.provider_template_name,
          whatsappTemplateStatus.language,
        ],
        set: { status: event.templateStatus, last_synced_at: new Date(), updated_at: new Date() },
      });
    return;
  }
  // unknown — no-op.
}
