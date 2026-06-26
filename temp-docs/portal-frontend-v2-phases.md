# Portal Frontend v2 — Phased Implementation

Guiding doc. Each phase committable on its own. Stop + wait for approval between phases. **If any phase uncovers a need for a brand-new component not listed here, stop and ask before writing it.**

---

## Locked decisions

1. **Merged pane login gate** — both sub-tabs (Manage + Orders) inside `subscriptions_orders` are gated when logged out. They're both "your stuff".
2. **Flash Sale nav click** — navigates to the external flash-sale landing URL (`/apps/stackback-portal/lp/flash-sale/<handle>`). No inline portal rendering for the flash sale page.
3. **Shop nav as default** — first-time visitors land on Shop. Replaces subscriptions-list as the default tab.

---

## Phases

### Phase 0 — Login-gate scope ✅ DONE
Committed. Gate moved from "wrap all content" to "subscription-list branch only". Orders, subscribe-landings, shop-bundles render for everyone now.

### Phase 1 — Nav overhaul (next)

**Files**: `LeftSidebar.tsx`, `MobileFilterPills.tsx`, `ModernDashboard.tsx` (+ its CSS if sub-tabs need structure)

**Changes**:
- Rename nav keys:
  - `subscriptions` + `all_orders` → merged **`subscriptions_orders`** (one nav entry, segmented sub-tabs Manage / Orders inside the pane)
  - `subscribe_landings` → **`all_subscriptions`**
  - `shop_bundles` → **`all_bundles`**
  - `onetime_bundles` → **dropped**
  - `flash_sale` → **added, conditional** (`nav_visibility.flash_sale === true` AND an active flash-sale landing exists in `portal` bootstrap data)
- Sidebar + filter pills read `portal.template.nav_visibility` from global settings and hide disabled tabs
- Merged `subscriptions_orders` pane: add a segmented sub-tab selector (Manage | Orders) with counts. Login-gate wraps the whole merged pane when logged out.
- Flash sale nav `onNavChange("flash_sale")` → navigates to external `/apps/stackback-portal/lp/flash-sale/<handle>`

**Phase end**: v2 nav in place, visibility honored, merged Subscriptions & Orders pane with sub-tabs, flash sale nav appears when applicable.

### Phase 2 — All Bundles + All Subscriptions polish

**Files**: `BundleShowcaseBrowse.tsx`, `SubscriptionLandingBrowse.tsx` (+ CSS)

**Changes**:
- Title + count header on both pages per spec
- "Can't decide? Build a Box" dark-gradient footer banner on All Bundles

**Phase end**: both catalogue pages match spec chrome.

### Phase 3 — Shop tab scaffold

**Files**: new `ShopTab.tsx` + CSS, `ModernDashboard.tsx` routing, `LeftSidebar.tsx` nav items order, `RightSidebar.tsx`

**Changes**:
- New `shop` nav becomes the default landing (first visit, no stored preference → shop)
- `ShopTab.tsx` component renders 8 section placeholders with titles (empty cards/divs). No data wiring yet.
- Right sidebar switches: on Shop tab renders `DiscountCouponWidget` slot (empty for now); other tabs keep existing right-sidebar content.

**New component** flagged up-front: `ShopTab.tsx` — a page-level composition. Not a new reusable widget, just layout. Should be OK without re-asking, but confirm before Phase 3 kicks off.

**Phase end**: Shop is default tab, renders 8-section structure with placeholders.

### Phase 4 — Shop tab reusable sections

**Files**: new section wrappers that compose existing cards, `ShopTab.tsx` wiring.

**Sections that reuse existing components** (no new cards):
- `ShopWelcomeBanner` — variant of existing `WelcomeBanner` with shop-context copy + order-count chip. **New component** flag — stop and confirm.
- `FeaturedBundlesCarousel` — horizontal scroll of existing `BundleShowcaseCard`. **New component** flag.
- `FeaturedSubscriptionsCarousel` — horizontal scroll of existing `SubscriptionLandingCard`. **New component** flag.
- `FeaturedProductsCarousel` — reuses / adapts existing `TrendingCarousel` driven by `trending_now` collection.
- `ShopBuildBundleBanner` — reuses existing `BuildBundleBanner` OR consumes `banner_slides[0]` via existing `BannerSlideshow`. No new component.
- `RecentOrdersStrip` — fetches first 3 orders via `api/orders`, renders horizontal row. Hidden when logged out. **New component** flag.

**Every new component in this phase gets a stop-and-ask before I write it.**

**Phase end**: 5 sections populated from existing data sources + existing cards.

### Phase 5 — Shop tab new widgets

**Files**: new widget components.

**Brand-new components** (all require stop-and-ask):
- `FlashSaleBanner` — reads `portal.flashSaleBanner` + `portal.flashSaleWindows` + `portal.flashSaleHandle`. Image + overlay text + live countdown (mm:ss ticker) + CTA (auto URL from handle unless merchant overrode cta_link). Hidden when any required piece is missing.
- `DiscountCouponWidget` — reads `pageConfig.shop.special_discount_code`. Code card with copy button, badge text, expiry, title/subtitle.
- `PromoBannerStrip` — reads `portal.promoBannerUrl`. Single-image promo. Hidden when URL empty.

**Phase end**: Shop tab fully populated with all 8 sections live.

---

## Rules

1. **No mid-phase "fix what I just shipped" commits.** Each phase ends in one clean commit with build + grep sweep + render-trace passing.
2. **Stop-and-ask on any new component** before writing it, even if listed above. Even simple wrappers.
3. **Reuse existing components first** — check if something like it exists before proposing new.
4. **After each phase**: I stop, report what's done, wait for you to approve the next.
