# 05 — Operational Gotchas (migrations, metaobjects, deploy, errors)

Concrete things that tripped us up — handle them upfront on re-implement.

## Migrations (Drizzle) — user-owned

- The user runs `drizzle-kit generate` + migrate (per project rule: Claude edits `schema.ts` only,
  never runs migrations). This feature produced migrations **0055, 0056, 0057** (Phase 1 tables /
  Phase 2 `category`+`applies_to` columns / Phase 3 restructure).
- **Create-vs-rename prompt:** when a migration both drops and adds columns, drizzle asks whether each
  added column is *new* or a *rename* of a dropped one. In Phase 3, `category` is a **NEW** column
  ("create column") — `type`, `product_gid`, `product_handle`, `is_default` are **dropped**, not
  renamed into it. Choosing a rename would silently carry wrong data.
- On revert + re-implement, the stale `shop_widgets`/`shop_widget_entities` rows (e.g. the one
  `development-shubham.myshopify.com` row) are incompatible — truncate before reseeding.

## Metaobjects must be DEPLOYED to exist

- App-owned metaobject *definitions* declared in `shopify.app*.toml` only exist in a shop after
  `shopify app deploy`. Saving a widget before deploy threw:
  `No metaobject definition exists for type "app--<id>--widget_purchase_options" (UNDEFINED_OBJECT_TYPE)`.
- **There are TWO toml files** and they must stay in sync:
  - `shopify.app.toml` (default/prod config)
  - `shopify.app.stackback-dev.toml` ← **the dev app ("Stackback Dev", id 270384562177) deploys from
    THIS one.** We initially edited only `shopify.app.toml`; the dev metaobject never got created.
    Always edit both, and deploy with `shopify app deploy --config stackback-dev` for dev.
- Note: the portal metaobject (`$app:portal_modern`) ALSO self-provisions at runtime via
  `syncMetaobjectDefinition` / `syncAllMetaobjectDefinitions` (`app/services/portal-metaobject.server.ts`,
  called from `app/routes/app._index.tsx`). That runtime sync covers **only** the templates in
  `TEMPLATE_METAOBJECT_CONFIGS` (i.e. `portal_modern`) — new types like `widget_purchase_options` are
  **toml-only** and need a deploy. (If you want widget metaobjects to self-provision instead of
  requiring deploy, add them to a runtime definition-sync registry.)

## Theme-block schema `name` ≤ 25 characters

`shopify app deploy` rejects blocks whose `{% schema %}` `name` exceeds 25 chars:
`Invalid tag 'schema': name: must have a maximum of 25 characters`. We hit it on
`"Fixed / BxGy Bundles Widget"` (27) and `"Mix & Match Bundles Widget"` (26) → shortened to
`"Fixed / BxGy Bundle"` and `"Mix & Match Bundle"`. (`"Purchase Options (Master)"` is exactly 25 — OK.)
Keep all block names ≤ 25.

## Seeds

- `npm run seed:widget-templates` (+ `:stage` / `:prod`) → `scripts/seed-widget-templates.ts` →
  `initializeWidgetTemplates()` (`app/services/init-widget-templates.server.ts`). It **deletes**
  templates whose `template_key` isn't in `DEFAULT_WIDGET_TEMPLATES` and upserts the rest — so if
  `template_key`s change between phases, old template rows get removed (and any `shop_widgets`
  pointing at them dangle, since there's no FK on `template_id`).

## Build / verify

- Two builds: `npm run build` (Remix server) and `npm run build:portal` (the `portal-blocks.js` /
  `portal-entry.js` bundle). Both must be green.
- This repo does **not** pass a bare `npx tsc --noEmit` — there are many pre-existing errors
  (the `~/...` path alias is unknown to bare tsc; `admin.admin` `AdminApiContextWithRest` typing
  errors recur across the metaobject services; implicit-any params). Verify by **filtering tsc output
  to your touched files** and confirming no *new* errors beyond those pre-existing patterns, then rely
  on the Vite build (esbuild strips types).

## Design decision recorded: explicit-only resolution

We chose **explicit-only** (no portal default, no legacy shop-wide fallback): a category block renders
only where an activated entity covers the product, else nothing. This removed the earlier
"widget shows on every PDP" behavior (which came from a default + legacy `widget_settings` fallback).
The `is_default` column, `setDefaultShopWidget`, the `$app:portal_modern.default_widget` field, and
the portal-default picker were all removed as part of this. Keep the explicit-only model on re-impl.

## Where things live (quick map)

- Theme blocks: `extensions/stackback-widgets/blocks/*.liquid` + `shopify.extension.toml`.
- Client mount: `app/portal/block-entry.tsx`; built via `vite.config.portal.ts` → `public/portal/portal-blocks.js`.
- App proxy endpoints: `app/routes/app_proxy.$.tsx` (`/api/widget-config`, `/product-fragment`, `/assets/*`).
- Services: `app/services/widgets.server.ts`, `widget-metaobject.server.ts`,
  `init-widget-templates.server.ts`, `portal-products.server.ts`.
- Constants: `app/constants/widget-categories.ts`, `widget-templates.ts`,
  `portal-templates.ts` (shared widget theme schema), `portal-drawer-choose-options.ts` (Liquid).
- Admin: `app/routes/app.widgets*.tsx`; nav in `app/routes/app.tsx`.
- Schema: `drizzle/schema.ts` (`widget_templates`, `shop_widgets`, `shop_widget_entities`).
