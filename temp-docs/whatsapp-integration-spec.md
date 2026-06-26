# StackBack — WhatsApp Integration Spec (Corrected)

Implementation spec validated against the actual Remix + Drizzle + BullMQ repo.

## Context

Fill the existing WhatsApp channel stub at `app/services/channels/whatsapp-channel.server.ts`. The `dispatchNotification` infrastructure already exists and is called from ~20 sites — do not build a parallel dispatcher. All new code lives under `app/services/whatsapp/`.

## File tree

```
app/services/whatsapp/
├── adapters/
│   └── cloud-api.ts           # Cloud API adapter
├── crypto.ts                  # AES-GCM credential encryption
├── event-mappers.ts           # payload → flat context per event
├── factory.ts                 # adapter resolver per shop
├── phone.ts                   # E.164 normalization
├── queue.ts                   # BullMQ queues, shares existing Redis singleton
├── shop-token.server.ts       # webhook URL token signer/resolver
├── types.ts                   # shared interfaces
└── worker.ts                  # BullMQ consumers

app/services/channels/
└── whatsapp-channel.server.ts # MODIFY — fill existing stub

app/routes/
└── webhooks.whatsapp.$shopToken.tsx   # NEW — Remix webhook route

drizzle/
└── schema.ts                  # MODIFY — append 4 tables
```

## Stack (verified)

Remix + TypeScript + Drizzle + Postgres + BullMQ on Redis. Conventions: `serial` PKs, `shop` column (`*.myshopify.com`), prefer `db.select()` over relational API.

## Schema additions

Append to `drizzle/schema.ts`:

```ts
import { pgTable, serial, text, boolean, timestamp, jsonb, uniqueIndex, index } from 'drizzle-orm/pg-core';

export const whatsappConfigs = pgTable('whatsapp_configs', {
  id: serial('id').primaryKey(),
  shop: text('shop').notNull().unique(),
  provider: text('provider').notNull(),                // 'cloud_api' | 'wati' | ...
  credentials: text('credentials').notNull(),          // AES-GCM encrypted JSON blob
  phoneNumberId: text('phone_number_id'),
  wabaId: text('waba_id'),
  defaultLanguage: text('default_language').notNull().default('en'),
  defaultCountryCode: text('default_country_code').notNull().default('IN'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});
// NOTE: no `isActive` — enable gated by settingsTable.notification_channels.whatsapp.enabled

export const whatsappTemplates = pgTable('whatsapp_templates', {
  id: serial('id').primaryKey(),
  shop: text('shop').notNull(),
  eventKey: text('event_key').notNull(),
  providerTemplateName: text('provider_template_name').notNull(),
  language: text('language').notNull().default('en'),
  variableOrder: jsonb('variable_order').notNull(),    // ordered list of context field names
  headerMediaType: text('header_media_type'),
  isEnabled: boolean('is_enabled').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ({
  unq: uniqueIndex('wt_shop_event_lang_unq').on(t.shop, t.eventKey, t.language),
}));

export const whatsappMessageEvents = pgTable('whatsapp_message_events', {
  id: serial('id').primaryKey(),
  shop: text('shop').notNull(),
  eventKey: text('event_key'),
  direction: text('direction').notNull(),              // 'outbound' | 'inbound'
  providerMessageId: text('provider_message_id'),
  toPhone: text('to_phone'),
  fromPhone: text('from_phone'),
  status: text('status'),                              // 'sent' | 'delivered' | 'read' | 'failed' | 'skipped_no_phone' | 'skipped_no_mapping'
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  templateName: text('template_name'),
  rawPayload: jsonb('raw_payload'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ({
  shopCreated: index('wme_shop_created_idx').on(t.shop, t.createdAt),
  msgId: index('wme_msg_id_idx').on(t.providerMessageId),
}));

export const whatsappOptIns = pgTable('whatsapp_opt_ins', {
  id: serial('id').primaryKey(),
  shop: text('shop').notNull(),
  customerPhone: text('customer_phone').notNull(),     // E.164 without '+'
  optedInAt: timestamp('opted_in_at').notNull().defaultNow(),
  optedInSource: text('opted_in_source'),
  optedOutAt: timestamp('opted_out_at'),
}, (t) => ({
  unq: uniqueIndex('woi_shop_phone_unq').on(t.shop, t.customerPhone),
}));
```

## Encryption helper

`app/services/whatsapp/crypto.ts`

```ts
import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;

function getKey(): Buffer {
  const k = process.env.WHATSAPP_MASTER_KEY;
  if (!k) throw new Error('WHATSAPP_MASTER_KEY not set');
  const buf = Buffer.from(k, 'base64');
  if (buf.length !== 32) throw new Error('WHATSAPP_MASTER_KEY must be 32 bytes (base64)');
  return buf;
}

// Stored format: base64(iv | tag | ciphertext)
export function encryptCredentials(obj: object): string {
  const key = getKey();
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString('base64');
}

export function decryptCredentials<T = Record<string, string>>(blob: string): T {
  const key = getKey();
  const buf = Buffer.from(blob, 'base64');
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ciphertext = buf.subarray(IV_LEN + TAG_LEN);
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8')) as T;
}
```

Generate the key once: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Put in `.env` as `WHATSAPP_MASTER_KEY`.

## Phone helper

`app/services/whatsapp/phone.ts`

```ts
const COUNTRY_DIAL: Record<string, string> = {
  IN: '91', US: '1', GB: '44', AE: '971', SG: '65', AU: '61', CA: '1',
};

/**
 * Normalize to E.164 without leading '+'.
 * Returns null if the input can't be normalized confidently.
 */
export function normalizePhone(input: string | null | undefined, defaultCountry = 'IN'): string | null {
  if (!input) return null;
  const stripped = input.replace(/[\s\-\(\)]/g, '');
  if (!stripped) return null;

  if (stripped.startsWith('+')) {
    const digits = stripped.slice(1);
    return /^\d{8,15}$/.test(digits) ? digits : null;
  }

  if (/^\d{11,15}$/.test(stripped)) return stripped;

  if (/^\d{8,11}$/.test(stripped)) {
    const dial = COUNTRY_DIAL[defaultCountry];
    if (!dial) return null;
    const local = stripped.replace(/^0/, '');
    return `${dial}${local}`;
  }

  return null;
}
```

## Types

`app/services/whatsapp/types.ts`

```ts
export type TemplateCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
export type TemplateStatus = 'APPROVED' | 'PENDING' | 'REJECTED' | 'PAUSED' | 'DISABLED';

export interface TemplateComponent {
  type: 'HEADER' | 'BODY' | 'FOOTER' | 'BUTTONS';
  format?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT' | 'LOCATION';
  text?: string;
  example?: { header_text?: string[]; header_handle?: string[]; body_text?: string[][] };
  buttons?: Array<{ type: 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER'; text: string; url?: string; phone_number?: string }>;
}

export interface RemoteTemplate {
  id: string; name: string; language: string;
  status: TemplateStatus; category: TemplateCategory;
  components: TemplateComponent[];
}

export interface TemplateSpec {
  name: string; language: string;
  category: TemplateCategory; components: TemplateComponent[];
}

export interface SendTemplateParams {
  to: string; // E.164 without leading '+'
  templateName: string;
  language: string;
  bodyVariables?: string[];
  headerVariables?: string[];
  headerMedia?: { type: 'image' | 'video' | 'document'; url: string };
  buttonVariables?: Array<{ index: number; value: string }>;
}

export interface SendResult { messageId: string; providerResponse: unknown }

export interface NormalizedWebhookEvent {
  type: 'message' | 'status' | 'template_status_update' | 'unknown';
  timestamp: Date;
  from?: string; text?: string; messageType?: string;
  messageId?: string;
  status?: 'sent' | 'delivered' | 'read' | 'failed';
  errorCode?: number; errorMessage?: string;
  templateId?: string; templateName?: string; templateStatus?: TemplateStatus;
  raw: unknown;
}

export interface WhatsAppAdapter {
  sendTemplate(p: SendTemplateParams): Promise<SendResult>;
  sendSession(p: { to: string; text: string }): Promise<SendResult>;
  listTemplates?(): Promise<RemoteTemplate[]>;
  submitTemplate?(spec: TemplateSpec): Promise<{ id: string; status: TemplateStatus }>;
  getTemplateStatus?(name: string, language: string): Promise<TemplateStatus | null>;
  parseWebhook(payload: unknown): NormalizedWebhookEvent[];
  verifyWebhookSignature?(rawBody: string, signature: string): boolean;
}
```

## Cloud API adapter

`app/services/whatsapp/adapters/cloud-api.ts`

```ts
import crypto from 'node:crypto';
import type { NormalizedWebhookEvent, RemoteTemplate, SendResult, SendTemplateParams, TemplateSpec, TemplateStatus, WhatsAppAdapter } from '../types';

export interface CloudApiCreds {
  accessToken: string;
  phoneNumberId: string;
  wabaId: string;
  appSecret?: string;
  apiVersion?: string; // default 'v21.0'
}

export class WhatsAppCloudApiError extends Error {
  constructor(public code: number, public subcode: number | undefined, public fbtraceId: string | undefined, message: string, public raw: unknown) {
    super(message); this.name = 'WhatsAppCloudApiError';
  }
  get isRetryable() { return [4, 80007, 130429, 131056].includes(this.code) || this.code >= 500 }
  get isTerminal() { return [131026, 131047, 131051, 132000].includes(this.code) }
}

export class CloudApiAdapter implements WhatsAppAdapter {
  private graphBase: string;
  constructor(private creds: CloudApiCreds) {
    this.graphBase = `https://graph.facebook.com/${creds.apiVersion ?? 'v21.0'}`;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.graphBase}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.creds.accessToken}`,
        'Content-Type': 'application/json',
        ...(init?.headers as Record<string, string> ?? {}),
      },
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      const err = data?.error ?? {};
      throw new WhatsAppCloudApiError(err.code ?? res.status, err.error_subcode, err.fbtrace_id, err.message ?? `HTTP ${res.status}`, data);
    }
    return data as T;
  }

  async sendTemplate(p: SendTemplateParams): Promise<SendResult> {
    const components: any[] = [];
    if (p.headerMedia) {
      components.push({ type: 'header', parameters: [{ type: p.headerMedia.type, [p.headerMedia.type]: { link: p.headerMedia.url } }] });
    } else if (p.headerVariables?.length) {
      components.push({ type: 'header', parameters: p.headerVariables.map(v => ({ type: 'text', text: v })) });
    }
    if (p.bodyVariables?.length) {
      components.push({ type: 'body', parameters: p.bodyVariables.map(v => ({ type: 'text', text: v })) });
    }
    if (p.buttonVariables?.length) {
      for (const b of p.buttonVariables) {
        components.push({ type: 'button', sub_type: 'url', index: String(b.index), parameters: [{ type: 'text', text: b.value }] });
      }
    }
    const data = await this.request<{ messages: Array<{ id: string }> }>(`/${this.creds.phoneNumberId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: p.to,
        type: 'template',
        template: { name: p.templateName, language: { code: p.language }, ...(components.length ? { components } : {}) },
      }),
    });
    return { messageId: data.messages[0].id, providerResponse: data };
  }

  async sendSession({ to, text }: { to: string; text: string }): Promise<SendResult> {
    const data = await this.request<{ messages: Array<{ id: string }> }>(`/${this.creds.phoneNumberId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: false } }),
    });
    return { messageId: data.messages[0].id, providerResponse: data };
  }

  async listTemplates(): Promise<RemoteTemplate[]> {
    const out: RemoteTemplate[] = [];
    let path: string | null = `/${this.creds.wabaId}/message_templates?limit=100&fields=id,name,language,status,category,components`;
    while (path) {
      const res = await this.request<{ data: any[]; paging?: { next?: string } }>(path);
      for (const t of res.data) out.push({ id: t.id, name: t.name, language: t.language, status: t.status, category: t.category, components: t.components ?? [] });
      if (!res.paging?.next) break;
      const u = new URL(res.paging.next); path = u.pathname + u.search;
    }
    return out;
  }

  async submitTemplate(spec: TemplateSpec) {
    return this.request<{ id: string; status: TemplateStatus }>(`/${this.creds.wabaId}/message_templates`, {
      method: 'POST',
      body: JSON.stringify({ name: spec.name, language: spec.language, category: spec.category, components: spec.components }),
    });
  }

  async getTemplateStatus(name: string, language: string): Promise<TemplateStatus | null> {
    const data = await this.request<{ data: Array<{ name: string; language: string; status: TemplateStatus }> }>(
      `/${this.creds.wabaId}/message_templates?name=${encodeURIComponent(name)}&fields=name,language,status`,
    );
    return data.data.find(t => t.name === name && t.language === language)?.status ?? null;
  }

  async verifyConnection() {
    const data = await this.request<{ display_phone_number: string; verified_name?: string }>(
      `/${this.creds.phoneNumberId}?fields=display_phone_number,verified_name`,
    );
    return { displayName: data.verified_name ?? data.display_phone_number, phoneNumber: data.display_phone_number };
  }

  verifyWebhookSignature(rawBody: string, signature: string): boolean {
    if (!this.creds.appSecret) return false;
    const sig = signature.startsWith('sha256=') ? signature.slice(7) : signature;
    const expected = crypto.createHmac('sha256', this.creds.appSecret).update(rawBody, 'utf8').digest('hex');
    try { return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex')) } catch { return false }
  }

  parseWebhook(payload: any): NormalizedWebhookEvent[] {
    const events: NormalizedWebhookEvent[] = [];
    if (payload?.object !== 'whatsapp_business_account') return events;
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const { field, value } = change;
        if (field === 'messages') {
          for (const msg of value.messages ?? []) {
            events.push({
              type: 'message', timestamp: new Date(Number(msg.timestamp) * 1000),
              from: msg.from, messageType: msg.type,
              text: msg.text?.body ?? msg.button?.text ?? msg.interactive?.button_reply?.title,
              messageId: msg.id, raw: msg,
            });
          }
          for (const st of value.statuses ?? []) {
            events.push({
              type: 'status', timestamp: new Date(Number(st.timestamp) * 1000),
              messageId: st.id, status: st.status,
              errorCode: st.errors?.[0]?.code, errorMessage: st.errors?.[0]?.message, raw: st,
            });
          }
        } else if (field === 'message_template_status_update') {
          events.push({
            type: 'template_status_update', timestamp: new Date(),
            templateId: value.message_template_id, templateName: value.message_template_name,
            templateStatus: value.event, raw: value,
          });
        } else {
          events.push({ type: 'unknown', timestamp: new Date(), raw: change });
        }
      }
    }
    return events;
  }
}
```

## Factory

`app/services/whatsapp/factory.ts`

```ts
import { db } from '../../db.server';
import { whatsappConfigs } from '../../../drizzle/schema';
import { eq } from 'drizzle-orm';
import { CloudApiAdapter } from './adapters/cloud-api';
import { decryptCredentials } from './crypto';
import type { WhatsAppAdapter } from './types';

export async function getAdapter(shop: string): Promise<WhatsAppAdapter> {
  const rows = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.shop, shop)).limit(1);
  const cfg = rows[0];
  if (!cfg) throw new Error(`No WhatsApp config for ${shop}`);

  const creds = decryptCredentials<{ accessToken: string }>(cfg.credentials);

  switch (cfg.provider) {
    case 'cloud_api':
      return new CloudApiAdapter({
        accessToken: creds.accessToken,
        phoneNumberId: cfg.phoneNumberId!,
        wabaId: cfg.wabaId!,
        appSecret: process.env.META_APP_SECRET,
      });
    // case 'wati':     return new WatiAdapter(creds);
    // case 'interakt': return new InteraktAdapter(creds);
    default:
      throw new Error(`Unsupported provider: ${cfg.provider}`);
  }
}

export async function getShopConfig(shop: string) {
  const rows = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.shop, shop)).limit(1);
  return rows[0] ?? null;
}
```

## Queue + worker

`app/services/whatsapp/queue.ts`

```ts
import { Queue } from 'bullmq';
import { redisConnection } from '../queue/shop-queue-manager';

export const WA_QUEUE_NAME = 'whatsapp:send';
export const WA_WEBHOOK_QUEUE_NAME = 'whatsapp:webhook';

export const whatsappQueue = new Queue(WA_QUEUE_NAME, { connection: redisConnection });
export const whatsappWebhookQueue = new Queue(WA_WEBHOOK_QUEUE_NAME, { connection: redisConnection });

export interface WaSendJob {
  shop: string;
  eventType: string;
  phone: string;                   // normalized E.164 without '+'
  payload: Record<string, any>;    // rich nested Shopify payload
  locale?: string;
}

export interface WaWebhookJob {
  shop: string;
  event: import('./types').NormalizedWebhookEvent;
}
```

**Required prep:** export the Redis client from `shop-queue-manager.ts` so the queue can import it. Do not open a second Redis connection.

`app/services/whatsapp/worker.ts`

```ts
import { Worker } from 'bullmq';
import { db } from '../../db.server';
import { whatsappTemplates, whatsappMessageEvents, whatsappConfigs } from '../../../drizzle/schema';
import { and, eq } from 'drizzle-orm';
import { redisConnection } from '../queue/shop-queue-manager';
import { WA_QUEUE_NAME, WA_WEBHOOK_QUEUE_NAME, type WaSendJob, type WaWebhookJob } from './queue';
import { getAdapter } from './factory';
import { mapEventPayload } from './event-mappers';
import { WhatsAppCloudApiError } from './adapters/cloud-api';

export const whatsappSendWorker = new Worker<WaSendJob>(
  WA_QUEUE_NAME,
  async (job) => {
    const { shop, eventType, phone, payload, locale } = job.data;

    const tpl = await resolveTemplate(shop, eventType, locale);
    if (!tpl) {
      await logEvent({ shop, eventKey: eventType, direction: 'outbound', toPhone: phone, status: 'skipped_no_mapping' });
      return;
    }

    const context = mapEventPayload(eventType, payload);
    const bodyVariables = (tpl.variableOrder as string[]).map((field) => context[field] ?? '');

    try {
      const adapter = await getAdapter(shop);
      const result = await adapter.sendTemplate({
        to: phone,
        templateName: tpl.providerTemplateName,
        language: tpl.language,
        bodyVariables,
      });

      await logEvent({
        shop, eventKey: eventType, direction: 'outbound',
        toPhone: phone, status: 'sent',
        providerMessageId: result.messageId,
        templateName: tpl.providerTemplateName,
        rawPayload: result.providerResponse,
      });
    } catch (err) {
      if (err instanceof WhatsAppCloudApiError) {
        if (err.isTerminal) {
          await logEvent({
            shop, eventKey: eventType, direction: 'outbound',
            toPhone: phone, status: 'failed',
            errorCode: String(err.code), errorMessage: err.message,
          });
          return;
        }
        if (err.isRetryable) throw err;
      }
      throw err;
    }
  },
  { connection: redisConnection, concurrency: 5 },
);

export const whatsappWebhookWorker = new Worker<WaWebhookJob>(
  WA_WEBHOOK_QUEUE_NAME,
  async (job) => {
    const { shop, event } = job.data;

    if (event.type === 'status' && event.messageId) {
      await db.update(whatsappMessageEvents)
        .set({
          status: event.status,
          errorCode: event.errorCode ? String(event.errorCode) : null,
          errorMessage: event.errorMessage ?? null,
        })
        .where(eq(whatsappMessageEvents.providerMessageId, event.messageId));
      return;
    }

    if (event.type === 'message') {
      await db.insert(whatsappMessageEvents).values({
        shop, direction: 'inbound',
        providerMessageId: event.messageId ?? null,
        fromPhone: event.from ?? null,
        rawPayload: event.raw as any,
      });
      // TODO: STOP/UNSUBSCRIBE keyword handling → set whatsappOptIns.optedOutAt
      return;
    }

    if (event.type === 'template_status_update') {
      // Optionally surface in admin UI later
      return;
    }
  },
  { connection: redisConnection, concurrency: 10 },
);

async function resolveTemplate(shop: string, eventKey: string, locale?: string) {
  if (locale) {
    const rows = await db.select().from(whatsappTemplates).where(
      and(
        eq(whatsappTemplates.shop, shop),
        eq(whatsappTemplates.eventKey, eventKey),
        eq(whatsappTemplates.language, locale),
        eq(whatsappTemplates.isEnabled, true),
      ),
    ).limit(1);
    if (rows[0]) return rows[0];
  }
  const cfgRows = await db.select().from(whatsappConfigs).where(eq(whatsappConfigs.shop, shop)).limit(1);
  const defaultLang = cfgRows[0]?.defaultLanguage ?? 'en';
  const fallback = await db.select().from(whatsappTemplates).where(
    and(
      eq(whatsappTemplates.shop, shop),
      eq(whatsappTemplates.eventKey, eventKey),
      eq(whatsappTemplates.language, defaultLang),
      eq(whatsappTemplates.isEnabled, true),
    ),
  ).limit(1);
  return fallback[0] ?? null;
}

async function logEvent(row: {
  shop: string; eventKey?: string; direction: 'outbound' | 'inbound';
  toPhone?: string; fromPhone?: string; status?: string;
  providerMessageId?: string; templateName?: string;
  errorCode?: string; errorMessage?: string; rawPayload?: any;
}) {
  await db.insert(whatsappMessageEvents).values(row);
}
```

## Event mappers — scaffold

`app/services/whatsapp/event-mappers.ts`

Bulk of net-new work. Mirror `app/utils/email-variables.ts`. Payload shapes need verification against actual `dispatchNotification` call sites.

```ts
type Mapper = (payload: any) => Record<string, string>;

const mappers: Record<string, Mapper> = {
  // EXAMPLE — verify against actual payload shape
  sub_setup_confirmation: (p) => ({
    customer_name: p?.customerData?.firstName ?? p?.customerData?.name ?? '',
    plan_name: p?.setupData?.planName ?? '',
    next_charge_date: formatDate(p?.setupData?.nextChargeDate),
    amount: formatMoney(p?.setupData?.amount, p?.setupData?.currency),
  }),

  // TODO — fill all of these against actual dispatchNotification payloads
  bundle_sub_setup_confirmation: (p) => ({ customer_name: p?.customerData?.firstName ?? '' }),
  bundle_one_time_ack:           (p) => ({ customer_name: p?.customerData?.firstName ?? '' }),
  payg_payment_success:          (p) => ({
    customer_name: p?.customerData?.firstName ?? '',
    order_id: p?.orderData?.name ?? '',
    amount: formatMoney(p?.orderData?.totalPrice, p?.orderData?.currency),
  }),
  reschedule_single_confirm: (p) => ({ customer_name: '', new_date: '' }),
  reschedule_all_confirm:    (p) => ({ customer_name: '', new_date: '' }),
  edit_delivery_summary:     (p) => ({ customer_name: '' }),
  pause_confirm:             (p) => ({ customer_name: '', resume_date: '' }),
  cancel_request_received:   (p) => ({ customer_name: '' }),
  cancel_prepaid_approved:   (p) => ({ customer_name: '' }),
  cancel_payg_confirm:       (p) => ({ customer_name: '' }),
  upcoming_delivery_reminder:(p) => ({ customer_name: '', delivery_date: '' }),

  // Only fire if payg_invoice_* are routed through dispatchNotification (see Migration section)
  // payg_invoice_initial:  (p) => ({ ... }),
  // payg_invoice_reminder: (p) => ({ ... }),
};

export function mapEventPayload(eventType: string, payload: any): Record<string, string> {
  const m = mappers[eventType];
  if (!m) return {};
  try { return m(payload); } catch { return {}; }
}

function formatDate(d: any): string {
  if (!d) return '';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatMoney(amount: any, currency = 'INR'): string {
  const n = Number(amount);
  if (isNaN(n)) return '';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(n);
}
```

## Channel stub fill

`app/services/channels/whatsapp-channel.server.ts`

```ts
import { whatsappQueue } from '../whatsapp/queue';
import { normalizePhone } from '../whatsapp/phone';
import { getShopConfig } from '../whatsapp/factory';
import { db } from '../../db.server';
import { whatsappMessageEvents } from '../../../drizzle/schema';

export async function sendWhatsAppNotification(
  shop: string,
  eventType: string,
  recipientPhone: string | null | undefined,
  variables: Record<string, any>,
): Promise<void> {
  const cfg = await getShopConfig(shop);
  if (!cfg) return;

  const phone = normalizePhone(recipientPhone, cfg.defaultCountryCode);
  if (!phone) {
    await db.insert(whatsappMessageEvents).values({
      shop, eventKey: eventType, direction: 'outbound',
      toPhone: recipientPhone ?? null,
      status: 'skipped_no_phone',
    });
    return;
  }

  await whatsappQueue.add('send', { shop, eventType, phone, payload: variables }, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { age: 86400, count: 10000 },
    removeOnFail:     { age: 604800 },
  });
}
```

Only file in `services/channels/` that changes. Existing `dispatchNotification` already routes here based on channel gating — do not touch the dispatcher.

## Webhook route (Remix)

`app/routes/webhooks.whatsapp.$shopToken.tsx`

```ts
import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { CloudApiAdapter } from '../services/whatsapp/adapters/cloud-api';
import { whatsappWebhookQueue } from '../services/whatsapp/queue';
import { resolveShopFromToken } from '../services/whatsapp/shop-token.server';

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  if (url.searchParams.get('hub.mode') === 'subscribe'
      && url.searchParams.get('hub.verify_token') === process.env.META_WEBHOOK_VERIFY_TOKEN) {
    return new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 });
  }
  return new Response('forbidden', { status: 403 });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-hub-signature-256') ?? '';

  const shopInfo = await resolveShopFromToken(params.shopToken!);
  if (!shopInfo) return new Response('not found', { status: 404 });

  const adapter = new CloudApiAdapter({
    accessToken: '',
    phoneNumberId: shopInfo.phoneNumberId!,
    wabaId: shopInfo.wabaId!,
    appSecret: process.env.META_APP_SECRET!,
  });

  if (!adapter.verifyWebhookSignature(rawBody, signature)) {
    return new Response('bad signature', { status: 401 });
  }

  const events = adapter.parseWebhook(JSON.parse(rawBody));
  for (const ev of events) {
    await whatsappWebhookQueue.add('process', { shop: shopInfo.shop, event: ev });
  }
  return new Response('ok', { status: 200 });
}
```

**Not** registered in `[[webhooks.subscriptions]]` (`shopify.app.toml`) — Meta webhook, not Shopify.

A small helper at `app/services/whatsapp/shop-token.server.ts` signs/resolves the per-shop URL token (HMAC of `shop` with a server secret). Build at onboarding time; return full webhook URL for merchant to paste into Meta webhook config (or auto-configure via Graph API).

## Migration path for `payg_invoice_*`

These currently send directly via SES from `shop-queue-manager.ts` / `order-edit-cart.ts`. To cover on WhatsApp, route through dispatcher:

```ts
// BEFORE
await sendSesEmail({ to: customer.email, template: 'payg_invoice_initial', ... });

// AFTER
await dispatchNotification('payg_invoice_initial', shop, payload);
```

Then add `payg_invoice_initial` + `payg_invoice_reminder` to `event-mappers.ts`.

## Gotchas

- `to` is E.164 **without** leading `+`.
- Graph API version pinned to `v21.0`.
- `parseWebhook` returns an array — iterate.
- Webhook handler returns 200 fast, always. Heavy work goes through `whatsappWebhookQueue`.
- Missing template mapping = silent skip, logged as `skipped_no_mapping`.
- Missing phone = silent skip, logged as `skipped_no_phone`.
- `isTerminal` errors (131026, 131047, 131051, 132000) — log as failed, do not retry.
- No hardcoded template names anywhere. Only event keys.
- Webhook signature verification mandatory — `timingSafeEqual`.
- Reuse the existing Redis connection singleton from `shop-queue-manager.ts`. Don't open a new one.
- `whatsappConfigs` is credentials only — enable flag lives in `settingsTable.notification_channels`.

## Open decisions

1. `WHATSAPP_MASTER_KEY` — provision via deploy env.
2. `defaultCountryCode` — schema default `IN`; expose in merchant admin UI for non-IN shops?
3. Worker concurrency `5` is a starting guess — revisit after observing real load and Meta tier limits.
4. PAYG re-routing — in v1 scope?