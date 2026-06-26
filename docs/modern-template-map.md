# Modern Template — Spec ↔ React Implementation Map (first pass, loose matching)

## What this is
Cross-reference between the design spec (`Specs/templates/modern-template-full.md`) and the React implementation under `app/portal/`. Built to prevent rewriting existing components when new ones are requested.

## Scope
- **In scope:** React files under `app/portal/` — templates (`app/portal/templates/modern/`), shared components (`app/portal/components/shared/` and sub-dirs), global components (`app/portal/components/global/`), pages, context providers.
- **Out of scope:** Liquid-based custom elements in `app/utils/portal-*.ts` — reference only, not managed by this map.

## Caveats (first pass)
- **Loose matching.** Role/intent based, not strict prop-shape comparison. Near-matches are flagged separately for your review.
- **"Consumed by" column** comes from file-level import inspection, not exhaustive call-graph analysis.
- **Spec line references** are against the current `Specs/templates/modern-template-full.md`.
- **Near-misses are judgment calls** — re-bucket as you see fit.

---

## Matched (spec → code)

| Spec component | Spec section | React impl file | Exported name | Consumed by |
|---|---|---|---|---|
| StatusBadge | L493 | `app/portal/components/shared/StatusBadge.tsx` | `StatusBadge` | SubscriptionListCard, DeliverySection, FocusBar, ModernDetails |
| LoadingSpinner | L570 | `app/portal/components/shared/LoadingSpinner.tsx` | `LoadingSpinner` | ModernDashboard |
| EmptyState | L577 | `app/portal/components/shared/EmptyState.tsx` | `EmptyState` | ModernDashboard |
| PortalProductList / ProductBrowse | L592 | `app/portal/templates/modern/ProductBrowse.tsx` | `ProductBrowse` | EditSwapTab, EditAddTab (via drawer) |
| PortalChooseOptions / ChooseOptions | L662 | `app/portal/components/shared/ChooseOptions.tsx` | `ChooseOptions` | Product variant & quantity selection |
| EditSwapTab / PortalSwapTab | L754 | `app/portal/templates/modern/EditSwapTab.tsx` | `EditSwapTab` | EditDeliveryContent |
| EditAddTab / PortalAddTab | L863 | `app/portal/templates/modern/EditAddTab.tsx` | `EditAddTab` | EditDeliveryContent |
| RescheduleDrawerContent | L936 | `app/portal/templates/modern/RescheduleDrawerContent.tsx` | `RescheduleDrawerContent` | EditDeliveryContent |
| EditSummary / PortalEditSummary | L1082 | `app/portal/templates/modern/EditSummary.tsx` | `EditSummary` | EditDeliveryContent |
| CartDrawerContent / PortalCart | L1274 | `app/portal/templates/modern/CartDrawerContent.tsx` | `CartDrawerContent` | PortalDrawerManager |
| CartPurchaseItem | L1274 | `app/portal/templates/modern/CartPurchaseItem.tsx` | `CartPurchaseItem` | CartDrawerContent |
| CartEditItem | L1274 | `app/portal/templates/modern/CartEditItem.tsx` | `CartEditItem` | CartDrawerContent |
| EditDeliveryContent / EditDeliveryDrawer | L1458 | `app/portal/templates/modern/EditDeliveryContent.tsx` | `EditDeliveryContent` | PortalDrawerManager |
| SubscriptionBadge | L1562 | `app/portal/components/shared/SubscriptionBadge.tsx` | `SubscriptionBadge` | CartPurchaseItem (inline) |
| AnnouncementBar | L1648 | `app/portal/components/global/AnnouncementBar.tsx` | `AnnouncementBar` | App root |
| PortalHeader | L1659 | `app/portal/components/global/PortalHeader.tsx` | `PortalHeader` | App root |
| LeftSidebar | L1692 | `app/portal/templates/modern/LeftSidebar.tsx` | `LeftSidebar` | ModernDashboard |
| WelcomeBanner | L1734 | `app/portal/templates/modern/WelcomeBanner.tsx` | `WelcomeBanner` | ModernDashboard |
| BannerSlideshow | L1734 | `app/portal/templates/modern/BannerSlideshow.tsx` | `BannerSlideshow` | ModernDashboard |
| SubscriptionListCard | L1775 | `app/portal/templates/modern/SubscriptionListCard.tsx` | `SubscriptionListCard` | ModernDashboard |
| FreeShippingBanner | L1959 | `app/portal/templates/modern/FreeShippingBanner.tsx` | `FreeShippingBanner` | RightSidebar |
| PromoOfferCard | L2020 | `app/portal/templates/modern/PromoOfferCard.tsx` | `PromoOfferCard` | RightSidebar |
| PromoBanners | L2020 | `app/portal/templates/modern/PromoBanners.tsx` | `PromoBanners` | RightSidebar |
| RightSidebar | L2020 | `app/portal/templates/modern/RightSidebar.tsx` | `RightSidebar` | ModernDashboard |
| Pagination | L2023 | `app/portal/templates/modern/Pagination.tsx` | `Pagination` | ModernDashboard |
| BuildBundleBanner | L2046 | `app/portal/templates/modern/BuildBundleBanner.tsx` | `BuildBundleBanner` | ModernDashboard |
| TrendingCarousel | L2064 | `app/portal/templates/modern/TrendingCarousel.tsx` | `TrendingCarousel` | ModernDashboard |
| ProductCard | L2064 | `app/portal/components/shared/ProductCard.tsx` | `ProductCard` | TrendingCarousel |
| MobileCTAs | L2124 | `app/portal/templates/modern/MobileCTAs.tsx` | `MobileCTAs` | ModernDashboard |
| MobileFilterPills | L2145 | `app/portal/templates/modern/MobileFilterPills.tsx` | `MobileFilterPills` | ModernDashboard |
| ModernDashboard / SubscriptionListPage | L2167 | `app/portal/templates/modern/ModernDashboard.tsx` | `ModernDashboard` | SubscriptionListPage |
| DeliveryTimeline | L2202 | `app/portal/templates/modern/DeliveryTimeline.tsx` | `DeliveryTimeline` | ModernDetails |
| DetailProductCard | L2291 | `app/portal/templates/modern/DetailProductCard.tsx` | `DetailProductCard` | DeliverySection, EditSwapTab, EditAddTab |
| ReplacingInfo | L2291 | `app/portal/components/shared/ReplacingInfo.tsx` | `ReplacingInfo` | DetailProductCard |
| DeliverySection | L2311 | `app/portal/templates/modern/DeliverySection.tsx` | `DeliverySection` | ModernDetails |
| InfoSection | L2441 | `app/portal/templates/modern/InfoSection.tsx` | `InfoSection` | ModernDetails |
| ActionsSection | L2486 | `app/portal/templates/modern/ActionsSection.tsx` | `ActionsSection` | ModernDetails |
| FocusBar | L2507 | `app/portal/templates/modern/FocusBar.tsx` | `FocusBar` | ModernDetails |
| ModernDetails | L2507 | `app/portal/templates/modern/ModernDetails.tsx` | `ModernDetails` | SubscriptionDetailsPage |
| PaymentDueBanner | L2507 | `app/portal/templates/modern/PaymentDueBanner.tsx` | `PaymentDueBanner` | ModernDetails |
| DetailsFooter | L2507 | `app/portal/templates/modern/DetailsFooter.tsx` | `DetailsFooter` | ModernDetails |
| ScheduleCard | L2826 | `app/portal/components/shared/PurchaseOptionsWidget/ScheduleCard.tsx` | `ScheduleCard` | ScheduleList |
| ScheduleList | L2826 | `app/portal/components/shared/PurchaseOptionsWidget/ScheduleList.tsx` | `ScheduleList` | PurchaseOptionsWidget, BundleConfigurator |
| ShippingEstimator | L1082 | `app/portal/components/shared/PurchaseOptionsWidget/ShippingEstimator.tsx` | `ShippingEstimator` | EditSummary, PurchaseOptionsWidget, BundleConfigurator |
| PurchaseOptionsWidget / InlineSubscriptionWidget | L2914 | `app/portal/components/shared/PurchaseOptionsWidget/PurchaseOptionsWidget.tsx` | `PurchaseOptionsWidget` | ChooseOptions |
| StickyBar | L1082 | `app/portal/components/shared/PurchaseOptionsWidget/StickyBar.tsx` | `StickyBar` | PurchaseOptionsWidget, BundleConfigurator |
| PaymentToggle | L2914 | `app/portal/components/shared/PurchaseOptionsWidget/PaymentToggle.tsx` | `PaymentToggle` | PurchaseOptionsWidget |
| PlanDropdown | L2914 | `app/portal/components/shared/PurchaseOptionsWidget/PlanDropdown.tsx` | `PlanDropdown` | PurchaseOptionsWidget |
| BundleCard | L3329 | `app/portal/templates/modern/BundleCard.tsx` | `BundleCard` | BundleBrowse |
| BundleBrowse | L3401 | `app/portal/templates/modern/BundleBrowse.tsx` | `BundleBrowse` | NewBundleFlow |
| BundleConfigurator | L3401 | `app/portal/templates/modern/BundleConfigurator.tsx` | `BundleConfigurator` | NewBundleFlow |
| NewBundleFlow | L3401 | `app/portal/templates/modern/NewBundleFlow.tsx` | `NewBundleFlow` | PortalDrawerManager |
| BundleModePicker | L3401 | `app/portal/components/shared/PurchaseOptionsWidget/BundleModePicker.tsx` | `BundleModePicker` | BundleConfigurator |
| BundleProducts | L3401 | `app/portal/components/shared/PurchaseOptionsWidget/BundleProducts.tsx` | `BundleProducts` | BundleConfigurator |
| ProductPickerCard | L592 | `app/portal/components/shared/ProductPickerCard.tsx` | `ProductPickerCard` | ProductBrowse, EditSwapTab, EditAddTab |
| ProductHeader | L662 | `app/portal/components/shared/ProductHeader.tsx` | `ProductHeader` | ChooseOptions |
| VariantSelector | L662 | `app/portal/components/shared/VariantSelector.tsx` | `VariantSelector` | ChooseOptions |
| QuantityStepper | L662 | `app/portal/components/shared/QuantityStepper.tsx` | `QuantityStepper` | ChooseOptions |
| DrawerShell | L527 | `app/portal/components/shared/DrawerShell.tsx` | `DrawerShell` | PortalDrawerManager |
| PortalDrawerManager | L1458 | `app/portal/components/shared/PortalDrawerManager.tsx` | `PortalDrawerManager` | App root |

---

## Spec → no impl (designed but not built)

- **PortalCart (unified drawer)** — L1274 — Spec describes one cohesive cart drawer. Impl is split into `CartDrawerContent` + `CartPurchaseItem` + `CartEditItem`. Functional coverage exists, but not as a single component. *(Could also be classified as near-miss.)*
- **FullCartDrawer** — L1578 — Dev-only pre-filled cart reference. Not wired up.
- **StubPage (template)** — L3330 — Shared stub page template.
- **OnetimeBundlesPage** — L3360 — One-time bundles stub page.
- **NewSubscriptionPage** — L3365 — New subscription stub page.
- **NewBundlePage** — L3370 — New bundle stub page.
- **TabBar (generic primitive)** — L554 — Horizontal tab strip. Tabs currently implemented inline in `EditDeliveryContent`, not a shared primitive.
- **Overlay / DrawerHeader (primitives)** — L527, L539 — Implemented inside `DrawerShell` rather than as separate extractable components.

---

## Impl → no spec (orphans in code)

Most are infrastructure — router pages, context providers, entry points. Not a problem, just flagged for completeness.

- `app/portal/pages/SubscriptionDetailsPage.tsx` — `SubscriptionDetailsPage` — Router page wrapper
- `app/portal/pages/SubscriptionListPage.tsx` — `SubscriptionListPage` — Router page wrapper
- `app/portal/templates/modern/CancelDrawerContent.tsx` — `CancelDrawerContent` — Cancellation drawer flow (spec mentions cancel-related flows but no dedicated component section)
- `app/portal/context/PortalContext.tsx` — `PortalContext` — App-wide context provider
- `app/portal/context/DrawerContext.tsx` — `DrawerContext` — Drawer state management
- `app/portal/App.tsx` — `App` — Root entry (referenced in spec L3862)
- `app/portal/entry.tsx` — Portal entry (infrastructure)
- `app/portal/block-entry.tsx` — Theme-block entry (infrastructure)

---

## Near-misses (role-similar, not clean match)

| Spec component | Possible impl | Why it's a near-miss |
|---|---|---|
| PortalCart (unified) | CartDrawerContent + CartPurchaseItem + CartEditItem | Spec treats as one; impl is decomposed into three files. |
| OrderListCard | (not found) | Spec mentions "Order card" at L1920; no OrderListCard component. Possibly handled via `SubscriptionListCard` or deferred. |
| OrderTimeline | (not found) | Spec mentions order progress stepper at L3050; not built as a dedicated component — may be inlined in `ModernDetails`. |
| OrderDetailsPage | (not found) | Referenced at L3090; impl not yet created. |
| OrderProductCard | (not found) | Spec mentions product-card variant for orders at L3090; no separate impl. |
| Tab (generic primitive) | (no shared TabBar) | `EditDeliveryContent` implements inline tab logic; not extracted as a shared primitive. |

---

## Using this map
When a new component/template is requested, the skills (`add-portal-component`, `add-portal-template`) should:
1. Look up whether a row in the **Matched** table already satisfies the requested role.
2. If a match exists → reuse; don't create a new one.
3. If only a **near-miss** exists → flag it; ask user whether to reuse/extend or create new.
4. If it's in **Spec → no impl** → the design was planned, build per spec.
5. If it's none of the above → treat as a new design; update both spec and this map after building.
