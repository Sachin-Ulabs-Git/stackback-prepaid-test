# Notification System — Understanding Doc

How the **email + WhatsApp notification dispatch system** works end-to-end: the unified dispatcher, the two
channels, how templates are stored/rendered/managed, and how messages are scheduled and tracked.

> Note: `whatsapp-integration-spec.md` (in this folder) was the *original build spec* and describes WhatsApp as
> a stub. It has since been **fully implemented** — all `app/services/whatsapp/*` files, the webhook route, the
> channel, and the dispatcher exist on disk. This doc reflects the shipped state.

---

## 1. The big picture — one dispatcher, three channels

Every customer-facing notification flows through a single entry point:

```
event happens (webhook / portal action / scheduled job)
        │
        ▼
dispatchNotification(eventType, shop, payload)        app/services/notification-dispatcher.server.ts:154
        │   reads settingsTable.notification_channels  → which channels enabled (+ per-event overrides)
        │   resolves canonical customer email + phone
        ├──► EMAIL    → EMAIL_HANDLERS[eventType] → sendTemplatedEmail()  (synchronous, AWS SES)
        ├──► SMS      → sendSmsNotification()                              (stub)
        └──► WHATSAPP → sendWhatsAppNotification()                         (enqueues BullMQ job → async)
        │
        ▼
returns DispatchResult { channels: { email, sms, whatsapp } }
```

- **Channel gating** lives in `settingsTable.notification_channels` (jsonb): `{ email:{enabled}, sms:{enabled,provider}, whatsapp:{enabled,provider}, event_overrides:{ [eventKey]:{email,sms,whatsapp} } }`.
- The **same ~14 event keys** drive both email and WhatsApp (see §5).
- Email sends **inline**; WhatsApp **enqueues** to a BullMQ queue and returns immediately.

---

## 2. Email channel

**Provider:** AWS SES (primary) with a legacy Resend fallback.
- SES client + send: `app/services/email-ses.server.ts`
  - `sendTemplatedEmail({ shop, templateType, recipientEmail, variables })` — `:99`
  - Resolves template (shop override → global) → renders with Handlebars → `SendEmailCommand` → logs to `emailLogsTable`.
  - Env: `AWS_SES_REGION` (def `ap-south-1`), `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SES_FROM_EMAIL` (def `send@stackback.ai`), `AWS_SES_CONFIG_SET`.
- Resend fallback: `app/services/email.server.ts:297` (`sendViaResend`), used only when SES fails.

**Rendering:** Handlebars. `renderTemplate()` at `email-ses.server.ts:59`. Custom helpers registered (`:13-33`): `eq/gt/lt/gte/lte/ne`, `and/or/not`, `formatCurrency`, `formatDate`. Templates support `{{var}}`, `{{#if}}`, `{{#each}}`.

**Delivery tracking:** AWS SNS → `app/routes/webhooks.sns.email-events.tsx` updates `emailLogsTable` (delivered / bounced / complained / opened / clicked).

---

## 3. WhatsApp channel

**Provider:** Meta WhatsApp **Cloud API** (Graph `v21.0`). Pluggable adapter design (wati / interakt / gupshup stubbed as "soon").

**Send path (fully async via BullMQ):**
```
sendWhatsAppNotification(shop, eventType, phone, vars)   app/services/channels/whatsapp-channel.server.ts
   → normalizePhone() (E.164, no '+')   app/services/whatsapp/phone.ts
   → whatsappQueue.add('send', job)      (3 attempts, exp backoff 5s)
       │
       ▼ worker.ts  processSend()         app/services/whatsapp/worker.ts
   → check opt-out (whatsappOptIns)
   → resolveTemplate(shop, eventKey, locale)   config.server.ts  (locale → default lang → any enabled)
   → mapEventPayload(eventType, payload)  → flat {field: value}   event-mappers.ts
   → order fields by template.variable_order  → bodyVariables[]
   → adapter.sendTemplate()               adapters/cloud-api.ts  POST /{phoneNumberId}/messages
   → log to whatsappMessageEvents
```

**Adapter:** `app/services/whatsapp/adapters/cloud-api.ts` — `CloudApiAdapter`
- `sendTemplate()`, `sendSession()` (free-text within 24h window), `listTemplates()`, `submitTemplate()`, `getTemplateStatus()`, `verifyConnection()`, `verifyWebhookSignature()`, `parseWebhook()`.
- Error classification: `isRetryable` (4, 80007, 130429, 131056, ≥500) re-thrown for BullMQ retry; `isTerminal` (131026, 131047, 131051, 132000) logged as failed, not retried.

**Credentials:** per-shop, AES-256-GCM encrypted (`crypto.ts`, key from `WHATSAPP_MASTER_KEY`), stored in `whatsapp_configs`. Adapter resolved per shop by `factory.ts` / `config.server.ts`.

**Inbound webhook:** `app/routes/webhooks.whatsapp.cloud_api.tsx` (a **Meta** webhook, not a Shopify one — not in `shopify.app.toml`).
- GET = subscription handshake (`hub.verify_token` vs `META_WEBHOOK_VERIFY_TOKEN`).
- POST = verifies `x-hub-signature-256` HMAC (`META_APP_SECRET`), parses to normalized events, enqueues to `whatsappWebhookQueue`.
- `processWebhook()` (worker.ts): delivery-status updates patch `whatsappMessageEvents`; inbound `STOP`/`UNSUBSCRIBE` records opt-out in `whatsappOptIns`.

**Queues:** `whatsapp-send` (concurrency 5) + `whatsapp-webhook` (concurrency 10), sharing the existing Redis singleton from `shop-queue-manager`. Started lazily in `workers.start.ts`.

**Env:** `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `META_WA_DEV_*` (dev sandbox), `WHATSAPP_MASTER_KEY`.

---

## 4. How templates are managed (email vs WhatsApp)

| | **Email** | **WhatsApp** |
|---|---|---|
| Storage | `emailTemplatesTable` (`drizzle/schema.ts:967`) | `whatsappTemplates` (`drizzle/schema.ts:1081`) — maps event→Meta template |
| Content | Full HTML + subject + plain-text, stored in DB | Content lives on **Meta** (merchant-approved); DB stores only the mapping |
| Customization | Global row (`shop=NULL`) + per-shop override row; lookup = shop → global; reset deletes shop row | Per-shop only; no global. Unique `(shop, event_key, language)` |
| Substitution | Handlebars named vars `{{customer_name}}` (30+ vars/template) | Positional `{{1}},{{2}}…` filled from `variable_order` (a subset, ~5 fields) |
| Admin UI | `/app/email-template` (list / edit / preview / **test send**) — `app.email-template.*.tsx` | `/app/integrations/whatsapp/cloud-api` — connect WABA, list approved templates, map event→template + set variable order |
| Defaults | `app/constants/email-templates.ts` (seeded) | none (merchant must create+approve templates on Meta first) |

**Variable mapping for WhatsApp** lives in `app/services/whatsapp/event-mappers.ts`: per-event functions flatten the rich
dispatcher payload into `{field: string}`, plus `WHATSAPP_MAPPED_EVENTS` (event keys + selectable fields) that drives the
mapping UI. Email variable sets are defined in `email-templates.ts` (`DEFAULT_TEMPLATE_VARIABLES`).

**Branding** (`settingsTable.brand_settings`): merchant name, support email, logo URL, primary color, address — injected into email variables.

---

## 5. The events (≈14) — coverage status

Same keys for both channels. Email implements all 14; WhatsApp currently maps a subset (others log `skipped_no_mapping`).

| Event key | Email | WhatsApp | Trigger |
|---|---|---|---|
| `sub_setup_confirmation` | ✅ | ✅ | orders-create webhook |
| `bundle_sub_setup_confirmation` | ✅ | ⬜ | orders-create webhook |
| `bundle_one_time_ack` | ✅ | ⬜ | orders-create webhook |
| `payg_invoice_initial` | ✅ | ✅ | scheduled PAYG job |
| `payg_invoice_reminder` | ✅ | ✅ | scheduled PAYG job |
| `payg_payment_success` | ✅ | ✅ | orders-create webhook |
| `reschedule_single_confirm` | ✅ | ⬜ | portal action |
| `reschedule_all_confirm` | ✅ | ⬜ | portal action |
| `edit_delivery_summary` | ✅ | ⬜ | portal timeline edit |
| `pause_confirm` | ✅ | ⬜ | portal action |
| `cancel_request_received` | ✅ | ⬜ | portal action |
| `cancel_prepaid_approved` | ✅ | ⬜ | portal action |
| `cancel_payg_confirm` | ✅ | ⬜ | portal action |
| `upcoming_delivery_reminder` | ✅ | ⬜ | scheduled job |

---

## 6. Scheduling & dispatch infra (BullMQ)

- `app/services/queue/shop-queue-manager.ts` — BullMQ on Redis (`REDIS_URL`). Job types: `process-webhook`, `scheduled-delivery`, `batch-deliveries`, `pay-as-you-go-email`.
- **PAYG reminders:** `processPayAsYouGoEmail()` computes reminder windows from `settingsTable.timing_configs` (`time_to_delivery`, `payg_reminder`, `reminder_gap`, `pause_check`), routes through `dispatchNotification('payg_invoice_initial' | 'payg_invoice_reminder', …)`, updates timeline (`reminder_status`, `reminder_N_sent_at`), and pauses the sub if unpaid by `pause_check`.
- **Scheduled delivery:** `processScheduledDelivery()` creates the Shopify order at `delivery_date − time_to_delivery`.
- **Job tracking:** `app/services/queue/job-tracking.ts` → `scheduledJobsTable` (status pending/active/completed/failed/cancelled/rescheduled, plus email delivery timestamps linked by `ses_message_id`).

---

## 7. Key file map

| Concern | File |
|---|---|
| Unified dispatcher | `app/services/notification-dispatcher.server.ts:154` |
| Email send (SES) | `app/services/email-ses.server.ts:99` |
| Email Resend fallback | `app/services/email.server.ts:297` |
| Email templates (CRUD) | `app/services/email-templates.server.ts`, defaults `app/constants/email-templates.ts` |
| Email admin UI | `app/routes/app.email-template.*.tsx` |
| Email delivery webhook | `app/routes/webhooks.sns.email-events.tsx` |
| WhatsApp channel entry | `app/services/channels/whatsapp-channel.server.ts` |
| WhatsApp adapter | `app/services/whatsapp/adapters/cloud-api.ts` |
| WhatsApp worker | `app/services/whatsapp/worker.ts` |
| WhatsApp config/templates | `app/services/whatsapp/config.server.ts`, `event-mappers.ts` |
| WhatsApp inbound webhook | `app/routes/webhooks.whatsapp.cloud_api.tsx` |
| WhatsApp admin UI | `app/routes/app.integrations.whatsapp.cloud-api.tsx` |
| Queue manager | `app/services/queue/shop-queue-manager.ts` |
| Schemas | `drizzle/schema.ts` — `emailTemplatesTable`, `emailLogsTable`, `whatsapp_*`, `settingsTable`, `scheduledJobsTable` |
