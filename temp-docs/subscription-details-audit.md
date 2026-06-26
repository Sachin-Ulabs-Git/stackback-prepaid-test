# Subscription Details Page — Audit vs Spec

**Page file:** `app/portal/templates/modern/ModernDetails.tsx` (wrapped by `app/portal/pages/SubscriptionDetailsPage.tsx`)
**Spec:** `Specs/templates/modern-template-new.md:6831-7076`

## Page-level structure

| Spec order | Mine | Match |
|---|---|---|
| 1. FocusBar (sticky) | `FocusBar` | ✓ |
| 2. PaymentDueBanner | `PaymentDueBanner` | ✓ |
| 3. DeliveryTimeline | `DeliveryTimeline` | ✓ |
| 4. Upcoming Deliveries group | same | ✓ |
| 5. Past Deliveries group | same | ✓ |
| 6. **TransactionHistorySection** | — | **MISSING** |
| 7. Customer & Delivery Info (collapsible) | `InfoSection` (self-collapsible) | partial |
| 8. ActionsSection | `ActionsSection` | ✓ |
| 9. Footer (powered by logo) | `DetailsFooter` | ✓ |

---

## NEW — not in mine

### 1. `TransactionHistorySection` — HIGH
Spec at `modern-template-new.md:4088-4176`.

- Rounded card with a summary strip showing transaction count.
- Per-transaction row: date + orderID + amount + paid/pending status badge.
- Sub-line of "action chips" per transaction (`Subscription`, `Renewal`, `Swap`, `Add`, `Remove`, etc.) with colored pill + detail text.
- Tx types: `contract_purchase`, `payg_renewal`, `edit_transaction`.
- Action labels: `subscription_purchase`, `onetime_purchase`, `bundle_subscription`, `bundle_onetime`, `payg_renewal`, `swap`, `add_item`, `remove_item`.
- Collapsible: shows 3 by default, "Show All N Transactions" button expands.

Needs:
- New component + module CSS
- API endpoint returning `{ id, date, orderId, amount, status, type, actions: [{type, detail}] }[]`
- Backend derivation from initial contract order + PAYG renewal orders + edit draft-orders

---

## MODIFIED — mine differs

### 2. `FocusBar` — MEDIUM
- **Missing pricing column**: spec row 2 has Next delivery / Items / Frequency / **Pricing** (original strikethrough + current). Mine omits Pricing.
- **No mobile 2×2 stats grid**: spec splits 4 stats into 2 rows of 2 on mobile with dividers. Mine is a single row that overflows on narrow screens.
- **Single hardcoded tag** ("Bundle" / "Subscription") vs spec `detail.tags.map()` dynamic chip rendering.

### 3. `InfoSection` — MEDIUM
- Spec uses **3 columns**: Customer Details / Delivery Address / Order Summary.
- Mine has 2 columns — **Order Summary column is commented out** (`InfoSection.tsx:136-179`).
- Missing column content: Type, Subscription Type badge (Prepaid / PAYG), Subtotal with item count, Shipping Fee, Discount with % chip, Bundle Saving, Total, GST inclusion note, Next billing date in a slate-50 box.
- Data already fetched via `subscription.summary` — just JSX + field wiring.

### 4. `ActionsSection` — LOW
- Subtitle copy differs ("Manage your actions here" vs "Manage your subscription") — leave.
- Buttons align right (`justify-end`) in spec vs left in mine — check CSS.
- Cancel button styling: spec `bg-white text-red-600 border-red-200` — verify mine matches.
- Mine adds `Cancellation Requested` read-only badge variant when `cancellationRequestedAt` is set — keep, not in spec.

---

## KEPT — mine differs, mine is arguably better

- **DeliveryTimeline** — legend, scroll arrows with disabled states, clock icons for in-progress/scheduled. Spec uses numbered circles. Mine more informative. Leave.
- **DeliverySection** — `SwapPendingSection` for when a swap is pending approval (not in spec). Leave.
- **InfoSection collapsibility** — mine self-owns `open` state vs spec's outer wrapper owning `showInfo`. Functionally identical. Leave.

---

## Implementation scope (single pass)

- 3 component-level edits: `FocusBar` (stats + mobile + pricing), `InfoSection` (uncomment + wire summary), `ActionsSection` (alignment + cancel style).
- 1 new component: `TransactionHistorySection` + CSS.
- 1 new API endpoint: `/api/subscription/:type/:id/transactions`.
- 1 new service function to derive transactions from initial contract + PAYG renewals + timeline `updates`.
