# Notification template triggers

Every customer notification is a single **event** dispatched via
`dispatchNotification(eventKey, shop, payload)`
(`app/services/notification-dispatcher.server.ts`), which fans out to **email + WhatsApp**
based on the shop's `notification_channels`. The same trigger drives both channels — so this
table is the trigger map for email *and* WhatsApp alike.

**Initiated by** = what causes the event:
- **Shopify webhook** — a store event (e.g. an order is placed)
- **Merchant** — an action in the embedded admin
- **Customer** — an action in the customer portal (app proxy)
- **Scheduled** — a BullMQ job (timing from `settings.timing_configs`)

| Template / event | When it fires | Initiated by | Source |
|---|---|---|---|
| `sub_setup_confirmation` | A new single subscription is created | Shopify webhook (order placed) | `webhooks.app.orders-create.tsx:644` |
| `bundle_sub_setup_confirmation` | A new bundle subscription is created | Shopify webhook | `webhooks.app.orders-create.tsx:665` |
| `bundle_one_time_ack` | A bundle is bought as a one-time order | Shopify webhook | `webhooks.app.orders-create.tsx:917` |
| `payg_invoice_initial` | First PAYG payment request, scheduled before a delivery (reminder #1) | Scheduled | `shop-queue-manager.ts:1244` (`reminderNumber === 1`) |
| `payg_invoice_reminder` | Follow-up PAYG payment reminders before a delivery; **also** when a merchant clicks "Send Payment Email" | Scheduled + Merchant | `shop-queue-manager.ts:1244` (`reminderNumber > 1`); `app.timeline-order-v3…:946` |
| `payg_payment_success` | A customer completes a PAYG payment (new order); or pays for an edit | Shopify webhook + system (edit paid) | `webhooks.app.orders-create.tsx:456`; `subscription-edit-processor.ts:250` |
| `reschedule_single_confirm` | A customer reschedules **one** delivery | Customer | `app_proxy.$.tsx:1952` |
| `reschedule_all_confirm` | All future deliveries are rescheduled | Merchant + Customer | `app.subscribe-order…:862`, `app.bundle-order…:656`, `app_proxy.$.tsx:1946, 2112` |
| `edit_delivery_summary` | A delivery is edited (summary of changes / payment needed) | System (edit processed) | `subscription-edit-processor.ts:299` |
| `pause_confirm` | A subscription is paused — manually, **or** auto-paused when a PAYG invoice is unpaid at the pause-check | Merchant + Customer + Scheduled | `app.subscribe-order…:665`, `app.bundle-order…:482`, `app_proxy.$.tsx:2028`, `shop-queue-manager.ts:757` |
| `cancel_request_received` | A customer requests cancellation | Customer | `app_proxy.$.tsx:2176, 2218` |
| `cancel_prepaid_approved` | A merchant approves a **prepaid** cancellation (with refund details) | Merchant | `app.subscribe-order…:1049`, `app.bundle-order…:817` |
| `cancel_payg_confirm` | A **PAYG** subscription cancellation is confirmed | Merchant | `app.subscribe-order…:1068`, `app.bundle-order…:834` |
| `upcoming_delivery_reminder` | Prepaid pre-delivery reminder | **Not wired** | handler exists (`email-notifications` + dispatcher map), but **no `dispatchNotification` call fires it** today |

## Notes

- **Multi-trigger events.** `pause_confirm`, `reschedule_all_confirm`, `payg_invoice_reminder`,
  and `payg_payment_success` fire from more than one place (admin, portal, scheduled, and/or
  webhook). The same template is reused regardless of which path triggered it.

- **`upcoming_delivery_reminder` is a gap.** The template and email handler exist, but nothing
  dispatches the event — it will never send until a trigger (e.g. a scheduled prepaid
  pre-delivery job) is added.

- **PAYG vs prepaid.** The `payg_invoice_*` reminders + the pause-check auto-pause only apply to
  pay-as-you-go deliveries. Prepaid deliveries are paid upfront, so they have no payment
  reminders (only the — currently unwired — `upcoming_delivery_reminder`).

- **Channel applicability.** All 14 work for email. WhatsApp fires only for events that have a
  mapped + Meta-approved template, the WhatsApp channel enabled, and a resolvable recipient
  phone — today only the PAYG events reliably carry a phone in their payload.
