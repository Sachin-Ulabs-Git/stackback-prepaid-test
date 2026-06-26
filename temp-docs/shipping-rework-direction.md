# Shipping Rework — Directional Plan (two initiatives)

> This is a DIRECTION-level manifest: the ordered steps to handle each initiative.
> Each step below gets its own granular plan when we pick it up. Nothing here
> concretises field shapes, migrations, or UI details — those are decided per-step.

---

## Context

Two changes are coming to the shipping system, handled one at a time:

1. **Remove "sync" shipping mode entirely.** Sync = live Shopify carrier rates via
   `draftOrderCalculate`. It was only ever meaningful for subscription checkout;
   now that everything routes through dummy-product / custom-checkout, sync is
   dead weight. Modes collapse to `static | free`.
2. **Add a region-level override on a plan/bundle** that also drives frontend
   visibility — shops who want it can show/hide plans based on the shopper's
   location/region.

The current shipping model (shop default → per-config override → resolver →
metaobject → widget) is already mapped; that map is the input to both initiatives.

---

# Initiative 1 — Remove Sync Shipping

Directional steps:

1. **Full usage inventory of sync.** Enumerate every place sync mode is referenced
   — type union, DB column comments, both editors, settings mode selector, the
   shared `PlanShippingSection`, the widget estimator branch, the custom-checkout
   sync gates, metaobject sync/resync, and the sync-only UI (`ShopifyShippingRatesCard`,
   `useShippingZones`). Output: a classified list of DELETE vs KEEP vs DECIDE.

2. **Draw the keep/remove boundary.** Confirm what stays because it's shared with
   static/free — the `shipping_sync` cache + `refreshShippingSync` (countries feed
   the address/tax form in all modes), the resolver's `countries` output, the
   `ShippingEstimator` server class + `/tax-estimate` path. Removal is the *mode*,
   not the cache. Lock this boundary before touching code.

3. **Decide existing-data handling.** What happens to records already storing
   `shipping_type = "sync"` or shop `default_mode = "sync"` (read-time coercion vs
   one-time cleanup vs none). Decide during granular planning.

4. **Remove the admin surface.** Strip "Sync" from the settings mode selector and
   from `PlanShippingSection`; remove the sync-only cards/hooks from both editors.

5. **Remove the storefront surface.** Collapse the widget estimator to static/free
   only; remove the live-rates branch + `/shipping-rates` fetch path that exists
   solely for sync.

6. **Clean the downstream paths.** Remove now-unreachable sync gates in custom
   checkout; update metaobject sync/resync + type unions to `static | free`.

7. **Verify.** Static still gets tax via `/tax-estimate`; free still renders the
   country picker; no orphan references to removed sync symbols; both subscribe
   AND bundle paths covered.

---

# Initiative 2 — Region-Level Override + Frontend Show/Hide

Directional steps:

1. **Define the region model.** Decide what a "region" is (country-code allowlist
   vs Shopify Markets vs custom named regions) and the inherit/everywhere default
   semantics. Decide during granular planning.

2. **Map the surfaces a region gate touches.** Already scoped: new plan/bundle
   config field → metaobject field → Liquid fragment → widget filter, plus the
   server-side card feeds (`fetchSubscriptionLandingCards` / `fetchBundleShowcaseCards`).
   Confirm which surfaces are in scope (PDP widget / Shop-tab cards / portal).

3. **Pick the frontend region source.** `localization.country.iso_code`
   (`localeCountry`, already in the fragment) is the pre-address signal; decide
   whether the shopper's chosen shipping address can override it.

4. **Add the config field + admin UI.** New region-availability field on
   `subscribeTable` / `bundleTable`, wired loader→form→action→DB mirroring how
   `shipping_type` is wired, with a region picker in both editors (sourced from the
   shop's active countries/markets).

5. **Ride the field to the widget.** Serialize it through the metaobject + Liquid
   fragment alongside the existing plan fields.

6. **Enforce the gate.** Client-side filter in `PurchaseOptionsWidget`
   (availableSubscriptions/availableBundles vs region source) and/or server-side
   filter in the card feeds — per the surfaces chosen in step 2.

7. **Verify.** A plan scoped to a region shows for in-region shoppers and hides for
   out-of-region; null/unset = visible everywhere; subscribe AND bundle covered;
   no leakage on the surfaces chosen.

---

## Sequencing

- Do **Initiative 1 first** (it shrinks the surface area), then Initiative 2.
- Each numbered step above is a separate granular-planning unit — we plan and
  execute one at a time, checkpointing between them.
- All decisions marked "decide during granular planning" stay open here on purpose.

## Open decisions deferred to granular planning

- I1: existing-`sync`-data handling (coerce vs cleanup vs none).
- I1: fate of the `/shipping-rates` endpoint once only `/tax-estimate` is needed.
- I2: region model (country / market / custom) + default semantics.
- I2: in-scope surfaces (PDP widget, Shop-tab cards, portal) + whether shipping
  address can override the detected region.
