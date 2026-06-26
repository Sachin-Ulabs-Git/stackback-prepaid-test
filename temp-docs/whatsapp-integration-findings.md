# WhatsApp Integration — Validation Findings (for Claude Desktop)

Companion to `whatsapp-integration-spec.md`. The spec was written for a generic
**Next.js + Postgres** app. This repo is **Remix + Postgres + Drizzle + BullMQ**,
and it **already has a wired notification dispatcher with a WhatsApp stub**. Read
this before implementing — large parts of the spec's "wiring" need re-pointing,
while its Cloud API adapter core is reusable as-is.

---

## TL;DR

- ✅ **Reuse from spec:** `adapters/cloud-api.ts`, `types.ts`, opt-in + message-log tables, webhook signature/parse logic.
- 🔁 **Re-point:** webhook route (Remix, not Next), DB conventions, and the entire dispatcher — we already have one.
- ❌ **Drop from spec:** the parallel `sendWhatsApp` dispatcher and the Next.js `app/api/.../route.ts` webhook handler.
- ⚠️ **Unscoped real work:** per-event payload→context mappers (14 events), PAYG-reminder routing, phone-availability audit, an encryption helper (none exists).

---

## Stack facts (verified against the repo)

| Assumption in spec | Reality | Action |
|---|---|---|
| Next.js App Router, `app/api/.../route.ts`, `NextRequest/Response`, `@/` alias | **Remix** — `app/routes/*.tsx` with `loader`/`action`, relative imports | Webhook becomes `app/routes/webhooks.whatsapp.$shopToken.tsx`: GET challenge → `loader`, POST → `action` |
| Postgres + Drizzle + BullMQ | ✅ correct (`pg`, dialect `postgresql`, `bullmq`) | none |
| `uuid().defaultRandom()` PKs, `shopDomain` column | Repo uses `serial("id")` PKs and `shop` (text, `*.myshopify.com`) | Match repo: `serial` IDs, rename `shopDomain` → `shop` |
| `db.query.X.findFirst` (relational API) | Works (`db` built with `{ schema }`), but repo convention is core `db.select()` | Cosmetic; prefer `db.select()` for consistency |

DB client: `app/db.server.ts` (`drizzle(pool, { schema })`). Schema: `drizzle/schema.ts`.

---

## The critical finding: a dispatcher + WhatsApp stub already exist

**Do NOT build the spec's `lib/whatsapp/dispatcher.ts`.** We already have:

- `app/services/notification-dispatcher.server.ts` → `dispatchNotification(eventType, shop, payload)`,
  called from ~20 sites (`webhooks.app.orders-create.tsx`, `app_proxy.$.tsx`,
  `app.subscribe-order.$id.tsx`, `app.bundle-order.$id.tsx`, `subscription-edit-processor.ts`,
  `shop-queue-manager.ts`).
- It gates channels via `settingsTable.notification_channels` and already calls the seam:
  **`app/services/channels/whatsapp-channel.server.ts` → `sendWhatsAppNotification(shop, eventType, recipientPhone, variables)`** — currently a stub.

**The integration = fill that stub.** The stub should: enqueue a BullMQ job → worker
calls `getAdapter(shop)` → map payload→context → `adapter.sendTemplate(...)` → write
`whatsappMessageEvents`. All of the spec's adapter/queue/opt-in/logging logic lives *inside*
this seam — not in a competing top-level dispatcher.

Seam signature is `(shop, eventType, phone, variables)` where `variables` is the **rich
nested payload** (`{customerData, setupData, ...}`), not the spec's flat `Record<string,string>`.

---

## Event keys (fills the spec's TODO table)

Canonical keys already defined by `EMAIL_HANDLERS` / dispatch call sites — all **UTILITY**:

```
sub_setup_confirmation        bundle_sub_setup_confirmation   bundle_one_time_ack
payg_payment_success          reschedule_single_confirm       reschedule_all_confirm
edit_delivery_summary         pause_confirm                   cancel_request_received
cancel_prepaid_approved       cancel_payg_confirm             upcoming_delivery_reminder
```

⚠️ **Gap:** `payg_invoice_initial` / `payg_invoice_reminder` (the actual payment-collection
messages, and the strongest reason to add WhatsApp) do **NOT** currently go through
`dispatchNotification`. They are sent directly via `email-ses` from the scheduler
(`shop-queue-manager.ts`, `order-edit-cart.ts`). To cover them on WhatsApp, route those
send-sites through `dispatchNotification` first.

---

## Decisions needed before coding

1. **Encryption helper — none exists.** Grep found zero encrypt/decrypt/KMS/libsodium.
   Existing pattern stores provider creds (AWS SES) in **env vars**, not encrypted-in-DB.
   Decide: (a) build AES-GCM helper keyed by a `MASTER_KEY` env for `whatsappConfigs.credentials`,
   or (b) for single-tenant v1, store creds in env like SES and skip the blob.

2. **Config single-source-of-truth.** Don't add `whatsappConfigs.isActive` as a second
   enable flag — we already gate via `settingsTable.notification_channels.whatsapp.{enabled, provider}`
   + `event_overrides`. Let `whatsappConfigs` hold **credentials only**. Enable flag stays in
   `notification_channels`.

3. **PAYG reminder routing** (see gap above) — in scope or not for v1?

4. **Context mappers.** Need a per-event `payload → flat context` mapper (14 events). Mirror
   `app/utils/email-variables.ts` (the email side's flattening). This is the bulk of the work
   and is unscoped in the spec.

5. **Phone availability + E.164.** WhatsApp requires a phone; email doesn't. Phone exists
   (`phone` on customers, `shipping_phone` on orders/drafts) but is passed per-call via
   `payload.customerData?.phone || payload.recipientPhone` and has no guaranteed country code.
   Audit availability per dispatch site; define a default-country / normalization strategy.
   Silent-skip-on-no-phone is fine but track the skip rate.

---

## Queue conventions

Existing queues are **per-shop**: `shopQueueManager.getQueue(shop)` → one BullMQ `Queue` per shop,
job types discriminated by name (`SCHEDULED_DELIVERY`, `PAY_AS_YOU_GO_EMAIL`, `BATCH_DELIVERIES`),
sharing a single `new Redis(process.env.REDIS_URL)` connection (`shop-queue-manager.ts:29–35`).
A standalone `whatsappQueue` is acceptable, but **reuse the same Redis connection singleton** — do
not open a new one.

---

## Recommended build order

1. Keep spec's `adapters/cloud-api.ts` + `types.ts` (place under `app/services/whatsapp/`).
2. Add DB tables from spec, but: `serial` IDs, `shop` (not `shopDomain`), creds-only in `whatsappConfigs`.
3. Resolve encryption decision (#1).
4. Fill `whatsapp-channel.server.ts` stub → enqueue BullMQ job (shared Redis connection).
5. Worker: `getAdapter(shop)` → per-event context mapper → `sendTemplate` → log `whatsappMessageEvents`.
6. Add Remix route `webhooks.whatsapp.$shopToken.tsx` (loader = verify challenge, action = parse + enqueue inbound). NOT a Shopify webhook — do not add to `[[webhooks.subscriptions]]`.
7. (If in scope) route `payg_invoice_*` sends through `dispatchNotification`.

---

## Reference files

- `app/services/notification-dispatcher.server.ts` — dispatcher + `EMAIL_HANDLERS` + channel gating
- `app/services/channels/whatsapp-channel.server.ts` — the stub to fill
- `app/services/queue/shop-queue-manager.ts` — BullMQ/Redis conventions
- `app/utils/email-variables.ts` — model for the context mapper
- `app/db.server.ts` / `drizzle/schema.ts` — DB client + schema (settings line 587 `notification_channels`, line 547 `timing_configs`)
