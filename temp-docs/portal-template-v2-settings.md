# Portal Template v2 — Settings Structure

Working doc. Updated as we agree on each piece. Status per section: 🟢 locked · 🟡 discussing · ⚪ not started.

---

## Principles

- **Expand, don't conserve.** Full merchant control.
- **No login gate on portal load.** Logged-out visitors see Shop + browse tabs. Auth demanded inline when user tries to manage/edit.
- **Schema-driven admin customise route stays.**
- **Sequence:** settings → DB → admin customise → doc finalised → customer-side React.
- **DB migrations are a normal cost.**

---

## Top-level component structure 🟢 LOCKED

| Component | Name change | Purpose |
|---|---|---|
| `global` | unchanged | Brand chrome shared across every page |
| `shop` | renamed from `dashboard` | Shop-tab + portal page config (most settings) |
| `widget` | untouched | Purchase-options widget |
| `advanced` | **new** | Power-user / technical |

DB rename surface:
- `portal_templates.dashboard_*` → `shop_*`
- Add `portal_templates.advanced_*` columns
- `shop_portal_settings.custom_settings.dashboard` → `.shop` (one-shot data migration)
- Code find/replace: constants, portal-templates.server.ts, init seed, admin customise route, any `custom_settings.dashboard` consumers in `app/portal/`

---

## Global 🟢 LOCKED

**Existing (unchanged):**
- `fonts` — body_font, header_font
- `colors` — primary_brand_color, primary_button_color, primary_button_text_color
- `announcement_bar` — show, text, background_color, text_color
- `header_logo` — file upload
- `classic_login` — bool

**New — nav_visibility:**

Bool per nav item. Merchant chooses what to show in both the desktop sidebar and mobile pills.

```ts
nav_visibility: {
  shop:                 bool  // default true
  subscriptions_orders: bool  // default true
  all_bundles:          bool  // default true
  all_subscriptions:    bool  // default true
  flash_sale:           bool  // default false (also gated by an active flash-sale landing existing)
}
```

Notes:
- `flash_sale` is a compound gate: nav shows only if merchant toggle is `true` AND an active flash-sale landing page exists. Default `false` so existing installs don't suddenly surface it.
- All other toggles default `true` (unchanged behaviour from current portal nav).

---

## Shop 🟡 IN PROGRESS

### Flash sale banner 🟢 LOCKED

Single banner-slide on the Shop tab, **wired to a specific flash-sale landing page**. Reuses the existing `$app:portal_banner_slide` metaobject type for the visual slide — no new metaobject type or TOML changes. The flash-sale reference is stored in the settings jsonb only.

```ts
flash_sale_banner: {
  linked_flash_sale: { id, slug, handle } | null  // ref to shop_landing_pages row where template_key="flash-sale"
  title?:          string
  subtitle?:       string
  desktop_banner:  { url, fileId } | null
  mobile_banner:   { url, fileId } | null
  cta_text?:       string
  cta_link?:       string    // optional override; auto-derived from linked flash sale if empty
}
```

Render rule: banner hidden if `linked_flash_sale` is null or `desktop_banner` is null.

Runtime behaviour:
- **Timer data** — server fetches `custom_settings.windows.items` from the linked `shop_landing_pages` row, emits into Shop-tab bootstrap so banner can render a live countdown against the active/upcoming window
- **CTA** — if `cta_link` is empty, auto-points to `/apps/stackback-portal/lp/flash-sale/{linked_flash_sale.handle}`

Admin editor: new field type — **flash-sale picker**, dropdown of this shop's active flash-sale landing pages. Otherwise same as existing banner-slide renderer.

### Special discount code 🟢 LOCKED

Was an array (`special_discount_codes`). Now single, renamed to singular.

```ts
special_discount_code: {
  name:           string
  badge_text:     string
  expires_on:     string
  title_callout:  string
  subtitle:       string
  discount_code:  string
} | null
```

Hidden when null.

### Promo banner 🟢 LOCKED

Was an array (`promo_banners`). Now single.

```ts
promo_banner: { url, fileId } | null
```

Hidden when null.

### Featured bundle 🟢 REMOVED

`featured_bundle: bundle_reference` dropped.

### Existing Shop settings kept as-is 🟢 LOCKED

- `banner_slides` — array slideshow, unchanged. Merchant controls what it says/links to. Not bundle-specific. Powers both the existing slideshow position AND the new spec's "Build a Box" / build-bundle CTA surface on the Shop tab (it's generic chrome).
- `trending_now` — collection_reference, unchanged. Powers the featured products / trending carousel in its new Shop-tab position.

### Spec-driven surfaces — runtime, no settings 🟢 LOCKED

All of these render with zero merchant configuration; they pull from existing portal data sources.

| Surface | Data source |
|---|---|
| Featured bundles carousel | All active `bundle-builder` landing pages for the shop (same source as current `BundleShowcaseBrowse`) |
| Featured subscriptions carousel | All active single-product subscription landing pages (same source as current `SubscriptionLandingBrowse`) |
| Featured products carousel | `trending_now` collection (setting above) |
| Build-bundle CTA banner | Reuses `banner_slides` — merchant authors freely |
| Recent orders strip | `api/orders` at runtime, logged-in state only; hidden when logged out |

## Shop section status: 🟢 COMPLETE

Final Shop settings list:
- `flash_sale_banner` (new, with linked_flash_sale reference)
- `special_discount_code` (was array → single)
- `promo_banner` (was array → single)
- `banner_slides` (unchanged)
- `trending_now` (unchanged)
- ~~`featured_bundle`~~ (removed)

### Other Shop sections ⚪ NOT STARTED

Remaining to discuss: banner_slides, trending_now, featured_bundle, plus the new carousels (featured bundles, featured subscriptions, recent orders strip), build-bundle banner, etc.

---

## Widget 🟢 UNCHANGED

- `group_bundle_variants`
- `direct_checkout`
- `theme` (colors, surfaces, borders, text, shape, chrome, components)

---

## Advanced ⚪ NOT STARTED

---

## Metaobject impact — deferred

Tracked here once each section's media fields are locked.

---

## Migration notes — deferred

Will consolidate once all 4 components agreed.
