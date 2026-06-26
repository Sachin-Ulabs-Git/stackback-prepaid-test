# Custom-Checkout Bundle Adapt — How it works & what's wired

Branch: `custom-checkout-feature`. This doc isolates the **bundle** custom-checkout adapter: the admin "adapt" route, the services behind it, the metaobject embed, and how the storefront widget consumes it. It also lists the files edited in the current session.

> Custom checkout (Gokwik) bypasses Shopify's native checkout and reads the AJAX cart. Discount Functions / Cart Transform do **not** run there, so the adapter relies on (a) a **dummy product** with one full-price variant per bundle member and (b) **native Shopify discounts** (Basic / BxGy) that Gokwik can honor.

---

## 1. The big picture (data flow)

```
Admin "Adapt" page  ──build──▶  Shopify dummy product (1 full-price variant / member)
(app.custom-checkout-                 │
 adapt.bundle.$id.tsx)                ├─ bundleTable.dummy_product_id
        │                             └─ bundleProductTable.dummy_variant_id (per member)
        ├─build bundle discount ─▶ Shopify discount (Basic / BxGy / per-tier codes)
        │                             └─ bundleTable.dummy_discount
        ├─build per-option sub  ─▶ Shopify Basic discount
        │   discount                  └─ bundlePlanOptionTable.dummy_discount
        │
        └─ after EVERY action: pushBundleToMetaobject()
                                      └─ embeds adapter state into bundle metaobject's
                                         bundle_config + products_json (NO new metaobject
                                         field defs → no `shopify app deploy` needed)
                                              │
storefront widget (PurchaseOptionsWidget) ◀──┘  reads bundle_config.dummy_product_id,
        │                                         dummy_discount, option_discounts,
        └─ handleWidgetCartAdd (cart.ts) ─────▶   products[*].dummy_variant_id
             adds member dummy lines + applies discount code(s)
```

Key principle (carried since the TOML blocker): **adapter state is embedded inside the existing `bundle_config` JSON field and `products_json`** — there are **zero new Shopify metaobject field definitions**, so no `shopify.app.toml` change and no deploy is required.

---

## 2. The admin route — `app/routes/app.custom-checkout-adapt.bundle.$id.tsx`

### Loader
- `getBundle(bundleId, shop)` → bundle row + `products` (members) + `options` (plan options).
- `SOURCE_VARIANTS_QUERY` (Admin GraphQL) → live title/price/image for each member variant.
- `members[]` — each member joined with its `dummy_variant_id` and live price.
- `dummyProduct` — present only if `bundle.dummy_product_id`; variants read via `DUMMY_VARIANTS_QUERY`.
- `channels` — `listPublications` + `getProductChannelIds` (sales-channel publishing).
- `syncState` / `changes` — drift detection: compares each member's live price to the baked dummy variant price; flags new/removed members.
- `shipping` — `resolveEffectivePlanShipping` + `getShippingProduct` / `shippingRateKey` → mode (static/free/sync), rates, and `status` (`ok` / `needs_product` / `sync_blocked` / `free`).
- `discount` — `{ preview: previewBundleDiscount(bundle, members), created: bundle.dummy_discount, defaults }`.
- `subscriptionDiscounts` — per plan option: `{ preview: previewSubscriptionDiscount(o), created: o.dummy_discount, defaults }`, filtered to options that are supported OR already have a record.

### Action (intents)
| `intent` | Calls | Effect |
|---|---|---|
| `build` (default) | `syncBundleDummyProduct` | Create/re-sync the dummy product |
| `discount` | `syncBundleDiscount` | Create the bundle discount |
| `discount_delete` | `deleteBundleDiscount` | Remove it |
| `subscription_discount` | `syncSubscriptionDiscount` | Create per-option discount |
| `subscription_discount_delete` | `deleteSubscriptionDiscount` | Remove it |
| `channels` | `setProductChannels` | Publish/unpublish the dummy product |

After any successful action → **`pushBundleToMetaobject(admin, shop, bundleId)`** re-syncs the metaobject so the embedded adapter state stays current without a manual bundle re-save.

### Component (cards)
- **Members** — one dummy variant per member, full price.
- **Bundle discount** — driven by `discount.preview`; create/delete. (Tiered handled specially — see §4.)
- **Subscription discounts** — per plan option; only renders rows where the option has a discount or an existing record.
- **Sales channels**, **Shipping status**, build/re-sync primary action.

---

## 3. Services — `app/services/custom-checkout/`

- **`bundle-sync.server.ts`** — `syncBundleDummyProduct`: loads bundle+members, reads live source variants, builds one full-price `BundleDummyVariantSpec` per member, calls `createBundleDummyProduct`, persists `bundleTable.dummy_product_id` + per-member `bundleProductTable.dummy_variant_id`. Gated on shipping (rejects `sync` mode; `static` requires the shipping product to cover every rate).
- **`product.server.ts`** — `createBundleDummyProduct`: single "Product" option axis (disambiguated member labels), `productSet` mutation, `taxable:false`, `inventoryPolicy:"CONTINUE"`, `inventoryItem:{ tracked:false, requiresShipping:false }`. Upsert by handle `sb-cc-bundle-<code>`.
- **`shipping.server.ts`** — `syncShippingProduct` / `getShippingProduct` / `shippingRateKey`: a shop-level shipping dummy product (`sb-cc-shipping`), one variant per unique `(name, price)` static rate.
- **`bundle-discount.server.ts`** — bundle-level discount; pricing_type → mechanism (see §4).
- **`bundle-subscription-discount.server.ts`** — per-(bundle × plan option) Basic discount; `previewSubscriptionDiscount` supports `discount.type` `percentage` / `amount`; scoped to the dummy product.
- **`channels.server.ts`** — publication listing + publish/unpublish.

### Persisted adapter shapes
- `bundleTable.dummy_product_id: text` — dummy product GID.
- `bundleProductTable.dummy_variant_id: text` — per-member dummy variant GID.
- `bundleTable.dummy_discount: jsonb` — single `{ id, code, title, method, type, value, createdAt }` **or** tiered `{ type:"tiered", method:"code", createdAt, tiers:[{ id, code, min_quantity, discount_type, value }] }`.
- `bundlePlanOptionTable.dummy_discount: jsonb` — per-option `{ id, code, title, method, type, value, createdAt }`.

---

## 4. Bundle discount mechanism per pricing type

`bundle_type` decides which `pricing_type`s exist; `previewBundleDiscount` / `syncBundleDiscount` map each to a Shopify discount:

| bundle_type / pricing_type | Mechanism | Value |
|---|---|---|
| FIXED / static | Amount off products (Basic) | Σ(dummy variant price × qty) − static_price |
| FIXED / percentage | Amount off products (Basic) | `percentage_off` |
| FIXED / buy_x_get_y | Buy X Get Y | buyQty = Σ paid-member qty; getQty = Σ free-member qty; 100% off |
| BYOB / percentage | Amount off products (Basic) | `percentage_off` |
| BYOB / tiered | **Multiple** Basic discount **codes**, one per tier, each `minimumRequirement.quantity ≥ tier.min_quantity` | per-tier `discount_value` (percentage/amount) |
| BYOB / static | **Out of scope** (gated off) | — |
| (either) / sum_of_products | none | — |

**Tier shape** (authoritative): `{ min_quantity, discount_type, discount_value }` — written by the bundle editor `TierRow` (`app.bundle.$id.tsx:1073`) and qualified by `bundle-pricing.ts` via `min_quantity`. (A blank first-tier `min_quantity` must fall back to `min_products`/1 — Shopify rejects `≥ 0`.) Tiered is **code-only**; at cart-add only the qualifying tier's code is pushed (not yet implemented in the widget).

---

## 5. Metaobject embed — `app/services/bundle-metaobject.server.ts`

`pushBundleToMetaobject` (defined in the adapt route) builds a `BundleForMetaobject` payload and calls `syncBundleToMetaobject`, which embeds:
- into `bundle_config`: `dummy_product_id`, `dummy_discount`, `option_discounts[optionCode]`
- into each `products_json` entry: `dummy_variant_id`

No new metaobject field keys are added — everything rides inside `bundle_config` (json) and `products_json` (json).

---

## 6. Storefront consumption — `app/portal/utils/cart.ts` + widget

- **`PurchaseOptionsWidget.tsx`** resolves, for `intent === "bundle"`: `bundleDummyProductId`, `bundleDiscount`, `optionDiscount` (from `bundle_config`), and `bundleMembers[]` (each member's `dummy_variant_id` + price) → passed via `onAddToCart`.
- **`handleWidgetCartAdd` (cart.ts)** — bundle custom-checkout branch (gated by `customCheckoutMode && intent === "bundle" && bundleDummyProductId`): adds one full-price dummy line per member (`quantity = perDeliveryUnits` = member.qty × deliveries for prepaid), then `applyCartDiscountCodes` for code-method discounts (automatic discounts self-apply).
- **Open issue (out of scope here):** because member variants are full price and discounts are codes, prepaid totals depend on the code applying correctly; tiered cart-add tier-selection is not yet wired.

---

## 7. Files edited this session

| File | Change |
|---|---|
| `app/services/custom-checkout/bundle-discount.server.ts` | Added **BYOB/tiered** support (multiple per-tier Basic codes with min-qty requirement, persisted as tiered array); gated **BYOB/static** out of scope; `previewBundleDiscount` now reads `bundle_type`; `deleteExisting` / `deleteBundleDiscount` handle the tiered array. |
| `app/routes/app.custom-checkout-adapt.bundle.$id.tsx` | Bundle-discount **card UI for tiered** (tier list, "Create tier codes" / "Delete all", method selector hidden); tiered success banner; `isTiered` flag. Plus a temporary `[CC-ADAPT][sub-discounts]` loader log. |
| `app/services/seed-test-plans.server.ts` | Fixed the M&M-Tiered seed's `tiers` to the correct shape `{ min_quantity, discount_type, discount_value }` (was the wrong `{ min, max, price }`). |
| `app/portal/utils/cart.ts` | Temporary `[CC-BUNDLE][prepaid-qty]` debug log in the bundle cart-add branch. |
| `app/routes/app.bundle.$id.tsx` | Temporary `[BUNDLE-SAVE]` debug log in the save action (raw `byb_tiers` vs persisted `bundleConfig.tiers`). |

### Temporary logs to remove later
- `[CC-ADAPT][sub-discounts]` — adapt route loader.
- `[CC-BUNDLE][prepaid-qty]` — `cart.ts` bundle add.
- `[BUNDLE-SAVE]` — `app.bundle.$id.tsx` action.

---

## 8. Discount stacking model (subscription bundles)
Shopify does **not** stack two product discounts on the same line item. So for a
bundle bought as a **subscription**, the per-option subscription discount **bakes in
the bundle discount** (one code applies both), matching the native multiplicative
merge `final = full × (1−b%/100) × (1−s%/100)` (`bundle-pricing-calculator.ts` →
`plan-discount.ts`). Sub discounts are **percentage-only**.
- Created in `bundle-subscription-discount.server.ts` (`syncSubscriptionDiscount`):
  `percentage_off`→single combined %, `tiered`→per-tier combined % codes,
  `static` (FIXED)→combined amount, `sum_of_products`→sub-only %. Forced **code**
  method (an automatic per-option discount would hit every cart).
- Cart push (`cart.ts` bundle branch) sends **exactly one** code via
  `pickDiscountCode`: subscription→combined per-option code (qualifying tier by
  INDEX, since the option tier stores the combined value, not the bundle %);
  one-time→bundle code.
- **Coupling:** the combined value derives from the bundle **pricing config**
  (`cfg.tiers`/`percentage_off`/`static_price`), so if the bundle pricing changes in
  the editor, **re-create the subscription discounts** in the adapt UI (Recreate).

## 9. Known open items
- **buy_x_get_y + subscription** — **not adaptable (verified).** A Basic % (product
  discount) does NOT stack with the Buy X Get Y discount in the cart, even when scoped
  to disjoint paid-only variants. The adapt UI disables the subscription-discount
  create form for BxGy bundles (shows a note + Delete for any stale record), the
  service errors on create, and the cart pushes only the BxGy bundle code for both
  one-time and subscription.
- **Editable per-tier codes for subscription discounts** — deferred; defaults are
  index-based (`-T{i+1}`, collision-free). Bundle discount already has editable inputs.
- **Existing seeded sub discounts** carrying the raw sub% (pre-combine) must be
  **re-created** so they bake in the bundle discount.
- **Existing seeded bundles** still carry the old `{min,max,price}` tier shape in their DB rows — re-seed or re-edit to clean.
- **BYOB/static** mechanism — deliberately out of scope.
