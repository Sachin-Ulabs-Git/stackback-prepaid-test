# Bundle Builder — Phase 4 Frontend Build Sequence

Each step is one planning + implementation cycle. Stop and verify after each.

## Step 1: LandingRoot dispatch + BundleBuilderPage shell
- Add `route.type === "bundle-builder"` branch in `LandingRoot.tsx`
- Create `app/portal/landing/templates/bundle-builder/BundleBuilderPage.tsx`
- Desktop: split-panel layout (grid left 62%, sidebar right 38%)
- Mobile: stacked with sticky bottom
- Uses shared portal shell (PortalHeader, AnnouncementBar via PortalApp — already inherited)
- Reads from `usePortal()` for shop/template/landing data
- Applies `buildLandingCSSVars` for theme tokens
- Placeholder content in grid + sidebar to verify layout

## Step 2: Data fetching — bundle data to storefront
- Determine data source: DB fetch in proxy loader vs Liquid from metaobject vs client-side fetch
- Bundle data needed: products, variants, prices, tiers/config, mode (fixed/byob), min/max items, schedules (if subscription)
- Wire into bootstrap JSON or client fetch endpoint
- Normalize to render-friendly shape

## Step 3: ProductCard component
- Image, name, price, variant dropdowns, qty stepper (BYOB) or locked indicator (fixed/bxgy)
- Pricing badges per mode (tiered "Up to X% off", static "3 for ₹1499", bxgy "FREE")
- Qty badge on image when selected
- CSS modules with `var(--sb-*)` tokens

## Step 4: ProductGrid
- CSS grid: 3 cols desktop (from `settings.components.productGridColumns`), 2 cols mobile
- Subgrid for aligned card rows (image, name+price, variants, stepper)
- BXGY sort: "get" items first
- Max-reached state: disabled stepper when box is full

## Step 5: TierProgress bar
- For tiered pricing only
- Shows current tier, next tier, progress percentage
- Desktop: in sidebar. Mobile: above product grid
- Confetti animation on max tier reached (optional, defer if complex)

## Step 6: Sidebar — "Your Box"
- Desktop only (sidebar right panel)
- Header: "Your Box" + "Clear all" button
- Empty state: "Your box is empty" with icon
- Selected items list: BoxItemRow with product name, variant, qty stepper, price
- Scrollable contents above pinned CTA

## Step 7: SubscriptionSection
- Optional — only for bundles with `hasSubscription: true`
- Purchase mode toggle: "One-time" vs "Subscribe"
- Reuse PlanPicker pattern from OG (payment toggle, schedule cards, rewards)
- Desktop: inside sidebar scroll area. Mobile: in page scroll

## Step 8: Pricing breakdown + CTA
- Desktop: pinned bottom in sidebar (MRP, bundle discount, sub discount, shipping, tax, total + CTA button)
- Mobile: sticky bottom bar (simpler summary + CTA)
- CTA label changes based on state (empty box, not enough items, need schedule, need shipping, ready)
- Reuse `calculatePaymentSummary` with `type: "bundle"` + `BundlePricingCalculator`

## Step 9: Shipping estimator
- Reuse `ShippingEstimator` component from portal
- Only visible for subscription prepaid mode
- Same wiring as OG StickyBar

## Step 10: Add-to-cart
- `handleWidgetCartAdd` with `intent: "bundle"`
- `buildBundleCartProperties` builds `_sb` with `po: "bundle"`, `mc: bundleCode`, `_selected_products`
- Cart count updates via `cart:update` event

## Shared components (already available, just import)
- PortalHeader + AnnouncementBar — via PortalApp (automatic)
- ShippingEstimator — `~/portal/components/shared/PurchaseOptionsWidget/ShippingEstimator`
- `buildLandingCSSVars` — `~/portal/landing/utils/landing-theme`
- `calculatePaymentSummary` — `~/portal/utils/widget-utils`
- `BundlePricingCalculator` — `~/utils/bundle-pricing-calculator`
- `handleWidgetCartAdd` — `~/portal/utils/cart`
- `usePortal()` — `~/portal/context/PortalContext`
