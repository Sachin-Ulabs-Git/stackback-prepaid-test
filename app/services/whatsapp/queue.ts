/**
 * WhatsApp BullMQ queues.
 *
 * Two logical lanes (send + inbound webhook) riding the SINGLE shared Redis
 * connection exported from shop-queue-manager — that connection already carries
 * the prod ElastiCache TLS/cluster config and `maxRetriesPerRequest: null`.
 * Never open a second connection here.
 */

import { Queue } from "bullmq";
import { redisConnection } from "../queue/shop-queue-manager";
import type { NormalizedWebhookEvent } from "./types";

// BullMQ queue names must not contain ':' (its internal Redis key separator).
export const WA_SEND = "whatsapp-send";
export const WA_WEBHOOK = "whatsapp-webhook";

export const whatsappQueue = new Queue(WA_SEND, { connection: redisConnection });
export const whatsappWebhookQueue = new Queue(WA_WEBHOOK, { connection: redisConnection });

export interface WaSendJob {
  shop: string;
  eventType: string;
  phone: string; // normalized E.164 without '+'
  payload: Record<string, any>; // rich dispatcher payload
  locale?: string;
}

export interface WaWebhookJob {
  shop: string;
  event: NormalizedWebhookEvent;
}
