# 03 — Categories, Scope, Activation & Resolution

## Category registry (code, not DB)

`app/constants/widget-categories.ts` — categories ship in code (we define them, merchants don't).
`WIDGET_CATEGORIES: WidgetCategory[]`, each:
```ts
{
  key: string;            // also the theme-block data-category + (current code) the template_key
  label: string;
  entity: "product" | "plan" | "bundle";   // what the merchant activates
  applies_to: { subscriptions: boolean; bundle_types: "all" | string[]; onetime: boolean };
  bundle_type_filter?: string[];           // bundle sub-categories
}
```
The six shipped:

| key | label | entity | applies_to | bundle_type_filter |
|---|---|---|---|---|
| `master` | Master | product | subs + all bundles + onetime | — |
| `subscription` | Subscriptions | plan | subscriptions only | — |
| `bundle` | Bundles | bundle | all bundle types | — |
| `bundle-mix-and-match` | Mix & Match | bundle | bundles `["mix_and_match"]` | `["mix_and_match"]` |
| `bundle-fixed` | Fixed / BxGy | bundle | bundles `["fixed"]` | `["fixed"]` |
| `onetime` | One-time | product | onetime only | — |

Helpers: `getWidgetCategory(key)`, `MASTER_CATEGORY_KEY`.

`scope` (`applies_to`) drives both the admin candidate set and the storefront render-filter.
`entity` drives what the eligibility list shows.

## Eligibility (admin picker) — polymorphic by entity

`getCategoryEligibility(admin, shop, categoryKey)` in `app/services/widgets.server.ts` returns
`{ widget, category, entities: EligibleEntity[] }`:
- **product** entity → products. One-time-only category ⇒ `fetchStoreProducts` (any product is
  buyable); otherwise `getWidgetCandidateProducts(admin, shop, applies_to)` (subs ∪ bundle products,
  see 04). Returns `{ entityType:"product", entityRef: productGid, title, handle }`.
- **plan** entity → `getPlans(shop)` (`app/models/Subscribe.server.ts`), active + not deleted →
  `{ entityType:"plan", entityRef: String(subscribe_code), title, productCount }`.
- **bundle** entity → `bundleTable` query (active, `show_on_pdp`, `!is_flash_sale_bundle`, not
  deleted, `bundle_type ∈ bundle_type_filter`) → `{ entityType:"bundle", entityRef: String(bundle_code),
  title, meta: bundle_type }`.
Each row gets `activated` from existing `shop_widget_entities`.

## Activation

`shop_widget_entities` join. `setEntityActive(shop, widgetId, entityType, entityRef, productHandle,
active)` upserts on `(widget_id, entity_type, entity_ref)`. The admin editor toggles rows; resolution
reads active rows.

## Resolution (storefront, explicit-only)

`getResolvedWidgetsForHandleAndCategory(shop, handle, categoryKey)`:
1. Load active `shop_widgets` for `(shop, category)`, ordered by `position`.
2. Load their active `shop_widget_entities`.
3. **Batch** compute which plan/bundle codes cover this handle:
   - plans: `subscribeProductTable ⋈ subscribeTable` where `productHandle = handle` and
     `subscribe_code ∈ refs` → covering `subscribe_code`s.
   - bundles: `bundleProductTable ⋈ bundleTable` where `productHandle = handle` and
     `bundle_code ∈ refs` → covering `bundle_code`s.
   - products: in-memory `product_handle === handle`.
4. A widget is **covered** iff it has a product entity matching the handle OR ≥1 covering plan/bundle
   code. Return covered widgets with `activatedEntities = { subscribeCodes, bundleCodes }`.
5. **No default / no legacy fallback** — uncovered ⇒ omitted ⇒ block renders nothing.

## Render-filter

`prunePurchaseOptionsToScope(purchaseOptions, scope, activatedEntities)` in
`app/portal/utils/widget-utils.ts`:
- Drop `subscriptions` unless `scope.subscriptions`; if `activatedEntities.subscribeCodes` non-empty,
  keep only those `subscribe_code`s.
- Keep only `bundles` whose `bundle_type ∈ scope.bundle_types`; if `activatedEntities.bundleCodes`
  non-empty, keep only those `bundle_code`s.
- Empty activated arrays ⇒ no code filter (Master shows all in-scope options).

`PurchaseOptionsWidget` derives tabs from data presence (`hasSubscriptions`, `hasBundles`) and returns
`null` when both empty. For the **one-time** category we added a `forceOneTime` prop so the one-time
tab renders standalone (it would otherwise return `null`). `block-entry` sets `forceOneTime` when the
scope is onetime-only.

## ⚠️ The corrected model (what to change on re-implement)

The current code makes **category == widget**:
- `DEFAULT_WIDGET_TEMPLATES` seeds **one template per category** (`template_key = category key`).
- `getOrCreateWidgetForCategory(shop, categoryKey)` creates **one** `shop_widgets` row per category
  (`slug = categoryKey`, unique per shop).
- Resolution filters `shop_widgets` by `category` — so a category yields its single widget.

**Target model:** a *category* groups **many widgets**. Re-implementation changes:
- `shop_widgets` = a real widget instance that **references a category** (`category` column stays) but
  is **not** unique per category — many widgets per (shop, category), each with its own
  settings/`position` and its own `shop_widget_entities`.
- Replace `getOrCreateWidgetForCategory` with normal create/list/get of widgets within a category
  (the admin lists widgets under a category, and you create/activate per widget).
- `widget_templates` either stays one-per-category (the category's shared schema) **or** becomes a
  true template catalog; the *widget instance* is the unit, not the template.
- Resolution already returns a **list** and is keyed by `(handle, category)` — it naturally supports
  multiple widgets; just remove the implicit 1:1. The block renders all active covered widgets in
  `position` order (or you add a selection rule if only one should win).
- Admin: under a category, list its widgets; each widget has its own appearance + its own activation
  list. (Current `customize.$id.tsx` is keyed by the category's single template — needs to become
  per-widget.)

Everything else (scope, eligibility, activation join, resolution coverage queries, render-filter,
per-category theme blocks) is reusable as-is.
