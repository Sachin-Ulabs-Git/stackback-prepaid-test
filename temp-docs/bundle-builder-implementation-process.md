# Bundle Builder Landing Page — Implementation Process

Based on the exact steps we took to build the OG Subscription landing page. Same system, same patterns, different template.

---

## Phase 1: Template + Admin Setup

### 1.1 Template constants
- `app/constants/landing-templates.ts` — `BUNDLE_BUILDER_TEMPLATE` already exists as a stub (template_key: `"bundle-builder"`, type: `"bundle_builder"`). Fill in `settings_schema` and `default_settings` with bundle-specific sections (banners, product details, FAQ, benefits, alerts, components — same structure as OG but with bundle-specific defaults).
- Run `npm run seed:landing-templates` to update the DB row.

### 1.2 Admin customize route — product picker
- `app/routes/app.landing-pages.customize.$id.tsx` — currently branches on `template.type === "single_product_subscription"` to show product list. Add a branch for `"bundle_builder"` that fetches bundles (from `$app:bundle` metaobjects or DB's `bundleTable`) instead of subscription products. Each row = a bundle, not a product. Status column same pattern (check `shop_landing_pages` for existing rows).

### 1.3 Admin customize route — per-bundle editor
- `app/routes/app.landing-pages.customize.$id_.product.$productGid.tsx` — currently scoped to a product GID. For bundles, the scope is a bundle code/ID instead. Two options:
  - (a) Reuse the same route but `$productGid` param holds a bundle identifier instead. The `getOrCreateShopLandingPageForTemplateProduct` service function works by (shop, template_id, product_gid) — for bundles, store the bundle metaobject GID in `product_gid`.
  - (b) Create a separate route for bundles. More files but cleaner separation.
  - **Recommend (a)** — the DB row structure (`shop_landing_pages`) already supports any GID in `product_gid`. The editor UI is different but the CRUD + save flow is identical.
- Editor shows Content tab (banners, description, product details, FAQ, benefits) + Design tab (tokens) — same as OG. Save + metaobject sync same flow.

### 1.4 URL structure
- Storefront: `/apps/stackback-portal/lp/bundle-builder/{bundle-handle-or-slug}`.
- `serveLandingHtml` already resolves by `(templateKey, productHandle)`. For bundles, `productHandle` is the bundle's handle.
- `shop_landing_pages.product_handle` stores the bundle handle; `product_gid` stores the bundle metaobject GID.

---

## Phase 2: Metaobject Definition

### 2.1 TOML
- Add `$app:landing_bundle_builder` metaobject to `shopify.app.stackback-dev.toml`, `shopify.app.toml`, `shopify.app.production.toml`.
- Fields: `bundle_ref` (metaobject_reference to `$app:bundle`), `banner_one`, `banner_two` (metaobject_reference to `$app:portal_banner_slide`), `product_details` (json), `faq` (json).
- Run `shopify app deploy` to register.

### 2.2 Metaobject service
- `app/services/landing-metaobject.server.ts` — add `"bundle-builder"` entry to `LANDING_TYPES` registry with the new type.
- Handle encoding: `{bundleIdNumeric}-{installId}` (same pattern as OG but with bundle ID instead of product ID).
- Banner child CRUD: reuse exact same `upsertLandingBannerMetaobject` / `deleteLandingBannerMetaobject` — just different handle prefix.
- Parent upsert: `bundle_ref` field instead of `product` field.

---

## Phase 3: Server — Proxy + Bootstrap

### 3.1 Landing page proxy
- `app/services/landing-page-proxy.server.ts` — `serveLandingHtml` already works for any template key. The bootstrap JSON already emits `landing.settings`, `landing.bannerOne/Two`, `landing.productDetails`, `landing.faq`.
- For bundles, add `landing.bundle` block in the bootstrap, sourced from the `$app:landing_bundle_builder` metaobject's `bundle_ref` → resolves to the full bundle metaobject with products, variants, pricing config, schedules.
- Liquid: `{% assign bundle_mo = landing_mo.bundle_ref.value %}` → iterate `bundle_mo.variants.value`, `bundle_mo.products_json.value`, `bundle_mo.bundle_config.value`, etc.
- Alternatively: fetch bundle data server-side from DB (`bundleTable` + `bundlePlanOptionTable`) and serialize into bootstrap. Avoids deep Liquid nesting.

### 3.2 Product fragment
- OG uses `/product-fragment?handle=X` for selling plans. Bundles use `/bundle-fragment?code=X` — already exists in `app_proxy.$.tsx:895`. The client-side `getProductDetail` equivalent for bundles may need to call this endpoint. Or bundle data arrives in the bootstrap directly.

---

## Phase 4: Frontend — React Components

### 4.1 LandingRoot dispatch
- `app/portal/landing/LandingRoot.tsx` — add `if (route.type === "bundle-builder") return <BundleBuilderPage />;`.

### 4.2 Page orchestrator
- `app/portal/landing/templates/bundle-builder/BundleBuilderPage.tsx` — same structure as `OGSubscriptionPage.tsx`:
  - Reads from `usePortal()` for shared data (shop, template, widgetConfig, landing).
  - Applies `buildLandingCSSVars` for theme tokens.
  - Renders: Banner 1 → BundleConfigurator → WhySubscribe → Banner 2 → ProductDetails accordion → FAQ accordion → Footer.
  - Reuse `Banner`, accordion, footer, WhySubscribe section components from OG (consider extracting to shared if identical).

### 4.3 BundleConfigurator (the main block)
- New component — the equivalent of OG's ProductBlock + PlanPicker combined.
- Subcomponents:
  - **BundleSelector** — tabs/pills if multiple bundles exist for this page.
  - **ProductGrid** — CSS grid of product cards. Each card: image, name, price, variant dropdowns, qty stepper (BYOB) or locked indicator (fixed/bxgy).
  - **TierProgress** — for tiered pricing. Progress bar showing current tier + next unlock.
  - **PricingSummary** — inline or in sticky bar. MRP, bundle discount, subscription discount (if applicable), shipping, tax, total.
  - **SubscriptionSection** — optional (when bundle has schedules). Reuse PlanPicker from OG or the portal's existing PurchaseOptionsWidget subscription flow.

### 4.4 Pricing
- Reuse `BundlePricingCalculator` from `app/utils/bundle-pricing-calculator.ts` — same class portal uses. Handles tiered, percentage, static, sum, bxgy.
- Reuse `calculatePaymentSummary` from `app/portal/utils/widget-utils.ts` with `type: "bundle"`.

### 4.5 StickyBar
- Similar to OG's StickyBar but shows bundle summary (item count, total, discount tier).
- Reuse `ShippingEstimator` component.
- ATC via `handleWidgetCartAdd` with `intent: "bundle"` — already supported in `cart.ts:421`.

### 4.6 Add-to-cart
- `handleWidgetCartAdd` with `intent: "bundle"` calls `buildBundleCartProperties` from `widget-utils.ts:123` which builds `_sb` with `po: "bundle"`, `mc: bundleCode`, `_selected_products` JSON.
- If subscription mode: adds `pt: "subscription"`, `oc: optionCode`, `pay: paymentMethod`.

---

## Phase 5: Design Tokens

- Same 29-token system as OG. Groups 1–6 inherited from portal widget theme. Groups 7–8 from landing settings.
- Bundle-specific additions to Group 7 if needed (e.g. `components.productGridColumns` — 2/3/4 column control). Define in `settings_schema`.
- `buildLandingCSSVars` already handles alerts. No changes needed unless new tokens are added.

---

## Phase 6: Deploy

- Same workflow additions already done — `seed:landing-templates` step in CI.
- TOML definition for `$app:landing_bundle_builder` needs to be in all three toml files before deploy.
- DB migration for any new columns (likely none — `shop_landing_pages` already supports bundles via `product_gid` + `product_handle`).

---

## Reuse checklist (what we DON'T rebuild)

| Component / Utility | From | Reuse how |
|---|---|---|
| Banner (desktop/mobile) | `OGSubscriptionPage.tsx` | Extract to shared or copy |
| WhySubscribe section | `OGSubscriptionPage.tsx` | Extract to shared or copy |
| Product Details accordion | `OGSubscriptionPage.tsx` | Extract to shared or copy |
| FAQ accordion | `OGSubscriptionPage.tsx` | Extract to shared or copy |
| Footer | `OGSubscriptionPage.tsx` | Extract to shared or copy |
| PortalHeader + AnnouncementBar | `app/portal/components/global/` | Already shared |
| ShippingEstimator | `app/portal/components/shared/PurchaseOptionsWidget/` | Already shared |
| PlanPicker (subscription schedules) | `app/portal/landing/templates/og-subscription/` | Import if bundle has subscription mode |
| StickyBar (structure) | OG's StickyBar | Copy-adapt (different summary content) |
| `buildLandingCSSVars` | `app/portal/landing/utils/landing-theme.ts` | Direct import |
| `calculatePaymentSummary` | `app/portal/utils/widget-utils.ts` | Direct import |
| `BundlePricingCalculator` | `app/utils/bundle-pricing-calculator.ts` | Direct import |
| `handleWidgetCartAdd` | `app/portal/utils/cart.ts` | Direct import |
| `buildBundleCartProperties` | `app/portal/utils/widget-utils.ts` | Called by handleWidgetCartAdd |
| `fetchShippingRates` | `app/portal/utils/widget-utils.ts` | Called by ShippingEstimator |
| ItemListCard | `customize.$id_.product.$productGid.tsx` | Already shared (same editor route) |
| ImageUploadModal | `app/components/ImageUploadModal.tsx` | Already shared |
| `renderPortalShell` | `app/services/portal-shell.server.ts` | Already shared |
| `getCompiledPortalConfig` | `app/services/portal-templates.server.ts` | Already shared |
| DB CRUD (`landing-pages.server.ts`) | All functions | Direct reuse — `shop_landing_pages` is template-agnostic |
| Metaobject sync orchestrator | `landing-metaobject.server.ts` | Extend with bundle-builder type |

---

## New code (what we DO build)

| Component | Purpose |
|---|---|
| `BundleBuilderPage.tsx` + `.module.css` | Page orchestrator |
| `BundleConfigurator.tsx` + `.module.css` | Product grid + qty steppers + tier progress |
| `ProductCard.tsx` + `.module.css` | Individual product card (image, variants, stepper) |
| `TierProgress.tsx` + `.module.css` | Discount tier progress bar |
| `BundleStickyBar.tsx` + `.module.css` | Bundle-specific sticky bar (item count, total, ATC) |
| Bundle-specific normalizer | Transforms `$app:bundle` metaobject data → render-friendly shape |

---

## Estimated order of work

1. Template constants + seed (30 min)
2. Admin product picker bundle branch (1 hr)
3. TOML + metaobject registry (30 min)
4. Proxy bootstrap bundle data (1 hr)
5. LandingRoot dispatch + BundleBuilderPage shell (30 min)
6. ProductCard + ProductGrid (2 hr)
7. TierProgress (1 hr)
8. BundleStickyBar + pricing (2 hr)
9. Subscription section wiring (1 hr — if bundle has schedules)
10. ATC + cart properties (1 hr)
11. Design tokens (30 min — mostly inherited)
12. Testing + fixes (2 hr)

Total: ~12–14 hours of focused work.
