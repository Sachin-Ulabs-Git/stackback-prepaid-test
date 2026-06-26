# `webhooks.app.orders-create.tsx` — complexity audit

**Current**: 1047 lines, 6 top-level functions.

| Function | Lines | Purpose |
|---|---|---|
| `completePaygPayment` | 84–356 (~272) | PAYG payment-link completion (separate path) |
| `trackNewSubscription` | 361–370 (~10) | Billing wrapper |
| `saveSingleProductSubscription` | 373–558 (~185) | Persist single subscription |
| `saveBundleSubscription` | 560–748 (~188) | Persist bundle subscription |
| `saveOneTimeBundleOrder` | 754–894 (~140) | Persist one-time bundle order |
| `action` (webhook handler) | 900–1047 (~148) | Top-level dispatcher |

The big consolidation prize is `saveSingleProductSubscription` + `saveBundleSubscription` — they run structurally parallel code (~80% overlap).

---

## Bucket 1 — dead / trivial cleanups (no risk)

### 1a. `trackNewSubscription` wrapper is pointless

```ts
async function trackNewSubscription(shop: string, subscriptionType: 'single' | 'bundle') {
  try {
    await trackSubscriptionUsage(shop);
  } catch (error) { /* swallow */ }
}
```

`subscriptionType` is never used. The wrapper is just a silent-catch around `trackSubscriptionUsage(shop)`. Either inline the call at both sites (with log on error) or drop the function and replace its two call sites with `trackSubscriptionUsage(shop).catch(e => console.error(...))`.

### 1b. Empty catches in `action`

Lines 958, 978, 1039 have `} catch (e) {}` — silent failures in the order-edit and one-time-bundle paths. The earlier bucket added logs to subscription catches; these three are still silent. Trivial to fix.

### 1c. Duplicate numbered-step comment

Two `// 4.` comments in `action` (lines 986 and 991). Cosmetic.

### 1d. `order_edits_variant_id` backward-compat detection

Lines 917–930: keeps a variant-ID-based fallback for detecting order edits when `_sb_order_edit` attribute is missing. Post-widget cutover, every order-edit cart carries `_sb_order_edit`. The variant-id fallback is for "in-flight carts from before the widget migration" — effectively dead after that migration period ended. Could drop the fallback plus the `orderEditsVariantId` lookup. Low priority (small code) but worth flagging.

---

## Bucket 2 — duplicated logic between single + bundle save fns

Each is a ≤15-line helper that replaces identical blocks in both save functions.

### 2a. `stampFirstPayment(timeline, paymentMethod)`

5-line block at lines 387–392 and 572–577. Identical.

### 2b. `buildShippingAddressFromPayload(payload)`

The 9-line `rawAddress → { firstName, lastName, address1, …, phone }` mapping appears twice (lines 457–467 in single, 642–652 in bundle). `addPaymentLinksToTimeline` is the only consumer of this shape in both paths.

### 2c. `applyParentTags(admin, payload, { kind: 'subscription' | 'bundle', id, paymentMethod })`

Three-line tag dance repeats in both saves:
```ts
await addTagsToCustomer(admin, payload?.customer?.admin_graphql_api_id, [`<kind>-id-${id}`]);
const tags = [ 'parent', ...(bundle ? ['bundle'] : []), ...(payg ? ['pay-as-you-go'] : []), `<id-prefix>-${id}` ];
await addTagsToOrder(admin, payload.admin_graphql_api_id, tags);
```

### 2d. `scheduleSubscriptionJobs({ id, subscriptionCode, customerEmail, timeline, paymentMethod, purchase_option, detailsTable })`

The entire scheduler block at lines 472–511 (single) and 657–698 (bundle, wrapped in its `duration > 1` guard) is parallel:

- PAYG branch: `scheduleSingleDeliveryJob` for index 1 → stamp jobId → `schedulePayAsYouGoEmailJobs` for 2..N → stamp emailJobIds → update DB row
- Prepaid branch: `scheduleDeliveryJobs` → stamp jobIds → update DB row

~50 lines duplicated. One of the biggest wins.

### 2e. `addPaymentLinksIfPayg(timeline, payload, { kind, id, shop, settings, customerEmail })`

The 25-line PAYG-payment-link block (lines 446–470 in single, 631–655 in bundle) wraps `addPaymentLinksToTimeline` with the shipping-address construction. Same shape in both — extract into one helper that takes `kind: 'subscription' | 'bundle'` + the ID, does nothing if not PAYG.

### 2f. Confirmation email shape

`sub_setup_confirmation` (single) and `bundle_sub_setup_confirmation` (bundle) dispatches at lines 516–540 and 703–731 overlap ~70%. Different template keys, slightly different payload field names (`items[].price` from `products[0].price` vs bundle `products.map(...)`). Harder to fully unify without muddying template keys; at minimum extract `buildSetupConfirmationItems(firstDelivery, kind)` so the caller just passes the items array.

**Bucket 2 savings: ~120-150 lines.**

---

## Bucket 3 — conceptual save-function unification

`saveSingleProductSubscription` and `saveBundleSubscription` are 80% the same sequence:

1. stamp first_payment
2. customer + shipping
3. duplicate-check on (parent_order_id, shop, identifying_key)
4. insert into `<table>` with typed fields
5. `trackNewSubscription`
6. parent-order tagging
7. PAYG payment-link generation
8. schedule jobs
9. setup confirmation email
10. admin new-subscription notification

The parts that genuinely differ:

- Target DB table (`subscriptionDetailsTable` vs `bundleDetailsTable`).
- Composite-uniqueness key for duplicate check (`variant_id` vs `bundleId`).
- Per-row insert columns (`planId` + `variant_id` + `subscriptionCode` vs `bundleCode` + `bundleId` + `selected_products`).
- Status derivation (bundle: `duration > 1 ? 'active' : 'completed'`; single: always `'active'`).
- Email template (`sub_setup_confirmation` vs `bundle_sub_setup_confirmation`) and its payload shape.
- Admin template (`purchase_new_prepaid`/`purchase_new_payg` vs `purchase_new_bundle`).

A `saveSubscription({ kind, item, result, payload, shop, admin, settings, subscriptionCodeBase?, index? })` function could branch internally on `kind` for those specific divergences, reducing ~373 lines of combined save-function body to ~200-240.

Higher risk than bucket 2 because:
- Two distinct table inserts need careful handling (Drizzle's type inference narrows on table — need conditional generics or a helper per insert).
- Tests don't cover the save functions (no webhook test file).
- Changes touch the hot path of subscription creation.

**Mitigation before attempting: add a Vitest file for orders-create.tsx that mocks `db`, `authenticate.webhook`, and queue calls, then locks the post-save `details: JSON.stringify(timeline)` shape for each flow.** Same pattern used for `run.ts`. Without that safety net, the refactor is risky.

---

## Bucket 4 — leave alone

- **`completePaygPayment`** (272 lines). Separate flow from the subscription creation path. Does have its own internal structure that could be polished (reschedule-on-pause logic, job-destroy loops) but is not a duplication problem. Leave for a separate audit if desired.
- **`saveOneTimeBundleOrder`** (140 lines). Overlaps with the other save fns only on customer/shipping/tags. Core logic is distinct (single-entry timeline, status=completed, no scheduled jobs). Share helpers 2b + 2c if we extract them; don't try deeper unification.
- **`action` top-level dispatcher**. Already clean after the earlier PAYG-bundle loop fix. Minor comment/empty-catch fixes only (bucket 1).

---

## Recommended sequencing

1. **Bucket 1** — quick, zero risk. ~15 min, ~30 lines.
2. **Bucket 2** — helper extractions. ~1 hour, ~120-150 lines saved. Type-check + dev smoke test catches issues.
3. **Bucket 3** — save-function unification. Half-day. **Do only after adding webhook tests.**

Bucket 4 stays out of scope.
