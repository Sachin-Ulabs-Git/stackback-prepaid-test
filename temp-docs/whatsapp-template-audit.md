# WhatsApp Template Audit — vs Email (source of truth)

Goal: make the WhatsApp templates resolve CTAs and variables the **same way email already does**.
Audited `temp-docs/whatsapp-final-templates.md` against the real email templates
(`app/constants/email-templates-v2.ts`) and their URL/variable builders
(`app/services/email-notifications.server.ts`, `app/utils/email-variables.ts`).

---

## 1. CTA URL reference — what email actually links to

Email uses exactly three URL shapes. WhatsApp **dynamic URL buttons** can't take a full arbitrary URL —
Meta fixes a base at approval time and you send only the `{{1}}` suffix. So each email URL maps to a
WA button **base** (approved per shop on their WABA) + a runtime **suffix** (`button_url_var`).

| Email placeholder | Resolved URL (email) | Builder | WA button base (approve in Meta) | WA runtime suffix (`button_url_var`) |
|---|---|---|---|---|
| `{{customer_portal_subscription_url}}` | `https://{shop}/apps/stackback-portal/{subscription\|bundle}/{id}` | `getPortalDetailUrl` | `https://{shop}/apps/stackback-portal/{{1}}` | `portal_detail_suffix` = `{type}/{id}` |
| `{{customer_portal_url}}` | `https://{shop}/apps/stackback-portal` | `getPortalUrl` | `https://{shop}/apps/stackback-portal` (static — no var) | — |
| `{{invoice_link_url}}` | `https://{shop}/apps/stackback-portal/pay/{type}/{id}/{deliveryIndex}` | `getStablePaymentUrl` | `https://{shop}/apps/stackback-portal/pay/{{1}}` | `pay_url_suffix` = `{type}/{id}/{deliveryIndex}` |

`{shop}` = `{store}.myshopify.com`. `type` = `subscription` or `bundle`.

> Only `pay_url_suffix` is emitted by `mapEventPayload` today. `portal_detail_suffix` needs adding
> (trivial — same `{type}/{id}` the email already computes) for the portal-CTA templates to work.

---

## 2. Canonical variable names — align WA to email

The doc invents variable names that don't match email. To match email, the send-path mapper should fill
these from the **same values email already builds**:

| Doc wording | Use this context field | Email variable it mirrors | Source |
|---|---|---|---|
| customer first name | `customer_first_name` | `customer_first_name` | `buildEmailVariables` (splits name) |
| subscription / product name | `plan_name` | `plan_name` | setup/reschedule/cancel `setupData.planName` etc. |
| bundle name | `bundle_name` | `bundle_name` | `setupData.bundleName` |
| first delivery date / delivery date | `next_delivery_date` / `delivery_date` | same | `formatDate(...)` |
| delivery cadence | `frequency` | `frequency` | `setupData.frequency` |
| original / new date | `previous_date` / `new_date` | same | reschedule builder |
| amount due / paid | `amount_due` / `amount_paid` | same | builder (`.toFixed(2)` + currency) |
| due date | `due_date` | (email uses `delivery_date`/`dueDate`) | PAYG builder |
| order number | `order_name` | `order_name` | `paymentData.orderName` |

---

## 3. Per-template audit (CTA + variables)

Legend: ✅ matches email · ⚠️ diverges from email · ❌ wrong / no data source.

### Subscription Setup Confirmation — ✅ mostly
- CTA: doc "Manage subscription" → portal subscription URL. Email: "Manage subscription" → `customer_portal_subscription_url`. ✅ → `portal_detail_suffix`.
- Vars {{1..4}} = first name, subscription name, first delivery date, cadence → `customer_first_name, plan_name, next_delivery_date, frequency`. ✅

### Bundle Subscription Setup — ✅
- CTA ✅ → `portal_detail_suffix` (type=`bundle`).
- Vars → `customer_first_name, bundle_name, next_delivery_date, frequency`. ✅

### Bundle One-Time Order — ❌ CTA mismatch
- Doc CTA: "View order" → **Shopify order URL**. Email: "Open portal" → `customer_portal_url`. ❌
- **Fix to match email:** CTA → portal root (`customer_portal_url`, static button, no var). If a Shopify order URL is genuinely wanted, that's a *new* pattern email doesn't have — decide explicitly, don't assume.
- Vars: first name, order number, bundle name, est. delivery date → `customer_first_name, order_name, bundle_name, next_delivery_date`. ✅ (email one-time has no `next_delivery_date`; uses `order_name`+items — confirm an est. delivery date source exists).

### PAYG Invoice (Initial) — ❌ CTA wording wrong (behaviour already right)
- Doc CTA: "Pay now" → **"Shopify draft order invoice URL"**. Email: "Pay now" → `invoice_link_url` = **stable pay redirect** (`getStablePaymentUrl`), NOT the raw draft-order URL. ❌ wording.
- **Fix:** relabel source to the stable redirect; WA base `…/pay/{{1}}`, suffix `pay_url_suffix`. (Our seed already uses `pay_url_suffix` ✅ — only the *doc* is wrong.)
- Vars {{1..4}} = first name, amount, subscription name, due date → `customer_first_name, amount_due, plan_name, due_date`. ⚠️ **`plan_name` is not in the PAYG email context today** — email PAYG body shows delivery #/amount/date, no plan name. Add `plan_name` to the PAYG context or drop {{3}}.

### PAYG Invoice Reminder — ❌ same as Initial
- Same CTA fix (stable redirect, `pay_url_suffix`) and same `plan_name`-missing flag.

### PAYG Payment Success — ⚠️ CTA target differs
- Doc CTA: "View subscription" → portal **subscription** URL. Email: "Open portal" → portal **root** (`customer_portal_url`). ⚠️
- **Fix to match email:** either keep portal root (no var) or intentionally upgrade to subscription detail (`portal_detail_suffix`) — pick one; email currently uses root.
- Vars: first name, amount paid, subscription name → `customer_first_name, amount_paid, plan_name`. ⚠️ same `plan_name`-source note.

### Reschedule Single Delivery — ✅
- CTA "View delivery" → portal subscription URL ✅ (email label "View subscription"). → `portal_detail_suffix`.
- Vars: first name, product name, original date, new date → `customer_first_name, plan_name, previous_date, new_date`. ✅

### Reschedule All Deliveries — ✅
- CTA ✅ → `portal_detail_suffix`.
- Vars: first name, subscription name, new next date → `customer_first_name, plan_name, new_date`. ✅

### Edit Delivery Summary — ⚠️ missing the payment path
- CTA "View delivery" → portal subscription URL ✅. But email edit also renders `paymentDueNotice()` + can carry `invoice_link_url` when `net_delta > 0` (amount due after an edit). WA doc has portal CTA only. ⚠️
- **Decide:** if an edit can create a balance due, WA should offer the pay button (`pay_url_suffix`) like email, not just portal.
- Vars: first name, delivery date → `customer_first_name, delivery_date`. ✅ (minimal).

### Upcoming Delivery Reminder — ✅
- CTA "Manage delivery" → portal subscription URL ✅ → `portal_detail_suffix`.
- Vars: first name, product name, delivery date → `customer_first_name, plan_name, delivery_date`. ✅

### Subscription Paused — ⚠️ no "resume action" URL exists
- Doc CTA: "Resume subscription" → "Customer portal subscription URL (**resume action**)". Email: "Open portal" → `customer_portal_subscription_url` (plain subscription detail, no resume-specific URL). ⚠️
- **Fix to match email:** it's just the subscription detail page (`portal_detail_suffix`); there is no dedicated resume URL to link.
- Vars: first name, subscription name → `customer_first_name, plan_name`. ✅

### Cancellation Request Received — ✅
- CTA ✅ → `portal_detail_suffix`. Vars: `customer_first_name, plan_name`. ✅

### Cancel Prepaid Approved — ❌ variable has no data source
- CTA "View subscription" → portal subscription URL ✅ (email "Open portal").
- Vars {{1..3}} = first name, subscription name, **refund window in business days**. Email `cancel_prepaid_approved` builds `refund_amount`, `refund_method`, `undelivered_count` — there is **no "refund window in days"** computed anywhere. ❌
- **Fix to match email:** use `refund_amount` (+ maybe `refund_method`) instead of a business-day window, OR add a real `refund_days` source. As written, {{3}} renders blank.

### Cancel PAYG Confirmed — ⚠️ drops the greeting
- CTA ✅ → `portal_detail_suffix`.
- Doc body opens "Hi," with no name; {{1}} = subscription name only. Email greets `{{customer_first_name}}`. ⚠️ inconsistent with every other template + email.
- **Fix to match email:** add `customer_first_name` as {{1}}, shift subscription name to {{2}}.

---

## 4. Consolidated fixes to "match email"

**CTA corrections**
1. PAYG Invoice (Initial + Reminder): doc says "Shopify draft order invoice URL" → it's the **stable pay redirect** (`getStablePaymentUrl`). Seed already correct (`pay_url_suffix`); fix the doc wording.
2. Bundle One-Time: doc "Shopify order URL" → email uses **portal root** (`customer_portal_url`). Change to portal (or consciously add a new order-URL pattern).
3. PAYG Payment Success: doc → subscription detail; email → portal root. Pick one (email = root).
4. Subscription Paused: no "resume action" URL — it's the subscription detail page.
5. Edit Delivery Summary: add the pay button when an edit leaves a balance due (email does via `invoice_link_url`).

**Variable corrections**
6. Rename doc vars to email's (`plan_name`, `next_delivery_date`, `frequency`, `customer_first_name`, …) — section 2.
7. PAYG Invoice/Success reference a **subscription/plan name** that the PAYG email context doesn't build — add `plan_name` to the PAYG context or drop it.
8. Cancel Prepaid {{3}} "refund window in business days" has **no source** — use `refund_amount`/`refund_method` (what email computes) instead.
9. Cancel PAYG: add `customer_first_name` greeting to match every other template.

**Plumbing needed for CTAs to actually fire**
10. Add `portal_detail_suffix` (= `{type}/{id}`) to `mapEventPayload` alongside the existing `pay_url_suffix`, and set `button_url_var` per template (`portal_detail_suffix` for portal CTAs, `pay_url_suffix` for pay CTAs). Static portal-root CTA needs no var.

---

## 5. Net

The structure is sound and ~9 of 14 already line up with email. The real fixes: **3 CTA targets are wrong**
(bundle one-time, PAYG payment success, paused), **PAYG CTA wording is wrong** (it's the stable redirect, not a
Shopify URL — seed is already right), **2 variables have no data source** (`refund_days`, PAYG `plan_name`), and
**Cancel PAYG drops the name**. Everything resolves to email's existing URL builders + variables — no new
infrastructure, just align the seed (`app/constants/whatsapp-templates.ts`) and add `portal_detail_suffix`.
