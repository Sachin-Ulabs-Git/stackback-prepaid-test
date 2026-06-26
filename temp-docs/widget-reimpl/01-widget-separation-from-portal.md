# 01 — Separating the Widget out of the Portal

## Starting point (before)

The purchase-options widget had **one shop-wide config**: it lived in the portal metaobject
`$app:portal_modern`, field `widget_settings` (a JSON blob with `theme`, `group_bundle_variants`,
`direct_checkout`, `use_compare_at_price_for_discount_label`). It was served by
`GET /apps/stackback-portal/api/widget-config` → `getCompiledPortalConfig(shop).widgetSettings`
(`app/services/portal-templates.server.ts`). Every PDP that mounted the theme block got the same
widget with the same theme. No product→widget mapping existed.

## Goal of this step

Give widgets their **own config layer** (own DB table + own metaobject + own admin), instance-based
and mappable — **mirroring the landing-pages feature** — without changing how the widget is delivered.

## The landing-pages pattern we mirrored

Landing pages were the template. Faithful analogues:

| Landing | Widget (what we built) |
|---|---|
| `landingTemplatesTable` (global templates: schema + defaults) | `widgetTemplatesTable` |
| `shopLandingPagesTable` (per-shop instances) | `shopWidgetsTable` |
| `app/services/landing-pages.server.ts` (CRUD + compile) | `app/services/widgets.server.ts` |
| `app/services/landing-metaobject.server.ts` (DB→metaobject sync) | `app/services/widget-metaobject.server.ts` |
| `app/services/init-landing-templates.server.ts` (seed) | `app/services/init-widget-templates.server.ts` |
| `scripts/seed-landing-templates.ts` + `seed:landing-templates` npm | `scripts/seed-widget-templates.ts` + `seed:widget-templates` |
| `app/constants/landing-templates.ts` (`DEFAULT_LANDING_TEMPLATES`) | `app/constants/widget-templates.ts` (`DEFAULT_WIDGET_TEMPLATES`) |
| `$app:landing_og_subscription` metaobject (toml) | `$app:widget_purchase_options` metaobject (toml) |
| `app/routes/app.landing-pages*.tsx` (admin CRUD) | `app/routes/app.widgets*.tsx` |
| `mergeComponentSettings` (default + custom merge) | reused as-is |
| `getOrCreateShopLandingPageForTemplateProduct` | `getOrCreate…` analogue |

Key reused utilities (do not reinvent):
- `mergeComponentSettings(defaults, custom)` — `app/services/portal-templates.server.ts`.
- `upsertMetaobject`, `deleteMetaobjectByHandle`, `metaobjectDefinitionExists`,
  `createMetaobjectDefinition`, field-type list — `app/utils/shopify-metaobject.server.ts`.
- `getInstallId` / `shopToHandle` handle pattern — from `portal-metaobject.server.ts` /
  replicated in the metaobject services (handles get an install-id suffix to survive reinstalls).
- The **widget theme schema/defaults are reused** from `app/constants/portal-templates.ts`
  (`MODERN_TEMPLATE.widget_settings_schema` / `widget_default_settings`) so the theme tree has a
  single source of truth — do NOT redefine colors/surfaces/borders/etc.

## DB tables (final shape after Phase 3)

`drizzle/schema.ts`:

- `widget_templates` — `id, template_key (unique), type, category, name, description, preview_image,
  is_system, is_active, settings_schema (jsonb), default_settings (jsonb), applies_to (jsonb),
  created_at, updated_at`. (`category` + `applies_to` were added in Phase 2.)
- `shop_widgets` — the per-shop widget instance: `id, shop, slug (unique per shop), template_id,
  category, title, custom_settings (jsonb), position, is_active, timestamps`.
  > ⚠️ Re-impl: this should be a real **widget** row (many per category), not one-per-category.
- `shop_widget_entities` — activation join (added Phase 3): `id, shop, widget_id (FK cascade),
  entity_type ("product"|"plan"|"bundle"), entity_ref (product GID | subscribe_code | bundle_code),
  product_handle (cached for product entities), is_active, timestamps`.

Source of truth = Postgres. The metaobject is a one-way mirror written on save (settings only).

## Metaobject

`$app:widget_purchase_options` (declared in BOTH toml files — see 05). One type for all widget
instances. Fields: `name`, `product` (left unset in the final model), `settings` (json). Handle:
`widget-<slug>-<installId>` (`widgetHandle` in `widget-metaobject.server.ts`). `upsertWidgetMetaobject`
writes it on save. Note: storefront resolution reads the **DB**, not this metaobject — it exists for
parity / Storefront-Liquid access only.

## What stayed in the portal (unchanged delivery)

- The theme block + `portal-blocks.js` (built from `app/portal/block-entry.tsx` via
  `vite.config.portal.ts`) — the widget keeps mounting through the existing block.
- **No new client entry point.** No `route.page==='widget'` / `WidgetRoot` in `app/portal/App.tsx`.
- The widget React component `app/portal/components/shared/PurchaseOptionsWidget/` is unchanged except
  one prop added later (`forceOneTime`, see 03).

## Admin CRUD (routes)

`app/routes/app.widgets.tsx` (layout/redirect), `app.widgets.templates.tsx` (gallery),
`app.widgets.customize.$id.tsx` (editor). Nav link added in `app/routes/app.tsx`
(`/app/widgets/templates`). (Phase 1 also had a per-product editor route
`app.widgets.customize.$id_.product.$productGid.tsx`; Phase 3 removed it and folded everything into
`customize.$id.tsx`.) Editor pattern: load instance + merged settings, a self-contained JSON-schema
form renderer (mirrors the portal Widget-tab form, kept local to avoid refactoring the 1500-line
`app.portal-settings.customize.tsx`), save → `updateShopWidget` + `upsertWidgetMetaobject`.
