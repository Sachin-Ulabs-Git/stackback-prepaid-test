/**
 * WhatsApp Notification Channel.
 *
 * Called by the dispatcher (notification-dispatcher.server.ts). This function
 * only ENQUEUES — all Graph API I/O happens in the WhatsApp send worker, so a
 * slow/broken Meta API never blocks the request or the email path. Returns a
 * ChannelResult (the dispatcher assigns it to results.whatsapp).
 */

import { whatsappQueue, type WaSendJob } from "../whatsapp/queue";
import { ensureWhatsappWorkers } from "../whatsapp/workers.start";
import { normalizePhone } from "../whatsapp/phone";
import { getShopConfig, logWaEvent } from "../whatsapp/config.server";

export async function sendWhatsAppNotification(
  shop: string,
  eventType: string,
  recipientPhone: string | null | undefined,
  variables: Record<string, any>,
): Promise<{ success: boolean; error?: string }> {
  const cfg = await getShopConfig(shop);
  if (!cfg) {
    console.warn(`[WA channel] ${eventType}: SKIPPED — no WhatsApp config for ${shop}.`);
    await logWaEvent({ shop, eventKey: eventType, direction: "outbound", status: "skipped_no_config" });
    return { success: false, error: "WhatsApp not configured" };
  }

  const phone = normalizePhone(recipientPhone, cfg.default_country_code);
  if (!phone) {
    console.warn(`[WA channel] ${eventType}: SKIPPED — no usable phone (raw='${recipientPhone ?? ""}').`);
    await logWaEvent({
      shop,
      eventKey: eventType,
      direction: "outbound",
      toPhone: recipientPhone ?? undefined,
      status: "skipped_no_phone",
    });
    return { success: false, error: "No usable phone number" };
  }

  ensureWhatsappWorkers();

  const job: WaSendJob = { shop, eventType, phone, payload: variables };
  await whatsappQueue.add("send", job, {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 86400, count: 10000 },
    removeOnFail: { age: 604800 },
  });
  console.log(`[WA channel] ${eventType}: queued send to ${phone} (raw='${recipientPhone ?? ""}').`);

  // Enqueued. Actual send/delivery status lands in whatsapp_message_events.
  return { success: true };
}
