# Widget System — Overview & Conceptual Model

> Record of the widget-separation work built on top of backup commit `9ad461e` (uncommitted, to be
> reverted). These docs capture the **plumbing that worked** so re-implementation is mechanical, and
> flag the **one conceptual flaw** to fix. Read this doc first, then 01–05.

## The flaw to fix (most important)

The implementation **collapsed `category` and `widget` into the same thing**: it seeded one
`widget_templates` row per category and created exactly one `shop_widgets` instance per category
(`getOrCreateWidgetForCategory`, `slug = categoryKey`). So "Subscriptions" *was* a single widget.

**Correct model:**

```
category            a selling-format grouping (master | subscription | bundle |
                    bundle-mix-and-match | bundle-fixed | one-time). Ships in code.
   └── widget       a CONFIGURED UNIT inside a category (its own theme/settings).
                    A category can have MANY widgets.
         └── activation on entities (product | plan | bundle)
                    → the widget covers the PDPs of those entities.

theme block (one per category) on a PDP
   → asks "which widget(s) in this category are ACTIVE for this product?"
   → renders the matching widget(s); renders nothing if none.
```

So a PDP open + a category block present → the block selects, from the category's widgets, the one(s)
whose activated entity covers the current product. The current code can only ever return "the one
widget for this category," which is wrong.

**Schema consequence for re-implementation:** a `widget` must be a first-class row that *belongs to* a
category and can coexist with other widgets in the same category. Drop the 1:1 `category ↔ widget`
assumption (no `slug = categoryKey`, no single `getOrCreateWidgetForCategory`). Activation
(`shop_widget_entities`) and per-PDP resolution stay; resolution must pick among multiple widgets.

## Layered architecture (this part worked — keep it)

| Layer | Responsibility | Key artifacts |
|---|---|---|
| **Theme app extension** | *Presence* on the storefront PDP. One block per category. | `extensions/stackback-widgets/blocks/*.liquid` |
| **Portal client bundle** | The widget UI (React). Mounts on the block's div. | `app/portal/block-entry.tsx`, `PurchaseOptionsWidget` |
| **App proxy (server)** | Resolves which widget + settings for a (PDP, category); serves product content. | `app/routes/app_proxy.$.tsx` (`/api/widget-config`, `/product-fragment`) |
| **DB (Postgres)** | Source of truth: templates, widget instances, activations. | `widget_templates`, `shop_widgets`, `shop_widget_entities` |
| **Shopify metaobjects** | One-way mirror of settings (not read at runtime). | `$app:widget_purchase_options` |

**Principle that held:** delivery did not change — the widget still ships in the portal bundle and
mounts through a theme block. No new client entry point, no `route.page==='widget'` in the portal SPA.
Only the **config/resolution layer** changed.

## Glossary

- **Category** — selling format; ships in code (`app/constants/widget-categories.ts`). Has a scope
  (`applies_to`) and an `entity` type (product/plan/bundle). One theme block per category.
- **Widget** — a configured, themeable unit under a category (the thing the merchant styles + activates).
- **Entity** — the format-native thing a widget is activated on: a product (master/one-time), a
  subscription plan (`subscribe_code`), or a bundle (`bundle_code`).
- **Activation** — a (widget, entity) link that makes the widget eligible on that entity's PDPs.
- **Resolution** — given (product handle, category), return the active widget(s) whose entity covers
  the product. Explicit-only: nothing activated ⇒ block renders nothing.
- **Master** — the catch-all category showing subscriptions + all bundles + one-time for a product.

## Doc index

- **01-widget-separation-from-portal.md** — lifting widget config out of the portal (DB + metaobject + admin), mirroring landing-pages.
- **02-dynamic-pdp-delivery.md** — theme block → block-entry → `/api/widget-config` → render; content-vs-settings split; multi-block mount.
- **03-categories-scope-and-activation.md** — category registry, scope, eligibility, activation, resolution, render-filter — and the corrected model in detail.
- **04-data-model-reference.md** — subscription & bundle data model, PDP coverage rule, candidate-product union.
- **05-operational-gotchas.md** — migrations, metaobject deploy, two toml files, theme-block name limit, seed commands, errors hit.
