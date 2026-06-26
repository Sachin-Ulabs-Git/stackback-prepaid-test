# StackBack WhatsApp Templates

Meta-ready WhatsApp templates. Each template is grouped by **Type**, with copy, CTA, and variables.

---

## Cancel PAYG Confirmed

**Header:** Subscription canceled
**Category:** Utility

**Copy:**
```
Hi,

This is to confirm your subscription {{1}} has been successfully canceled. No further deliveries will be scheduled.

Thank you for being with us.
```

**CTA:**
- Label: View subscription
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = subscription name (text) — e.g. Daily Coconut Water

**Submission Type:** Preset (order_canceled_3)

---

## Cancel Prepaid Approved

**Header:** Subscription canceled
**Category:** Utility

**Copy:**
```
{{1}}, your subscription {{2}} has been canceled. Any refund for unfulfilled deliveries will be processed within {{3}} business days.

Thank you for being with us.
```

**CTA:**
- Label: View subscription
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = subscription name (text) — e.g. Daily Coconut Water
- `{{3}}` = refund window in business days (number) — e.g. 5

**Submission Type:** Preset (order_canceled_1)

---

## Cancellation Request Received

**Header:** Cancellation request received
**Category:** Utility

**Copy:**
```
Hi {{1}},

We've received your cancellation request for {{2}}. We'll process it shortly and send a confirmation once it's done.
```

**CTA:**
- Label: View subscription
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = subscription name (text) — e.g. Daily Coconut Water

**Submission Type:** Preset (cancellation_confirmation, agent line removed)

---

## Subscription Paused

**Header:** Subscription paused
**Category:** Utility

**Copy:**
```
Hi {{1}},

Your subscription {{2}} has been paused. No deliveries will be scheduled until you resume. You can resume anytime via your customer portal account.
```

**CTA:**
- Label: Resume subscription
- URL: Customer portal subscription URL (resume action)

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = subscription name (text) — e.g. Daily Coconut Water

**Submission Type:** Custom Utility (rewrite from appointment_cancellation_1)

---

## Upcoming Delivery Reminder

**Header:** Upcoming delivery
**Category:** Utility

**Copy:**
```
Hi {{1}}, your next delivery of {{2}} is scheduled for {{3}}. You can swap, add or skip items before it ships.

You'll receive shipping confirmation once your order is on its way.
```

**CTA:**
- Label: Manage delivery
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = subscription/product name (text) — e.g. Daily Coconut Water
- `{{3}}` = delivery date (text) — e.g. 15 June 2026

**Submission Type:** Preset variant (order_management_2, title edited)

---

## Edit Delivery Summary

**Header:** Delivery updated
**Category:** Utility

**Copy:**
```
Hi {{1}}, your changes to your upcoming delivery on {{2}} have been saved. You can review the updated delivery from your customer portal.
```

**CTA:**
- Label: View delivery
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = delivery date (text) — e.g. 15 June 2026

**Submission Type:** Custom Utility (no preset match)

---

## Reschedule All Deliveries

**Header:** Deliveries rescheduled
**Category:** Utility

**Copy:**
```
Hi {{1}},

Your upcoming deliveries for {{2}} have been rescheduled. Your next delivery is now scheduled for {{3}}, and all subsequent deliveries have shifted accordingly.
```

**CTA:**
- Label: View schedule
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = subscription name (text) — e.g. Daily Coconut Water
- `{{3}}` = new next delivery date (text) — e.g. 22 June 2026

**Submission Type:** Custom Utility (rewrite from appointment_reschedule_1)

---

## Reschedule Single Delivery

**Header:** Delivery rescheduled
**Category:** Utility

**Copy:**
```
Hi {{1}},

Your delivery of {{2}} originally scheduled for {{3}} has been rescheduled to {{4}}. Your other upcoming deliveries remain unchanged.
```

**CTA:**
- Label: View delivery
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = subscription/product name (text) — e.g. Daily Coconut Water
- `{{3}}` = original delivery date (text) — e.g. 15 June 2026
- `{{4}}` = new delivery date (text) — e.g. 18 June 2026

**Submission Type:** Custom Utility (rewrite from appointment_reschedule_1)

---

## PAYG Payment Success

**Header:** Payment received
**Category:** Utility

**Copy:**
```
Hi {{1}},

We've received your payment of {{2}} for {{3}}.

Thank you.
```

**CTA:**
- Label: View subscription
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = payment amount with currency (text) — e.g. ₹450
- `{{3}}` = subscription name (text) — e.g. Daily Coconut Water

**Submission Type:** Preset (payment_confirmation_1)

---

## PAYG Invoice Reminder

**Header:** Payment due soon
**Category:** Utility

**Copy:**
```
Hello {{1}},

Your payment of {{2}} for {{3}} is due on {{4}}.

Please ignore this message if you've already paid.
```

**CTA:**
- Label: Pay now
- URL: Shopify draft order invoice URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = payment amount with currency (text) — e.g. ₹450
- `{{3}}` = subscription name (text) — e.g. Daily Coconut Water
- `{{4}}` = due date (text) — e.g. 12 June 2026

**Submission Type:** Preset (payment_reminder_1, subscription ref added)

---

## PAYG Invoice (Initial)

**Header:** Payment due
**Category:** Utility

**Copy:**
```
Hi {{1}},

A payment of {{2}} is due for your next delivery of {{3}} on {{4}}. Complete payment to keep your delivery on schedule.
```

**CTA:**
- Label: Pay now
- URL: Shopify draft order invoice URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = payment amount with currency (text) — e.g. ₹450
- `{{3}}` = subscription name (text) — e.g. Daily Coconut Water
- `{{4}}` = due date (text) — e.g. 12 June 2026

**Submission Type:** Preset (payment_reminder_1, body adapted for initial notice)

---

## Bundle One-Time Order

**Header:** Order confirmed
**Category:** Utility

**Copy:**
```
Hi {{1}},

Thank you for your order. Your order number is {{2}}.

We're getting your {{3}} ready to ship.

Estimated delivery: {{4}}.

You'll receive shipping confirmation once your order is on its way.
```

**CTA:**
- Label: View order
- URL: Shopify order URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = order number (text) — e.g. SB-1042
- `{{3}}` = bundle name (text) — e.g. Wellness Box
- `{{4}}` = estimated delivery date (text) — e.g. 15 June 2026

**Submission Type:** Preset variant (order_management_1, 4 vars)

---

## Bundle Subscription Setup

**Header:** Bundle subscription confirmed
**Category:** Utility

**Copy:**
```
Hi {{1}},

Your subscription to {{2}} is confirmed. First delivery arrives on {{3}}, with deliveries continuing {{4}} thereafter.

You can manage your subscription anytime from your customer portal.
```

**CTA:**
- Label: Manage subscription
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = bundle name (text) — e.g. Wellness Box
- `{{3}}` = first delivery date (text) — e.g. 15 June 2026
- `{{4}}` = delivery cadence (text) — e.g. every 2 weeks

**Submission Type:** Preset variant (order_management_1)

---

## Subscription Setup Confirmation

**Header:** Subscription confirmed
**Category:** Utility

**Copy:**
```
Hi {{1}},

Your subscription to {{2}} is confirmed. First delivery is scheduled for {{3}}, recurring {{4}}.

You can manage your subscription anytime from your customer portal.
```

**CTA:**
- Label: Manage subscription
- URL: Customer portal subscription URL

**Variables:**
- `{{1}}` = customer first name (text) — e.g. Sumant
- `{{2}}` = subscription/product name (text) — e.g. Daily Coconut Water
- `{{3}}` = first delivery date (text) — e.g. 15 June 2026
- `{{4}}` = delivery cadence (text) — e.g. weekly

**Submission Type:** Preset variant (order_management_1)
