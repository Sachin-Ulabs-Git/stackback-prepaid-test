# 02 — Making the PDP Dynamic (delivery & resolution)

## The big realization

**Two independent things put a widget on a PDP, and they must not be confused:**

1. **Presence** = the **theme app extension block**. The merchant adds it (once) to the product
   template in the theme editor; Shopify then renders it on *every* product page. This is the *only*
   way our code runs on a real storefront PDP. It is **not** driven by our DB.
2. **What it shows** = our resolution layer (DB → `/api/widget-config`). This decides *which* widget
   + *which* theme renders inside the block, per product + category.

Early confusion ("why does the widget show on every PDP?") came from forgetting #1: the block is
global; only #2 is conditional.

## End-to-end path

```
Theme product page (block placed in theme editor)
  → renders extensions/stackback-widgets/blocks/<category>.liquid
      emits <div data-sb-widget data-category="<key>" data-product-handle=… data-variant-id=… …>
      loads /apps/stackback-portal/assets/portal-blocks.js  (+ portal CSS)
  → block-entry.tsx runs once; querySelectorAll("[data-sb-widget]") mounts each block
  → per block, WidgetBlock fetches TWO things:
       (A) CONTENT  : getProductDetail(handle) → /product-fragment?handle=…
       (B) SETTINGS : /api/widget-config?handle=…&category=…
  → renders <PurchaseOptionsWidget> with pruned content + the widget's theme
```

## (A) Content — `/product-fragment` (Liquid)

`app/routes/app_proxy.$.tsx` `product-fragment` branch returns a Liquid template that injects the
constant fragment `app/constants/portal-drawer-choose-options.ts`. Shopify renders it server-side; it
emits hidden JSON divs (`.drawer-product-data`, `.drawer-purchase-options`).
`app/portal/utils/product-store.ts` `getProductDetail(handle)` fetches + parses them into
`{ product, purchaseOptions }`. `purchaseOptions` is keyed by variant id; each entry has
`subscriptions[]` and `bundles[]` (see 04 for the selection rule and field shapes —
`subscribe_code`, `bundle_code`, `bundle_type`).

This is the **product's full set of purchase options** — independent of any widget config.

## (B) Settings/which-widget — `/api/widget-config`

`app/routes/app_proxy.$.tsx`, `api/widget-config` branch:
```
GET /api/widget-config?handle=<productHandle>&category=<categoryKey>
  → getResolvedWidgetsForHandleAndCategory(shop, handle, category)   // app/services/widgets.server.ts
  → { success, widgets: ResolvedWidget[] }       // category absent ⇒ "master"
```
`ResolvedWidget = { widgetId, templateKey, category, settings (has widget_settings), appliesTo,
activatedEntities: { subscribeCodes[], bundleCodes[] } }`. Explicit-only: returns only widgets whose
**active entity covers this product** (no default, no legacy fallback). See 03 for the resolver.

## Theme blocks (one per category)

`extensions/stackback-widgets/blocks/` — each `.liquid` is auto-registered as a block:
- `react-purchase-options-test.liquid` → **master** (repurposed the original block; keeps id
  `sb-react-widget-block`, added `data-sb-widget data-category="master"`).
- `react-widget-subscription.liquid`, `react-widget-bundle.liquid`,
  `react-widget-bundle-mix-and-match.liquid`, `react-widget-bundle-fixed.liquid`,
  `react-widget-onetime.liquid` — each with `data-category` = its key and a distinct mount `id`.

Each block carries the same data-attributes (product handle, variant id, price, currency,
money_format, taxes_included) and loads `portal-blocks.js` + the 3 portal CSS files. Multiple blocks
on one page = multiple `<script>` tags for the same module URL → the ES module executes **once**;
`block-entry` then mounts all `[data-sb-widget]` elements present.

## `block-entry.tsx` mechanics

- Mount: `document.querySelectorAll("[data-sb-widget]").forEach(...)` → `createRoot(el).render(<WidgetBlock category=… handle=… …/>)`.
  (Plus a separate `#portal-welcome-banner-block` mount, unrelated.)
- `WidgetBlock`: fetches content (A) + widgets (B, with `&category`); runs variant-change detection
  (DOM `input/select[name=id]` change, custom `variant:*` events, and monkey-patched
  `history.pushState/replaceState` + `popstate`) to update the selected variant.
- Render: for each resolved widget, `prunePurchaseOptionsToScope(purchaseOptions, appliesTo,
  activatedEntities)` then `<PurchaseOptionsRenderer>` (own toast, own add-to-cart with
  `directCheckout`/`customCheckoutMode`). **Explicit-only:** if `widgets` is empty → render nothing
  (no loader flash, no fallback widget).
- The widget money_format has HTML tags stripped (`<span class="money">`) before use.

## money/cart specifics (kept as-is)

Add-to-cart goes through `handleWidgetCartAdd` (`app/portal/utils/cart.ts`) with
`{ directCheckout, customCheckoutMode: true }` on the theme-block mount (lets it swap to the dummy
variant for custom checkout). `directCheckout` redirects, so the success toast is skipped in that case.
