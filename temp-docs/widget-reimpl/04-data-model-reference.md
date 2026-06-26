# 04 — Data Model Reference (subscriptions, bundles, PDP coverage)

Reference for the existing subscription/bundle data the widget feature reads. None of this is widget
code — it's the substrate. All in `drizzle/schema.ts` unless noted.

## Subscriptions

- `subscribeTable` — `id, title, internal_title, shop, active, deletedAt, subscribe_code (integer,
  unique per shop, starts 1001), shipping_type, shopify_selling_plan_group_id, dummy_*`.
- `subscribeProductTable` — plan↔product link (1 plan → many rows): `subscribeId (FK), shop,
  productId (GID), productHandle (stored!), productVariantId, serialNumber, dummy_variant_id`.
  > `productHandle` being stored means **plan → PDP handles is a direct query** (no Shopify call).
- `subscribePlanOptionTable` — `subscribeId, optionCode, title, planFreq, planDuration, discount,
  plan_type, subtype, subtype_config, freebies, tag, image`.
- Listing: `getPlans(shop)` in `app/models/Subscribe.server.ts` → plans with `products[]` + `options[]`.
- Admin UI to mirror: `app/routes/app.purchase-options.tsx`.

## Bundles

- `bundleTable` — `id, title, shop, active, bundle_type ("fixed" | "mix_and_match"), bundle_code
  (integer, unique per shop), bundle_config (jsonb), show_on_pdp, is_flash_sale_bundle,
  shipping_type, deletedAt, dummy_*`. (`tiered` / `buy_x_get_y` / `sum_of_products` are
  `bundle_config.pricing_type`, not separate `bundle_type`s.)
- `bundleProductTable` — bundle members: `bundleId (FK), shop, productId, productHandle, productVariantId,
  quantity, serialNumber, required, group, dummy_variant_id`.
  > A bundle shows on the PDP of each member product. `productHandle` is stored → direct coverage query.
- `bundlePlanOptionTable` — bundle subscription/one-time options (same shape family as subscribe options).
- Helpers in `app/services/portal-products.server.ts`: `fetchActiveBundles`, `fetchBundleShowcaseCards`,
  `fetchPlanOptions`.

## The runtime PDP rule (how content appears) — authoritative

The storefront decides what a product shows via **per-variant metafields**, resolved in the Liquid
fragment `app/constants/portal-drawer-choose-options.ts`:
- Variant metafield `$app:purchase_options` / key `metaobjects` = list of metaobject GIDs
  (`PURCHASE_OPTIONS_METAFIELD` in `app/utils/shopify-metaobject.server.ts`).
- For each referenced metaobject:
  - type contains `subscribe_plan` **and** `active` **and** the plan's `products_json` includes this
    variant → emit a subscription. JSON carries `subscribe_code`, `plan_id`, `options[]`.
  - type contains `bundle` **and** `active == true` **and** `show_on_pdp == true` **and**
    `is_flash_sale_bundle != true` → emit a bundle. JSON carries `bundle_code`, `bundle_type`,
    `products[]`, `payment_options[]`.
- Output: hidden divs `.drawer-product-data` + `.drawer-purchase-options` (keyed by variant id, each
  with `subscriptions[]` + `bundles[]`). Parsed by `getProductDetail` (`app/portal/utils/product-store.ts`).

**Identifiers used by the widget render-filter:** `subscriptions[].subscribe_code`,
`bundles[].bundle_code`, `bundles[].bundle_type`.

## Candidate-product union (admin eligibility for product-entity categories)

`getWidgetCandidateProducts(admin, shop, applies_to)` in `app/services/portal-products.server.ts`:
1. if `applies_to.subscriptions`: product GIDs from `subscribeProductTable ⋈ subscribeTable`.
2. if `applies_to.bundle_types !== []`: product GIDs from `bundleProductTable ⋈ bundleTable` where
   `active + show_on_pdp + !is_flash_sale_bundle + deletedAt null + bundle_type ∈ types` (mirrors the
   runtime rule).
3. union → hydrate `title/handle` via one Admin GraphQL `nodes(ids:)` call (handle from Shopify,
   authoritative). Excludes dummy products (`getExcludedProductIds`).

`fetchStoreProducts(admin, shop, limit)` (same file) = all store products — used for the one-time
category (any product is buyable, not just subs/bundle products).

## Plan/bundle → product-handle coverage (resolution)

Used by `getResolvedWidgetsForHandleAndCategory`:
- plans covering a handle: `subscribeProductTable ⋈ subscribeTable` where `productHandle = handle`
  and `subscribe_code ∈ activatedRefs` → set of `subscribe_code`.
- bundles covering a handle: `bundleProductTable ⋈ bundleTable` where `productHandle = handle` and
  `bundle_code ∈ activatedRefs` → set of `bundle_code`.
