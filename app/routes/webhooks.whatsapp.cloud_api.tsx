/**
 * WhatsApp Cloud API webhook — single APP-LEVEL URL (no path params).
 *
 * Configured once in the Meta App dashboard. Every merchant's WABA fires here;
 * we resolve which shop by the WABA id (entry[].id) → whatsapp_configs.waba_id.
 * Signature verified with our app secret (META_APP_SECRET).
 *
 * NOT a Shopify webhook — not in shopify.app.toml; intentionally unauthenticated
 * (Meta calls it without Shopify auth). Returns 200 fast; heavy work is queued.
 */

import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { CloudApiAdapter } from "../services/whatsapp/adapters/cloud-api";
import { whatsappWebhookQueue } from "../services/whatsapp/queue";
import { ensureWhatsappWorkers } from "../services/whatsapp/workers.start";
import { getShopByWabaId } from "../services/whatsapp/config.server";

// GET — Meta verification handshake: echo hub.challenge when the verify token matches.
export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  if (
    url.searchParams.get("hub.mode") === "subscribe" &&
    url.searchParams.get("hub.verify_token") === process.env.META_WEBHOOK_VERIFY_TOKEN
  ) {
    return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("forbidden", { status: 403 });
}

// POST — verify signature, parse, resolve shop by WABA id, enqueue, ack fast.
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return new Response("method not allowed", { status: 405 });

  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256") ?? "";
  console.log(`[WA webhook] POST received — sig ${signature ? "present" : "MISSING"}, ${rawBody.length}b`);

  // Throwaway adapter: only used for app-level signature verification + parsing.
  const verifier = new CloudApiAdapter({
    accessToken: "",
    phoneNumberId: "",
    wabaId: "",
    appSecret: process.env.META_APP_SECRET,
  });

  if (!verifier.verifyWebhookSignature(rawBody, signature)) {
    console.warn("[WA webhook] ❌ bad signature — dropping (check META_APP_SECRET)");
    return new Response("bad signature", { status: 401 });
  }
  console.log("[WA webhook] ✓ signature ok");

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response("ok", { status: 200 }); // ignore unparseable, still 200
  }

  const events = verifier.parseWebhook(payload);
  console.log(`[WA webhook] parsed ${events.length} event(s): ${events.map((e) => e.type).join(", ") || "none"}`);
  if (events.length) {
    ensureWhatsappWorkers();
    for (const ev of events) {
      if (!ev.wabaId) {
        console.warn("[WA webhook] event has no wabaId — skipping");
        continue;
      }
      const cfg = await getShopByWabaId(ev.wabaId);
      if (!cfg) {
        console.warn(`[WA webhook] no config for waba ${ev.wabaId} — ignoring (not ours?)`);
        continue;
      }
      console.log(`[WA webhook] → queued ${ev.type} for ${cfg.shop} (from=${ev.from ?? ""} text=${ev.text ?? ""})`);
      await whatsappWebhookQueue.add("process", { shop: cfg.shop, event: ev });
    }
  }

  return new Response("ok", { status: 200 });
}
