# Order Flow Audit — All Configurations

Test each scenario across four flows and record observations inline. Use ✅ working / ⚠️ partial / ❌ broken / ❓ unclear.

**Flows to verify per scenario:**
1. **Order placement** — checkout → order created in Shopify → app records subscription/bundle
2. **Schedule creation** — timeline array built, delivery jobs queued, entry-1 marked `first_payment`
3. **Notifications** — setup confirmation, PAYG reminders, completion, edit/reschedule/pause/cancel emails (+ SMS/WhatsApp if enabled)
4. **Edits** — admin timeline editor (`app.timeline-order-v3.*`) and customer portal edits

---

## Cross-cutting variants to test under each scenario

- Tax-included shop (US store, no tax) vs tax-excluded (India IGST 15%)
- Shipping cost present vs zero
- Freebies / additional products present
- Notification channels: email-only vs email+SMS vs email+WhatsApp

---

## A. Single-product subscriptions

### 1. Subscription — Prepaid

- **Order placement:**
  - ❌ Portal cart: per-delivery rate shown on the rendered cart line item is wrong.
- **Schedule creation:**
  - ⚠️ Timeline must store tax separately even on tax-inclusive stores — the final order needs the tax breakdown. Don't drop `taxAmount`/`taxLines` just because `taxesIncluded === true`; only the display layer should suppress the tax row.
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

### 2. Subscription — PAYG

- **Order placement:**
  - ❌ Shipping title is not being passed through onto PAYG orders (line/order missing `shippingTitles`).
- **Schedule creation:**
  - _observations:_
- **Notifications (incl. reminder 1 & 2, payment-success):**
  - ❌ Email "Freebies in this delivery" section renders generic "Freebie  1" instead of the actual freebie product name — product title/lookup is missing in the email template.
  - ❌ "Payment received" email — "Order reference" prints raw GID (`gid://shopify/Order/7169224835355`) instead of the human-readable order name (`#1234`). Should resolve to `orderName` / `orderNumber`.
  - ❌ PAYG payment emails (reminder 1/2 and payment-received) don't include shipping cost in the totals breakdown.
- **Edits:**
  - ❌ PAYG: when an edit is made on an already-paid delivery, the "edit summary / payment collection" email still goes out — it should suppress the payment-collection email when the delivery is already paid.
  - ❌ Edit → "Add to cart" from portal is not attaching line-item info properties (subscription/plan-option metadata) onto the cart line.

---

## B. Bundle one-time (no subscription)

### 3. Bundle one-time — Fixed / buy_x_get_y

- **Order placement:**
  - _observations:_
- **Schedule creation (N/A — single order, no timeline):**
  - _observations:_
- **Notifications (one-time ack):**
  - _observations:_
- **Edits:**
  - _observations:_

### 4. Bundle one-time — Fixed / sum_of_products (or static / percentage_off)

- **Order placement:**
  - _observations:_
- **Schedule creation (N/A):**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

### 5. Bundle one-time — Mix-and-match / sum_of_products

- **Order placement:**
  - _observations:_
- **Schedule creation (N/A):**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

### 6. Bundle one-time — Mix-and-match / tiered

- **Order placement:**
  - _observations:_
- **Schedule creation (N/A):**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

---

## C. Bundle subscription — Prepaid

Pricing-type variant must be tested for each, since pricing math re-runs per delivery and per edit.

### 7a. Bundle Prepaid — Fixed / buy_x_get_y

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

### 7b. Bundle Prepaid — Fixed / sum_of_products

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

### 7c. Bundle Prepaid — Mix-and-match / sum_of_products

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

### 7d. Bundle Prepaid — Mix-and-match / tiered

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

---

## D. Bundle subscription — PAYG

### 8a. Bundle PAYG — Fixed / buy_x_get_y

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications (incl. reminder 1 & 2, payment-success):**
  - _observations:_
- **Edits:**
  - _observations:_

### 8b. Bundle PAYG — Fixed / sum_of_products

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

### 8c. Bundle PAYG — Mix-and-match / sum_of_products

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

### 8d. Bundle PAYG — Mix-and-match / tiered

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

---

## E. Bundle subscription — "Both" (Prepaid + PAYG offered side-by-side on same option)

Confirms the picker correctly routes the buyer to either branch and that both schedules can coexist.

### 9. Bundle Both — verify each pricing type routes correctly

- **Order placement:**
  - _observations:_
- **Schedule creation:**
  - _observations:_
- **Notifications:**
  - _observations:_
- **Edits:**
  - _observations:_

---

## Open questions / suspected gaps (verify, then move to scenarios above)

- [ ] Customer portal for bundles — is there a route equivalent to `customer.subscription.$id.tsx` for bundles?
- [ ] `webhooks.app.subscription-contracts-create.tsx` — appears to be a no-op stub. Confirm.
- [ ] Bundle PAYG payment-reminder dispatch — does `payg_payment_success` fire for bundle subs, or only single-product?

---

## Notes / global observations

_Anything that applies across multiple scenarios goes here:_
