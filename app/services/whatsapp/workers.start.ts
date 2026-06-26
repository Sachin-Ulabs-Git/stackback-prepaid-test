/**
 * Idempotent worker boot. There is no central worker bootstrap in this app
 * (per-shop workers spin up lazily in shop-queue-manager), so a module-scope
 * `new Worker()` that nothing imports would never run. Instead, the channel
 * function and the webhook route call ensureWhatsappWorkers() — the first call
 * binds the processors; subsequent calls are no-ops.
 */

import { Worker } from "bullmq";
import { redisConnection } from "../queue/shop-queue-manager";
import { WA_SEND, WA_WEBHOOK } from "./queue";
import { processSend, processWebhook } from "./worker";

let started = false;

export function ensureWhatsappWorkers(): void {
  if (started) return;
  started = true;

  const send = new Worker(WA_SEND, processSend, { connection: redisConnection, concurrency: 5 });
  const webhook = new Worker(WA_WEBHOOK, processWebhook, { connection: redisConnection, concurrency: 10 });

  send.on("error", (e) => console.error("[WA] send worker error:", e));
  webhook.on("error", (e) => console.error("[WA] webhook worker error:", e));
}
