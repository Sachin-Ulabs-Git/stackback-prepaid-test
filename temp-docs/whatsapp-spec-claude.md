# StackBack — WhatsApp Integration Spec (Claude's draft)

Implementation spec written against the actual repo (Remix + Drizzle/Postgres + BullMQ).
Scope: outbound transactional WhatsApp on the **Cloud API** provider, fanned out through the
existing notification seam. Inbound limited to delivery-status + opt-out. Other providers
(Wati/Interakt/Gupshup) are factory stubs only.

This is a direction, not gospel — review and push back.

---

## 1. Principles

1. **Fill the seam, don't add one.** `dispatchNotification(eventType, shop, payload)` already
   fans out to channels and already calls `sendWhatsAppNotification(...)`. We implement that
   stub. No second dispatcher, no new call sites in business logic.
2. **Email stays the system of record.** WhatsApp is strictly additive. It never gates a
   send, a retry, or the PAYG pause-check state machine. A WhatsApp failure is logged, never thrown.
3. **Async by default.** The channel function only *enqueues*; all network I/O to Meta happens
   in a BullMQ worker, so a slow/broken Graph API never blocks the request or the email path.
4. **One enable flag.** `settingsTable.notification_channels.whatsapp.enabled` gates dispatch.
   `whatsapp_configs` holds *credentials only* — no second on/off.
5. **No hardcoded template names in app code.** Code knows event keys; the DB maps event key →
   Meta-approved template name.

---

## 2. What already exists (do not rebuild)

| Thing | Location | Note |
|---|---|---|
| Dispatcher + channel gating | `app/services/notification-dispatcher.server.ts` | `dispatchNotification`, `isChannelEnabled`, `event_overrides` |
| WhatsApp channel stub | `app/services/channels/whatsapp-channel.server.ts` | signature `(shop, eventType, recipientPhone, variables)` → **must return `ChannelResult`** |
| Redis singleton (BullMQ-ready) | `app/services/queue/shop-queue-manager.ts:27` | `maxRetriesPerRequest: null` already set; currently **not exported** |
| Phone source | `subscription/bundle .shipping_phone` | already placed into `payload.customerData.phone` by callers (incl. PAYG) |
| PAYG already routed | commit `8a2db20` | `payg_invoice_initial` / `payg_invoice_reminder` flow through `dispatchNotification` today — **mappers must be written, not deferred** |
| Email var flattening (the model to mirror) | `app/utils/email-variables.ts` | `buildEmailVariables` + helpers |

**Channel contract (binding):** `dispatchNotification` does
`results.whatsapp = await sendWhatsAppNotification(...)` and `results` is typed
`Record<string, ChannelResult>` where `ChannelResult = { success: boolean; error?: string; messageId?: string }`.
The function therefore **must** return a `ChannelResult` (enqueue status), not `void`.

---

## 3. File layout

```
app/services/whatsapp/
├── adapters/cloud-api.ts   # Cloud API adapter (HTTP, webhook parse, error taxonomy)
├── types.ts                # shared interfaces
├── crypto.ts               # AES-256-GCM credential encrypt/decrypt
├── phone.ts                # E.164 normalization
├── factory.ts              # shop → adapter (decrypts creds)
├── event-mappers.ts        # dispatcher payload → flat string context, per event key
├── queue.ts                # WhatsApp queues (reuse Redis singleton) + job types
├── worker.ts               # send + webhook consumers
├── workers.start.ts        # idempotent ensureWhatsappWorkers() — boot wiring
└── config.server.ts        # read/write whatsapp_configs + enable flag helpers

app/services/channels/whatsapp-channel.server.ts   # MODIFY — fill stub
app/routes/webhooks.whatsapp.$shopToken.tsx        # NEW — Meta webhook (public)
app/services/queue/shop-queue-manager.ts           # MODIFY — `export` the redis singleton
drizzle/schema.ts                                  # MODIFY — append 4 tables
```

The Cloud API adapter, `crypto.ts`, `phone.ts`, and `types.ts` from the existing draft spec
are correct as written — reuse them. This document specifies the pieces that touch the repo's
seams and the parts that were wrong or missing.

---

## 4. Prerequisites

1. **Export the Redis singleton.** `shop-queue-manager.ts:27` — change `let redisConnection;`
   to a typed, exported binding so other modules share the one connection:
   ```ts
   import Redis from 'ioredis';
   export let redisConnection: Redis;
   ```
   (It already has `maxRetriesPerRequest: null`, required for BullMQ workers — do not open a
   second connection anywhere.)
2. **Env vars:** `WHATSAPP_MASTER_KEY` (base64, 32 bytes), `META_APP_SECRET`,
   `META_WEBHOOK_VERIFY_TOKEN`, `WA_WEBHOOK_TOKEN_SECRET` (HMAC secret for the per-shop URL token).
3. **Schema imports:** the 4 new tables need `serial, text, boolean, timestamp, jsonb,
   uniqueIndex, index` — add any missing identifiers to the existing multi-line import that
   ends at `drizzle/schema.ts:16`. Do **not** add a second `from "drizzle-orm/pg-core"` line.

---

## 5. Schema (append to `drizzle/schema.ts`)

`serial` PKs, `shop` column (matches every existing table). Credentials-only config; no `isActive`.

```ts
export const whatsappConfigs = pgTable('whatsapp_configs', {
  id: serial('id').primaryKey(),
  shop: text('shop').notNull().unique(),
  provider: text('provider').notNull(),                 // 'cloud_api' | ...
  credentials: text('credentials').notNull(),           // AES-GCM blob: base64(iv|tag|ciphertext)
  phoneNumberId: text('phone_number_id'),
  wabaId: text('waba_id'),
  defaultLanguage: text('default_language').notNull().default('en'),
  defaultCountryCode: text('default_country_code').notNull().default('IN'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const whatsappTemplates = pgTable('whatsapp_templates', {
  id: serial('id').primaryKey(),
  shop: text('shop').notNull(),
  eventKey: text('event_key').notNull(),                // matches dispatcher event keys
  providerTemplateName: text('provider_template_name').notNull(),
  language: text('language').notNull().default('en'),
  variableOrder: jsonb('variable_order').notNull(),     // ordered context field names → body vars
  headerMediaType: text('header_media_type'),
  isEnabled: boolean('is_enabled').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => ({ unq: uniqueIndex('wt_shop_event_lang_unq').on(t.shop, t.eventKey, t.language) }));

export const whatsappMessageEvents = pgTable('whatsapp_message_events', {
  id: serial('id').primaryKey(),
  shop: text('shop').notNull(),
  eventKey: text('event_key'),
  direction: text('direction').notNull(),               // 'outbound' | 'inbound'
  providerMessageId: text('provider_message_id'),
  toPhone: text('to_phone'),
  fromPhone: text('from_phone'),
  status: text('status'),                               // sent|delivered|read|failed|skipped_no_phone|skipped_no_mapping|skipped_no_config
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
  customerPhone: text('customer_phone').notNull(),      // E.164 without '+'
  optedInAt: timestamp('opted_in_at').notNull().defaultNow(),
  optedInSource: text('opted_in_source'),
  optedOutAt: timestamp('opted_out_at'),
}, (t) => ({ unq: uniqueIndex('woi_shop_phone_unq').on(t.shop, t.customerPhone) }));
```

> Migrations are the user's to run (`drizzle-kit generate`/`migrate`). This spec only edits
> `schema.ts`; flag the generate/migrate step, never run it.

---

## 6. Queue + worker boot (the part the old spec got wrong)

`app/services/whatsapp/queue.ts` — two global queues sharing the singleton:

```ts
import { Queue } from 'bullmq';
import { redisConnection } from '../queue/shop-queue-manager';

export const WA_SEND = 'whatsapp:send';
export const WA_WEBHOOK = 'whatsapp:webhook';
export const whatsappQueue = new Queue(WA_SEND, { connection: redisConnection });
export const whatsappWebhookQueue = new Queue(WA_WEBHOOK, { connection: redisConnection });

export interface WaSendJob { shop: string; eventType: string; phone: string; payload: Record<string, any>; locale?: string }
export interface WaWebhookJob { shop: string; event: import('./types').NormalizedWebhookEvent }
```

**Boot wiring.** There is no central worker bootstrap in this app — per-shop workers are created
lazily inside `shop-queue-manager`. A top-level `new Worker()` in a module nothing imports would
never run. So workers are started by an **idempotent ensure-function** called from the channel
function (and from the webhook route), guaranteeing a consumer exists in-process the first time
anything WhatsApp happens.

`app/services/whatsapp/workers.start.ts`:
```ts
import { Worker } from 'bullmq';
import { redisConnection } from '../queue/shop-queue-manager';
import { WA_SEND, WA_WEBHOOK } from './queue';
import { processSend, processWebhook } from './worker';

let started = false;
export function ensureWhatsappWorkers() {
  if (started) return;
  started = true;
  new Worker(WA_SEND, processSend, { connection: redisConnection, concurrency: 5 });
  new Worker(WA_WEBHOOK, processWebhook, { connection: redisConnection, concurrency: 10 });
}
```

`worker.ts` exports the two processors (`processSend`, `processWebhook`) as plain async fns — not
`new Worker(...)` at module scope. Logic per processor:

- **processSend(job):** resolve template (`shop`+`eventKey`+locale→default-lang fallback,
  `isEnabled`); if none → log `skipped_no_mapping`, return. Build `bodyVariables` by mapping
  `template.variableOrder` over `mapEventPayload(eventType, payload)`. `getAdapter(shop)` →
  `sendTemplate`. On success log `sent` + `providerMessageId`. On `WhatsAppCloudApiError`:
  `isTerminal` → log `failed`, return (no throw); `isRetryable`/unknown → throw (BullMQ retries
  per job `attempts`).
- **processWebhook(job):** `status` event → update `whatsappMessageEvents` row by
  `providerMessageId`; `message` event → insert inbound row, and if body matches STOP/UNSUBSCRIBE
  set `whatsappOptIns.optedOutAt`; `template_status_update` → no-op for now.

---

## 7. Channel stub fill (correct contract)

`app/services/channels/whatsapp-channel.server.ts` — returns a `ChannelResult`, enqueues only:

```ts
import { whatsappQueue } from '../whatsapp/queue';
import { ensureWhatsappWorkers } from '../whatsapp/workers.start';
import { normalizePhone } from '../whatsapp/phone';
import { getShopConfig } from '../whatsapp/config.server';
import { logWaEvent } from '../whatsapp/config.server';

export async function sendWhatsAppNotification(
  shop: string,
  eventType: string,
  recipientPhone: string | null | undefined,
  variables: Record<string, any>,
): Promise<{ success: boolean; error?: string }> {
  const cfg = await getShopConfig(shop);
  if (!cfg) {
    await logWaEvent({ shop, eventKey: eventType, direction: 'outbound', status: 'skipped_no_config' });
    return { success: false, error: 'WhatsApp not configured' };
  }
  const phone = normalizePhone(recipientPhone, cfg.defaultCountryCode);
  if (!phone) {
    await logWaEvent({ shop, eventKey: eventType, direction: 'outbound', toPhone: recipientPhone ?? undefined, status: 'skipped_no_phone' });
    return { success: false, error: 'No usable phone' };
  }
  ensureWhatsappWorkers();
  await whatsappQueue.add('send', { shop, eventType, phone, payload: variables }, {
    attempts: 3, backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { age: 86400, count: 10000 }, removeOnFail: { age: 604800 },
  });
  return { success: true };   // enqueued — actual send status lands in whatsappMessageEvents
}
```

This is the **only** file under `services/channels/` that changes. The dispatcher is untouched.

---

## 8. Event mappers — the real payloads

`app/services/whatsapp/event-mappers.ts`. Source of truth for payload shapes is the
`EMAIL_HANDLERS` map (`notification-dispatcher.server.ts:93+`) and the corresponding
`email-notifications.server.ts` signatures — **not** guesswork. Each mapper returns flat strings;
merchant's `variableOrder` decides positional order.

PAYG is already routed (commit `8a2db20`), so its mappers ship in v1 with a known contract:

```ts
// payload for payg_invoice_*: { subscriptionId, subscriptionType,
//   customerData:{email,name,phone}, paygData:{subscriptionCode, deliveryIndex,
//   deliveryData, reminderNumber, totalReminders} }
payg_invoice_initial:  paygMapper,
payg_invoice_reminder: paygMapper,

function paygMapper(p: any) {
  const d = p?.paygData?.deliveryData ?? {};
  return {
    customer_name:  p?.customerData?.name ?? '',
    delivery_number: String(d.deliveryNumber ?? p?.paygData?.deliveryIndex ?? ''),
    amount_due:     formatMoney(d.totalAmount ?? d.price, d.currency),
    due_date:       formatDate(d.datetime),
    pay_url:        d.latest_payment_link ?? '',
  };
}
```

Remaining keys to fill (verify each against its handler signature, do not assume):
`sub_setup_confirmation`, `bundle_sub_setup_confirmation`, `bundle_one_time_ack`,
`payg_payment_success` (uses `p.paymentData`, **not** `orderData`), `reschedule_single_confirm`,
`reschedule_all_confirm`, `edit_delivery_summary`, `pause_confirm`, `cancel_request_received`,
`cancel_prepaid_approved`, `cancel_payg_confirm`, `upcoming_delivery_reminder`. Unmapped key →
`mapEventPayload` returns `{}` → worker logs `skipped_no_mapping`. Ship PAYG + setup +
payment-success first; backfill the rest behind their templates.

---

## 9. Webhook route (Remix, public)

`app/routes/webhooks.whatsapp.$shopToken.tsx`. `loader` handles Meta's GET verify challenge;
`action` verifies `x-hub-signature-256` with `timingSafeEqual`, parses (array — iterate), enqueues
each event to `whatsappWebhookQueue`, returns 200 fast. Calls `ensureWhatsappWorkers()` so the
webhook consumer is alive. **Not** added to `[[webhooks.subscriptions]]` in `shopify.app.toml` —
this is Meta, not Shopify, and must be reachable unauthenticated (no `authenticate.*` in the route).

`$shopToken` is an HMAC of `shop` (`WA_WEBHOOK_TOKEN_SECRET`), resolved to the shop's config via a
small `shop-token.server.ts`. This keeps one Meta app → many shops without leaking the shop domain
in the URL.

---

## 10. Config surface (currently missing)

`notification_channels` is only *read* today — nothing writes it, and there's no
`whatsapp_configs` UI. v1 needs, minimally, a server path to:

1. **Store credentials:** `upsertWhatsappConfig(shop, { provider:'cloud_api', accessToken,
   phoneNumberId, wabaId, defaultLanguage, defaultCountryCode })` — encrypts `accessToken` via
   `encryptCredentials`, writes `whatsapp_configs`. Lives in `config.server.ts`.
2. **Flip the channel on:** set `settingsTable.notification_channels.whatsapp = { enabled: true,
   provider: 'cloud_api' }` (merge into existing JSON; preserve `event_overrides`).
3. **Map templates:** insert `whatsapp_templates` rows (eventKey → approved template name +
   `variableOrder`).

For v1 this can be a thin admin route (mirror the existing `app.settings` page pattern) or a
seed script — but the writes above are required; the send pipeline is inert without them. Building
the merchant-facing onboarding UI (paste Meta creds, click-to-submit templates, show approval
status via `getTemplateStatus`) is a fast-follow, not a blocker for the pipeline.

---

## 11. Build order (each phase verifiable on its own)

1. **Prereqs + schema** — export `redisConnection`; append 4 tables; `drizzle-kit generate` (user
   runs). *Verify:* `vite build` + tsc count unchanged; migration file looks right.
2. **Adapter + crypto + phone + types** — pure units, no repo seams. *Verify:* unit-test
   `normalizePhone` (IN local, +country, already-E.164, junk→null), `encrypt→decrypt` round-trip,
   `parseWebhook` on a sample Meta payload.
3. **Queue + worker + factory + config.server** — wiring, still no dispatch. *Verify:* a scratch
   script enqueues a job against a sandbox WABA and a real `sent` row appears; terminal-error path
   logs `failed` without retrying.
4. **Channel stub fill + mappers (PAYG + setup + payment-success)** — now live through the
   dispatcher. *Verify on `indiana-jones-2`:* enable `notification_channels.whatsapp`, seed one
   config + one template; trigger a PAYG reminder; confirm the email still sends **and** a WhatsApp
   `sent` row is written; confirm `dispatch.channels.whatsapp` is a real `ChannelResult`. Disable
   the flag → only email, no WhatsApp row.
5. **Inbound webhook** — point Meta at the `$shopToken` URL. *Verify:* GET challenge echoes;
   a delivery status updates the `whatsappMessageEvents` row; a "STOP" sets `optedOutAt`.
6. **Backfill remaining mappers + onboarding UI.**

Each phase: `vite build` green, tsc error count not increased vs baseline (currently 2454), no
orphan refs.

---

## 12. Open decisions (for review)

1. **MARKETING vs UTILITY / opt-in.** All current events are transactional (UTILITY, no opt-in).
   `whatsappOptIns` + STOP handling exist for when a marketing event is added; do we want any v1
   event treated as MARKETING (→ consent-gated)? Default: no, all UTILITY.
2. **`defaultCountryCode`.** Schema default `IN`. Per-shop override needed before any non-IN
   merchant — expose in onboarding UI or leave column-only for now?
3. **Multi-tenant vs single Meta app.** Spec assumes one Meta app, per-shop `$shopToken` routing.
   Confirm that's the deployment model (vs one WABA per shop with its own app).
4. **PAYG cadence on two channels.** Email + WhatsApp both fire per reminder. Acceptable double-touch,
   or should WhatsApp suppress when email just went (or vice-versa)? Today: both fire, additive.
5. **Worker concurrency 5/10** — starting guess; revisit against Meta tier limits + observed load.
6. **Where the send worker runs.** `ensureWhatsappWorkers()` co-locates it in the web process
   (like the existing per-shop workers). Fine at current scale; flag if/when queue work should move
   to a dedicated process.
```
