import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { ShoppingCart, X, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Package, Plus, Minus, Search, Check, AlertCircle, Calendar, ArrowRight, ArrowLeftRight, Truck, ChevronDown, ChevronUp, Trash2, Edit3, Zap, User, Mail, Phone, MapPin, Clock, Pause, Play, Gift, Copy, Star, Eye, ExternalLink, Home, Layers, Tag, Heart, TrendingUp, ArrowLeft, Timer, Globe, Settings, CreditCard, Shield, FileText, Hash, Receipt, RotateCcw } from "lucide-react";

// ╔══════════════════════════════════════════════════════════════════╗
// ║                    COMPONENT INDEX                              ║
// ║  Quick reference — component name → line number                 ║
// ╚══════════════════════════════════════════════════════════════════╝
//
// ── DATA & CONFIGURATION ──────────────────────────────────────────
//   Line  111: makeProductSvg           — SVG placeholder image generator
//   Line  124: PRODUCT_IMAGES           — Product image data URIs
//   Line  147: MOCK_PRODUCTS            — Product catalog data
//   Line  182: MOCK_BUNDLES             — Bundle catalog data (Fixed + BYOB)
//   Line  198: SHIPPING_RATES           — Shipping rate options
//   Line  206: PORTAL_SUBSCRIPTIONS     — Subscription list mock data (5 subs)
//   Line  ~340: PORTAL_ORDERS           — Order list mock data (5 orders: prepaid, PAYG, mixed, one-time, cancelled)
//   Line  ~440: DETAIL_SUBSCRIPTION     — Detailed subscription for details page
//   Line  ~545: DETAIL_ORDER            — Detailed order for order details page
//   Line  ~600: MOCK_CUSTOMER           — Customer data alias
//
// ── UTILITIES ─────────────────────────────────────────────────────
//   Line  445: formatPrice              — Format price as $X.XX
//   Line  450: formatPriceRupee         — Format price as ₹X.XX
//   Line  455: formatPriceSigned        — Format price with +/- sign
//   Line  461: getDiscountPercent       — Calculate discount percentage
//   Line  466: cn                       — Classname merge utility
//   Line  468: sleep                    — Promise-based delay
//   Line  470: formatDate               — Format date as "Mon DD, YYYY"
//   Line  475: formatDateFull           — Format date as "Day, Month DD, YYYY"
//   Line  480: calculateDelta           — Calculate day delta between dates
//
// ── SHARED UI COMPONENTS ──────────────────────────────────────────
//   Line  493: StatusBadge              — Colored pill badge for statuses
//   Line  527: Overlay                  — Full-screen drawer backdrop + panel
//   Line  539: DrawerHeader             — Consistent drawer header with title + close
//   Line  554: TabBar                   — Horizontal tab strip with badges
//   Line  570: LoadingSpinner           — Centered spinner with label
//   Line  577: EmptyState               — Empty state with icon + message
//
// ── PRODUCT SELECTION & CONFIGURATION ─────────────────────────────
//   Line  592: PortalProductList        — 2-col product grid with search (used in Swap/Add/NewSub)
//   Line  662: PortalChooseOptions      — Variant/option selector + quantity stepper
//
// ── EDIT DELIVERY DRAWER TABS ─────────────────────────────────────
//   Line  754: PortalSwapTab            — Swap flow: product list → select → configure → confirm
//   Line  863: PortalAddTab             — Add flow: product grid → configure → confirm
//   Line  936: PortalRescheduleTab      — Reschedule flow: date picker → confirm
//   Line 1082: PortalEditSummary        — Sticky footer: change summary + shipping + CTA
//
// ── DRAWERS ───────────────────────────────────────────────────────
//   Line 1274: PortalCart               — Shopping cart drawer (all item types)
//   Line 1458: EditDeliveryDrawer       — Tabbed delivery editor (Swap/Add/Reschedule)
//   Line 1578: FullCartDrawer           — Dev reference pre-filled cart
//   Line 3095: NewSubscriptionDrawer    — New subscription purchase flow
//   Line 3401: NewBundleDrawer          — New bundle purchase flow
//
// ── CART HELPER COMPONENTS ────────────────────────────────────────
//   Line 1546: FULL_CART_MOCK           — Mock cart data (5 item types)
//   Line 1562: SubscriptionBadge        — Prepaid/PAYG pill badge
//   Line 1571: ProductLineItem          — Simple product row (title + price)
//
// ── PORTAL PAGE COMPONENTS — Header, Sidebar, List ────────────────
//   Line 1648: AnnouncementBar          — Top promotional banner
//   Line 1659: PortalHeader             — Sticky header (logo, profile, cart)
//   Line 1692: LeftSidebar              — Desktop navigation sidebar
//   Line 1734: WelcomeBanner            — Greeting banner with stats
//   Line ~1775: SubscriptionListCard     — Subscription card with pills + products
//   Line ~1920: OrderListCard           — Order card with tags + products + mixed indicator
//   Line ~2020: PromoOfferCard          — Right sidebar: promo code widget
//   Line 1931: FlashSaleCard            — Right sidebar: flash sale products
//   Line 1959: FreeShippingBanner       — Right sidebar: free shipping promo
//   Line 1969: BundleCountdownCard      — Right sidebar: countdown + bundle CTA
//   Line 2023: Pagination               — Page navigation controls
//   Line 2046: BuildBundleBanner        — Full-width "Build Your Bundle" CTA
//   Line 2064: TrendingCarousel         — Horizontal trending products carousel
//   Line 2124: MobileCTAs               — Mobile: New Sub + New Bundle pills
//   Line 2145: MobileFilterPills        — Mobile: Subscriptions/Bundles/Orders pills
//   Line 2167: SubscriptionListPage     — Main list page layout (3-col desktop, 1-col mobile)
//
// ── SUBSCRIPTION DETAILS PAGE ─────────────────────────────────────
//   Line 2202: DeliveryTimeline         — Horizontal delivery stepper
//   Line 2291: DetailProductCard        — Product card with merged swap states (pending/complete callout)
//   Line 2311: DeliverySection          — Expandable delivery card
//   Line 2441: InfoSection              — Customer/address/order summary (collapsible)
//   Line 2486: ActionsSection           — Pause/Cancel action buttons
//   Line 2507: SubscriptionDetailsPage  — Full details page layout
//
// ── ORDER DETAILS PAGE ────────────────────────────────────────────
//   Line ~3050: OrderTimeline           — Horizontal order progress stepper
//   Line ~3090: OrderProductCard        — Product card with type label
//   Line ~3110: OrderDetailsPage        — Full order details page (timeline, items, summary)
//
// ── STUB PAGES ────────────────────────────────────────────────────
//   Line ~3330: StubPage                — Shared stub page template
//   Line ~3360: OnetimeBundlesPage      — One-time bundles stub
//   Line ~3365: NewSubscriptionPage     — New subscription stub
//   Line ~3370: NewBundlePage           — New bundle stub
//
// ── NEW PURCHASE FLOWS — Widget & Drawers ─────────────────────────
//   Line 2763: WIDGET_PLANS             — Subscription plan config data
//   Line 2781: WIDGET_BUNDLE_PLANS      — Bundle subscription plan data
//   Line 2790: WIDGET_FIXED_BUNDLES     — Fixed bundle config data
//   Line 2826: WidgetScheduleCard       — Schedule option card with rewards
//   Line 2914: InlineSubscriptionWidget — Full subscription config widget
//   Line 3095: NewSubscriptionDrawer    — Product grid → configure → checkout
//   Line 3329: BundleCard               — Bundle card with overlapping thumbnails
//   Line 3401: NewBundleDrawer          — Bundle grid → configure → checkout
//
// ── APP ENTRY POINT ───────────────────────────────────────────────
//   Line 3862: App                      — Root component with navigation + state
//
// ════════════════════════════════════════════════════════════════════

// ============================================================
// SVG PLACEHOLDER IMAGES (inline data URIs — no external deps)
// ============================================================

const makeProductSvg = (label, bgColor, fgColor) => {
  const encoded = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">` +
    `<rect width="200" height="200" fill="${bgColor}" rx="12"/>` +
    `<rect x="55" y="50" width="90" height="70" rx="10" fill="${fgColor}" opacity="0.18"/>` +
    `<rect x="65" y="58" width="70" height="50" rx="6" fill="${fgColor}" opacity="0.13"/>` +
    `<circle cx="100" cy="78" r="14" fill="${fgColor}" opacity="0.22"/>` +
    `<text x="100" y="148" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="600" fill="${fgColor}">${label}</text>` +
    `</svg>`
  );
  return `data:image/svg+xml,${encoded}`;
};

const PRODUCT_IMAGES = {
  "Vit C":      makeProductSvg("Vit C",      "#FFF7ED", "#EA580C"),
  "HA":         makeProductSvg("HA",          "#EFF6FF", "#2563EB"),
  "Retinol":    makeProductSvg("Retinol",     "#F5F3FF", "#7C3AED"),
  "SPF50":      makeProductSvg("SPF 50",      "#ECFDF5", "#059669"),
  "Collagen":   makeProductSvg("Collagen",    "#FEF2F2", "#DC2626"),
  "Omega3":     makeProductSvg("Omega-3",     "#FEF9C3", "#CA8A04"),
  "Probiotic":  makeProductSvg("Probiotic",   "#F0FDF4", "#16A34A"),
  "GreenTea":   makeProductSvg("Green Tea",   "#F0FDFA", "#0D9488"),
  "Essentials": makeProductSvg("Essentials",  "#FFF7ED", "#EA580C"),
  "AHA":        makeProductSvg("AHA",         "#FDF2F8", "#DB2777"),
  "SGK":        makeProductSvg("SGK",         "#ECFDF5", "#059669"),
  "GEB":        makeProductSvg("GEB",         "#EFF6FF", "#2563EB"),
  "Niacin":     makeProductSvg("Niacin",      "#FEF3C7", "#D97706"),
  "EyeCream":   makeProductSvg("Eye Crm",     "#FCE7F3", "#BE185D"),
  "Clock":      makeProductSvg("Clock",       "#F1F5F9", "#475569"),
  "Furniture":  makeProductSvg("Decor",       "#FEF2F2", "#92400E"),
};

// ============================================================
// MOCK DATA
// ============================================================

const MOCK_PRODUCTS = [
  { id: "gid://shopify/Product/1001", handle: "vitamin-c-serum", title: "Vitamin C Brightening Serum", price: 29.99, compareAtPrice: 39.99, image: PRODUCT_IMAGES["Vit C"], variants: [
    { id: "gid://shopify/ProductVariant/2001", title: "30ml", price: 29.99, option1: "30ml", available: true },
    { id: "gid://shopify/ProductVariant/2002", title: "50ml", price: 44.99, option1: "50ml", available: true },
    { id: "gid://shopify/ProductVariant/2003", title: "15ml", price: 18.99, option1: "15ml", available: true },
  ], options: [{ name: "Size", values: ["15ml", "30ml", "50ml"] }] },
  { id: "gid://shopify/Product/1002", handle: "hyaluronic-moisturizer", title: "Hyaluronic Acid Moisturizer", price: 34.99, compareAtPrice: null, image: PRODUCT_IMAGES["HA"], variants: [
    { id: "gid://shopify/ProductVariant/2004", title: "Normal", price: 34.99, option1: "Normal", available: true },
    { id: "gid://shopify/ProductVariant/2005", title: "Sensitive", price: 37.99, option1: "Sensitive", available: true },
  ], options: [{ name: "Skin Type", values: ["Normal", "Sensitive"] }] },
  { id: "gid://shopify/Product/1003", handle: "retinol-night-cream", title: "Retinol Night Recovery Cream", price: 42.99, compareAtPrice: 54.99, image: PRODUCT_IMAGES["Retinol"], variants: [
    { id: "gid://shopify/ProductVariant/2006", title: "0.25%", price: 42.99, option1: "0.25%", available: true },
    { id: "gid://shopify/ProductVariant/2007", title: "0.5%", price: 49.99, option1: "0.5%", available: true },
    { id: "gid://shopify/ProductVariant/2008", title: "1.0%", price: 59.99, option1: "1.0%", available: false },
  ], options: [{ name: "Strength", values: ["0.25%", "0.5%", "1.0%"] }] },
  { id: "gid://shopify/Product/1004", handle: "spf50-sunscreen", title: "SPF 50 Daily Sunscreen", price: 24.99, compareAtPrice: null, image: PRODUCT_IMAGES["SPF50"], variants: [
    { id: "gid://shopify/ProductVariant/2009", title: "Default", price: 24.99, option1: "Default", available: true },
  ], options: [] },
  { id: "gid://shopify/Product/1005", handle: "collagen-peptide", title: "Collagen Peptide Powder", price: 49.99, compareAtPrice: 64.99, image: PRODUCT_IMAGES["Collagen"], variants: [
    { id: "gid://shopify/ProductVariant/2010", title: "Unflavored", price: 49.99, option1: "Unflavored", available: true },
    { id: "gid://shopify/ProductVariant/2011", title: "Vanilla", price: 52.99, option1: "Vanilla", available: true },
    { id: "gid://shopify/ProductVariant/2012", title: "Berry", price: 52.99, option1: "Berry", available: true },
  ], options: [{ name: "Flavor", values: ["Unflavored", "Vanilla", "Berry"] }] },
  { id: "gid://shopify/Product/1006", handle: "omega3-fish-oil", title: "Omega-3 Fish Oil Capsules", price: 19.99, compareAtPrice: null, image: PRODUCT_IMAGES["Omega3"], variants: [
    { id: "gid://shopify/ProductVariant/2013", title: "60ct", price: 19.99, option1: "60ct", available: true },
    { id: "gid://shopify/ProductVariant/2014", title: "120ct", price: 34.99, option1: "120ct", available: true },
  ], options: [{ name: "Count", values: ["60ct", "120ct"] }] },
  { id: "gid://shopify/Product/1007", handle: "probiotic-complex", title: "Probiotic Complex 50B CFU", price: 27.99, compareAtPrice: 35.99, image: PRODUCT_IMAGES["Probiotic"], variants: [
    { id: "gid://shopify/ProductVariant/2015", title: "Default", price: 27.99, option1: "Default", available: true },
  ], options: [] },
  { id: "gid://shopify/Product/1008", handle: "green-tea-extract", title: "Green Tea Extract Capsules", price: 22.99, compareAtPrice: null, image: PRODUCT_IMAGES["GreenTea"], variants: [
    { id: "gid://shopify/ProductVariant/2016", title: "Default", price: 22.99, option1: "Default", available: true },
  ], options: [] },
];

const MOCK_BUNDLES = [
  {
    code: "daily-essentials", title: "Daily Essentials Kit", type: "fixed", image: PRODUCT_IMAGES["Essentials"],
    products: [
      { productId: "gid://shopify/Product/1001", variantId: "gid://shopify/ProductVariant/2001", title: "Vitamin C Serum", variant: "30ml", quantity: 1, price: 29.99 },
      { productId: "gid://shopify/Product/1002", variantId: "gid://shopify/ProductVariant/2004", title: "HA Moisturizer", variant: "Normal", quantity: 1, price: 34.99 },
      { productId: "gid://shopify/Product/1004", variantId: "gid://shopify/ProductVariant/2009", title: "SPF 50 Sunscreen", variant: "Default", quantity: 1, price: 24.99 },
    ],
    bundleVariantId: "gid://shopify/ProductVariant/9001", minProducts: 3, maxProducts: 3,
    plans: [
      { code: "monthly", label: "Every Month", interval: "month", intervalCount: 1, discount: 15 },
      { code: "bimonthly", label: "Every 2 Months", interval: "month", intervalCount: 2, discount: 10 },
    ],
  },
];

const SHIPPING_RATES = [
  { code: "standard", title: "Standard Shipping", price: 5.99, estimatedDays: "5-7 business days" },
  { code: "express", title: "Express Shipping", price: 12.99, estimatedDays: "2-3 business days" },
  { code: "overnight", title: "Overnight Shipping", price: 24.99, estimatedDays: "Next business day" },
];

// ── Portal-level mock data ──────────────────────────────────

const PORTAL_SUBSCRIPTIONS = [
  {
    id: "sub_portal_001",
    subscriptionId: "#123123123",
    statuses: ["active", "paid"],
    orderType: "One Time", // One Time | Subscription
    planType: "Prepaid", // Prepaid | PAYG | Bundle | null
    freebiesIncluded: true,
    orderLabel: "Expected order delivery",
    upcomingOrder: "11th Nov 2025",
    frequency: "Delivers every 'X' day / week / month",
    pricing: { label: "Total Paid", price: 539.88, originalPrice: 719.88, prepaidDeliveries: 6 },
    products: [
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Vit C"] },
    ],
    subscription: {
      id: "sub_portal_001", type: "subscription", status: "active",
      product: { title: "The Collection Snowboard: Hydrogen", price: 44.99, image: PRODUCT_IMAGES["Vit C"] },
      plan: { interval: "month", intervalCount: 1, label: "Monthly" },
      nextDelivery: "2025-11-11",
      timeline: [
        { index: 0, date: "2025-10-11", status: "fulfilled", total: 44.99, products: [{ productId: "gid://shopify/Product/1001", title: "The Collection Snowboard: Hydrogen", variant: "30ml", price: 44.99, quantity: 2, image: PRODUCT_IMAGES["Vit C"] }] },
        { index: 1, date: "2025-11-11", status: "scheduled", total: 44.99, products: [{ productId: "gid://shopify/Product/1001", title: "The Collection Snowboard: Hydrogen", variant: "30ml", price: 44.99, quantity: 2, image: PRODUCT_IMAGES["Vit C"] }] },
      ],
    },
  },
  {
    id: "sub_portal_002",
    subscriptionId: "#123123123",
    statuses: ["paused", "upcoming_payment"],
    orderType: "Subscription",
    planType: "PAYG",
    freebiesIncluded: true,
    orderLabel: "Upcoming order",
    upcomingOrder: "11th Nov 2025",
    frequency: "Delivers every 'X' day / week / month",
    pricing: { label: "Per Delivery", price: 269.94, originalPrice: 359.94 },
    products: [
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["HA"] },
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Collagen"] },
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Retinol"] },
    ],
    subscription: {
      id: "sub_portal_002", type: "bundle", status: "active",
      product: { title: "Daily Essentials Kit", price: 76.46, image: PRODUCT_IMAGES["Essentials"] },
      bundleCode: "daily-essentials",
      plan: { interval: "month", intervalCount: 1, label: "Monthly", discount: 15 },
      nextDelivery: "2025-11-11",
      timeline: [
        { index: 0, date: "2025-10-11", status: "fulfilled", total: 76.46, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
        { index: 1, date: "2025-11-11", status: "scheduled", total: 76.46, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
      ],
    },
  },
  {
    id: "sub_portal_003",
    subscriptionId: "#123123123",
    statuses: ["complete", "payment_pending"],
    orderType: "Subscription",
    planType: "Bundle",
    freebiesIncluded: true,
    orderLabel: "Upcoming order",
    upcomingOrder: "11th Nov 2025",
    frequency: "Delivers every 'X' day / week / month",
    pricing: { label: "Per Delivery", price: 359.92, originalPrice: 479.92 },
    products: [
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["HA"] },
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Retinol"] },
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Omega3"] },
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["GreenTea"] },
    ],
    subscription: {
      id: "sub_portal_003", type: "bundle", status: "active",
      product: { title: "Build Your Routine", price: 89.97, image: PRODUCT_IMAGES["GEB"] },
      bundleCode: "daily-essentials",
      plan: { interval: "month", intervalCount: 1, label: "Monthly", discount: 20 },
      nextDelivery: "2025-11-11",
      timeline: [
        { index: 0, date: "2025-10-11", status: "fulfilled", total: 89.97, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
        { index: 1, date: "2025-11-11", status: "scheduled", total: 89.97, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
      ],
    },
  },
  {
    id: "sub_portal_004",
    subscriptionId: "#123123126",
    statuses: ["cancelled"],
    orderType: "Subscription",
    planType: "PAYG",
    freebiesIncluded: false,
    orderLabel: "Last order delivered",
    upcomingOrder: "5th Sept 2025",
    frequency: "Was delivering every month",
    pricing: { label: "Per Delivery", price: 42.99, originalPrice: 49.99 },
    products: [
      { title: "Retinol Night Recovery Cream", variant: "0.5% Strength / 50ml", qty: 1, originalPrice: 49.99, price: 42.99, discount: 14, image: PRODUCT_IMAGES["Retinol"] },
    ],
    subscription: {
      id: "sub_portal_004", type: "subscription", status: "cancelled",
      product: { title: "Retinol Night Recovery Cream", price: 42.99, image: PRODUCT_IMAGES["Retinol"] },
      plan: { interval: "month", intervalCount: 1, label: "Monthly" },
      nextDelivery: null,
      timeline: [
        { index: 0, date: "2025-07-05", status: "fulfilled", total: 42.99, products: [{ productId: "gid://shopify/Product/1003", title: "Retinol Night Recovery Cream", variant: "0.5%", price: 42.99, quantity: 1, image: PRODUCT_IMAGES["Retinol"] }] },
        { index: 1, date: "2025-08-05", status: "fulfilled", total: 42.99, products: [{ productId: "gid://shopify/Product/1003", title: "Retinol Night Recovery Cream", variant: "0.5%", price: 42.99, quantity: 1, image: PRODUCT_IMAGES["Retinol"] }] },
        { index: 2, date: "2025-09-05", status: "fulfilled", total: 42.99, products: [{ productId: "gid://shopify/Product/1003", title: "Retinol Night Recovery Cream", variant: "0.5%", price: 42.99, quantity: 1, image: PRODUCT_IMAGES["Retinol"] }] },
      ],
    },
  },
  {
    id: "sub_portal_005",
    subscriptionId: "#123123127",
    statuses: ["complete"],
    orderType: "Subscription",
    planType: "Bundle",
    freebiesIncluded: true,
    orderLabel: "All deliveries completed",
    upcomingOrder: "Completed on 1st Oct 2025",
    frequency: "Delivered every month (6 of 6 complete)",
    pricing: { label: "Total Paid", price: 539.82, originalPrice: 659.82, prepaidDeliveries: 6 },
    products: [
      { title: "Vitamin C Brightening Serum", variant: "30ml", qty: 1, originalPrice: 39.99, price: 29.99, discount: 25, image: PRODUCT_IMAGES["Vit C"] },
      { title: "SPF 50 Daily Sunscreen", variant: "Default", qty: 1, originalPrice: 29.99, price: 24.99, discount: 17, image: PRODUCT_IMAGES["SPF50"] },
      { title: "Hyaluronic Acid Moisturizer", variant: "Normal", qty: 1, originalPrice: 39.99, price: 34.99, discount: 13, image: PRODUCT_IMAGES["HA"] },
    ],
    subscription: {
      id: "sub_portal_005", type: "bundle", status: "complete",
      product: { title: "Glow & Protect Bundle", price: 89.97, image: PRODUCT_IMAGES["GEB"] },
      bundleCode: "daily-essentials",
      plan: { interval: "month", intervalCount: 1, label: "Monthly", discount: 20 },
      nextDelivery: null,
      timeline: [
        { index: 0, date: "2025-05-01", status: "fulfilled", total: 89.97, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
        { index: 1, date: "2025-06-01", status: "fulfilled", total: 89.97, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
        { index: 2, date: "2025-07-01", status: "fulfilled", total: 89.97, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
      ],
    },
  },
];

// ── Portal Orders mock data ─────────────────────────────────
// Each order has Shopify's 4 status dimensions:
//   financial  — paid | pending | authorized | partially_paid | refunded | partially_refunded | voided | expired
//   fulfillment — fulfilled | unfulfilled | partially_fulfilled | in_progress | on_hold | scheduled
//   orderState  — open | closed | cancelled | archived
//   shipment    — confirmed | in_transit | out_for_delivery | delivered | attempted_delivery | ... (per-fulfillment, optional)
const PORTAL_ORDERS = [
  {
    // Prepaid parent order — all charges collected upfront, linked to the subscription
    id: "ord_001",
    orderId: "#ORD-10501",
    sortDate: "2025-10-05",
    financial: "paid",
    fulfillment: "fulfilled",
    orderState: "closed",
    shipment: "delivered",
    orderType: "Subscription Order",
    tags: ["Prepaid"],
    orderDate: "5th Oct 2025",
    linkedSubscription: "sub_portal_005",
    linkedSubscriptionId: "#123123127",
    products: [
      { title: "Vitamin C Brightening Serum", variant: "30ml", qty: 1, originalPrice: 39.99, price: 29.99, discount: 25, image: PRODUCT_IMAGES["Vit C"] },
      { title: "SPF 50 Daily Sunscreen", variant: "Default", qty: 1, originalPrice: 29.99, price: 24.99, discount: 17, image: PRODUCT_IMAGES["SPF50"] },
      { title: "Hyaluronic Acid Moisturizer", variant: "Normal", qty: 1, originalPrice: 39.99, price: 34.99, discount: 13, image: PRODUCT_IMAGES["HA"] },
    ],
    total: 89.97,
  },
  {
    // PAYG parent order (#1) — first delivery, mixed with one-time items bought alongside
    id: "ord_002",
    orderId: "#ORD-10502",
    sortDate: "2025-10-11",
    financial: "paid",
    fulfillment: "fulfilled",
    orderState: "closed",
    shipment: "delivered",
    orderType: "Subscription Order",
    tags: ["Mixed"],
    orderDate: "11th Oct 2025",
    linkedSubscription: "sub_portal_001",
    linkedSubscriptionId: "#123123123",
    products: [
      { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Vit C"] },
    ],
    onetimeProducts: [
      { title: "Green Tea Detox Mask", variant: "Single Use / 5 Pack", qty: 1, originalPrice: 24.99, price: 19.99, discount: 20, image: PRODUCT_IMAGES["GreenTea"] },
      { title: "Collagen Peptide Complex", variant: "Type I & III / 90 Capsules", qty: 1, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Collagen"] },
    ],
    total: 109.97,
  },
  {
    // Pure one-time order — unfulfilled, paid, in transit
    id: "ord_003",
    orderId: "#ORD-10503",
    sortDate: "2025-11-10",
    financial: "paid",
    fulfillment: "unfulfilled",
    orderState: "open",
    shipment: "in_transit",
    orderType: "One-time",
    tags: [],
    orderDate: "10th Nov 2025",
    linkedSubscription: null,
    linkedSubscriptionId: null,
    products: [
      { title: "Omega-3 Deep Sea Fish Oil", variant: "1000mg / 60 Softgels", qty: 2, originalPrice: 49.99, price: 39.99, discount: 20, image: PRODUCT_IMAGES["Omega3"] },
      { title: "Retinol Night Recovery Cream", variant: "0.5% Strength / 50ml", qty: 1, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Retinol"] },
    ],
    total: 124.97,
  },
  {
    // One-time order — pending payment, authorized
    id: "ord_004",
    orderId: "#ORD-10504",
    sortDate: "2025-11-12",
    financial: "authorized",
    fulfillment: "unfulfilled",
    orderState: "open",
    shipment: null,
    orderType: "One-time",
    tags: [],
    orderDate: "12th Nov 2025",
    linkedSubscription: null,
    linkedSubscriptionId: null,
    products: [
      { title: "Collagen Peptide Complex", variant: "Type I & III / 90 Capsules", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Collagen"] },
    ],
    total: 89.98,
  },
  {
    // Cancelled & refunded order
    id: "ord_005",
    orderId: "#ORD-10505",
    sortDate: "2025-09-02",
    financial: "refunded",
    fulfillment: "unfulfilled",
    orderState: "cancelled",
    shipment: null,
    orderType: "One-time",
    tags: [],
    orderDate: "2nd Sept 2025",
    linkedSubscription: null,
    linkedSubscriptionId: null,
    products: [
      { title: "Collagen Peptide Complex", variant: "Type I & III / 90 Capsules", qty: 1, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Collagen"] },
    ],
    total: 44.99,
  },
  {
    // Partially fulfilled subscription order — some items shipped, some pending
    id: "ord_006",
    orderId: "#ORD-10506",
    sortDate: "2025-11-01",
    financial: "paid",
    fulfillment: "partially_fulfilled",
    orderState: "open",
    shipment: "out_for_delivery",
    orderType: "Subscription Order",
    tags: ["Prepaid"],
    orderDate: "1st Nov 2025",
    linkedSubscription: "sub_portal_003",
    linkedSubscriptionId: "#123123123",
    products: [
      { title: "Hyaluronic Acid Moisturizer", variant: "Normal / 50ml", qty: 1, originalPrice: 39.99, price: 34.99, discount: 13, image: PRODUCT_IMAGES["HA"] },
      { title: "Retinol Night Recovery Cream", variant: "0.5% Strength / 50ml", qty: 1, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Retinol"] },
    ],
    total: 79.98,
  },
];

// Detailed subscription data for the details page
const DETAIL_SUBSCRIPTION = {
  id: "sub_detail_001",
  subscriptionId: "#123123123",
  statuses: ["complete", "payment_pending"],
  isPaused: true,
  tags: ["Subscription", "Bundle"],
  freebiesIncluded: true,
  upcomingOrder: "11th Nov 2025",
  frequency: "Delivers every 'X' day / week / month",
  pricing: { label: "Per Delivery", price: 269.94, originalPrice: 359.94 },
  // Delivery timeline
  deliveries: [
    { number: 1, date: "1st Nov 2025", status: "delivered", freebies: 1 },
    { number: 2, date: "8th Nov 2025", status: "delivered", freebies: 2 },
    { number: 3, date: "15th Nov 2025", status: "in_progress", freebies: 0 },
    { number: 4, date: "23rd Nov 2025", status: "scheduled", freebies: 1 },
    { number: 5, date: "29th Nov 2025", status: "scheduled", freebies: 0 },
    { number: 6, date: "6th Dec 2025", status: "scheduled", freebies: 1 },
  ],
  // Order sequence — expandable delivery sections
  orderSequence: [
    {
      // Delivery 1: Fulfilled & Paid — shows STATE 2 (swap complete/paid) on one product
      deliveryNo: 1, orderNo: "#1001", deliverySchedule: "23rd Sept 2025",
      statuses: ["fulfilled", "paid"],
      mainProducts: [
        { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Vit C"], action: "swap", actionLabel: "Swap Product" },
        // STATE 2: Swap complete & paid — "Swapped" tag, original in callout, no cancel, "Swap Product" action available
        {
          title: "Omega-3 Deep Sea Fish Oil", variant: "1000mg / 60 Softgels", qty: 1, originalPrice: 49.99, price: 39.99, discount: 20, image: PRODUCT_IMAGES["Omega3"],
          action: "swapped_complete", actionLabel: "Swapped",
          originalProduct: { title: "Hyaluronic Acid Moisturizer", variant: "Normal / 50ml", price: 34.99, image: PRODUCT_IMAGES["HA"] },
        },
      ],
      additionalProducts: [],
      freebies: [
        { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["GreenTea"] },
      ],
    },
    {
      // Delivery 2: Pending & Payment Pending — shows STATE 1 (swap pending/unpaid) on one product
      deliveryNo: 2, orderNo: "#1002", deliverySchedule: "23rd Oct 2025",
      statuses: ["pending", "payment_pending"],
      mainProducts: [
        { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Vit C"], action: "swap", actionLabel: "Swap Product" },
        // STATE 1: Swap made but payment pending — shows cancel/reset button, original in callout
        {
          title: "Retinol Night Recovery Cream", variant: "0.5% Strength / 50ml", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Retinol"],
          action: "swapped_pending", actionLabel: "Swap Pending",
          originalProduct: { title: "Collagen Peptide Complex", variant: "Type I & III / 90 Capsules", price: 44.99, image: PRODUCT_IMAGES["Collagen"] },
        },
        { title: "The Collection Snowboard: Hydrogen", variant: "", qty: 0, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Omega3"], action: "swap", actionLabel: "Swap Product" },
      ],
      additionalProducts: [
        { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, unpaid: true, image: PRODUCT_IMAGES["Vit C"] },
      ],
      freebies: [
        { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Collagen"] },
      ],
    },
    {
      deliveryNo: 3, orderNo: "#1003", deliverySchedule: "23rd Nov 2025",
      statuses: ["scheduled"],
      mainProducts: [
        { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Retinol"], action: "swap", actionLabel: "Swap Product" },
      ],
      additionalProducts: [],
      freebies: [],
    },
  ],
  // For edit delivery drawer
  subscription: {
    id: "sub_detail_001", type: "bundle", status: "active",
    product: { title: "Daily Essentials Kit", price: 76.46, image: PRODUCT_IMAGES["Essentials"] },
    bundleCode: "daily-essentials",
    plan: { interval: "month", intervalCount: 1, label: "Monthly", discount: 15 },
    nextDelivery: "2025-11-11",
    timeline: [
      { index: 0, date: "2025-10-01", status: "fulfilled", total: 76.46, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
      { index: 1, date: "2025-11-01", status: "scheduled", total: 76.46, products: MOCK_BUNDLES[0].products.map(p => ({ ...p, image: MOCK_PRODUCTS.find(mp => mp.id === p.productId)?.image })) },
    ],
  },
  customer: {
    name: "Rohan ULABS",
    email: "rohan@ulabsglobal.com",
    phone: "+1 (555) 123-4567",
    since: "March 2024",
  },
  deliveryAddress: {
    address: "1234 Oak Street Apartment 5B",
    cityStateZip: "San Francisco, CA 94102",
    instructions: "Leave at door, ring bell. Building entrance code: 1234",
    preferredTime: "Morning (8am - 12pm)",
  },
  orderSummary: {
    type: "Bundle",
    subscriptionType: "Pay As You Go",
    subscriptionLabel: "Monthly",
    subtotalItems: 3,
    subtotal: 3499.00,
    shippingFee: "Free",
    discount: 199.00,
    discountPercent: 25,
    bundleSaving: 2500.00,
    totalToPay: 999.00,
    nextBillingDate: "2nd Feb 2026",
  },
};

const MOCK_CUSTOMER = DETAIL_SUBSCRIPTION.customer;

// Detailed order data for the order details page
const DETAIL_ORDER = {
  id: "ord_002",
  orderId: "#ORD-10502",
  // Shopify 4-dimensional statuses
  financial: "paid",
  fulfillment: "fulfilled",
  orderState: "closed",
  shipment: "delivered",
  tags: ["Mixed"],
  orderType: "Subscription Order",
  orderDate: "11th Oct 2025",
  linkedSubscription: "sub_portal_001",
  linkedSubscriptionId: "#123123123",
  // Order progress steps
  timeline: [
    { step: "Order Placed", date: "8th Oct 2025", status: "completed" },
    { step: "Payment Confirmed", date: "8th Oct 2025", status: "completed" },
    { step: "Processing", date: "9th Oct 2025", status: "completed" },
    { step: "Shipped", date: "10th Oct 2025", status: "completed", trackingId: "TRK-9876543210" },
    { step: "Delivered", date: "11th Oct 2025", status: "completed" },
  ],
  // Subscription items in this order
  subscriptionProducts: [
    { title: "The Collection Snowboard: Hydrogen", variant: "Tin / Medium Grind / 500gms (250 gms X 2)", qty: 2, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Vit C"] },
  ],
  // One-time items bought alongside
  onetimeProducts: [
    { title: "Green Tea Detox Mask", variant: "Single Use / 5 Pack", qty: 1, originalPrice: 24.99, price: 19.99, discount: 20, image: PRODUCT_IMAGES["GreenTea"] },
    { title: "Collagen Peptide Complex", variant: "Type I & III / 90 Capsules", qty: 1, originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Collagen"] },
  ],
  // Shopify-style info blocks (matching customer accounts layout)
  contactInfo: {
    name: "Rohan Mahajan",
    email: "rohan@unifynd.com",
  },
  shippingAddress: {
    name: "Rohan Mahajan",
    line1: "244-B Pali Mala Road Bandra West",
    line2: "400050 Mumbai Maharashtra",
    country: "India",
  },
  billingAddress: {
    name: "Rohan Mahajan",
    line1: "244-B Pali Mala Road Bandra West",
    line2: "400050 Mumbai Maharashtra",
    country: "India",
  },
  shippingMethod: "Standard",
  payment: {
    method: "Bogus •••• 1",
    amount: "₹7,868.06 INR",
    date: "10 Mar",
  },
  orderSummary: {
    subtotalItems: 3,
    subtotal: 569.05,
    shipping: 100.00,
    tax: 51.21,
    total: 720.26,
    currency: "INR",
  },
};

// ============================================================
// UTILITIES
// ============================================================

const formatPrice = (amount) => {
  if (amount == null || isNaN(amount)) return "$0.00";
  return `$${Math.abs(amount).toFixed(2)}`;
};

const formatPriceRupee = (amount) => {
  if (amount == null || isNaN(amount)) return "₹0.00";
  return `₹${Math.abs(amount).toFixed(2)}`;
};

const formatPriceSigned = (amount) => {
  if (amount > 0) return `+$${amount.toFixed(2)}`;
  if (amount < 0) return `-$${Math.abs(amount).toFixed(2)}`;
  return "$0.00";
};

const getDiscountPercent = (original, current) => {
  if (!original || original <= current) return null;
  return Math.round(((original - current) / original) * 100);
};

const cn = (...classes) => classes.filter(Boolean).join(" ");

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const formatDate = (dateStr) => {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

const formatDateFull = (dateStr) => {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
};

const calculateDelta = (originalDate, newDate) => {
  const orig = new Date(originalDate);
  const neu = new Date(newDate);
  const delta = Math.round((neu - orig) / (1000 * 60 * 60 * 24));
  if (delta > 0) return `+${delta} days`;
  if (delta < 0) return `${delta} days`;
  return "Same day";
};

// ============================================================
// SHARED UI
// ============================================================

const StatusBadge = ({ status, variant }) => {
  const styles = {
    // ── Subscription / general statuses ──
    active: "bg-emerald-50 text-emerald-700 border-emerald-200",
    complete: "bg-emerald-50 text-emerald-700 border-emerald-200",
    scheduled: "bg-blue-50 text-blue-700 border-blue-200",
    paused: "bg-yellow-50 text-yellow-700 border-yellow-300",
    // ── Shopify Financial statuses ──
    paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
    authorized: "bg-blue-50 text-blue-700 border-blue-200",
    pending: "bg-yellow-50 text-yellow-700 border-yellow-300",
    partially_paid: "bg-yellow-50 text-yellow-700 border-yellow-300",
    partially_refunded: "bg-amber-50 text-amber-700 border-amber-200",
    refunded: "bg-red-50 text-red-600 border-red-200",
    voided: "bg-slate-100 text-slate-500 border-slate-200",
    expired: "bg-slate-100 text-slate-500 border-slate-200",
    // ── Shopify Fulfillment statuses ──
    fulfilled: "bg-emerald-50 text-emerald-700 border-emerald-200",
    unfulfilled: "bg-yellow-50 text-yellow-700 border-yellow-300",
    partially_fulfilled: "bg-amber-50 text-amber-700 border-amber-200",
    in_progress: "bg-blue-50 text-blue-700 border-blue-200",
    on_hold: "bg-orange-50 text-orange-700 border-orange-200",
    // ── Shopify Order State ──
    open: "bg-blue-50 text-blue-700 border-blue-200",
    closed: "bg-slate-100 text-slate-500 border-slate-200",
    cancelled: "bg-red-50 text-red-600 border-red-200",
    archived: "bg-slate-100 text-slate-500 border-slate-200",
    // ── Shopify Shipment statuses ──
    confirmed: "bg-blue-50 text-blue-700 border-blue-200",
    in_transit: "bg-blue-50 text-blue-700 border-blue-200",
    out_for_delivery: "bg-indigo-50 text-indigo-700 border-indigo-200",
    delivered: "bg-emerald-50 text-emerald-700 border-emerald-200",
    attempted_delivery: "bg-amber-50 text-amber-700 border-amber-200",
    ready_for_pickup: "bg-indigo-50 text-indigo-700 border-indigo-200",
    picked_up: "bg-emerald-50 text-emerald-700 border-emerald-200",
    failure: "bg-red-50 text-red-600 border-red-200",
    label_printed: "bg-slate-100 text-slate-600 border-slate-200",
    // ── Legacy / portal-specific ──
    payment_pending: "bg-red-50 text-red-600 border-red-200",
    payment_due: "bg-yellow-50 text-yellow-700 border-yellow-300",
    upcoming_payment: "bg-blue-50 text-blue-700 border-blue-200",
    processing: "bg-blue-50 text-blue-700 border-blue-200",
  };
  const labels = {
    active: "Active", complete: "Complete", scheduled: "Scheduled", paused: "Paused",
    // Financial
    paid: "Paid", authorized: "Authorized", pending: "Pending",
    partially_paid: "Partially Paid", partially_refunded: "Partially Refunded",
    refunded: "Refunded", voided: "Voided", expired: "Expired",
    // Fulfillment
    fulfilled: "Fulfilled", unfulfilled: "Unfulfilled",
    partially_fulfilled: "Partially Fulfilled", in_progress: "In Progress", on_hold: "On Hold",
    // Order state
    open: "Open", closed: "Closed", cancelled: "Cancelled", archived: "Archived",
    // Shipment
    confirmed: "Confirmed", in_transit: "In Transit", out_for_delivery: "Out for Delivery",
    delivered: "Delivered", attempted_delivery: "Attempted Delivery",
    ready_for_pickup: "Ready for Pickup", picked_up: "Picked Up",
    failure: "Failure", label_printed: "Label Printed",
    // Legacy
    payment_pending: "Payment Pending", payment_due: "Payment Due",
    upcoming_payment: "Upcoming Payment", processing: "Processing",
  };
  return (
    <span className={cn("px-2 py-0.5 text-xs font-medium rounded-full border", styles[status] || styles.active)}>
      {labels[status] || status}
    </span>
  );
};

const Overlay = ({ isOpen, onClose, children }) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 transition-opacity" />
      <div className="relative w-full max-w-md bg-white h-full flex flex-col overflow-hidden animate-slideIn border-l border-slate-200 shadow-2xl" onClick={e => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
};

const DrawerHeader = ({ title, onClose, onBack, rightContent }) => (
  <div className="flex items-center gap-3 px-5 py-4 bg-white shrink-0 border-b border-slate-200">
    {onBack && (
      <button onClick={onBack} className="p-1 -ml-1 rounded-lg hover:bg-slate-100 transition-colors">
        <ChevronLeft size={20} className="text-slate-600" />
      </button>
    )}
    <h2 className="text-base font-semibold text-slate-900 flex-1 truncate">{title}</h2>
    {rightContent}
    <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 transition-colors">
      <X size={20} className="text-slate-500" />
    </button>
  </div>
);

const TabBar = ({ tabs, activeTab, onChange }) => (
  <div className="flex border-b border-slate-200 bg-slate-50 shrink-0">
    {tabs.map(tab => (
      <button key={tab.key} onClick={() => onChange(tab.key)}
        className={cn(
          "relative flex-1 px-3 py-2.5 text-xs font-medium transition-colors",
          activeTab === tab.key ? "text-slate-900" : "text-slate-500 hover:text-slate-700"
        )}>
        {tab.label}
        {tab.badge > 0 && <span className="ml-1.5 px-1.5 py-0.5 text-xs bg-blue-100 text-blue-700 rounded-full">{tab.badge}</span>}
        {activeTab === tab.key && <span className="absolute bottom-0 left-2 right-2 h-0.5 bg-slate-900 rounded-full" />}
      </button>
    ))}
  </div>
);

const LoadingSpinner = ({ text = "Loading..." }) => (
  <div className="flex flex-col items-center justify-center py-16 gap-3">
    <div className="w-8 h-8 border-2 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
    <p className="text-sm text-slate-500">{text}</p>
  </div>
);

const EmptyState = ({ icon: Icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
    <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mb-3">
      <Icon size={24} className="text-slate-400" />
    </div>
    <p className="text-sm font-medium text-slate-700 mb-1">{title}</p>
    {description && <p className="text-xs text-slate-500 mb-4">{description}</p>}
    {action}
  </div>
);

// ============================================================
// PORTAL PRODUCT LIST
// ============================================================

const PortalProductList = ({ mode = "add_products", products, currency = "USD", minPrice = 0, onProductSelected, selectedProducts = [], filterProductIds, showSearch = true }) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [filteredProducts, setFilteredProducts] = useState(products);
  const searchTimer = useRef(null);

  useEffect(() => {
    let result = [...products];
    if (filterProductIds) {
      result = result.filter(p => filterProductIds.includes(p.id));
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(p => p.title.toLowerCase().includes(q));
    }
    setFilteredProducts(result);
  }, [products, filterProductIds, searchQuery]);

  const handleSearch = (value) => {
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => setSearchQuery(value), 300);
  };

  return (
    <div className="flex flex-col gap-3">
      {showSearch && (
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input type="text" placeholder="Search products..." onChange={e => handleSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-300" />
        </div>
      )}
      {filteredProducts.length === 0 ? (
        <EmptyState icon={Package} title="No products found" description="Try a different search term" />
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {filteredProducts.map(product => {
            const variant = product.variants[0];
            const isDisabled = mode === "swap_product" && variant.price < minPrice;
            const isSelected = selectedProducts.includes(variant.id);
            const discount = getDiscountPercent(product.compareAtPrice, product.price);
            return (
              <button key={product.id} onClick={() => !isDisabled && onProductSelected?.(product)}
                disabled={isDisabled}
                className={cn(
                  "relative flex flex-col items-start p-3 rounded-xl text-left transition-all",
                  isDisabled ? "opacity-50 cursor-not-allowed bg-slate-50 border border-slate-300" :
                  isSelected ? "bg-slate-50 border-2 border-slate-900" :
                  "bg-white hover:shadow-sm cursor-pointer border border-slate-200"
                )}>
                {discount && <span className="absolute top-2 right-2 px-1.5 py-0.5 text-[10px] font-bold bg-red-100 text-red-700 rounded">-{discount}%</span>}
                <img src={product.image} alt={product.title} className="w-full aspect-square object-cover rounded-lg mb-2 bg-slate-100" loading="lazy" />
                <p className="text-xs font-medium text-slate-900 line-clamp-2 leading-snug mb-1">{product.title}</p>
                <div className="flex items-center gap-1.5">
                  {product.compareAtPrice && <span className="text-[10px] text-slate-400 line-through">{formatPrice(product.compareAtPrice)}</span>}
                  <span className="text-xs font-semibold text-slate-900">{formatPrice(product.price)}</span>
                </div>
                {isSelected && <div className="absolute top-2 left-2 w-5 h-5 bg-slate-900 rounded-full flex items-center justify-center"><Check size={12} className="text-white" /></div>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================
// PORTAL CHOOSE OPTIONS
// ============================================================

const PortalChooseOptions = ({ product, mode = "edit", onSelectionChanged, onBack, originalProduct }) => {
  const [selectedOptions, setSelectedOptions] = useState({});
  const [selectedVariant, setSelectedVariant] = useState(product?.variants?.[0] || null);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (product?.variants?.[0]) {
      setSelectedVariant(product.variants[0]);
      const initial = {};
      product.options?.forEach((opt, i) => { initial[opt.name] = product.variants[0][`option${i + 1}`]; });
      setSelectedOptions(initial);
    }
  }, [product]);

  const handleOptionChange = (optName, value) => {
    const newOpts = { ...selectedOptions, [optName]: value };
    setSelectedOptions(newOpts);
    const match = product.variants.find(v =>
      product.options.every((opt, i) => v[`option${i + 1}`] === newOpts[opt.name])
    );
    if (match) {
      setSelectedVariant(match);
      onSelectionChanged?.({ variantId: match.id, productId: product.id, quantity: originalProduct ? 1 : quantity, price: match.price, title: `${product.title}${match.title !== "Default" ? ` - ${match.title}` : ""}`, variant: match.title, image: product.image });
    }
  };

  if (!product) return null;

  return (
    <div className="flex flex-col gap-4 p-1">
      <div className="flex gap-3 items-start">
        <img src={product.image} alt={product.title} className="w-20 h-20 rounded-lg object-cover bg-slate-100 shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-slate-900">{product.title}</p>
          <div className="flex items-center gap-2 mt-1">
            {product.compareAtPrice && <span className="text-xs text-slate-400 line-through">{formatPrice(product.compareAtPrice)}</span>}
            <span className="text-sm font-semibold text-slate-900">{formatPrice(selectedVariant?.price || product.price)}</span>
            {getDiscountPercent(product.compareAtPrice, product.price) && (
              <span className="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">-{getDiscountPercent(product.compareAtPrice, product.price)}%</span>
            )}
          </div>
        </div>
      </div>

      {product.options?.filter(o => o.values.length > 1).map(opt => (
        <div key={opt.name}>
          <label className="text-xs font-medium text-slate-600 mb-1.5 block">{opt.name}</label>
          <div className="flex flex-wrap gap-1.5">
            {opt.values.map(val => {
              const isActive = selectedOptions[opt.name] === val;
              return (
                <button key={val} onClick={() => handleOptionChange(opt.name, val)}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium rounded-xl transition-all border",
                    isActive ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
                  )}>{val}</button>
              );
            })}
          </div>
        </div>
      ))}

      {!originalProduct && (
        <div>
          <label className="text-xs font-medium text-slate-600 mb-1.5 block">Quantity</label>
          <div className="inline-flex items-center rounded-xl border border-slate-200">
            <button onClick={() => setQuantity(Math.max(1, quantity - 1))} className="p-2 hover:bg-slate-50 transition-colors"><Minus size={14} /></button>
            <span className="px-4 py-1.5 text-sm font-medium text-slate-900 min-w-[3rem] text-center">{quantity}</span>
            <button onClick={() => setQuantity(quantity + 1)} className="p-2 hover:bg-slate-50 transition-colors"><Plus size={14} /></button>
          </div>
        </div>
      )}

      {originalProduct && (
        <div className="bg-slate-50 rounded-xl p-3 border border-slate-300">
          <p className="text-[10px] font-medium text-slate-500 uppercase tracking-wider mb-1">Replacing</p>
          <p className="text-xs text-slate-700">{originalProduct.title} — {formatPrice(originalProduct.price)}</p>
          {selectedVariant && (
            <p className={cn("text-xs font-medium mt-1", selectedVariant.price > originalProduct.price ? "text-red-600" : "text-emerald-600")}>
              Price difference: {formatPriceSigned(selectedVariant.price - originalProduct.price)}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================
// PORTAL SWAP TAB
// ============================================================

const PortalSwapTab = ({ timelineEntry, subscriptionType, currency, onSwapChanged, initialSwaps }) => {
  const [view, setView] = useState("products");
  const [swappingIndex, setSwappingIndex] = useState(null);
  const [confirmedSwaps, setConfirmedSwaps] = useState(initialSwaps || {});
  const [pendingProduct, setPendingProduct] = useState(null);

  const bundleProducts = timelineEntry?.products || [];

  const handleSwapClick = (index) => { setSwappingIndex(index); setView("select"); };

  const handleProductSelected = (product) => { setPendingProduct(product); setView("configure"); };

  const handleConfirmSwap = (selection) => {
    const original = bundleProducts[swappingIndex];
    const newSwaps = { ...confirmedSwaps, [swappingIndex]: { ...selection, originalProduct: original, quantity: 1 } };
    setConfirmedSwaps(newSwaps);
    onSwapChanged?.(subscriptionType === "bundle" ? { bundleSwaps: newSwaps } : { productSwap: { ...selection, originalProduct: original, quantity: 1 } });
    setView("products"); setSwappingIndex(null); setPendingProduct(null);
  };

  const handleRemoveSwap = (index) => {
    const newSwaps = { ...confirmedSwaps };
    delete newSwaps[index];
    setConfirmedSwaps(newSwaps);
    onSwapChanged?.(subscriptionType === "bundle" ? { bundleSwaps: Object.keys(newSwaps).length > 0 ? newSwaps : null } : { productSwap: null });
  };

  if (view === "configure" && pendingProduct) {
    return (
      <div className="flex flex-col h-full">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
          <button onClick={() => setView("select")} className="p-1 rounded hover:bg-slate-100"><ChevronLeft size={16} /></button>
          <span className="text-sm font-medium text-slate-700">Configure Replacement</span>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <PortalChooseOptions product={pendingProduct} mode="edit" originalProduct={bundleProducts[swappingIndex]}
            onSelectionChanged={(sel) => handleConfirmSwap(sel)} />
        </div>
        <div className="p-4 border-t border-slate-200">
          <button onClick={() => handleConfirmSwap({ variantId: pendingProduct.variants[0].id, productId: pendingProduct.id, price: pendingProduct.variants[0].price, title: `${pendingProduct.title}${pendingProduct.variants[0].title !== "Default" ? ` - ${pendingProduct.variants[0].title}` : ""}`, variant: pendingProduct.variants[0].title, image: pendingProduct.image, quantity: 1 })}
            className="w-full py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors">
            Confirm Swap
          </button>
        </div>
      </div>
    );
  }

  if (view === "select") {
    return (
      <div className="flex flex-col h-full">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
          <button onClick={() => { setView("products"); setSwappingIndex(null); }} className="p-1 rounded hover:bg-slate-100"><ChevronLeft size={16} /></button>
          <span className="text-sm font-medium text-slate-700">Select Replacement</span>
          {swappingIndex !== null && <span className="text-xs text-slate-500">for {bundleProducts[swappingIndex]?.title}</span>}
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <PortalProductList mode="swap_product" products={MOCK_PRODUCTS} currency={currency}
            minPrice={bundleProducts[swappingIndex]?.price || 0} onProductSelected={handleProductSelected} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4">
      {bundleProducts.length === 0 ? (
        <EmptyState icon={ArrowLeftRight} title="No products to swap" description="This delivery has no swappable products" />
      ) : (
        <div className="flex flex-col gap-2">
          {bundleProducts.map((product, index) => (
            <div key={index} className={cn("rounded-xl bg-white overflow-hidden border", confirmedSwaps[index] ? "border-emerald-200" : "border-slate-200")}>
              <div className="flex items-center gap-3 p-3">
                <img src={product.image} alt={product.title} className="w-12 h-12 rounded-lg object-cover bg-slate-100 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{product.title}</p>
                  <p className="text-xs text-slate-500">{product.variant && product.variant !== "Default" ? `${product.variant} · ` : ""}Qty: {product.quantity} · {formatPrice(product.price)}</p>
                </div>
                <button onClick={() => handleSwapClick(index)}
                  className={cn("px-3 py-1.5 text-xs font-medium rounded-lg transition-colors shrink-0",
                    confirmedSwaps[index] ? "text-emerald-700 bg-emerald-50 hover:bg-emerald-100" : "text-white bg-slate-900 hover:bg-slate-800")}>
                  {confirmedSwaps[index] ? "Change" : "Swap"}
                </button>
              </div>
              {confirmedSwaps[index] && (
                <div className="flex items-center gap-2 px-3 py-2 bg-emerald-50 border-t border-emerald-100">
                  <ArrowRight size={12} className="text-emerald-600 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <span className="text-xs font-medium text-emerald-800 truncate block">{confirmedSwaps[index].title}</span>
                    {confirmedSwaps[index].variant && confirmedSwaps[index].variant !== "Default" && (
                      <span className="text-[10px] text-emerald-600">Variant: {confirmedSwaps[index].variant}</span>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 shrink-0">{formatPrice(confirmedSwaps[index].price)}</span>
                  <button onClick={(e) => { e.stopPropagation(); handleRemoveSwap(index); }} className="p-0.5 rounded hover:bg-emerald-100 shrink-0"><X size={14} className="text-emerald-600" /></button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============================================================
// PORTAL ADD TAB
// ============================================================

const PortalAddTab = ({ currency, onAddChanged, initialAdded }) => {
  const [view, setView] = useState("grid");
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [addedProducts, setAddedProducts] = useState(initialAdded || []);

  const handleProductSelected = (product) => { setSelectedProduct(product); setView("configure"); };

  const handleAddProduct = (selection) => {
    const newAdded = [...addedProducts, { ...selection, id: Date.now() }];
    setAddedProducts(newAdded);
    onAddChanged?.(newAdded);
    setView("grid"); setSelectedProduct(null);
  };

  const handleRemoveAdded = (id) => {
    const newAdded = addedProducts.filter(p => p.id !== id);
    setAddedProducts(newAdded);
    onAddChanged?.(newAdded.length > 0 ? newAdded : null);
  };

  if (view === "configure" && selectedProduct) {
    return (
      <div className="flex flex-col h-full">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
          <button onClick={() => { setView("grid"); setSelectedProduct(null); }} className="p-1 rounded hover:bg-slate-100"><ChevronLeft size={16} /></button>
          <span className="text-sm font-medium text-slate-700">Configure Product</span>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <PortalChooseOptions product={selectedProduct} mode="edit" />
        </div>
        <div className="p-4 border-t border-slate-200">
          <button onClick={() => handleAddProduct({ variantId: selectedProduct.variants[0].id, productId: selectedProduct.id, price: selectedProduct.variants[0].price, title: `${selectedProduct.title}${selectedProduct.variants[0].title !== "Default" ? ` - ${selectedProduct.variants[0].title}` : ""}`, variant: selectedProduct.variants[0].title, image: selectedProduct.image, quantity: 1 })}
            className="w-full py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors flex items-center justify-center gap-2">
            <Plus size={14} /> Add Product
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4">
      {addedProducts.length > 0 && (
        <div className="mb-4">
          <div className="flex items-center gap-1.5 mb-2">
            <Plus size={12} className="text-emerald-600" />
            <span className="text-xs font-medium text-slate-700">Added Products ({addedProducts.length})</span>
          </div>
          <div className="flex flex-col gap-2">
            {addedProducts.map(p => (
              <div key={p.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-emerald-200 shadow-sm">
                <img src={p.image} alt="" className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-slate-900 truncate">{p.title}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">Qty: {p.quantity || 1} · {formatPrice((p.price || 0) * (p.quantity || 1))}</p>
                </div>
                <button onClick={() => handleRemoveAdded(p.id)} className="p-1 rounded-md hover:bg-red-50 transition-colors shrink-0">
                  <X size={16} className="text-red-400 hover:text-red-600" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      <PortalProductList mode="add_products" products={MOCK_PRODUCTS} currency={currency} onProductSelected={handleProductSelected} />
    </div>
  );
};

// ============================================================
// PORTAL RESCHEDULE TAB
// ============================================================

const PortalRescheduleTab = ({ timelineEntry, onRescheduleChanged, initialReschedule }) => {
  const [newDate, setNewDate] = useState(initialReschedule?.newDate || "");
  const [mode, setMode] = useState(initialReschedule?.mode || "this_order");
  const [isConfirmed, setIsConfirmed] = useState(!!initialReschedule);
  const confirmBtnRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const [showFloatingPill, setShowFloatingPill] = useState(false);

  useEffect(() => {
    const btn = confirmBtnRef.current;
    if (!btn) { setShowFloatingPill(false); return; }
    const timer = setTimeout(() => {
      let scrollParent = btn.parentElement;
      while (scrollParent) {
        const style = window.getComputedStyle(scrollParent);
        if ((style.overflowY === "auto" || style.overflowY === "scroll") && scrollParent.scrollHeight > scrollParent.clientHeight) break;
        scrollParent = scrollParent.parentElement;
      }
      const root = scrollParent || null;
      const observer = new IntersectionObserver(
        ([entry]) => setShowFloatingPill(!entry.isIntersecting),
        { root, threshold: 0.1 }
      );
      observer.observe(btn);
      scrollContainerRef.current = { observer, scrollParent };
    }, 100);
    return () => {
      clearTimeout(timer);
      if (scrollContainerRef.current?.observer) scrollContainerRef.current.observer.disconnect();
    };
  }, [newDate, isConfirmed]);

  const handleDateChange = (value) => { setNewDate(value); setIsConfirmed(false); };
  const handleModeChange = (value) => {
    setMode(value);
    if (isConfirmed && newDate) {
      const delta = calculateDelta(timelineEntry?.date, newDate);
      onRescheduleChanged?.({ newDate, mode: value, originalDate: timelineEntry?.date, deltaDescription: delta });
    }
  };
  const handleConfirm = () => {
    if (!newDate) return;
    const delta = calculateDelta(timelineEntry?.date, newDate);
    setIsConfirmed(true);
    onRescheduleChanged?.({ newDate, mode, originalDate: timelineEntry?.date, deltaDescription: delta });
  };
  const handleClear = () => {
    setNewDate(""); setMode("this_order"); setIsConfirmed(false); onRescheduleChanged?.(null);
  };

  const delta = newDate ? calculateDelta(timelineEntry?.date, newDate) : null;

  return (
    <div ref={scrollContainerRef} className="p-4 relative">
      <div className="flex flex-col gap-5">
        <div className="bg-amber-50/60 rounded-xl p-3 border border-amber-100">
          <div className="flex items-start gap-2">
            <AlertCircle size={14} className="text-amber-600 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-medium text-amber-800">Rescheduling Info</p>
              <p className="text-[11px] text-amber-700 mt-1 leading-relaxed">You can move this delivery to a new date. Choose whether to shift only this order or all future deliveries.</p>
            </div>
          </div>
        </div>
        <div className="bg-slate-50 rounded-xl p-3 border border-slate-300">
          <p className="text-[10px] font-medium text-slate-500 uppercase tracking-wider mb-1">Current Delivery Date</p>
          <p className="text-sm font-medium text-slate-900">{formatDate(timelineEntry?.date || "2026-04-01")}</p>
        </div>
        <div>
          <label className="text-xs font-medium text-slate-600 mb-1.5 block">New Delivery Date</label>
          <input type="date" value={newDate} onChange={e => handleDateChange(e.target.value)}
            min={new Date().toISOString().split("T")[0]}
            className="w-full px-3 py-2.5 text-sm rounded-lg bg-white border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/10" />
        </div>
        {newDate && delta && (
          <div className={cn("rounded-xl p-3", isConfirmed ? "bg-emerald-50 border border-emerald-200" : "bg-blue-50 border border-blue-200")}>
            <p className={cn("text-xs font-medium", isConfirmed ? "text-emerald-900" : "text-blue-900")}>
              {formatDate(timelineEntry?.date)} → {formatDate(newDate)} <span className="font-bold">({delta})</span>
            </p>
            {isConfirmed && <p className="text-[10px] mt-1 text-emerald-700">{mode === "this_order" ? "This delivery only" : "All future deliveries shifted"} · Confirmed</p>}
          </div>
        )}
        {newDate && (
          <>
            <div>
              <label className="text-xs font-medium text-slate-600 mb-2 block">Reschedule Mode</label>
              <div className="flex flex-col gap-2">
                {[
                  { value: "this_order", label: "This delivery only", desc: "Only this delivery moves to the new date" },
                  { value: "all_future", label: "Shift all future deliveries", desc: `All future deliveries shift by ${delta}` },
                ].map(opt => (
                  <label key={opt.value} className={cn("flex items-start gap-3 p-3 rounded-xl cursor-pointer transition-all",
                    mode === opt.value ? "bg-slate-50 border-2 border-slate-900" : "bg-white border border-slate-200")}>
                    <input type="radio" name="reschedule-mode" value={opt.value} checked={mode === opt.value}
                      onChange={() => handleModeChange(opt.value)} className="mt-0.5 accent-slate-900" />
                    <div>
                      <p className="text-sm font-medium text-slate-900">{opt.label}</p>
                      <p className="text-xs text-slate-500">{opt.desc}</p>
                    </div>
                  </label>
                ))}
              </div>
            </div>
            <div className="rounded-xl p-3 bg-slate-50 border border-slate-200">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[10px] font-medium text-slate-500 uppercase tracking-wider mb-1">Summary</p>
                  <p className="text-xs text-slate-800">
                    Moving delivery from <span className="font-semibold">{formatDateFull(timelineEntry?.date)}</span> to <span className="font-semibold">{formatDateFull(newDate)}</span>
                  </p>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    {mode === "this_order" ? "This delivery only" : "All future deliveries shifted"}
                    {isConfirmed && <span className="text-emerald-600 font-medium ml-1">· Confirmed</span>}
                  </p>
                </div>
                {isConfirmed && <button onClick={handleClear} className="text-[10px] text-red-500 hover:text-red-700 font-medium shrink-0 ml-2">Clear</button>}
              </div>
            </div>
            {!isConfirmed && (
              <button ref={confirmBtnRef} onClick={handleConfirm}
                className="w-full py-3 bg-slate-900 text-white text-sm font-semibold rounded-xl hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 shadow-sm">
                <Check size={16} /> Confirm Reschedule
              </button>
            )}
          </>
        )}
      </div>
      {showFloatingPill && newDate && !isConfirmed && (
        <div style={{ position: "sticky", bottom: 0, left: 0, right: 0, zIndex: 10, pointerEvents: "none", marginTop: -56 }}>
          <div style={{ height: 20, background: "linear-gradient(to top, rgba(255,255,255,0.95), transparent)" }} />
          <div style={{ display: "flex", justifyContent: "center", paddingBottom: 12, background: "rgba(255,255,255,0.95)", pointerEvents: "auto" }}>
            <button onClick={() => confirmBtnRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-full shadow-lg hover:bg-slate-800 transition-all animate-floatingPill">
              Confirm below <ChevronDown size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================
// PORTAL EDIT SUMMARY — Collapsible + Multi-Phase CTA
// ============================================================

const PortalEditSummary = ({ editState, onCheckout, onSaveChanges, onShippingChanged }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [ctaPhase, setCtaPhase] = useState("review");
  const [selectedShipping, setSelectedShipping] = useState(null);
  const [shippingPulse, setShippingPulse] = useState(false);
  const [loading, setLoading] = useState(false);
  const [calcResult, setCalcResult] = useState(null);
  const fetchTimer = useRef(null);

  const hasProductSwap = editState?.productSwap && !editState.productSwap.isExisting;
  const hasBundleSwaps = editState?.bundleSwaps && Object.values(editState.bundleSwaps).some(s => !s.isExisting);
  const hasAdditionalProducts = editState?.additionalProducts?.some(p => !p.isExisting);
  const hasReschedule = editState?.reschedule && !editState.reschedule.isExisting;
  const hasNewChanges = hasProductSwap || hasBundleSwaps || hasAdditionalProducts || hasReschedule;

  const changeCount = (hasProductSwap ? 1 : 0) +
    (hasBundleSwaps ? Object.keys(editState.bundleSwaps).length : 0) +
    (hasAdditionalProducts ? editState.additionalProducts.filter(p => !p.isExisting).length : 0) +
    (hasReschedule ? 1 : 0);

  useEffect(() => {
    if (!hasNewChanges) { setCtaPhase("review"); setSelectedShipping(null); setIsExpanded(false); }
  }, [hasNewChanges]);

  useEffect(() => {
    if (!editState) return;
    clearTimeout(fetchTimer.current);
    fetchTimer.current = setTimeout(async () => {
      setLoading(true);
      await sleep(400);
      let swapDiff = 0;
      if (editState.productSwap) swapDiff = (editState.productSwap.price || 0) - (editState.productSwap.originalProduct?.price || 0);
      if (editState.bundleSwaps) Object.values(editState.bundleSwaps).forEach(swap => { swapDiff += (swap.price || 0) - (swap.originalProduct?.price || 0); });
      let addTotal = 0;
      editState.additionalProducts?.forEach(p => { addTotal += (p.price || 0) * (p.quantity || 1); });
      const shippingCost = selectedShipping?.price || 0;
      // Mock shipping & tax deltas: shipping increased by +$2.50, tax decreased by -$1.20
      const shippingDiff = 2.50;
      const taxDiff = -1.20;
      const totalCharge = swapDiff + addTotal + shippingCost + shippingDiff + taxDiff;
      setCalcResult({ totalCharge, swapDiff, addTotal, shippingCost, shippingDiff, taxDiff, originalTotal: editState.timelineEntry?.total || 0 });
      setLoading(false);
    }, 150);
    return () => clearTimeout(fetchTimer.current);
  }, [editState, selectedShipping]);

  const handleReviewChanges = () => { setCtaPhase("shipping"); setIsExpanded(true); setShippingPulse(true); setTimeout(() => setShippingPulse(false), 2000); const firstRate = SHIPPING_RATES[0]; if (firstRate) { setSelectedShipping(firstRate); setCtaPhase("confirm"); onShippingChanged?.(firstRate); } };
  const handleShippingSelect = (rate) => { setSelectedShipping(rate); setCtaPhase("confirm"); onShippingChanged?.(rate); };

  const totalCharge = calcResult?.totalCharge || 0;
  const totalBeforeShipping = (calcResult?.swapDiff || 0) + (calcResult?.addTotal || 0);

  const changeChips = [];
  if (hasProductSwap) changeChips.push({ icon: ArrowLeftRight, label: "Swap", color: "blue" });
  if (hasBundleSwaps) changeChips.push({ icon: ArrowLeftRight, label: `${Object.keys(editState.bundleSwaps).length} Swap${Object.keys(editState.bundleSwaps).length > 1 ? "s" : ""}`, color: "blue" });
  if (hasAdditionalProducts) changeChips.push({ icon: Plus, label: `${editState.additionalProducts.filter(p => !p.isExisting).length} Added`, color: "emerald" });
  if (hasReschedule) changeChips.push({ icon: Calendar, label: "Rescheduled", color: "amber" });
  const chipColors = { blue: "bg-blue-50 text-blue-700 border-blue-100", emerald: "bg-emerald-50 text-emerald-700 border-emerald-100", amber: "bg-amber-50 text-amber-700 border-amber-100" };

  return (
    <div className="border-t border-slate-200 bg-white shrink-0 transition-all duration-300">
      <button onClick={() => hasNewChanges && setIsExpanded(!isExpanded)}
        className={cn("w-full flex items-center justify-between px-4 py-2.5 transition-colors", hasNewChanges ? "hover:bg-slate-50 cursor-pointer" : "cursor-default")}>
        <div className="flex items-center gap-2 min-w-0">
          {hasNewChanges ? (
            <>
              <div className="flex items-center gap-1 shrink-0">
                <div className="w-5 h-5 bg-slate-900 text-white rounded-full flex items-center justify-center text-[10px] font-bold">{changeCount}</div>
                <span className="text-xs font-medium text-slate-700">change{changeCount !== 1 ? "s" : ""}</span>
              </div>
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {changeChips.map((chip, i) => (
                  <span key={i} className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded-full border shrink-0", chipColors[chip.color])}>
                    <chip.icon size={8} /> {chip.label}
                  </span>
                ))}
              </div>
            </>
          ) : (
            <span className="text-xs text-slate-400">No changes yet</span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasNewChanges && !loading && (
            <span className={cn("text-sm font-bold", totalBeforeShipping > 0 ? "text-slate-900" : totalBeforeShipping < 0 ? "text-emerald-600" : "text-slate-500")}>
              {ctaPhase === "confirm" ? formatPrice(totalCharge) : formatPrice(totalBeforeShipping)}
            </span>
          )}
          {loading && <div className="w-3.5 h-3.5 border-2 border-slate-200 border-t-slate-600 rounded-full animate-spin" />}
          {hasNewChanges && (isExpanded ? <ChevronDown size={14} className="text-slate-400" /> : <ChevronUp size={14} className="text-slate-400" />)}
        </div>
      </button>

      {isExpanded && hasNewChanges && (
        <div className="px-4 pb-3 border-t border-slate-100 animate-expandDown">
          <div className="flex items-center justify-between py-2 text-xs">
            <span className="text-slate-500">Delivery #{(editState?.deliveryIndex || 0) + 1} · Original</span>
            <span className="font-medium text-slate-600">{formatPrice(editState?.timelineEntry?.total || 0)}</span>
          </div>
          {(editState?.productSwap || editState?.bundleSwaps) && (
            <div className="py-2 border-t border-slate-100">
              {editState.productSwap && (
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 min-w-0"><ArrowLeftRight size={10} className="text-blue-500 shrink-0" /><span className="text-slate-700 truncate">{editState.productSwap.title}</span><span className="text-[10px] text-slate-400 shrink-0">×{editState.productSwap.quantity || 1}</span></div>
                  <span className={cn("font-medium shrink-0 ml-2", calcResult?.swapDiff > 0 ? "text-emerald-600" : calcResult?.swapDiff < 0 ? "text-red-600" : "text-slate-500")}>{formatPriceSigned(calcResult?.swapDiff || 0)}</span>
                </div>
              )}
              {editState.bundleSwaps && Object.entries(editState.bundleSwaps).map(([idx, swap]) => (
                <div key={idx} className="flex items-center justify-between text-xs mt-1">
                  <div className="flex items-center gap-1.5 min-w-0"><ArrowLeftRight size={10} className="text-blue-500 shrink-0" /><span className="text-slate-700 truncate">{swap.title}</span><span className="text-[10px] text-slate-400 shrink-0">×{swap.quantity || 1}</span></div>
                  <span className={cn("font-medium shrink-0 ml-2", (swap.price - swap.originalProduct?.price) > 0 ? "text-emerald-600" : "text-red-600")}>{formatPriceSigned((swap.price || 0) - (swap.originalProduct?.price || 0))}</span>
                </div>
              ))}
            </div>
          )}
          {editState?.additionalProducts?.length > 0 && (
            <div className="py-2 border-t border-slate-100">
              {editState.additionalProducts.map((p, i) => (
                <div key={i} className="flex items-center justify-between text-xs mt-1 first:mt-0">
                  <div className="flex items-center gap-1.5 min-w-0"><Plus size={10} className="text-emerald-500 shrink-0" /><span className="text-slate-700 truncate">{p.title}</span><span className="text-[10px] text-slate-400 shrink-0">×{p.quantity || 1}</span></div>
                  <span className="font-medium text-slate-900 shrink-0 ml-2">{formatPrice((p.price || 0) * (p.quantity || 1))}</span>
                </div>
              ))}
            </div>
          )}
          {editState?.reschedule && (
            <div className="py-2 border-t border-slate-100">
              <div className="flex items-center gap-1.5 text-xs"><Calendar size={10} className="text-amber-500 shrink-0" /><span className="text-slate-700">{formatDate(editState.reschedule.originalDate)} → {formatDate(editState.reschedule.newDate)}</span></div>
            </div>
          )}
          {/* Shipping & Tax delta line items */}
          {ctaPhase !== "review" && calcResult && (
            <div className="py-2 border-t border-slate-100">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5"><Truck size={10} className="text-slate-400 shrink-0" /><span className="text-slate-700">Shipping</span></div>
                <span className={cn("font-medium shrink-0", calcResult.shippingDiff > 0 ? "text-emerald-600" : calcResult.shippingDiff < 0 ? "text-red-600" : "text-slate-500")}>{formatPriceSigned(calcResult.shippingDiff || 0)}</span>
              </div>
              <div className="flex items-center justify-between text-xs mt-1">
                <div className="flex items-center gap-1.5"><span className="w-[10px] text-center text-slate-400 text-[10px] shrink-0">%</span><span className="text-slate-700">Tax</span></div>
                <span className={cn("font-medium shrink-0", calcResult.taxDiff > 0 ? "text-emerald-600" : calcResult.taxDiff < 0 ? "text-red-600" : "text-slate-500")}>{formatPriceSigned(calcResult.taxDiff || 0)}</span>
              </div>
            </div>
          )}
          {ctaPhase !== "review" && (
            <div className={cn("mt-2 rounded-xl border transition-all bg-slate-50", shippingPulse ? "animate-pulseBorder" : "border-slate-200")}>
              <div className="p-3">
                <div className="flex items-center gap-1.5 mb-2.5">
                  <div className="w-5 h-5 rounded-full bg-slate-900 flex items-center justify-center"><Truck size={10} className="text-white" /></div>
                  <span className="text-xs font-semibold text-slate-800">Choose Shipping</span>
                  {!selectedShipping && <span className="text-[10px] text-amber-600 font-semibold ml-auto bg-amber-50 px-1.5 py-0.5 rounded-full">Required</span>}
                </div>
                <div className="flex flex-col gap-1.5">
                  {SHIPPING_RATES.map(rate => (
                    <label key={rate.code} className={cn("flex items-center gap-2.5 p-2.5 rounded-xl cursor-pointer transition-all text-xs bg-white",
                      selectedShipping?.code === rate.code ? "border-2 border-slate-900 shadow-sm" : "border border-slate-200")}>
                      <input type="radio" name="edit-shipping" checked={selectedShipping?.code === rate.code} onChange={() => handleShippingSelect(rate)} className="accent-slate-900" />
                      <div className="flex-1"><span className="text-slate-800 font-medium">{rate.title}</span><span className="text-slate-400 ml-1.5">{rate.estimatedDays}</span></div>
                      <span className="font-semibold text-slate-900">{formatPrice(rate.price)}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
          {ctaPhase === "confirm" && selectedShipping && (
            <div className="pt-2 mt-1 border-t border-slate-300">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">{totalCharge >= 0 ? "Total Due" : "Credit Applied"}</span>
                <span className={cn("text-sm font-bold", totalCharge > 0 ? "text-slate-900" : totalCharge < 0 ? "text-emerald-600" : "text-slate-500")}>{formatPrice(totalCharge)}</span>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="px-4 py-2.5 border-t border-slate-100">
        {!hasNewChanges ? (
          <button disabled className="w-full py-2.5 text-sm font-medium rounded-xl bg-slate-100 text-slate-400 cursor-not-allowed">Make Changes to Edit</button>
        ) : ctaPhase === "review" ? (
          <button onClick={handleReviewChanges} disabled={loading}
            className="w-full py-2.5 text-sm font-medium rounded-xl bg-slate-900 text-white hover:bg-slate-800 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
            {loading ? "Calculating..." : <><span>Review Changes</span><span className="text-slate-400 text-xs">({changeCount})</span></>}
          </button>
        ) : ctaPhase === "shipping" ? (
          <button disabled className="w-full py-2.5 text-sm font-medium rounded-xl bg-slate-200 text-slate-500 cursor-not-allowed flex items-center justify-center gap-2">
            <Truck size={14} /> Select Shipping to Continue
          </button>
        ) : totalCharge > 0 ? (
          <button onClick={() => onCheckout?.(editState, { ...calcResult, shippingRate: selectedShipping })} disabled={loading}
            className="w-full py-2.5 text-sm font-medium rounded-xl bg-slate-900 text-white hover:bg-slate-800 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
            <ShoppingCart size={14} />
            {loading ? "Calculating..." : `Add to Cart · ${formatPrice(totalCharge)}`}
          </button>
        ) : (
          <button onClick={() => onSaveChanges?.(editState, { ...calcResult, shippingRate: selectedShipping })} disabled={loading}
            className="w-full py-2.5 text-sm font-medium rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 transition-colors disabled:opacity-50">
            {loading ? "Calculating..." : "Save Changes"}
          </button>
        )}
      </div>
    </div>
  );
};

// ============================================================
// PORTAL CART
// ============================================================

const PortalCart = ({ isOpen, onClose, items, onRemoveItem, onUpdateQuantity, onClearEdit }) => {
  const deliveryEdits = items.filter(i => i.type === "delivery_edit");
  const onetimeSingles = items.filter(i => i.type === "onetime_single");
  const subSingles = items.filter(i => i.type === "subscription_single");
  const onetimeBundles = items.filter(i => i.type === "onetime_bundle");
  const subBundles = items.filter(i => i.type === "subscription_bundle");
  const newPurchases = [...onetimeSingles, ...subSingles, ...onetimeBundles, ...subBundles];

  const total = items.reduce((sum, i) => {
    if (i.type === "delivery_edit") return sum + (i.totalCharge || 0);
    if (i.subscriptionPlan?.totalPrice) return sum + i.subscriptionPlan.totalPrice;
    return sum + ((i.price || 0) * (i.quantity || 1));
  }, 0);

  return (
    <Overlay isOpen={isOpen} onClose={onClose}>
      <DrawerHeader title="Your Cart" onClose={onClose}
        rightContent={<span className="text-xs text-slate-500">{items.length} item{items.length !== 1 ? "s" : ""}</span>} />
      {items.length === 0 ? (
        <EmptyState icon={ShoppingCart} title="Your cart is empty" description="Browse products or edit deliveries to add items"
          action={<button onClick={onClose} className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-xl hover:bg-slate-800">Continue Shopping</button>} />
      ) : (
        <>
          <div className="flex-1 overflow-y-auto">
            {/* Delivery Edits Section */}
            {deliveryEdits.length > 0 && (
              <div className="px-5 py-4">
                <div className="flex items-center gap-2 mb-4"><Edit3 size={14} className="text-blue-600" /><span className="text-sm font-medium text-slate-800">Delivery Edits</span><span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded-full font-medium">{deliveryEdits.length}</span></div>
                <div className="flex flex-col gap-4">
                  {deliveryEdits.map(item => (
                    <div key={item.id} className="rounded-xl overflow-hidden border border-slate-200">
                      <div className="bg-slate-50 px-3 py-2.5 border-b border-slate-200 flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-slate-800 text-white flex items-center justify-center shrink-0"><span className="text-[10px] font-bold">#{item.deliveryNumber}</span></div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-800">Delivery #{item.deliveryNumber}</p>
                          <p className="text-[10px] text-slate-500">{formatDate(item.deliveryDate)}</p>
                        </div>
                        <button onClick={() => onClearEdit?.(item)} className="p-1.5 rounded-md hover:bg-red-50 transition-colors shrink-0"><Trash2 size={14} className="text-red-400" /></button>
                      </div>
                      {item.swaps?.length > 0 && (
                        <div className="px-3 py-2.5 border-b border-slate-100">
                          <p className="text-[10px] font-medium text-slate-600 uppercase tracking-wider mb-2">Swaps</p>
                          {item.swaps.map((swap, idx) => (
                            <div key={idx} className="flex items-center gap-2 mt-1 first:mt-0">
                              <div className="flex-1 text-xs min-w-0"><p className="text-slate-700 font-medium truncate">{swap.originalTitle}</p></div>
                              <ArrowRight size={10} className="text-slate-400 shrink-0" />
                              <div className="flex-1 text-xs min-w-0"><p className="text-slate-700 font-medium truncate">{swap.newTitle}</p></div>
                              <span className={cn("text-xs font-medium shrink-0", swap.priceDiff > 0 ? "text-red-600" : "text-emerald-600")}>{formatPriceSigned(swap.priceDiff)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {item.adds?.length > 0 && (
                        <div className="px-3 py-2.5 border-b border-slate-100">
                          <p className="text-[10px] font-medium text-slate-600 uppercase tracking-wider mb-2">Added</p>
                          {item.adds.map((add, idx) => (
                            <div key={idx} className="flex items-center justify-between text-xs mt-1 first:mt-0">
                              <span className="text-slate-700 truncate">{add.title} ×{add.quantity}</span>
                              <span className="font-medium text-slate-900 shrink-0 ml-2">{formatPrice(add.price * add.quantity)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {item.reschedule && (
                        <div className="px-3 py-2 bg-amber-50/30 border-b border-slate-100">
                          <div className="flex items-center gap-1.5 text-xs"><Calendar size={10} className="text-amber-600" /><span className="text-amber-900 font-medium">{formatDate(item.reschedule.originalDate)} → {formatDate(item.reschedule.newDate)}</span></div>
                        </div>
                      )}
                      <div className="px-3 py-2.5 bg-slate-50">
                        {item.shippingRate && <div className="flex items-center justify-between text-xs mb-2"><span className="text-slate-600"><Truck size={10} className="inline mr-1" />Shipping & Tax</span><span className="font-medium">{formatPrice(item.shippingRate.price)} + {formatPrice(item.shippingRate.tax || 2.40)}</span></div>}
                        <div className="flex items-center justify-between border-t border-slate-200 pt-2"><span className="text-xs font-semibold text-slate-700">Subtotal</span><span className="text-sm font-bold text-slate-900">{formatPrice(item.totalCharge)}</span></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* New Purchases Section */}
            {newPurchases.length > 0 && (
              <div className={cn("px-5 py-4", deliveryEdits.length > 0 && "border-t border-slate-200")}>
                <div className="flex items-center gap-2 mb-4">
                  <ShoppingCart size={14} className="text-slate-600" />
                  <span className="text-sm font-medium text-slate-800">New Purchases</span>
                  <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full font-medium">{newPurchases.length}</span>
                </div>
                <div className="flex flex-col gap-3">
                  {newPurchases.map(item => {
                    const isSubscription = item.type === "subscription_single" || item.type === "subscription_bundle";
                    const isBundle = item.type === "onetime_bundle" || item.type === "subscription_bundle";
                    const plan = item.subscriptionPlan;
                    const isPrepaid = plan?.type === "prepaid";
                    const itemPrice = isSubscription && plan?.totalPrice ? plan.totalPrice : (item.price || 0) * (item.quantity || 1);

                    return (
                      <div key={item.id} className="rounded-xl overflow-hidden border border-slate-200">
                        {/* Main product row */}
                        <div className="px-3 py-2.5 flex items-center gap-3">
                          <img src={item.image} alt="" className="w-12 h-12 rounded-lg object-cover bg-slate-100 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <p className="text-xs font-medium text-slate-900 truncate">{item.title}</p>
                              {isSubscription && (
                                <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-semibold border shrink-0",
                                  isPrepaid ? "bg-purple-50 text-purple-700 border-purple-200" : "bg-teal-50 text-teal-700 border-teal-200")}>
                                  <Zap size={7} />
                                  {isPrepaid ? "Prepaid" : "PAYG"}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-500">
                              {item.variant && item.variant !== "Default" && `${item.variant} · `}
                              {isBundle ? `${item.products?.length || 0} items` : `Qty: ${item.quantity || 1}`}
                            </p>
                            {!isSubscription && !isBundle && (
                              <span className="inline-block mt-1 text-[9px] font-medium bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">One-time Purchase</span>
                            )}
                            {isBundle && !isSubscription && (
                              <span className="inline-block mt-1 text-[9px] font-medium bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">One-time Bundle</span>
                            )}
                          </div>
                          {!isSubscription && <div className="text-right shrink-0"><p className="text-sm font-bold text-slate-900">{formatPrice(itemPrice)}</p></div>}
                          <button onClick={() => onRemoveItem?.(item.id)} className="p-1.5 rounded-md hover:bg-red-50 shrink-0"><Trash2 size={14} className="text-slate-400" /></button>
                        </div>

                        {/* Bundle contents — expandable product list */}
                        {isBundle && item.products?.length > 0 && (
                          <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/50">
                            <p className="text-[10px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">Bundle Contents</p>
                            {item.products.map((p, i) => (
                              <div key={i} className="flex items-center justify-between text-xs py-0.5">
                                <div className="flex-1 min-w-0">
                                  <span className="text-slate-700">{p.title}</span>
                                  {p.variant && p.variant !== "Default" && <span className="text-slate-400 ml-1">· {p.variant}</span>}
                                  {p.quantity > 1 && <span className="text-slate-400 ml-1">×{p.quantity}</span>}
                                </div>
                                <span className="text-slate-600 font-medium shrink-0 ml-2">{formatPrice(p.price * (p.quantity || 1))}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Subscription plan details */}
                        {isSubscription && plan && (
                          <div className={cn("px-3 py-2 border-t", isPrepaid ? "bg-purple-50/40 border-purple-100" : "bg-teal-50/40 border-teal-100")}>
                            <div className="flex items-center justify-between text-[10px]">
                              <span className={isPrepaid ? "text-purple-700" : "text-teal-700"}>{plan.label}</span>
                              <span className={isPrepaid ? "text-purple-700" : "text-teal-700"}>
                                {plan.interval && `Every ${plan.intervalCount} ${plan.interval}`}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs mt-1.5">
                              <span className="text-slate-600">
                                {formatPrice(plan.pricePerDelivery)}/delivery
                                {plan.totalCycles ? ` × ${plan.totalCycles}` : ""}
                              </span>
                              <span className="font-bold text-slate-900">
                                {plan.totalPrice ? formatPrice(plan.totalPrice) : formatPrice(plan.pricePerDelivery)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="px-5 py-4 border-t border-slate-200 bg-white shrink-0">
            <div className="flex items-center justify-between mb-3"><span className="text-sm font-medium text-slate-600">Total</span><span className="text-base font-bold text-slate-900">{formatPrice(total)}</span></div>
            <button className="w-full py-3 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 transition-colors mb-2">Checkout · {formatPrice(total)}</button>
            <button onClick={onClose} className="w-full py-2 text-sm font-medium text-slate-600 hover:text-slate-800 transition-colors">Continue Shopping</button>
          </div>
        </>
      )}
    </Overlay>
  );
};

// ============================================================
// EDIT DELIVERY DRAWER
// ============================================================

const EditDeliveryDrawer = ({ isOpen, onClose, subscription, deliveryIndex, onCartAdd, initialTab }) => {
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(initialTab || "swap");

  const [editState, setEditState] = useState({
    subscriptionId: subscription?.id, subscriptionType: subscription?.type,
    deliveryIndex: deliveryIndex || 1, timelineEntry: subscription?.timeline?.[deliveryIndex || 1],
    productSwap: null, bundleSwaps: null, additionalProducts: null, reschedule: null,
  });

  useEffect(() => {
    if (isOpen) {
      setEditState({
        subscriptionId: subscription?.id, subscriptionType: subscription?.type,
        deliveryIndex: deliveryIndex || 1, timelineEntry: subscription?.timeline?.[deliveryIndex || 1],
        productSwap: null, bundleSwaps: null, additionalProducts: null, reschedule: null,
      });
      setActiveTab(initialTab || "swap");
    }
  }, [isOpen, subscription, deliveryIndex, initialTab]);

  const handleSwapChanged = (data) => setEditState(prev => ({ ...prev, ...data }));
  const handleAddChanged = (products) => setEditState(prev => ({ ...prev, additionalProducts: products }));
  const handleRescheduleChanged = (reschedule) => setEditState(prev => ({ ...prev, reschedule }));

  const handleCheckout = (es, calcResult) => {
    const timelineEntry = es.timelineEntry;
    const deliveryItem = {
      id: `edit-${Date.now()}`, type: "delivery_edit",
      deliveryNumber: (es.deliveryIndex || 0) + 1, deliveryDate: timelineEntry?.date || "2026-04-01",
      subscriptionTitle: subscription?.product?.title || "Unknown",
      shippingRate: calcResult?.shippingRate || null,
      swaps: es.bundleSwaps ? Object.entries(es.bundleSwaps).map(([_, swap]) => ({
        originalTitle: swap.originalProduct?.title || "", originalPrice: swap.originalProduct?.price || 0,
        newTitle: swap.title || "", newPrice: swap.price || 0, priceDiff: (swap.price || 0) - (swap.originalProduct?.price || 0),
      })) : [],
      adds: es.additionalProducts ? es.additionalProducts.map(p => ({ title: p.title || "", price: p.price || 0, quantity: p.quantity || 1, image: p.image || "" })) : [],
      reschedule: es.reschedule ? { originalDate: es.reschedule.originalDate, newDate: es.reschedule.newDate, mode: es.reschedule.mode, deltaDescription: es.reschedule.deltaDescription } : null,
      totalCharge: calcResult?.totalCharge || 0,
    };
    onCartAdd?.(deliveryItem);
    onClose();
  };

  const handleSaveChanges = async () => { setLoading(true); await sleep(1000); setLoading(false); onClose(); };

  const timelineEntry = editState.timelineEntry;
  const swapCount = editState.productSwap ? 1 : editState.bundleSwaps ? Object.keys(editState.bundleSwaps).length : 0;
  const addCount = editState.additionalProducts?.length || 0;
  const hasReschedule = !!editState.reschedule;
  const tabs = [
    { key: "swap", label: "Swap", badge: swapCount },
    { key: "add", label: "Add", badge: addCount },
    { key: "reschedule", label: "Reschedule", badge: hasReschedule ? 1 : 0 },
  ];

  return (
    <Overlay isOpen={isOpen} onClose={onClose}>
      <DrawerHeader title={`Edit Delivery #${(editState.deliveryIndex || 0) + 1}`} onClose={onClose} />
      {loading ? <LoadingSpinner text="Saving changes..." /> : (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="flex items-center gap-2.5 px-4 py-2.5 bg-slate-50 border-b border-slate-100 shrink-0">
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-slate-800 truncate">{subscription?.product?.title}</p>
              <p className="text-[10px] text-slate-500">{subscription?.timeline?.length || 0} deliveries</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-xs font-semibold text-slate-700">{formatPrice(timelineEntry?.total || 0)}</p>
              <StatusBadge status={timelineEntry?.status || "scheduled"} />
            </div>
          </div>
          <TabBar tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />
          <div className="flex-1 overflow-y-auto min-h-0">
            {activeTab === "swap" && <PortalSwapTab timelineEntry={timelineEntry} subscriptionType={subscription?.type} currency="USD" onSwapChanged={handleSwapChanged} initialSwaps={editState.bundleSwaps || {}} />}
            {activeTab === "add" && <PortalAddTab currency="USD" onAddChanged={handleAddChanged} initialAdded={editState.additionalProducts || []} />}
            {activeTab === "reschedule" && <PortalRescheduleTab timelineEntry={timelineEntry} onRescheduleChanged={handleRescheduleChanged} initialReschedule={editState.reschedule} />}
          </div>
          <PortalEditSummary editState={editState} onCheckout={handleCheckout} onSaveChanges={handleSaveChanges} />
        </div>
      )}
    </Overlay>
  );
};

// ============================================================
// FULL CART VIEW (Dev Reference)
// ============================================================

const FULL_CART_MOCK = {
  deliveryEdit: { id: "fc-de-1", type: "delivery_edit", subscriptionTitle: "Glow Essentials Bundle", deliveryNumber: 2, deliveryDate: "2026-04-15",
    swaps: [{ originalTitle: "Vitamin C Serum", originalPrice: 29.99, newTitle: "Retinol Night Serum", newPrice: 38.99, priceDiff: 9.00 }],
    adds: [{ title: "Niacinamide Toner", variant: "200ml", price: 18.99, quantity: 1 }],
    reschedule: { originalDate: "2026-04-15", newDate: "2026-04-22", mode: "this_order", deltaDescription: "+7 days" },
    shippingRate: { title: "Express", code: "express", price: 9.99 }, totalCharge: 37.98 },
  onetimeSingle: { id: "fc-os-1", type: "onetime_single", title: "AHA Exfoliating Peel", variant: "50ml", price: 32.99, quantity: 1, image: PRODUCT_IMAGES["AHA"] },
  subscriptionSingle: { id: "fc-ss-1", type: "subscription_single", title: "Vitamin C Serum", variant: "30ml", price: 29.99, quantity: 1, image: PRODUCT_IMAGES["Vit C"],
    subscriptionPlan: { type: "prepaid", label: "Prepaid · 6 months", intervalCount: 1, interval: "month", totalCycles: 6, pricePerDelivery: 29.99, totalPrice: 179.94 } },
  onetimeBundle: { id: "fc-ob-1", type: "onetime_bundle", title: "Summer Glow Kit", price: 79.97, quantity: 1, image: PRODUCT_IMAGES["SGK"],
    products: [{ title: "Vitamin C Serum", variant: "30ml", price: 29.99, quantity: 1 }, { title: "SPF 50 Sunscreen", variant: "Default", price: 24.99, quantity: 1 }, { title: "Aloe Vera Gel", variant: "100ml", price: 14.99, quantity: 1 }] },
  subscriptionBundle: { id: "fc-sb-1", type: "subscription_bundle", title: "Glow Essentials Bundle", price: 89.97, quantity: 1, image: PRODUCT_IMAGES["GEB"],
    products: [{ title: "Vitamin C Serum", variant: "30ml", price: 29.99, quantity: 1 }, { title: "HA Moisturizer", variant: "Normal", price: 34.99, quantity: 1 }, { title: "SPF 50 Sunscreen", variant: "Default", price: 24.99, quantity: 1 }],
    subscriptionPlan: { type: "pay_as_you_go", label: "Pay As You Go · Monthly", intervalCount: 1, interval: "month", totalCycles: null, pricePerDelivery: 89.97, totalPrice: null } },
};

const SubscriptionBadge = ({ plan }) => {
  const isPrepaid = plan.type === "prepaid";
  return (
    <div className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border", isPrepaid ? "bg-purple-50 text-purple-700 border-purple-200" : "bg-teal-50 text-teal-700 border-teal-200")}>
      <Zap size={8} />{isPrepaid ? "Prepaid" : "Pay As You Go"}
    </div>
  );
};

const ProductLineItem = ({ title, variant, price, quantity }) => (
  <div className="flex items-center justify-between text-xs py-1">
    <div className="flex-1 min-w-0"><span className="text-slate-700">{title}</span>{variant && variant !== "Default" && <span className="text-slate-400 ml-1">· {variant}</span>}{quantity > 1 && <span className="text-slate-400 ml-1">×{quantity}</span>}</div>
    <span className="text-slate-600 font-medium shrink-0 ml-2">{formatPrice(price * (quantity || 1))}</span>
  </div>
);

const FullCartDrawer = ({ isOpen, onClose }) => {
  const data = FULL_CART_MOCK;
  const grandTotal = data.deliveryEdit.totalCharge + data.onetimeSingle.price + data.subscriptionSingle.subscriptionPlan.totalPrice + data.onetimeBundle.price + data.subscriptionBundle.price;
  return (
    <Overlay isOpen={isOpen} onClose={onClose}>
      <DrawerHeader title="Full Cart View" onClose={onClose} rightContent={<span className="text-xs text-slate-500">5 items · Dev Ref</span>} />
      <div className="flex-1 overflow-y-auto">
        <div className="px-5 py-4">
          <div className="flex items-center gap-2 mb-3"><Edit3 size={14} className="text-blue-600" /><span className="text-sm font-medium text-slate-800">Delivery Edits</span></div>
          <div className="rounded-xl overflow-hidden border border-slate-200">
            <div className="bg-slate-50 px-3 py-2.5 border-b border-slate-200 flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-slate-800 text-white flex items-center justify-center"><span className="text-[10px] font-bold">#{data.deliveryEdit.deliveryNumber}</span></div>
              <div className="flex-1"><p className="text-xs font-semibold text-slate-800">Delivery #{data.deliveryEdit.deliveryNumber}</p><p className="text-[10px] text-slate-500">{formatDate(data.deliveryEdit.deliveryDate)}</p></div>
            </div>
            <div className="px-3 py-2.5 border-b border-slate-100"><p className="text-[10px] font-medium text-slate-600 uppercase mb-1">Swaps</p>{data.deliveryEdit.swaps.map((s,i) => <div key={i} className="flex items-center gap-2 text-xs"><span className="flex-1 truncate">{s.originalTitle}</span><ArrowRight size={10} className="text-slate-400" /><span className="flex-1 truncate">{s.newTitle}</span><span className={cn("font-medium", s.priceDiff > 0 ? "text-red-600" : "text-emerald-600")}>{formatPriceSigned(s.priceDiff)}</span></div>)}</div>
            <div className="px-3 py-2.5 border-b border-slate-100"><p className="text-[10px] font-medium text-slate-600 uppercase mb-1">Added</p>{data.deliveryEdit.adds.map((a,i) => <div key={i} className="flex justify-between text-xs"><span>{a.title}</span><span className="font-medium">{formatPrice(a.price)}</span></div>)}</div>
            <div className="px-3 py-2 bg-amber-50/30 border-b border-slate-100"><div className="flex items-center gap-1.5 text-xs"><Calendar size={10} className="text-amber-600" /><span className="text-amber-900 font-medium">{formatDate(data.deliveryEdit.reschedule.originalDate)} → {formatDate(data.deliveryEdit.reschedule.newDate)}</span></div></div>
            <div className="px-3 py-2.5 bg-slate-50"><div className="flex justify-between"><span className="text-xs font-semibold">Subtotal</span><span className="text-sm font-bold">{formatPrice(data.deliveryEdit.totalCharge)}</span></div></div>
          </div>
        </div>
        <div className="px-5 py-4 border-t border-slate-200">
          <div className="flex items-center gap-2 mb-4"><ShoppingCart size={14} /><span className="text-sm font-medium">New Purchases</span></div>
          <div className="flex flex-col gap-3">
            <div className="rounded-xl border border-slate-200 px-3 py-2.5 flex items-center gap-3">
              <img src={data.onetimeSingle.image} alt="" className="w-12 h-12 rounded-lg bg-slate-100" />
              <div className="flex-1"><p className="text-xs font-medium">{data.onetimeSingle.title}</p><span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">One-time</span></div>
              <span className="text-sm font-bold">{formatPrice(data.onetimeSingle.price)}</span>
            </div>
            <div className="rounded-xl border border-slate-200">
              <div className="px-3 py-2.5 flex items-center gap-3">
                <img src={data.subscriptionSingle.image} alt="" className="w-12 h-12 rounded-lg bg-slate-100" />
                <div className="flex-1"><p className="text-xs font-medium">{data.subscriptionSingle.title}</p><SubscriptionBadge plan={data.subscriptionSingle.subscriptionPlan} /></div>
              </div>
              <div className="px-3 py-2 bg-purple-50/40 border-t border-purple-100"><div className="flex justify-between text-xs"><span className="text-slate-600">{formatPrice(data.subscriptionSingle.subscriptionPlan.pricePerDelivery)}/delivery × {data.subscriptionSingle.subscriptionPlan.totalCycles}</span><span className="font-bold">{formatPrice(data.subscriptionSingle.subscriptionPlan.totalPrice)}</span></div></div>
            </div>
            <div className="rounded-xl border border-slate-200">
              <div className="px-3 py-2.5 flex items-center gap-3">
                <img src={data.onetimeBundle.image} alt="" className="w-12 h-12 rounded-lg bg-slate-100" />
                <div className="flex-1"><p className="text-xs font-medium">{data.onetimeBundle.title}</p><span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">One-time Bundle</span></div>
                <span className="text-sm font-bold">{formatPrice(data.onetimeBundle.price)}</span>
              </div>
              <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/50"><p className="text-[10px] font-medium text-slate-500 uppercase mb-1">Contents</p>{data.onetimeBundle.products.map((p,i) => <ProductLineItem key={i} {...p} />)}</div>
            </div>
            <div className="rounded-xl border border-slate-200">
              <div className="px-3 py-2.5 flex items-center gap-3">
                <img src={data.subscriptionBundle.image} alt="" className="w-12 h-12 rounded-lg bg-slate-100" />
                <div className="flex-1"><p className="text-xs font-medium">{data.subscriptionBundle.title}</p><SubscriptionBadge plan={data.subscriptionBundle.subscriptionPlan} /></div>
              </div>
              <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/50"><p className="text-[10px] font-medium text-slate-500 uppercase mb-1">Contents</p>{data.subscriptionBundle.products.map((p,i) => <ProductLineItem key={i} {...p} />)}</div>
              <div className="px-3 py-2 bg-teal-50/40 border-t border-teal-100"><div className="flex justify-between text-xs"><span className="text-teal-700">{data.subscriptionBundle.subscriptionPlan.label}</span><span className="font-bold">{formatPrice(data.subscriptionBundle.price)}</span></div></div>
            </div>
          </div>
        </div>
      </div>
      <div className="px-5 py-4 border-t border-slate-200 bg-white shrink-0">
        <div className="flex justify-between mb-3"><span className="text-sm font-medium text-slate-600">Grand Total</span><span className="text-base font-bold">{formatPrice(grandTotal)}</span></div>
        <button className="w-full py-3 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 mb-2">Checkout · {formatPrice(grandTotal)}</button>
        <button onClick={onClose} className="w-full py-2 text-sm font-medium text-slate-600 hover:text-slate-800">Close</button>
      </div>
    </Overlay>
  );
};

// ════════════════════════════════════════════════════════════
// PORTAL PAGE COMPONENTS
// ════════════════════════════════════════════════════════════

// ============================================================
// ANNOUNCEMENT BAR
// ============================================================
const AnnouncementBar = () => (
  <div className="bg-slate-900 text-white py-2.5 px-4 flex items-center justify-center gap-3 text-xs font-medium shrink-0">
    <ChevronLeft size={14} className="text-slate-400 cursor-pointer hover:text-white" />
    <span>CUSTOMER PORTAL ANNOUNCEMENT BAR</span>
    <ChevronRight size={14} className="text-slate-400 cursor-pointer hover:text-white" />
  </div>
);

// ============================================================
// PORTAL HEADER
// ============================================================
const PortalHeader = ({ onCartClick, cartCount, onProfileClick }) => (
  <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shrink-0">
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
      <button className="hidden sm:block px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors">
        GO TO SHOP
      </button>
      <button className="sm:hidden p-2 rounded-lg hover:bg-slate-100">
        <Globe size={18} className="text-slate-600" />
      </button>
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 bg-gradient-to-br from-green-400 to-emerald-600 rounded-md flex items-center justify-center">
          <Zap size={14} className="text-white" />
        </div>
        <span className="text-base font-bold text-slate-900">StackBack</span>
      </div>
      <div className="flex items-center gap-4">
        <button onClick={onProfileClick} className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors">
          <span className="hidden sm:inline">PROFILE</span> <User size={16} />
        </button>
        <button onClick={onCartClick} className="relative flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors">
          <span className="hidden sm:inline">CART</span> <ShoppingCart size={16} />
          {cartCount > 0 && (
            <span className="absolute -top-2 -right-3 w-4 h-4 bg-slate-900 text-white text-[9px] font-bold rounded-full flex items-center justify-center">{cartCount}</span>
          )}
        </button>
      </div>
    </div>
  </header>
);

// ============================================================
// LEFT SIDEBAR NAVIGATION
// ============================================================
const LeftSidebar = ({ activeNav, onNavChange, onNewSubscription, onNewBundle }) => {
  const navItems = [
    { key: "subscriptions", label: "Your Subscriptions", icon: Package },
    { key: "onetime_bundles", label: "One-time Bundles", icon: Layers },
    { key: "all_orders", label: "All Orders", icon: Clock },
  ];
  const ctaItems = [
    { key: "new_subscription", label: "New Subscription", action: onNewSubscription },
    { key: "new_bundle", label: "New Bundle", action: onNewBundle },
  ];
  return (
    <div className="hidden md:block w-44 shrink-0">
      <h3 className="text-sm font-bold text-slate-900 mb-1">CUSTOMER PORTAL</h3>
      <p className="text-xs text-slate-500 mb-4">Manage your subscriptions and orders</p>
      <nav className="flex flex-col gap-1">
        {navItems.map(item => (
          <button key={item.key} onClick={() => onNavChange(item.key)}
            className={cn(
              "flex items-center justify-between px-3 py-2.5 rounded-lg text-left text-sm font-medium transition-all",
              activeNav === item.key ? "bg-lime-300 text-slate-900" : "text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            )}>
            <span>{item.label}</span>
            <ChevronRight size={14} />
          </button>
        ))}
      </nav>
      <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col gap-2">
        {ctaItems.map(item => (
          <button key={item.key} onClick={item.action}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800 transition-all shadow-sm">
            <Plus size={14} strokeWidth={2.5} />
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

// ============================================================
// WELCOME BANNER
// ============================================================
const WelcomeBanner = ({ customerName, email, subscriptionCount }) => (
  <>
    {/* ── Desktop: full banner with greeting + stat chips ── */}
    <div className="hidden md:block bg-lime-100 rounded-xl p-6 mb-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 mb-1">Hey {customerName}! Welcome Back,</h2>
          <p className="text-sm text-slate-600">Manage your subscriptions and scheduled deliveries below.</p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-2 bg-white/70 backdrop-blur-sm rounded-lg px-3 py-2 border border-lime-200">
            <Mail size={13} className="text-slate-500" />
            <span className="text-xs font-medium text-slate-700">{email}</span>
          </div>
          <div className="flex items-center gap-2 bg-white/70 backdrop-blur-sm rounded-lg px-3 py-2 border border-lime-200">
            <Package size={13} className="text-emerald-600" />
            <span className="text-xs font-medium text-slate-700">{subscriptionCount} Active</span>
          </div>
        </div>
      </div>
    </div>

    {/* ── Mobile: compact greeting + inline active count ── */}
    <div className="md:hidden bg-lime-100 rounded-xl px-4 py-3 mb-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900">Welcome Back, {customerName}!</h2>
          <p className="text-[11px] text-slate-500 truncate mt-0.5">{email}</p>
        </div>
        <span className="flex items-center gap-1.5 bg-white/70 rounded-full px-2.5 py-1 border border-lime-200 shrink-0">
          <Package size={11} className="text-emerald-600" />
          <span className="text-[11px] font-semibold text-slate-700">{subscriptionCount} Active</span>
        </span>
      </div>
    </div>
  </>
);

// ============================================================
// SUBSCRIPTION LIST CARD (with tags + product carousel)
// ============================================================
const SubscriptionListCard = ({ sub, onViewDetails }) => {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const hasCarousel = sub.products.length > 2;

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
  }, []);

  useEffect(() => { if (hasCarousel) setTimeout(checkScroll, 100); }, [hasCarousel, checkScroll]);

  const scroll = (dir) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 260, behavior: "smooth" });
    setTimeout(checkScroll, 350);
  };

  const ProductItem = ({ product }) => (
    <div className={cn("flex items-center gap-3 p-3 bg-slate-50 rounded-xl", hasCarousel ? "min-w-[280px] w-[280px] shrink-0" : "")}>
      <img src={product.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-white shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-slate-900 line-clamp-2 mb-0.5">{product.title}</p>
        {product.variant && <p className="text-[10px] text-slate-500 line-clamp-1">{product.variant}</p>}
        {product.qty > 0 && <p className="text-[10px] text-slate-500">Qty : {product.qty}</p>}
        <div className="flex items-center gap-1.5 mt-1">
          <span className="text-[10px] text-slate-400 line-through">₹{product.originalPrice.toFixed(2)}</span>
          <span className="text-xs font-bold text-slate-900">₹{product.price.toFixed(2)}</span>
          {product.discount && <span className="text-[9px] font-bold bg-yellow-100 text-yellow-800 px-1.5 py-0.5 rounded">{product.discount}% Off</span>}
        </div>
      </div>
    </div>
  );

  // Determine accent color from primary status
  const hasPaymentIssue = sub.statuses.some(s => ["payment_pending", "payment_due", "upcoming_payment"].includes(s));
  const isPaused = sub.statuses.includes("paused");
  const isComplete = sub.statuses.includes("complete");
  const isCancelled = sub.statuses.includes("cancelled");
  const accentColor = hasPaymentIssue ? "border-amber-400" : isPaused ? "border-orange-300" : isCancelled ? "border-red-300" : isComplete ? "border-slate-300" : "border-emerald-300";

  // Calculate total for payment banner
  const totalDue = sub.products.reduce((sum, p) => sum + (p.price * (p.qty || 1)), 0);

  return (
    <div className={cn("bg-white rounded-xl border-2 p-4 sm:p-5 mb-4", accentColor)}>
      {/* Payment due banner */}
      {hasPaymentIssue && (
        <div className="flex items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 mb-4">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="text-amber-600 shrink-0" />
            <span className="text-xs font-medium text-amber-800">Payment of <span className="font-bold">₹{totalDue.toFixed(2)}</span> is due</span>
          </div>
          <button className="px-3 py-1.5 bg-amber-600 text-white text-xs font-semibold rounded-lg hover:bg-amber-700 transition-colors shrink-0">
            Pay Now
          </button>
        </div>
      )}

      {/* Header row: ID + View Details (always top-right) */}
      {/* Header row: ID + primary status + View Details */}
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className="text-sm font-bold text-slate-900">{sub.subscriptionId}</span>
          {sub.statuses.filter(s => ["active","paused","cancelled","complete"].includes(s)).map((s, i) => <StatusBadge key={i} status={s} />)}
        </div>
        <button onClick={() => onViewDetails(sub)}
          className="px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors shrink-0">
          View Details
        </button>
      </div>
      {/* All secondary badges + tags — full width row */}
      <div className="flex items-center gap-1.5 mb-2 flex-wrap">
        {sub.statuses.filter(s => !["active","paused","cancelled","complete"].includes(s)).map((s, i) => <StatusBadge key={`s-${i}`} status={s} />)}
        {sub.orderType && (
          <span className="px-2.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 rounded-full border border-slate-200">{sub.orderType}</span>
        )}
        {sub.planType && (
          <span className="px-2.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 rounded-full border border-slate-200">{sub.planType}</span>
        )}
        {sub.freebiesIncluded && (
          <span className="px-2.5 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-700 rounded-full border border-emerald-200 inline-flex items-center gap-1">
            <Gift size={8} /> Freebies Included
          </span>
        )}
      </div>

      {/* Order info */}
      <p className="text-xs text-slate-500 mb-0.5">{sub.orderLabel || "Upcoming order"} : <span className="font-semibold text-slate-800">{sub.upcomingOrder}</span></p>
      {sub.pricing && (
        <p className="text-xs font-semibold text-slate-900 mb-0.5">{sub.pricing.label}: <span className="text-slate-400 font-normal line-through">₹{sub.pricing.originalPrice.toFixed(2)}</span> ₹{sub.pricing.price.toFixed(2)}{sub.pricing.prepaidDeliveries ? ` (${sub.pricing.prepaidDeliveries} deliveries)` : ""}</p>
      )}
      <p className="text-xs text-slate-500 mb-4">{sub.frequency}</p>

      {/* Products — grid (≤2) or horizontal carousel (>2) */}
      {hasCarousel ? (
        <div className="relative">
          {canScrollLeft && (
            <button onClick={() => scroll(-1)} className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-white border border-slate-200 shadow-md flex items-center justify-center hover:bg-slate-50 -ml-2">
              <ChevronLeft size={14} />
            </button>
          )}
          <div ref={scrollRef} onScroll={checkScroll}
            className="flex gap-3 overflow-x-auto no-scrollbar scroll-smooth pb-1">
            {sub.products.map((product, idx) => <ProductItem key={idx} product={product} />)}
          </div>
          {canScrollRight && (
            <button onClick={() => scroll(1)} className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-white border border-slate-200 shadow-md flex items-center justify-center hover:bg-slate-50 -mr-2">
              <ChevronRight size={14} />
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {sub.products.map((product, idx) => <ProductItem key={idx} product={product} />)}
        </div>
      )}
    </div>
  );
};

// ============================================================
// ORDER LIST CARD (reuses SubscriptionListCard patterns)
// ============================================================
const OrderListCard = ({ order, onViewDetails }) => {
  const allProducts = [...(order.products || []), ...(order.onetimeProducts || [])];

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 mb-4">
      {/* Header row: Order ID + View Details */}
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <Receipt size={14} className="text-slate-400" />
          <span className="text-sm font-bold text-slate-900">{order.orderId}</span>
        </div>
        <button onClick={() => onViewDetails(order)}
          className="px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors shrink-0">
          View Details
        </button>
      </div>

      {/* Status badges row — Shopify 4-dimensional statuses (hide closed — admin-only) */}
      <div className="flex items-center gap-1.5 mb-2 flex-wrap">
        {order.financial && <StatusBadge status={order.financial} />}
        {order.fulfillment && <StatusBadge status={order.fulfillment} />}
        {order.orderState && !["open", "closed"].includes(order.orderState) && <StatusBadge status={order.orderState} />}
        {order.shipment && <StatusBadge status={order.shipment} />}
      </div>

      {/* Tags row — order type + custom tags + linked subscription */}
      <div className="flex items-center gap-1.5 mb-2 flex-wrap">
        {order.orderType && (
          <span className={cn("px-2.5 py-0.5 text-[10px] font-medium rounded-full border",
            order.orderType === "One-time" ? "bg-purple-50 text-purple-700 border-purple-200" : "bg-blue-50 text-blue-700 border-blue-200"
          )}>{order.orderType}</span>
        )}
        {order.tags.map((tag, i) => (
          <span key={i} className={cn("px-2.5 py-0.5 text-[10px] font-medium rounded-full border",
            tag === "Prepaid" ? "bg-indigo-50 text-indigo-700 border-indigo-200" :
            tag === "Mixed" ? "bg-amber-50 text-amber-700 border-amber-200" :
            "bg-slate-100 text-slate-600 border-slate-200"
          )}>{tag}</span>
        ))}
        {order.linkedSubscriptionId && (
          <span className="px-2.5 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-700 rounded-full border border-emerald-200 inline-flex items-center gap-1">
            <ArrowRight size={8} /> {order.linkedSubscriptionId}
          </span>
        )}
      </div>

      {/* Order info — always "Ordered on" */}
      <p className="text-xs text-slate-500 mb-0.5">Ordered on : <span className="font-semibold text-slate-800">{order.orderDate}</span></p>
      <p className="text-xs font-semibold text-slate-900 mb-4">Total: ₹{order.total.toFixed(2)}</p>

      {/* Products */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {allProducts.slice(0, 3).map((product, idx) => (
          <div key={idx} className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl">
            <img src={product.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-white shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-slate-900 line-clamp-2 mb-0.5">{product.title}</p>
              {product.variant && <p className="text-[10px] text-slate-500 line-clamp-1">{product.variant}</p>}
              {product.qty > 0 && <p className="text-[10px] text-slate-500">Qty : {product.qty}</p>}
              <div className="flex items-center gap-1.5 mt-1">
                <span className="text-[10px] text-slate-400 line-through">₹{product.originalPrice.toFixed(2)}</span>
                <span className="text-xs font-bold text-slate-900">₹{product.price.toFixed(2)}</span>
                {product.discount && <span className="text-[9px] font-bold bg-yellow-100 text-yellow-800 px-1.5 py-0.5 rounded">{product.discount}% Off</span>}
              </div>
            </div>
          </div>
        ))}
        {allProducts.length > 3 && (
          <div className="flex items-center justify-center p-3 bg-slate-50 rounded-xl">
            <span className="text-xs font-medium text-slate-500">+{allProducts.length - 3} more item{allProducts.length - 3 > 1 ? "s" : ""}</span>
          </div>
        )}
      </div>

      {/* One-time items indicator for mixed orders */}
      {order.onetimeProducts && order.onetimeProducts.length > 0 && (
        <div className="mt-3 flex items-center gap-1.5 text-[10px] text-amber-700 bg-amber-50 rounded-lg px-3 py-1.5 border border-amber-100">
          <ShoppingCart size={10} />
          <span className="font-medium">Includes {order.onetimeProducts.length} one-time item{order.onetimeProducts.length > 1 ? "s" : ""} purchased alongside subscription</span>
        </div>
      )}
    </div>
  );
};

// ============================================================
// RIGHT SIDEBAR WIDGETS (PromoOfferCard, FlashSaleCard,
//   FreeShippingBanner, BundleCountdownCard)
// ============================================================

const PromoOfferCard = () => {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard?.writeText("SAVE20NOW").catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-bold bg-slate-900 text-white px-2 py-0.5 rounded">Exclusive Offer</span>
        <span className="text-[10px] text-slate-500">Expires on : Oct 31</span>
      </div>
      <p className="text-xs text-slate-500 mb-1">New Customer Special</p>
      <p className="text-3xl font-bold text-slate-900 mb-1">20% OFF</p>
      <p className="text-xs text-slate-500 mb-4">Take advantage of our exclusive deals on subscriptions and orders!</p>
      <div className="flex items-center gap-2 mb-3 bg-slate-100 rounded-lg px-3 py-2">
        <span className="text-sm font-bold text-slate-900 flex-1 tracking-wider">SAVE20NOW</span>
        <button onClick={handleCopy} className="p-1 hover:bg-slate-200 rounded transition-colors">
          {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} className="text-slate-500" />}
        </button>
      </div>
      <button onClick={handleCopy} className="w-full py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors">
        {copied ? "Copied!" : "Copy Code"}
      </button>
    </div>
  );
};

const FlashSaleCard = ({ onAddToCart }) => (
  <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
    <h4 className="text-xs font-bold text-slate-900 mb-1">FLASH SALE</h4>
    <p className="text-[10px] text-slate-500 mb-3">Manage your subscriptions and orders</p>
    <div className="flex flex-col gap-3">
      {[{ title: "The Collection Snowboard: Hydrogen", img: PRODUCT_IMAGES["Vit C"], price: 44.99, originalPrice: 59.99, discount: 25 },
        { title: "The Collection Snowboard: Hydrogen", img: PRODUCT_IMAGES["Collagen"], price: 44.99, originalPrice: 59.99, discount: 25 },
      ].map((item, idx) => (
        <div key={idx} className="flex items-center gap-3">
          <img src={item.img} alt="" className="w-14 h-14 rounded-lg bg-slate-100 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-slate-900 line-clamp-2">{item.title}</p>
            <div className="flex items-center gap-1.5 mt-1">
              <span className="text-[10px] text-slate-400 line-through">${item.originalPrice.toFixed(2)}</span>
              <span className="text-xs font-bold text-slate-900">${item.price.toFixed(2)}</span>
              <span className="text-[9px] font-bold bg-yellow-100 text-yellow-800 px-1 py-0.5 rounded">{item.discount}% Off</span>
            </div>
            <button onClick={() => onAddToCart?.({ id: `flash-${Date.now()}-${idx}`, title: item.title, price: item.price, quantity: 1, image: item.img, type: "onetime_single" })}
              className="mt-1.5 w-full py-1.5 bg-slate-900 text-white text-[10px] font-medium rounded-md hover:bg-slate-800 transition-colors">
              Add To Cart
            </button>
          </div>
        </div>
      ))}
    </div>
  </div>
);

const FreeShippingBanner = () => (
  <div className="rounded-xl overflow-hidden mb-4 bg-gradient-to-br from-emerald-800 to-emerald-600 p-5 text-white">
    <h3 className="text-xl font-bold mb-1">FREE SHIPPING</h3>
    <p className="text-xs text-emerald-100 mb-3">Mix and match favorite products and save upto 25% on your next order.</p>
    <button className="px-4 py-2 bg-white text-emerald-800 text-xs font-bold rounded-lg hover:bg-emerald-50 transition-colors">
      Shop Now
    </button>
  </div>
);

const BundleCountdownCard = ({ onSubscribe }) => {
  const [timeLeft, setTimeLeft] = useState({ hours: 8, minutes: 26, seconds: 21 });
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        let { hours, minutes, seconds } = prev;
        seconds--;
        if (seconds < 0) { seconds = 59; minutes--; }
        if (minutes < 0) { minutes = 59; hours--; }
        if (hours < 0) { hours = 0; minutes = 0; seconds = 0; }
        return { hours, minutes, seconds };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  const pad = (n) => String(n).padStart(2, "0");
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
      <div className="flex items-center gap-1.5 mb-3 text-xs text-slate-500">
        <Clock size={12} />
        <span className="font-mono font-bold text-slate-900">{pad(timeLeft.hours)}:{pad(timeLeft.minutes)}:{pad(timeLeft.seconds)} left</span>
      </div>
      <h4 className="text-sm font-bold text-slate-900 mb-0.5">Wellness Essentials Bundle</h4>
      <p className="text-[10px] text-slate-500 mb-3">Complete health & beauty starter pack</p>
      <div className="flex items-center gap-1 mb-2">
        {[PRODUCT_IMAGES["Vit C"], PRODUCT_IMAGES["HA"], PRODUCT_IMAGES["Retinol"]].map((img, i) => (
          <React.Fragment key={i}>
            <img src={img} alt="" className="w-12 h-12 rounded-lg bg-slate-100" />
            {i < 2 && <Plus size={10} className="text-slate-400 shrink-0" />}
          </React.Fragment>
        ))}
      </div>
      <p className="text-[10px] text-slate-500 mb-1">30ml Bottles · Qty : 3</p>
      <div className="flex items-center gap-2 mb-1">
        <div className="flex items-center gap-0.5">{[1,2,3,4].map(i => <Star key={i} size={10} className="text-yellow-400 fill-yellow-400" />)}<Star size={10} className="text-yellow-400 fill-yellow-400" style={{clipPath:"inset(0 50% 0 0)"}} /></div>
        <span className="text-[10px] font-medium text-slate-700">4.5</span>
        <span className="text-[10px] text-slate-400">(247 reviews)</span>
      </div>
      <div className="flex items-center gap-2 mb-3">
        <span className="text-xs text-slate-400 line-through">$119.98</span>
        <span className="text-sm font-bold text-slate-900">$149.97</span>
        <span className="text-[9px] font-bold bg-yellow-100 text-yellow-800 px-1.5 py-0.5 rounded">25% Off</span>
      </div>
      <button onClick={onSubscribe}
        className="w-full py-2.5 bg-lime-400 text-slate-900 text-sm font-bold rounded-lg hover:bg-lime-500 transition-colors">
        Subscribe To Bundle
      </button>
    </div>
  );
};

// ============================================================
// PAGINATION
// ============================================================
const Pagination = ({ currentPage, totalPages, onPageChange }) => {
  const pages = [];
  for (let i = 1; i <= Math.min(5, totalPages); i++) pages.push(i);
  if (totalPages > 5) pages.push("...", totalPages);
  return (
    <div className="flex items-center justify-center gap-1 my-6">
      <button onClick={() => onPageChange(1)} className="p-1.5 rounded hover:bg-slate-100 text-slate-400"><ChevronsLeft size={16} /></button>
      <button onClick={() => onPageChange(Math.max(1, currentPage - 1))} className="p-1.5 rounded hover:bg-slate-100 text-slate-400"><ChevronLeft size={14} /></button>
      {pages.map((page, i) => (
        <button key={i} onClick={() => typeof page === "number" && onPageChange(page)}
          className={cn("w-8 h-8 rounded text-xs font-medium transition-colors",
            page === currentPage ? "bg-slate-900 text-white" : typeof page === "number" ? "hover:bg-slate-100 text-slate-600" : "text-slate-400 cursor-default"
          )}>{page}</button>
      ))}
      <button onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))} className="p-1.5 rounded hover:bg-slate-100 text-slate-400"><ChevronRight size={14} /></button>
      <button onClick={() => onPageChange(totalPages)} className="p-1.5 rounded hover:bg-slate-100 text-slate-400"><ChevronsRight size={16} /></button>
    </div>
  );
};

// ============================================================
// BUILD YOUR BUNDLE BANNER
// ============================================================
const BuildBundleBanner = () => (
  <div className="rounded-xl overflow-hidden bg-gradient-to-r from-amber-100 to-amber-50 p-8 my-6 relative">
    <h3 className="text-2xl font-bold text-slate-900 mb-2">BUILD YOUR PERFECT BUNDLE</h3>
    <p className="text-sm text-slate-600 mb-4">Mix and match favorite products and save upto 25% on your next order.</p>
    <button className="px-5 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors">
      Start Building
    </button>
    <div className="absolute right-8 top-1/2 -translate-y-1/2 flex gap-2 opacity-30">
      {[PRODUCT_IMAGES["Vit C"], PRODUCT_IMAGES["HA"], PRODUCT_IMAGES["Retinol"], PRODUCT_IMAGES["SPF50"]].map((img, i) => (
        <img key={i} src={img} alt="" className="w-16 h-16 rounded-lg" />
      ))}
    </div>
  </div>
);

// ============================================================
// TRENDING NOW CAROUSEL
// ============================================================
const TrendingCarousel = ({ onAddToCart }) => {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const trendingProducts = [
    { title: "The Collection Snowboard: Hydrogen", originalPrice: 59.99, price: 44.99, discount: 25, image: PRODUCT_IMAGES["Clock"] },
    { title: "Wellness Essentials Bundle", originalPrice: 49.99, price: 34.99, discount: 30, image: PRODUCT_IMAGES["Omega3"] },
    { title: "Modern Comfort Chair", originalPrice: 89.99, price: 64.99, discount: 28, image: PRODUCT_IMAGES["Furniture"] },
    { title: "Premium Green Tea Set", originalPrice: 39.99, price: 29.99, discount: 25, image: PRODUCT_IMAGES["GreenTea"] },
    { title: "Daily Collagen Boost", originalPrice: 54.99, price: 39.99, discount: 27, image: PRODUCT_IMAGES["Collagen"] },
    { title: "Organic Matcha Powder", originalPrice: 34.99, price: 24.99, discount: 29, image: PRODUCT_IMAGES["Matcha"] },
  ];
  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
  }, []);
  useEffect(() => { checkScroll(); }, [checkScroll]);
  const scroll = (dir) => { scrollRef.current?.scrollBy({ left: dir === "left" ? -180 : 180, behavior: "smooth" }); setTimeout(checkScroll, 350); };
  return (
    <div className="my-6">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">TRENDING NOW</h3>
          <p className="text-[11px] text-slate-500">Popular picks from our community</p>
        </div>
        <div className="flex gap-1">
          <button onClick={() => scroll("left")} className={cn("p-1.5 rounded-full border border-slate-200 transition-colors", canScrollLeft ? "hover:bg-slate-50 text-slate-600" : "text-slate-300 cursor-default")}><ChevronLeft size={14} /></button>
          <button onClick={() => scroll("right")} className={cn("p-1.5 rounded-full border border-slate-200 transition-colors", canScrollRight ? "hover:bg-slate-50 text-slate-600" : "text-slate-300 cursor-default")}><ChevronRight size={14} /></button>
        </div>
      </div>
      <div ref={scrollRef} onScroll={checkScroll} className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
        {trendingProducts.map((product, idx) => (
          <div key={idx} className="flex-shrink-0 w-36 bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 p-2 flex items-center justify-center h-28">
              <img src={product.image} alt="" className="w-full h-full object-cover rounded-md" />
            </div>
            <div className="p-2">
              <p className="text-[11px] font-medium text-slate-900 mb-1 line-clamp-1">{product.title}</p>
              <div className="flex items-center gap-1 mb-1.5">
                <span className="text-[9px] text-slate-400 line-through">₹{product.originalPrice.toFixed(2)}</span>
                <span className="text-[11px] font-bold text-slate-900">₹{product.price.toFixed(2)}</span>
                <span className="text-[8px] font-bold bg-yellow-100 text-yellow-800 px-1 py-0.5 rounded">{product.discount}%</span>
              </div>
              <button onClick={() => onAddToCart?.({ id: `trend-${Date.now()}-${idx}`, title: product.title, price: product.price, quantity: 1, image: product.image, type: "onetime_single" })}
                className="w-full py-1.5 bg-slate-900 text-white text-[10px] font-medium rounded-lg hover:bg-slate-800 transition-colors">
                Add To Cart
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================================
// MOBILE CTAs (above welcome banner)
// ============================================================
const MobileCTAs = ({ onNewSubscription, onNewBundle }) => {
  const ctaItems = [
    { key: "new_subscription", label: "New Subscription", action: onNewSubscription },
    { key: "new_bundle", label: "New Bundle", action: onNewBundle },
  ];
  return (
    <div className="md:hidden flex gap-2 overflow-x-auto no-scrollbar pb-3">
      {ctaItems.map(item => (
        <button key={item.key} onClick={item.action}
          className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 bg-slate-900 text-white">
          <Plus size={10} strokeWidth={2.5} />
          {item.label}
        </button>
      ))}
    </div>
  );
};

// ============================================================
// MOBILE FILTER PILLS (below welcome banner, above cards)
// ============================================================
const MobileFilterPills = ({ activeNav, onNavChange }) => {
  const navItems = [
    { key: "subscriptions", label: "Subscriptions" },
    { key: "onetime_bundles", label: "Bundles" },
    { key: "all_orders", label: "All Orders" },
  ];
  return (
    <div className="md:hidden flex gap-2 overflow-x-auto no-scrollbar py-3 mb-2">
      {navItems.map(item => (
        <button key={item.key} onClick={() => onNavChange(item.key)}
          className={cn("px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors shrink-0",
            activeNav === item.key ? "bg-lime-300 text-slate-900" : "bg-slate-100 text-slate-500")}>
          {item.label}
        </button>
      ))}
    </div>
  );
};

// ============================================================
// SUBSCRIPTION LIST PAGE (Main Portal Page)
// ============================================================
const SubscriptionListPage = ({ onViewDetails, onViewOrderDetails, onAddToCart, onNavChange, activeNav, onNewSubscription, onNewBundle }) => {
  const [currentPage, setCurrentPage] = useState(1);
  const showOrders = activeNav === "all_orders";
  return (
    <>
      <div className="flex gap-4 max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-6">
        <LeftSidebar activeNav={activeNav} onNavChange={onNavChange} onNewSubscription={onNewSubscription} onNewBundle={onNewBundle} />
        <div className="flex-1 min-w-0">
          <MobileCTAs onNewSubscription={onNewSubscription} onNewBundle={onNewBundle} />
          <WelcomeBanner customerName="Rohan" email="rohan@ulabsglobal.com" subscriptionCount={3} />
          <MobileFilterPills activeNav={activeNav} onNavChange={onNavChange} />

          {showOrders ? (
            <>
              {/* Orders List */}
              <div className="flex items-center gap-2 mb-4">
                <Receipt size={16} className="text-slate-400" />
                <h2 className="text-sm font-bold text-slate-900">All Orders</h2>
                <span className="text-xs text-slate-400 ml-1">({PORTAL_ORDERS.length})</span>
              </div>
              {[...PORTAL_ORDERS].sort((a, b) => new Date(b.sortDate) - new Date(a.sortDate)).map(order => (
                <OrderListCard key={order.id} order={order} onViewDetails={onViewOrderDetails} />
              ))}
            </>
          ) : (
            <>
              {PORTAL_SUBSCRIPTIONS.map(sub => (
                <SubscriptionListCard key={sub.id} sub={sub} onViewDetails={onViewDetails} />
              ))}
            </>
          )}

          <Pagination currentPage={currentPage} totalPages={showOrders ? 3 : 10} onPageChange={setCurrentPage} />
          {!showOrders && <BuildBundleBanner />}
          <TrendingCarousel onAddToCart={onAddToCart} />
        </div>
        <div className="hidden md:block w-64 shrink-0">
          <PromoOfferCard />
          <FlashSaleCard onAddToCart={onAddToCart} />
          <FreeShippingBanner />
          <BundleCountdownCard onSubscribe={() => {}} />
        </div>
      </div>
    </>
  );
};

// ════════════════════════════════════════════════════════════
// SUBSCRIPTION DETAILS PAGE
// ════════════════════════════════════════════════════════════

// ============================================================
// DELIVERY TIMELINE STEPPER
// ============================================================
const DeliveryTimeline = ({ deliveries, activeDelivery, onDeliveryClick }) => {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
  }, []);
  useEffect(() => { checkScroll(); }, [checkScroll]);
  const scroll = (dir) => { scrollRef.current?.scrollBy({ left: dir === "left" ? -200 : 200, behavior: "smooth" }); setTimeout(checkScroll, 350); };

  const statusIcons = {
    delivered: { bg: "bg-emerald-500", icon: Check, color: "text-white" },
    in_progress: { bg: "bg-blue-500 ring-4 ring-blue-100", icon: Clock, color: "text-white" },
    scheduled: { bg: "bg-slate-200", icon: Clock, color: "text-slate-500" },
  };
  const statusLabels = { delivered: "Delivered", in_progress: "In Progress", scheduled: "Scheduled" };
  const statusColors = { delivered: "text-emerald-600", in_progress: "text-blue-600", scheduled: "text-slate-500" };

  // Green line extends exactly to the center of the in_progress circle
  // With flex-1 items, node center at index idx is at (idx + 0.5) / N of container width
  // Line starts at 8% (left-[8%]), so width = nodeCenter% - 8%
  const inProgressIdx = deliveries.findIndex(d => d.status === "in_progress");
  const lastGreenIdx = inProgressIdx >= 0 ? inProgressIdx : Math.max(0, deliveries.filter(d => d.status === "delivered").length - 1);
  const progressWidth = deliveries.length > 1 ? Math.max(0, ((lastGreenIdx + 0.5) / deliveries.length) * 100 - 8) : 0;

  return (
    <div className="mb-8">
      <div className="flex items-center justify-between mb-4">
        <div className="flex gap-1">
          <button onClick={() => scroll("left")} className={cn("p-1.5 rounded-full border border-slate-200 transition-colors", canScrollLeft ? "hover:bg-slate-50 text-slate-600" : "text-slate-300 cursor-default")}><ChevronLeft size={14} /></button>
          <button onClick={() => scroll("right")} className={cn("p-1.5 rounded-full border border-slate-200 transition-colors", canScrollRight ? "hover:bg-slate-50 text-slate-600" : "text-slate-300 cursor-default")}><ChevronRight size={14} /></button>
        </div>
        <div className="flex items-center gap-4 text-[10px]">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Delivered</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-500" /> In Progress</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-300" /> Scheduled</span>
        </div>
      </div>
      <div ref={scrollRef} onScroll={checkScroll} className="overflow-x-auto no-scrollbar pt-1 pb-2">
        <div className="relative flex items-start pt-1" style={{ minWidth: `${Math.max(deliveries.length * 110, 500)}px` }}>
          {/* Connection line background */}
          <div className="absolute top-6 left-[8%] right-[8%] h-0.5 bg-slate-200 z-0" />
          {/* Connection line progress — extends exactly to in_progress circle center */}
          <div className="absolute top-6 left-[8%] h-0.5 bg-emerald-400 z-0" style={{ width: `${Math.min(progressWidth, 84)}%` }} />
          {deliveries.map((delivery, idx) => {
            const s = statusIcons[delivery.status];
            const Icon = s.icon;
            return (
              <button key={idx} onClick={() => onDeliveryClick(delivery.number)}
                className={cn("flex flex-col items-center relative z-10 group cursor-pointer flex-1 min-w-[90px]", activeDelivery === delivery.number && "scale-105")}>
                <div className={cn("w-10 h-10 rounded-full flex items-center justify-center transition-transform group-hover:scale-110", s.bg)}>
                  <Icon size={16} className={s.color} />
                </div>
                <p className={cn("text-[10px] font-bold mt-1.5", statusColors[delivery.status])}>{statusLabels[delivery.status]}</p>
                <p className="text-[10px] font-medium text-slate-700 mt-0.5">#{idx + 1} DELIVERY</p>
                <p className="text-[9px] text-slate-500">{delivery.date}</p>
                {delivery.freebies > 0 && (
                  <span className="inline-flex items-center gap-0.5 mt-1 text-[9px] font-medium bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded-full border border-emerald-200">
                    <Gift size={8} /> {delivery.freebies}x Freebies
                  </span>
                )}
                {delivery.freebies === 0 && <span className="text-[9px] text-slate-400 mt-1">No freebies</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// DETAIL PRODUCT CARD
// ============================================================
const DetailProductCard = ({ product, showAction = true, isLocked = false }) => {
  const isSwappedComplete = product.action === "swapped_complete";
  const isSwappedPending = product.action === "swapped_pending";
  const hasSwap = isSwappedComplete || isSwappedPending;

  const actionStyles = {
    swap: { color: "text-blue-600", label: product.actionLabel || "Swap Product" },
    swapped_pending: { color: "text-blue-600", label: "Swap Product" },
    swapped_complete: { color: "text-blue-600", label: "Swap Product" },
  };
  const actionStyle = actionStyles[product.action] || actionStyles.swap;

  return (
    <div className={cn("rounded-xl overflow-hidden", hasSwap ? "border border-slate-200" : "")}>
      {/* Main product info */}
      <div className={cn("flex items-start gap-3 p-3", hasSwap ? "bg-white" : "bg-slate-50 rounded-xl")}>
        <img src={product.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-white shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <p className="text-xs font-medium text-slate-900 line-clamp-2">{product.title}</p>
              {/* Swapped/Pending tag — inline next to title */}
              {isSwappedComplete && (
                <span className="inline-flex items-center gap-0.5 text-[8px] font-bold bg-emerald-100 text-emerald-700 px-1 py-px rounded">
                  <ArrowLeftRight size={8} />Swapped
                </span>
              )}
              {isSwappedPending && (
                <span className="inline-flex items-center gap-0.5 text-[8px] font-bold bg-amber-100 text-amber-700 px-1 py-px rounded animate-pulse">
                  <ArrowLeftRight size={8} />Pending
                </span>
              )}
            </div>
            {/* CTA top-right: "✕ Swap" for pending, "Swap Product" for normal/complete (greyed if locked) */}
            {showAction && (
              isSwappedPending
                ? <button className="flex items-center gap-0.5 text-[10px] font-medium text-red-500 hover:text-red-700 shrink-0"><X size={11} />Swap</button>
                : <span className={cn("text-[10px] font-medium shrink-0", isLocked ? "text-slate-400 cursor-not-allowed" : actionStyle.color)}>{actionStyle.label}</span>
            )}
          </div>
          {product.variant && <p className="text-[10px] text-slate-500 mt-0.5">{product.variant}</p>}
          {product.qty > 0 && <p className="text-[10px] text-slate-500">Qty : {product.qty}</p>}
          <div className="flex items-center gap-1.5 mt-1">
            <span className="text-[10px] text-slate-400 line-through">${product.originalPrice?.toFixed(2)}</span>
            <span className="text-xs font-bold text-slate-900">${product.price?.toFixed(2)}</span>
            {product.discount && <span className="text-[9px] font-bold bg-yellow-100 text-yellow-800 px-1 py-0.5 rounded">{product.discount}% Off</span>}
          </div>
        </div>
      </div>

      {/* Original product callout — single-line tinted strip */}
      {hasSwap && product.originalProduct && (
        <div className={cn(
          "flex items-center gap-1 px-3 py-1 border-t",
          isSwappedComplete ? "bg-emerald-50 border-emerald-100" : "bg-amber-50 border-amber-100"
        )}>
          <ArrowLeftRight size={9} className={cn("shrink-0", isSwappedComplete ? "text-emerald-600" : "text-amber-600")} />
          <span className={cn("text-[8px] font-bold px-1 py-px rounded shrink-0", isSwappedComplete ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>Original</span>
          <span className={cn("text-[9px] font-medium truncate", isSwappedComplete ? "text-emerald-800" : "text-amber-800")}>
            {product.originalProduct.title}{product.originalProduct.variant && product.originalProduct.variant !== "Default" ? ` · ${product.originalProduct.variant}` : ""}
          </span>
          <span className={cn("text-[9px] font-semibold shrink-0 ml-auto", isSwappedComplete ? "text-emerald-700" : "text-amber-700")}>
            ${product.originalProduct.price?.toFixed(2)}
          </span>
        </div>
      )}
    </div>
  );
};

// ============================================================
// DELIVERY SECTION (Expandable)
// ============================================================
const DeliverySection = ({ delivery, isExpanded, onToggle, onAddProduct, onSwapProduct, onReschedule, activeDelivery, editable = false }) => {
  const isLocked = !editable;
  return (
    <div className={cn("bg-white rounded-xl border mb-4 transition-all", activeDelivery === delivery.deliveryNo ? "border-blue-300 shadow-md" : "border-slate-200")} id={`delivery-${delivery.deliveryNo}`}>
      {/* Delivery Header */}
      <div className="p-4">
        <div className="flex items-start justify-between mb-2">
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-sm font-bold text-slate-900">Delivery No. #{delivery.deliveryNo}</span>
              {delivery.statuses.map((s, i) => <StatusBadge key={i} status={s} />)}
            </div>
            <p className="text-xs text-slate-500">Order no. : {delivery.orderNo}</p>
            <p className="text-xs text-slate-500">Delivery Schedule : {delivery.deliverySchedule}</p>
          </div>
          <button onClick={onToggle}
            className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 transition-colors shrink-0 ml-4">
            View Details {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 justify-end items-center">
          {isLocked && (
            <span className="text-[10px] text-slate-400 italic mr-2">{delivery.statuses.includes("fulfilled") ? "Delivered — no changes" : "Locked until active"}</span>
          )}
          {!isLocked ? (
            <>
              <button onClick={() => onAddProduct(delivery)}
                className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] md:text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap">
                <Plus size={12} /> Add
              </button>
              <button onClick={() => onSwapProduct(delivery)}
                className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] md:text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap">
                <ArrowLeftRight size={12} /> Swap
              </button>
              <button onClick={() => onReschedule(delivery)}
                className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] md:text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap">
                <Calendar size={12} /> Reschedule
              </button>
            </>
          ) : (
            <>
              <button disabled className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] md:text-xs font-medium border border-slate-200 rounded-lg text-slate-400 cursor-not-allowed whitespace-nowrap">
                <Plus size={12} /> Add
              </button>
              <button disabled className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] md:text-xs font-medium border border-slate-200 rounded-lg text-slate-400 cursor-not-allowed whitespace-nowrap">
                <ArrowLeftRight size={12} /> Swap
              </button>
              <button disabled className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] md:text-xs font-medium bg-slate-200 text-slate-400 rounded-lg cursor-not-allowed whitespace-nowrap">
                <Calendar size={12} /> Reschedule
              </button>
            </>
          )}
        </div>
      </div>

      {/* Expanded Content */}
      {isExpanded && (
        <div className="border-t border-slate-100 animate-expandDown">
          {/* Main Products */}
          {delivery.mainProducts.length > 0 && (
            <div className="p-4">
              <h4 className="text-sm font-bold text-slate-900 mb-3">Main Product</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {delivery.mainProducts.map((product, idx) => (
                  <DetailProductCard key={idx} product={product} isLocked={isLocked} />
                ))}
              </div>
            </div>
          )}

          {/* Additional Products */}
          {delivery.additionalProducts.length > 0 && (
            <div className="p-4 border-t border-slate-100">
              <h4 className="text-sm font-bold text-slate-900 mb-3">Additional Products</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {delivery.additionalProducts.map((product, idx) => (
                  <div key={idx} className="relative p-3 bg-white rounded-xl border-2 border-red-200">
                    <button className="absolute top-2 right-2 p-1 rounded-full bg-red-50 hover:bg-red-100 transition-colors">
                      <Trash2 size={12} className="text-red-500" />
                    </button>
                    <div className="flex items-start gap-3">
                      <img src={product.image} alt="" className="w-14 h-14 rounded-lg bg-slate-100 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-slate-900 line-clamp-2">{product.title}</p>
                        {product.variant && <p className="text-[10px] text-slate-500 mt-0.5">{product.variant}</p>}
                        {product.qty > 0 && <p className="text-[10px] text-slate-500">Qty : {product.qty}</p>}
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="text-[10px] text-slate-400 line-through">${product.originalPrice?.toFixed(2)}</span>
                          <span className="text-xs font-bold text-slate-900">${product.price?.toFixed(2)}</span>
                        </div>
                      </div>
                    </div>
                    {product.unpaid && <span className="absolute bottom-2 right-2 text-[9px] font-bold bg-red-100 text-red-600 px-1.5 py-0.5 rounded">Unpaid</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Freebies */}
          {delivery.freebies.length > 0 && (
            <div className="p-4 border-t border-slate-100">
              <h4 className="text-sm font-bold text-slate-900 mb-3">Freebies</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {delivery.freebies.map((product, idx) => (
                  <div key={idx} className="flex items-start gap-3 p-3 bg-emerald-50/50 rounded-xl border border-emerald-100">
                    <img src={product.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-white shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-slate-900 line-clamp-2">{product.title}</p>
                      {product.variant && <p className="text-[10px] text-slate-500 mt-0.5">{product.variant}</p>}
                      {product.qty > 0 && <p className="text-[10px] text-slate-500">Qty : {product.qty}</p>}
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="text-[10px] text-slate-400 line-through">₹{product.originalPrice?.toFixed(2)}</span>
                        <span className="text-xs font-bold text-emerald-600">Free</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================
// CUSTOMER / ADDRESS / ORDER SUMMARY (InfoSection)
// ============================================================
const InfoSection = ({ detail }) => (
  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4">
    {/* Customer Details */}
    <div>
      <h4 className="text-sm font-bold text-slate-900 mb-4">CUSTOMER DETAILS</h4>
      <div className="space-y-3">
        <div className="flex justify-between text-xs"><span className="text-slate-500">Customer Name</span><span className="font-medium text-slate-900">{detail.customer.name}</span></div>
        <div className="flex justify-between text-xs"><span className="text-slate-500">Email Address</span><a href={`mailto:${detail.customer.email}`} className="font-medium text-blue-600 hover:underline">{detail.customer.email}</a></div>
        <div className="flex justify-between text-xs"><span className="text-slate-500">Phone</span><span className="font-medium text-slate-900">{detail.customer.phone}</span></div>
        <div className="flex justify-between text-xs"><span className="text-slate-500">Customer Since</span><span className="font-medium text-slate-900">{detail.customer.since}</span></div>
      </div>
    </div>
    {/* Delivery Address */}
    <div>
      <h4 className="text-sm font-bold text-slate-900 mb-4">DELIVERY ADDRESS</h4>
      <div className="space-y-3">
        <div className="flex justify-between text-xs gap-4"><span className="text-slate-500 shrink-0">Address</span><span className="font-medium text-slate-900 text-right">{detail.deliveryAddress.address}</span></div>
        <div className="flex justify-between text-xs gap-4"><span className="text-slate-500 shrink-0">City, State ZIP</span><span className="font-medium text-slate-900 text-right">{detail.deliveryAddress.cityStateZip}</span></div>
        <div className="flex justify-between text-xs gap-4"><span className="text-slate-500 shrink-0">Delivery Instructions</span><span className="font-medium text-slate-900 text-right">{detail.deliveryAddress.instructions}</span></div>
        <div className="flex justify-between text-xs gap-4"><span className="text-slate-500 shrink-0">Preferred Delivery Time</span><span className="font-medium text-slate-900 text-right">{detail.deliveryAddress.preferredTime}</span></div>
      </div>
    </div>
    {/* Order Summary */}
    <div>
      <h4 className="text-sm font-bold text-slate-900 mb-4">ORDER SUMMARY</h4>
      <div className="space-y-3">
        <div className="flex justify-between text-xs"><span className="text-slate-500">Type</span><span className="font-medium text-slate-900">{detail.orderSummary.type}</span></div>
        <div className="flex justify-between text-xs items-center"><span className="text-slate-500">Subscription Type</span><span className="flex items-center gap-1.5"><span className="font-medium text-slate-900">{detail.orderSummary.subscriptionType}</span><span className="text-[9px] font-bold bg-yellow-100 text-yellow-800 px-1.5 py-0.5 rounded">{detail.orderSummary.subscriptionLabel}</span></span></div>
        <div className="flex justify-between text-xs"><span className="text-slate-500">Subtotal ({detail.orderSummary.subtotalItems} items)</span><span className="font-medium text-slate-900">₹{detail.orderSummary.subtotal.toFixed(2)}</span></div>
        <div className="flex justify-between text-xs"><span className="text-slate-500">Shipping Fee</span><span className="font-medium text-slate-900">{detail.orderSummary.shippingFee}</span></div>
        <div className="flex justify-between text-xs"><span className="text-slate-500">Discount</span><span className="font-medium text-slate-900">₹{detail.orderSummary.discount.toFixed(2)} <span className="text-[9px] bg-yellow-100 text-yellow-800 px-1 py-0.5 rounded">{detail.orderSummary.discountPercent}%</span></span></div>
        <div className="flex justify-between text-xs"><span className="text-emerald-600 font-medium">Bundle Saving</span><span className="text-emerald-600 font-medium">+ ₹{detail.orderSummary.bundleSaving.toFixed(2)}</span></div>
        <div className="flex justify-between text-sm pt-2 border-t border-slate-200"><span className="font-bold text-slate-900">Total To Pay</span><span className="font-bold text-slate-900">₹{detail.orderSummary.totalToPay.toFixed(2)}</span></div>
        <p className="text-[10px] text-slate-400 text-right">18% GST included</p>
        <div className="bg-slate-50 rounded-lg px-3 py-2 text-center">
          <p className="text-[10px] text-slate-500">Next billing date : {detail.orderSummary.nextBillingDate}</p>
        </div>
      </div>
    </div>
  </div>
);

// ============================================================
// ACTIONS SECTION (Pause/Cancel)
// ============================================================
const ActionsSection = ({ onPause, onCancel, isPaused }) => (
  <div className="bg-white rounded-xl border border-slate-200 p-5 mt-6">
    <h4 className="text-sm font-bold text-slate-900 mb-1">ACTIONS</h4>
    <p className="text-xs text-slate-500 mb-4">Manage your actions here</p>
    <div className="flex items-center justify-end gap-3">
      <button onClick={onPause}
        className="flex items-center gap-2 px-5 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors">
        {isPaused ? <Play size={14} /> : <Pause size={14} />}
        {isPaused ? "Resume Subscription" : "Pause Subscription"}
      </button>
      <button onClick={onCancel}
        className="flex items-center gap-2 px-5 py-2.5 bg-white text-red-600 text-sm font-medium rounded-lg border border-red-200 hover:bg-red-50 transition-colors">
        <X size={14} /> Cancel Subscription
      </button>
    </div>
  </div>
);

// ============================================================
// SUBSCRIPTION DETAILS PAGE (Full Page)
// ============================================================
const SubscriptionDetailsPage = ({ detail, onBack, onOpenDrawer }) => {
  // Find the next actionable delivery (first non-fulfilled)
  const nextActionableIdx = detail.orderSequence.findIndex(d => !d.statuses.includes("fulfilled"));
  const nextDeliveryNo = nextActionableIdx >= 0 ? detail.orderSequence[nextActionableIdx].deliveryNo : 1;

  const [expandedDeliveries, setExpandedDeliveries] = useState({ [nextDeliveryNo]: true });
  const [activeDelivery, setActiveDelivery] = useState(3);
  const [isPaused, setIsPaused] = useState(detail.isPaused);
  const [showInfo, setShowInfo] = useState(true);

  const toggleDelivery = (num) => {
    setExpandedDeliveries(prev => ({ ...prev, [num]: !prev[num] }));
  };

  const handleDeliveryClick = (num) => {
    setActiveDelivery(num);
    const el = document.getElementById(`delivery-${num}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Compute payment info
  const hasPaymentIssue = detail.statuses.some(s => ["payment_pending", "payment_due", "upcoming_payment"].includes(s));
  const nextDelivery = detail.orderSequence[nextActionableIdx >= 0 ? nextActionableIdx : 0];
  const nextDeliveryTotal = nextDelivery?.mainProducts?.reduce((sum, p) => sum + (p.price * (p.qty || 1)), 0) || 0;
  const itemCount = detail.orderSequence.reduce((sum, d) => sum + d.mainProducts.length, 0);

  // Split deliveries: upcoming vs past
  const upcomingDeliveries = detail.orderSequence.filter(d => !d.statuses.includes("fulfilled"));
  const pastDeliveries = detail.orderSequence.filter(d => d.statuses.includes("fulfilled"));

  return (
    <div>
      {/* ── Focus Bar ── */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 sm:py-4 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto">
        {/* Row 1: Back + ID + Statuses + Resume */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={onBack} className="flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 transition-colors">
              <ArrowLeft size={14} /> Back
            </button>
            <div className="w-px h-4 bg-slate-200" />
            <span className="text-sm font-bold text-slate-900">{detail.subscriptionId}</span>
            {detail.statuses.map((s, i) => <StatusBadge key={i} status={s} />)}
            <div className="flex items-center gap-1.5 ml-1">
              {detail.tags.map((tag, i) => (
                <span key={i} className="px-2 py-0.5 text-[9px] font-medium bg-slate-100 text-slate-500 rounded-full">{tag}</span>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isPaused && (
              <button onClick={() => setIsPaused(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800 transition-colors">
                <Play size={12} /> Resume
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Key stats */}
        <div className="flex items-start text-xs gap-0 mb-3">
          <div className="shrink-0">
            <span className="text-slate-400 block whitespace-nowrap">Next delivery</span>
            <span className="font-semibold text-slate-900 whitespace-nowrap">{detail.upcomingOrder}</span>
          </div>
          <div className="w-px h-8 bg-slate-200 mx-3 shrink-0" />
          <div className="shrink-0">
            <span className="text-slate-400 block">Items</span>
            <span className="font-semibold text-slate-900 whitespace-nowrap">{itemCount} products</span>
          </div>
          <div className="w-px h-8 bg-slate-200 mx-3 shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="text-slate-400 block">Frequency</span>
            <span className="font-semibold text-slate-900 leading-tight block">{detail.frequency}</span>
          </div>
          {detail.pricing && (
            <>
              <div className="w-px h-8 bg-slate-200 mx-3 shrink-0" />
              <div className="shrink-0">
                <span className="text-slate-400 block whitespace-nowrap">{detail.pricing.label}</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-slate-400 line-through">₹{detail.pricing.originalPrice.toFixed(2)}</span>
                  <span className="font-bold text-slate-900">₹{detail.pricing.price.toFixed(2)}</span>
                </div>
              </div>
            </>
          )}
        </div>
        {/* Row 3: Quick Actions */}
        <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => onOpenDrawer(detail.subscription, "add")}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1">
              <Plus size={12} /> Add
            </button>
            <button onClick={() => onOpenDrawer(detail.subscription, "swap")}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1">
              <ArrowLeftRight size={12} /> Swap
            </button>
            <button onClick={() => onOpenDrawer(detail.subscription, "reschedule")}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1">
              <Calendar size={12} /> Reschedule
            </button>
            {hasPaymentIssue && (
              <button className="hidden md:flex px-3 py-1.5 text-xs font-semibold bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors items-center gap-1.5 shadow-sm">
                <AlertCircle size={12} /> Pay ₹{nextDeliveryTotal.toFixed(2)}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Rest of content in max-width container */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-6">

      {/* ── Payment Due Banner ── */}
      {hasPaymentIssue && (
        <div className="flex items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
              <AlertCircle size={16} className="text-amber-600" />
            </div>
            <div>
              <p className="text-sm font-semibold text-amber-900">Payment of ₹{nextDeliveryTotal.toFixed(2)} is due for Delivery #{nextDeliveryNo}</p>
              <p className="text-xs text-amber-700">Complete payment to ensure uninterrupted delivery</p>
            </div>
          </div>
          <button className="px-4 py-2 bg-amber-600 text-white text-xs font-semibold rounded-lg hover:bg-amber-700 transition-colors shrink-0 shadow-sm">
            Pay ₹{nextDeliveryTotal.toFixed(2)}
          </button>
        </div>
      )}

      {/* ── Delivery Timeline ── */}
      <DeliveryTimeline deliveries={detail.deliveries} activeDelivery={activeDelivery} onDeliveryClick={handleDeliveryClick} />

      {/* ── Upcoming Deliveries (expanded by default) ── */}
      {upcomingDeliveries.length > 0 && (
        <div className="mb-2">
          <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400" /> UPCOMING DELIVERIES
          </h3>
          {upcomingDeliveries.map((delivery, idx) => (
            <DeliverySection
              key={delivery.deliveryNo}
              delivery={delivery}
              isExpanded={!!expandedDeliveries[delivery.deliveryNo]}
              onToggle={() => toggleDelivery(delivery.deliveryNo)}
              activeDelivery={activeDelivery}
              editable={idx === 0}
              onAddProduct={() => onOpenDrawer(detail.subscription, "add")}
              onSwapProduct={() => onOpenDrawer(detail.subscription, "swap")}
              onReschedule={() => onOpenDrawer(detail.subscription, "reschedule")}
            />
          ))}
        </div>
      )}

      {/* ── Past Deliveries (collapsed by default) ── */}
      {pastDeliveries.length > 0 && (
        <div className="mb-6">
          <h3 className="text-sm font-bold text-slate-400 mb-3 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-slate-300" /> PAST DELIVERIES
          </h3>
          {pastDeliveries.map(delivery => (
            <DeliverySection
              key={delivery.deliveryNo}
              delivery={delivery}
              isExpanded={!!expandedDeliveries[delivery.deliveryNo]}
              onToggle={() => toggleDelivery(delivery.deliveryNo)}
              activeDelivery={activeDelivery}
              onAddProduct={() => onOpenDrawer(detail.subscription, "add")}
              onSwapProduct={() => onOpenDrawer(detail.subscription, "swap")}
              onReschedule={() => onOpenDrawer(detail.subscription, "reschedule")}
            />
          ))}
        </div>
      )}

      {/* ── Customer Info (collapsible) ── */}
      <div className="bg-white rounded-xl border border-slate-200 mb-4 overflow-hidden">
        <button onClick={() => setShowInfo(!showInfo)}
          className="w-full flex items-center justify-between px-5 py-4 hover:bg-slate-50 transition-colors">
          <div className="flex items-center gap-2">
            <User size={16} className="text-slate-400" />
            <span className="text-sm font-bold text-slate-900">Customer & Delivery Info</span>
          </div>
          {showInfo ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
        </button>
        {showInfo && (
          <div className="px-5 pb-5 border-t border-slate-100">
            <InfoSection detail={detail} />
          </div>
        )}
      </div>

      {/* ── Subscription Actions ── */}
      <ActionsSection isPaused={isPaused} onPause={() => setIsPaused(!isPaused)} onCancel={() => {}} />

      {/* Footer */}
      <div className="text-center py-8 text-xs text-slate-400">
        <div className="flex items-center justify-center gap-2">
          <span>POWERED BY</span>
          <div className="flex items-center gap-1">
            <div className="w-4 h-4 bg-gradient-to-br from-green-400 to-emerald-600 rounded-sm flex items-center justify-center">
              <Zap size={8} className="text-white" />
            </div>
            <span className="font-bold text-slate-600">StackBack</span>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};

// ════════════════════════════════════════════════════════════
// ORDER DETAILS PAGE
// ════════════════════════════════════════════════════════════

const OrderTimeline = ({ steps }) => (
  <div className="flex items-start gap-0 overflow-x-auto no-scrollbar py-4 mb-4">
    {steps.map((step, idx) => {
      const isCompleted = step.status === "completed";
      const isCurrent = step.status === "current";
      const isLast = idx === steps.length - 1;
      return (
        <div key={idx} className="flex items-start shrink-0">
          <div className="flex flex-col items-center">
            <div className={cn("w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2",
              isCompleted ? "bg-emerald-500 border-emerald-500 text-white" :
              isCurrent ? "bg-blue-500 border-blue-500 text-white" :
              "bg-white border-slate-200 text-slate-400"
            )}>
              {isCompleted ? <Check size={12} /> : <span>{idx + 1}</span>}
            </div>
            <p className={cn("text-[10px] font-medium mt-1.5 text-center w-20",
              isCompleted ? "text-emerald-700" : isCurrent ? "text-blue-700" : "text-slate-400"
            )}>{step.step}</p>
            {step.date && <p className="text-[9px] text-slate-400 text-center w-20">{step.date}</p>}
            {step.trackingId && (
              <p className="text-[9px] text-blue-600 font-medium text-center w-20 mt-0.5">{step.trackingId}</p>
            )}
          </div>
          {!isLast && (
            <div className={cn("h-0.5 w-8 mt-3.5 shrink-0",
              isCompleted ? "bg-emerald-400" : "bg-slate-200"
            )} />
          )}
        </div>
      );
    })}
  </div>
);

const OrderProductCard = ({ product, label }) => (
  <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl">
    <img src={product.image} alt="" className="w-14 h-14 rounded-lg object-cover bg-white shrink-0" />
    <div className="flex-1 min-w-0">
      <p className="text-xs font-medium text-slate-900 line-clamp-2 mb-0.5">{product.title}</p>
      {product.variant && <p className="text-[10px] text-slate-500 line-clamp-1">{product.variant}</p>}
      {product.qty > 0 && <p className="text-[10px] text-slate-500">Qty : {product.qty}</p>}
      <div className="flex items-center gap-1.5 mt-1">
        {product.originalPrice && <span className="text-[10px] text-slate-400 line-through">₹{product.originalPrice.toFixed(2)}</span>}
        <span className="text-xs font-bold text-slate-900">₹{product.price.toFixed(2)}</span>
        {product.discount && <span className="text-[9px] font-bold bg-yellow-100 text-yellow-800 px-1.5 py-0.5 rounded">{product.discount}% Off</span>}
      </div>
    </div>
    {label && (
      <span className={cn("text-[9px] font-bold px-2 py-0.5 rounded-full shrink-0",
        label === "Subscription" ? "bg-blue-100 text-blue-700" : "bg-purple-100 text-purple-700"
      )}>{label}</span>
    )}
  </div>
);

const OrderDetailsPage = ({ order, onBack }) => {
  const isCancelled = order.orderState === "cancelled";

  const subscriptionProducts = order.subscriptionProducts || order.products || [];
  const onetimeProducts = order.onetimeProducts || [];
  const hasMixed = onetimeProducts.length > 0;
  const summary = order.orderSummary || {};
  const hasDetailInfo = order.contactInfo || order.shippingAddress || order.billingAddress || order.payment;
  const hasSummary = summary.subtotal != null;

  return (
    <div>
      {/* ── Focus Bar ── */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 sm:py-4 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto">
          {/* Row 1: Back + Order ID + Statuses */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3 flex-wrap">
              <button onClick={onBack} className="flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 transition-colors">
                <ArrowLeft size={14} /> Back
              </button>
              <div className="w-px h-4 bg-slate-200" />
              <Receipt size={16} className="text-slate-400" />
              <span className="text-sm font-bold text-slate-900">{order.orderId}</span>
              {/* 4-dimensional Shopify statuses — hide closed (admin-only) */}
              {order.financial && <StatusBadge status={order.financial} />}
              {order.fulfillment && <StatusBadge status={order.fulfillment} />}
              {order.orderState && !["open", "closed"].includes(order.orderState) && <StatusBadge status={order.orderState} />}
              {order.shipment && <StatusBadge status={order.shipment} />}
            </div>
          </div>

          {/* Row 2: Tags */}
          <div className="flex items-center gap-1.5 mb-3 flex-wrap">
            <span className={cn("px-2 py-0.5 text-[9px] font-medium rounded-full",
              order.orderType === "One-time" ? "bg-purple-50 text-purple-600" : "bg-blue-50 text-blue-600"
            )}>{order.orderType}</span>
            {(order.tags || []).map((tag, i) => (
              <span key={i} className={cn("px-2 py-0.5 text-[9px] font-medium rounded-full",
                tag === "Prepaid" ? "bg-indigo-50 text-indigo-600" :
                tag === "Mixed" ? "bg-amber-50 text-amber-600" :
                "bg-slate-100 text-slate-500"
              )}>{tag}</span>
            ))}
          </div>

          {/* Row 3: Key stats */}
          <div className="flex items-start text-xs gap-0 mb-1">
            <div className="shrink-0">
              <span className="text-slate-400 block whitespace-nowrap">Ordered on</span>
              <span className="font-semibold text-slate-900 whitespace-nowrap">{order.orderDate}</span>
            </div>
            <div className="w-px h-8 bg-slate-200 mx-3 shrink-0" />
            <div className="shrink-0">
              <span className="text-slate-400 block">Items</span>
              <span className="font-semibold text-slate-900 whitespace-nowrap">{subscriptionProducts.length + onetimeProducts.length} products</span>
            </div>
            <div className="w-px h-8 bg-slate-200 mx-3 shrink-0" />
            <div className="shrink-0">
              <span className="text-slate-400 block">Total</span>
              <span className="font-semibold text-slate-900 whitespace-nowrap">₹{(summary.total || order.total || 0).toFixed(2)}</span>
            </div>
            {order.linkedSubscriptionId && (
              <>
                <div className="w-px h-8 bg-slate-200 mx-3 shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="text-slate-400 block">Subscription</span>
                  <span className="font-semibold text-blue-600 whitespace-nowrap">{order.linkedSubscriptionId}</span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Rest of content */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-6">

        {/* ── Cancelled Banner ── */}
        {isCancelled && (
          <div className="flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4">
            <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center shrink-0">
              <X size={16} className="text-red-600" />
            </div>
            <div>
              <p className="text-sm font-semibold text-red-900">This order has been cancelled</p>
              {order.financial === "refunded" && <p className="text-xs text-red-700">A refund has been processed to your original payment method</p>}
            </div>
          </div>
        )}

        {/* ── Subscription Items ── */}
        {subscriptionProducts.length > 0 && (
          <div className="mb-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-blue-400" />
                {hasMixed ? "SUBSCRIPTION ITEMS" : "ORDER ITEMS"}
              </h3>
              {order.linkedSubscriptionId && (
                <button className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg border border-blue-200 hover:bg-blue-100 transition-colors">
                  <ArrowRight size={12} /> View Subscription {order.linkedSubscriptionId}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {subscriptionProducts.map((product, idx) => (
                <OrderProductCard key={idx} product={product} label={hasMixed ? "Subscription" : undefined} />
              ))}
            </div>
          </div>
        )}

        {/* ── One-time Items (mixed orders) ── */}
        {onetimeProducts.length > 0 && (
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-purple-400" /> ONE-TIME ITEMS
            </h3>
            <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 mb-3">
              <div className="flex items-center gap-1.5 text-[11px] text-amber-700">
                <ShoppingCart size={11} />
                <span className="font-medium">These items were purchased alongside your subscription in the same checkout</span>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {onetimeProducts.map((product, idx) => (
                <OrderProductCard key={idx} product={product} label="One-time" />
              ))}
            </div>
          </div>
        )}

        {/* ── Payment Summary + Address/Contact Info — side by side ── */}
        {(hasSummary || hasDetailInfo) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">

            {/* LEFT: Payment Summary */}
            {hasSummary && (
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Subtotal · {summary.subtotalItems} items</span>
                    <span className="text-slate-800">₹{summary.subtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Shipping</span>
                    <span className="text-slate-800">₹{(summary.shipping || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Taxes</span>
                    <span className="text-slate-800">₹{(summary.tax || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2 mt-2">
                    <span className="text-sm font-bold text-slate-900">Total</span>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 mr-1">{summary.currency || "INR"}</span>
                      <span className="text-sm font-bold text-slate-900">₹{summary.total.toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                {/* Payment method — compact, inside the same card */}
                {order.payment && (
                  <div className="border-t border-slate-100 mt-3 pt-3">
                    <h4 className="text-[10px] font-bold text-slate-400 uppercase mb-1.5">Payment</h4>
                    <p className="text-xs font-medium text-slate-900">{order.payment.method}</p>
                    <p className="text-xs text-slate-600">{order.payment.amount}</p>
                    <p className="text-[10px] text-slate-400">{order.payment.date}</p>
                  </div>
                )}
              </div>
            )}

            {/* RIGHT: Contact + Addresses — compact */}
            {hasDetailInfo && (
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                {order.contactInfo && (
                  <div className="mb-3">
                    <h4 className="text-[10px] font-bold text-slate-400 uppercase mb-1.5">Contact information</h4>
                    <p className="text-xs text-slate-700">{order.contactInfo.name}</p>
                    <p className="text-xs text-slate-500">{order.contactInfo.email}</p>
                  </div>
                )}

                {order.shippingAddress && (
                  <div className="mb-3">
                    <h4 className="text-[10px] font-bold text-slate-400 uppercase mb-1.5">Shipping address</h4>
                    <p className="text-xs text-slate-700">{order.shippingAddress.name}</p>
                    <p className="text-xs text-slate-500">{order.shippingAddress.line1}</p>
                    <p className="text-xs text-slate-500">{order.shippingAddress.line2}</p>
                    <p className="text-xs text-slate-500">{order.shippingAddress.country}</p>
                  </div>
                )}

                {order.shippingMethod && (
                  <div className="mb-3">
                    <h4 className="text-[10px] font-bold text-slate-400 uppercase mb-1.5">Shipping method</h4>
                    <p className="text-xs text-slate-700">{order.shippingMethod}</p>
                  </div>
                )}

                {order.billingAddress && (
                  <div>
                    <h4 className="text-[10px] font-bold text-slate-400 uppercase mb-1.5">Billing address</h4>
                    <p className="text-xs text-slate-700">{order.billingAddress.name}</p>
                    <p className="text-xs text-slate-500">{order.billingAddress.line1}</p>
                    <p className="text-xs text-slate-500">{order.billingAddress.line2}</p>
                    <p className="text-xs text-slate-500">{order.billingAddress.country}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="text-center py-8 text-xs text-slate-400">
          <div className="flex items-center justify-center gap-2">
            <span>POWERED BY</span>
            <div className="flex items-center gap-1">
              <div className="w-4 h-4 bg-gradient-to-br from-green-400 to-emerald-600 rounded-sm flex items-center justify-center">
                <Zap size={8} className="text-white" />
              </div>
              <span className="font-bold text-slate-600">StackBack</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ════════════════════════════════════════════════════════════
// STUB PAGES
// ════════════════════════════════════════════════════════════

const StubPage = ({ title, description, icon: Icon, onNavChange, activeNav }) => (
  <>
  <div className="flex gap-4 max-w-6xl mx-auto px-4 sm:px-6 py-6">
    <LeftSidebar activeNav={activeNav} onNavChange={onNavChange} />
    <div className="flex-1 min-w-0">
      <MobileCTAs />
      <MobileFilterPills activeNav={activeNav} onNavChange={onNavChange} />
      <div className="flex items-center justify-center">
      <div className="text-center py-20">
        <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-4">
          <Icon size={28} className="text-slate-400" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2">{title}</h2>
        <p className="text-sm text-slate-500 max-w-md mx-auto">{description}</p>
        <button onClick={() => onNavChange("subscriptions")}
          className="mt-6 px-6 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors">
          Back to Subscriptions
        </button>
      </div>
      </div>
    </div>
  </div>
  </>
);

const OnetimeBundlesPage = (props) => (
  <StubPage title="One-time Bundles" description="View and manage your one-time bundle purchases and their delivery status." icon={Layers} {...props} />
);

const AllOrdersPage = (props) => (
  <StubPage title="All Orders" description="View your complete order history including subscriptions, one-time purchases, and bundles." icon={Clock} {...props} />
);

const NewSubscriptionPage = (props) => (
  <StubPage title="New Subscription" description="Browse our catalog and start a new subscription. Choose from individual products with flexible delivery schedules." icon={Plus} {...props} />
);

const NewBundlePage = (props) => (
  <StubPage title="New Bundle" description="Mix and match your favorite products to create a custom bundle. Save up to 25% with bundled subscriptions." icon={Layers} {...props} />
);

// ════════════════════════════════════════════════════════════
// NEW PURCHASE FLOWS — Subscription & Bundle Drawers
// ════════════════════════════════════════════════════════════

// ============================================================
// WIDGET PLAN DATA (from stackback-widget)
// ============================================================
const WIDGET_PLANS = [
  {
    id: "essentials", name: "The Essentials Pack",
    schedules: [
      { id: 1, frequency: "Every 2 weeks", deliveries: 10, discount: 30, tag: "Best Value", tagColor: "#16a34a", paymentTypes: ["prepaid", "payg"],
        rewards: [{ name: "Starter Kit Gift Box", variant: "Standard", qty: 1, trigger: 4, img: "🎁" }] },
      { id: 2, frequency: "Every month", deliveries: 10, discount: 20, tag: "Popular", tagColor: "#2563eb", paymentTypes: ["prepaid", "payg"], rewards: [] },
    ],
  },
  {
    id: "premium", name: "The Premium Pack",
    schedules: [
      { id: 3, frequency: "Every 45 days", discount: 40, customerChoice: true, minDeliveries: 2, maxDeliveries: 24, tag: "Most Flexible", tagColor: "#7c3aed", paymentTypes: ["prepaid"], rewards: [] },
      { id: 4, frequency: "Every 2 months", deliveries: 6, discount: 15, tag: null, paymentTypes: ["payg"], rewards: [] },
    ],
  },
];

const WIDGET_BUNDLE_PLANS = [
  { id: "starter", name: "Starter Bundle",
    schedules: [
      { id: 10, frequency: "Every month", deliveries: 6, discount: 25, tag: "Best Value", tagColor: "#7c3aed", paymentTypes: ["prepaid", "payg"], rewards: [] },
      { id: 11, frequency: "Every 6 weeks", deliveries: 4, discount: 18, tag: null, paymentTypes: ["prepaid"], rewards: [] },
    ],
  },
];

const WIDGET_FIXED_BUNDLES = [
  {
    id: "daily-essentials", name: "Daily Essentials Kit", type: "fixed", discount: 35,
    products: [
      { name: "Vitamin C Serum", variant: "30ml", price: 29.99, qty: 1, image: PRODUCT_IMAGES["Vit C"], variantLevels: [{ name: "Size", options: ["30ml", "50ml"] }] },
      { name: "HA Moisturizer", variant: "Normal", price: 34.99, qty: 1, image: PRODUCT_IMAGES["HA"], variantLevels: [{ name: "Skin Type", options: ["Normal", "Oily", "Dry"] }] },
      { name: "SPF 50 Sunscreen", variant: "Default", price: 24.99, qty: 1, image: PRODUCT_IMAGES["SPF50"], variantLevels: [] },
    ],
  },
  {
    id: "glow-protect", name: "Glow & Protect Bundle", type: "fixed", discount: 28,
    products: [
      { name: "Retinol Night Cream", variant: "0.5%", price: 42.99, qty: 1, image: PRODUCT_IMAGES["Retinol"], variantLevels: [{ name: "Strength", options: ["0.25%", "0.5%", "1%"] }] },
      { name: "Collagen Peptide", variant: "Unflavored", price: 49.99, qty: 1, image: PRODUCT_IMAGES["Collagen"], variantLevels: [{ name: "Flavour", options: ["Unflavored", "Berry", "Citrus"] }] },
      { name: "Green Tea Extract", variant: "Default", price: 22.99, qty: 1, image: PRODUCT_IMAGES["GreenTea"], variantLevels: [] },
      { name: "Omega-3 Fish Oil", variant: "60ct", price: 19.99, qty: 1, image: PRODUCT_IMAGES["Omega3"], variantLevels: [{ name: "Count", options: ["60ct", "120ct"] }] },
    ],
  },
  {
    id: "build-your-own", name: "Build Your Own Box", type: "byob", discountMode: "tiered", discount: 0, minProducts: 3, maxProducts: 6,
    tiers: [{ min: 3, discount: 15 }, { min: 4, discount: 20 }, { min: 6, discount: 30 }],
    byobProducts: MOCK_PRODUCTS.slice(0, 6),
  },
  {
    id: "curate-your-routine", name: "Curate Your Routine", type: "byob", discountMode: "flat", discount: 20, minProducts: 2, maxProducts: 5,
    tiers: [],
    byobProducts: MOCK_PRODUCTS.slice(0, 5),
  },
];

const widgetMaxDiscount = (schedules) => Math.max(...schedules.map(s => s.discount));
const widgetFmt = (n) => typeof n === "number" ? n.toFixed(2) : "0.00";

// ============================================================
// WIDGET SCHEDULE CARD (inline schedule option)
// ============================================================
const WidgetScheduleCard = ({ schedule, selected, onClick, customDeliveries, onCustomDeliveriesChange }) => {
  const [rewardOpen, setRewardOpen] = useState(false);
  useEffect(() => { if (!selected) setRewardOpen(false); }, [selected]);
  const hasRewards = !schedule.customerChoice && schedule.rewards && schedule.rewards.length > 0;
  const rewardLabel = hasRewards
    ? schedule.rewards.length === 1
      ? `Free gift on delivery ${schedule.rewards[0].trigger}`
      : `${schedule.rewards.length} free gifts across deliveries`
    : null;

  return (
    <div onClick={onClick}
      className={cn("w-full text-left p-3 rounded-xl border-2 transition-all mb-2 cursor-pointer relative overflow-hidden",
        selected ? "border-slate-900 bg-slate-50" : "border-slate-200 bg-white hover:border-slate-300")}>
      {/* Tag badge — absolute positioned at top-right */}
      {schedule.tag && (
        <span className="absolute top-0 right-3 text-[9px] font-bold text-white px-2 py-0.5 rounded-b" style={{ background: schedule.tagColor }}>{schedule.tag}</span>
      )}

      {/* Main row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className={cn("w-4 h-4 rounded-full border-2 shrink-0 transition-all",
            selected ? "border-[5px] border-slate-900" : "border-slate-300")} />
          <div>
            <p className="text-xs font-semibold text-slate-900">{schedule.frequency}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {schedule.customerChoice ? "You choose how many" : `${schedule.deliveries} deliveries`}
            </p>
          </div>
        </div>
        <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">{schedule.discount}% OFF</span>
      </div>

      {/* Customer choice stepper */}
      {schedule.customerChoice && selected && onCustomDeliveriesChange && (
        <div onClick={e => e.stopPropagation()} className="flex items-center justify-between mt-3 pt-2 border-t border-slate-200">
          <div>
            <p className="text-xs font-medium text-slate-700">How many deliveries?</p>
            <p className="text-[10px] text-slate-400">{schedule.minDeliveries}–{schedule.maxDeliveries}</p>
          </div>
          <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden">
            <button onClick={() => onCustomDeliveriesChange(Math.max(schedule.minDeliveries, (customDeliveries || schedule.minDeliveries) - 1))}
              className="w-8 h-8 text-sm font-bold hover:bg-slate-50 transition-colors">−</button>
            <span className="w-8 text-center text-sm font-bold">{customDeliveries || schedule.minDeliveries}</span>
            <button onClick={() => onCustomDeliveriesChange(Math.min(schedule.maxDeliveries, (customDeliveries || schedule.minDeliveries) + 1))}
              className="w-8 h-8 text-sm font-bold hover:bg-slate-50 transition-colors">+</button>
          </div>
        </div>
      )}

      {/* Reward pill */}
      {hasRewards && (
        <div
          onClick={e => { e.stopPropagation(); if (selected) setRewardOpen(v => !v); }}
          className={cn("inline-flex items-center gap-1.5 mt-2.5 text-[11px] font-semibold px-2 py-1 rounded-md border cursor-pointer transition-colors",
            selected ? "bg-amber-50 text-amber-800 border-amber-200" : "bg-slate-50 text-slate-400 border-slate-200")}>
          <span className="text-sm">🎁</span>
          {rewardLabel}
          {selected && <span className="text-[9px] ml-1">{rewardOpen ? "▲" : "▼"}</span>}
        </div>
      )}

      {/* Reward detail rows — expandable when selected */}
      {selected && rewardOpen && hasRewards && (
        <div onClick={e => e.stopPropagation()} className="mt-2 pt-2 border-t border-dashed border-slate-200 flex flex-col gap-2">
          {schedule.rewards.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-base shrink-0">{r.img}</div>
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold text-slate-900">{r.name}</p>
                <p className="text-[10px] text-slate-500">{r.variant} · Qty {r.qty}</p>
              </div>
              <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 shrink-0 whitespace-nowrap">Delivery {r.trigger}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============================================================
// INLINE SUBSCRIPTION WIDGET (embedded in drawer)
// ============================================================
const WIDGET_COUNTRIES = ["India", "United States", "UAE", "Singapore"];
const WIDGET_STATES = ["Maharashtra", "Karnataka", "Delhi", "Tamil Nadu", "Gujarat", "Rajasthan"];

const InlineSubscriptionWidget = ({ product, variant, quantity, onConfigChange, forceShipOpen, onForceShipConsumed }) => {
  const [intent, setIntent] = useState("subscribe");
  const [paymentType, setPaymentType] = useState("prepaid");
  const [planId, setPlanId] = useState(WIDGET_PLANS[0].id);
  const [selectedSchedule, setSelectedSchedule] = useState(null);
  const [customDeliveries, setCustomDeliveries] = useState(4);
  const [planDropOpen, setPlanDropOpen] = useState(false);
  // Shipping estimator state
  const [shipOpen, setShipOpen] = useState(false);
  const [shipPulsing, setShipPulsing] = useState(false);
  const [shipCountry, setShipCountry] = useState("India");
  const [shipState, setShipState] = useState("");
  const [shipPin, setShipPin] = useState("");
  const [shipResult, setShipResult] = useState(null);

  // Force-open shipping when parent requests it (e.g. grayed CTA clicked)
  useEffect(() => {
    if (forceShipOpen) {
      setShipOpen(true);
      setShipPulsing(true);
      onForceShipConsumed?.();
      const t = setTimeout(() => setShipPulsing(false), 2000);
      return () => clearTimeout(t);
    }
  }, [forceShipOpen]);

  const activePlan = WIDGET_PLANS.find(p => p.id === planId) || WIDGET_PLANS[0];
  const visibleSchedules = activePlan.schedules.filter(s => s.paymentTypes.includes(paymentType));
  const maxDisc = widgetMaxDiscount(WIDGET_PLANS.flatMap(p => p.schedules));

  useEffect(() => {
    setSelectedSchedule(visibleSchedules[0] || null);
  }, [paymentType, planId]);

  useEffect(() => {
    const price = variant?.price || product?.price || 0;
    const schedule = selectedSchedule;
    const effDeliveries = schedule?.customerChoice ? customDeliveries : (schedule?.deliveries || 1);
    const discountedPrice = schedule ? price * (1 - schedule.discount / 100) : price;
    onConfigChange?.({
      intent, paymentType, schedule, planName: activePlan.name,
      pricePerDelivery: discountedPrice, totalDeliveries: effDeliveries,
      totalPrice: paymentType === "prepaid" ? discountedPrice * effDeliveries : discountedPrice,
      discount: schedule?.discount || 0, quantity, shipResult,
    });
  }, [intent, paymentType, selectedSchedule, customDeliveries, variant, quantity, shipResult]);

  return (
    <div className="border-t border-slate-200 pt-4 mt-4">
      {/* Intent Tabs */}
      <div className="flex bg-slate-100 rounded-xl p-1 gap-1 mb-4">
        {[
          { id: "onetime", label: "One-time" },
          { id: "subscribe", label: `Subscribe & Save`, badge: `${maxDisc}% off` },
        ].map(tab => (
          <button key={tab.id} onClick={() => setIntent(tab.id)}
            className={cn("flex-1 py-2 px-2 rounded-lg text-xs font-medium transition-all text-center",
              intent === tab.id ? "bg-white text-slate-900 shadow-sm font-semibold" : "text-slate-500")}>
            {tab.label}
            {tab.badge && intent === tab.id && (
              <span className="block text-[9px] font-bold text-emerald-600 mt-0.5">{tab.badge}</span>
            )}
          </button>
        ))}
      </div>

      {intent === "subscribe" && (
        <>
          {/* Plan dropdown — positioned above payment toggle */}
          {WIDGET_PLANS.length > 1 && (
            <div className="mb-3 relative">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 block">Plan</label>
              <button onClick={() => setPlanDropOpen(v => !v)}
                className={cn("w-full flex items-center justify-between px-3 py-2.5 rounded-xl border-2 transition-all text-left",
                  planDropOpen ? "border-slate-900 rounded-b-none" : "border-slate-200 hover:border-slate-300")}>
                <div>
                  <span className="text-xs font-semibold text-slate-900">{activePlan.name}</span>
                  <span className="block text-[9px] mt-0.5 font-bold text-emerald-600">Up to {widgetMaxDiscount(activePlan.schedules)}% off</span>
                </div>
                <ChevronDown size={14} className={cn("text-slate-400 transition-transform", planDropOpen && "rotate-180")} />
              </button>
              {planDropOpen && (
                <div className="absolute top-full left-0 right-0 z-50 bg-white border-2 border-t border-slate-200 rounded-b-xl overflow-hidden shadow-lg">
                  {WIDGET_PLANS.map(p => {
                    const isSelected = p.id === planId;
                    return (
                      <button key={p.id} onClick={() => { setPlanId(p.id); setPlanDropOpen(false); }}
                        className={cn("w-full flex items-center justify-between px-3 py-2.5 text-left transition-colors border-b border-slate-100 last:border-b-0",
                          isSelected ? "bg-slate-50" : "hover:bg-slate-50")}>
                        <div className="flex items-center gap-2">
                          <div className={cn("w-3.5 h-3.5 rounded-full border-2 shrink-0",
                            isSelected ? "border-[4px] border-slate-900" : "border-slate-300")} />
                          <span className="text-xs font-medium text-slate-900">{p.name}</span>
                        </div>
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">Up to {widgetMaxDiscount(p.schedules)}% off</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Payment toggle */}
          <div className="flex bg-slate-100 rounded-xl p-1 gap-1 mb-4">
            {["prepaid", "payg"].map(pt => (
              <button key={pt} onClick={() => setPaymentType(pt)}
                className={cn("flex-1 py-2 rounded-lg text-xs font-medium transition-all",
                  paymentType === pt ? "bg-slate-900 text-white font-semibold" : "text-slate-500")}>
                {pt === "prepaid" ? "Prepaid" : "Pay as you go"}
              </button>
            ))}
          </div>

          {/* Schedule cards */}
          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 block">Pick your schedule</label>
          {visibleSchedules.map(s => (
            <WidgetScheduleCard key={s.id} schedule={s} selected={selectedSchedule?.id === s.id}
              onClick={() => { setSelectedSchedule(s); if (s.customerChoice) setCustomDeliveries(s.minDeliveries); }}
              customDeliveries={customDeliveries} onCustomDeliveriesChange={setCustomDeliveries} />
          ))}

          {/* Custom deliveries stepper is now integrated inside WidgetScheduleCard */}

          {/* Reward preview */}
          {selectedSchedule?.rewards?.length > 0 && (
            <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg mt-2 mb-2">
              <span className="text-sm">🎁</span>
              <span className="text-[11px] font-medium text-amber-800">
                {selectedSchedule.rewards.length === 1
                  ? `Free gift on delivery ${selectedSchedule.rewards[0].trigger}`
                  : `${selectedSchedule.rewards.length} free gifts across deliveries`}
              </span>
            </div>
          )}

          {/* Shipping Estimator — shown for prepaid mode when a schedule is selected */}
          {paymentType === "prepaid" && selectedSchedule && (
            <div className={cn("border-t border-slate-100 mt-3 pt-3 rounded-lg transition-all", shipPulsing && !shipResult && "ring-2 ring-amber-400 ring-offset-2 bg-amber-50/40")}>
              <button onClick={() => setShipOpen(v => !v)} className="flex items-center gap-1.5 w-full text-left">
                <MapPin size={12} className={shipResult ? "text-emerald-500" : "text-slate-400"} />
                <span className={cn("text-xs font-medium", shipResult ? "text-emerald-600" : "text-slate-500")}>
                  {shipResult ? `${shipState || shipCountry} · ₹${shipResult.fee} shipping/delivery` : "Add location for shipping & tax estimate"}
                </span>
                {!shipResult && <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 ml-1">Required</span>}
                <ChevronDown size={11} className={cn("ml-auto text-slate-400 transition-transform", shipOpen && "rotate-180")} />
              </button>
              {shipOpen && (
                <div className="mt-2.5 flex flex-col gap-2">
                  <select value={shipCountry} onChange={e => { setShipCountry(e.target.value); setShipResult(null); }}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 outline-none">
                    {WIDGET_COUNTRIES.map(c => <option key={c}>{c}</option>)}
                  </select>
                  {shipCountry === "India" && (
                    <select value={shipState} onChange={e => { setShipState(e.target.value); setShipResult(null); }}
                      className={cn("w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none", shipState ? "text-slate-900" : "text-slate-400")}>
                      <option value="">Select state</option>
                      {WIDGET_STATES.map(s => <option key={s}>{s}</option>)}
                    </select>
                  )}
                  <div className="flex gap-2">
                    <input placeholder="Pincode / ZIP" value={shipPin} onChange={e => setShipPin(e.target.value)}
                      className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 outline-none" />
                    <button onClick={() => { if (shipPin.length >= 4) { setShipResult({ fee: 99 }); setShipOpen(false); setShipPulsing(false); } }}
                      className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors">
                      Get Rates
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

// ============================================================
// NEW SUBSCRIPTION PURCHASE DRAWER
// ============================================================
const NewSubscriptionDrawer = ({ isOpen, onClose, onCartAdd }) => {
  const [view, setView] = useState("grid"); // grid | configure
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [selectedOptions, setSelectedOptions] = useState({});
  const [quantity, setQuantity] = useState(1);
  const [widgetConfig, setWidgetConfig] = useState(null);
  const [forceShipOpen, setForceShipOpen] = useState(false);

  useEffect(() => {
    if (isOpen) { setView("grid"); setSelectedProduct(null); setWidgetConfig(null); setQuantity(1); setForceShipOpen(false); }
  }, [isOpen]);

  const handleProductSelect = (product) => {
    setSelectedProduct(product);
    setSelectedVariant(product.variants[0]);
    const initial = {};
    product.options?.forEach((opt, i) => { initial[opt.name] = product.variants[0][`option${i + 1}`]; });
    setSelectedOptions(initial);
    setQuantity(1);
    setWidgetConfig(null);
    setView("configure");
  };

  const handleOptionChange = (optName, value) => {
    const newOpts = { ...selectedOptions, [optName]: value };
    setSelectedOptions(newOpts);
    const match = selectedProduct.variants.find(v =>
      selectedProduct.options.every((opt, i) => v[`option${i + 1}`] === newOpts[opt.name])
    );
    if (match) setSelectedVariant(match);
  };

  const handleAddToCart = () => {
    if (!selectedProduct || !widgetConfig) return;
    // If subscribe prepaid without shipping, force-open shipping estimator instead
    if (widgetConfig.intent === "subscribe" && widgetConfig.paymentType === "prepaid" && !widgetConfig.shipResult) {
      setForceShipOpen(true);
      return;
    }
    const item = {
      id: `new-sub-${Date.now()}`,
      type: widgetConfig.intent === "subscribe" ? "subscription_single" : "onetime_single",
      title: selectedProduct.title,
      variant: selectedVariant?.title || "Default",
      price: selectedVariant?.price || selectedProduct.price,
      quantity,
      image: selectedProduct.image,
      ...(widgetConfig.intent === "subscribe" ? {
        subscriptionPlan: {
          type: widgetConfig.paymentType,
          label: `${widgetConfig.paymentType === "prepaid" ? "Prepaid" : "PAYG"} · ${widgetConfig.schedule?.frequency}`,
          intervalCount: 1, interval: "month",
          totalCycles: widgetConfig.totalDeliveries,
          pricePerDelivery: widgetConfig.pricePerDelivery,
          totalPrice: widgetConfig.totalPrice,
          discount: widgetConfig.discount,
        },
      } : {}),
    };
    onCartAdd?.(item);
    onClose();
  };

  // Compute summary with breakdown
  const price = selectedVariant?.price || selectedProduct?.price || 0;
  const [subSummaryOpen, setSubSummaryOpen] = useState(false);

  let summaryLine = "One-time purchase";
  let summaryAmount = `₹${(price * quantity).toFixed(2)}`;
  let summaryBreakdown = null;
  let summaryActive = false;
  let summaryLabel = "Add to Cart";

  if (widgetConfig?.intent === "subscribe" && widgetConfig.schedule) {
    summaryLine = `${widgetConfig.schedule.frequency} · ${widgetConfig.totalDeliveries} deliver${widgetConfig.totalDeliveries !== 1 ? "ies" : "y"}`;
    summaryLabel = "Subscribe Now";
    const ppd = widgetConfig.pricePerDelivery * quantity;
    const origPerDel = price * quantity;
    const wShipResult = widgetConfig.shipResult;
    const shipFee = widgetConfig.paymentType === "prepaid" ? (wShipResult?.fee || 0) : 0;
    // Prepaid requires shipping — block CTA until resolved
    summaryActive = !(widgetConfig.paymentType === "prepaid" && !wShipResult);

    if (widgetConfig.paymentType === "prepaid") {
      const totalNoShip = ppd * widgetConfig.totalDeliveries;
      const saved = (origPerDel - ppd) * widgetConfig.totalDeliveries;
      if (!wShipResult) {
        summaryAmount = `₹${totalNoShip.toFixed(2)} + shipping`;
        summaryBreakdown = [
          { l: `${widgetConfig.totalDeliveries} × ₹${origPerDel.toFixed(2)}`, v: `₹${(origPerDel * widgetConfig.totalDeliveries).toFixed(2)}`, strike: true },
          { l: `${widgetConfig.discount}% saving`, v: `−₹${saved.toFixed(2)}`, green: true },
          { l: "Shipping & tax", v: "Add location ↑", amber: true },
          { l: "Total today", v: "Pending location", amber: true, bold: true },
        ];
      } else {
        const total = (ppd + shipFee) * widgetConfig.totalDeliveries;
        summaryAmount = `₹${total.toFixed(2)} total`;
        summaryBreakdown = [
          { l: `${widgetConfig.totalDeliveries} × ₹${origPerDel.toFixed(2)}`, v: `₹${(origPerDel * widgetConfig.totalDeliveries).toFixed(2)}`, strike: true },
          { l: `${widgetConfig.discount}% saving`, v: `−₹${saved.toFixed(2)}`, green: true },
          { l: `Shipping ×${widgetConfig.totalDeliveries}`, v: `₹${(shipFee * widgetConfig.totalDeliveries).toFixed(2)}` },
          { l: "Total today", v: `₹${total.toFixed(2)}`, bold: true },
        ];
      }
    } else {
      summaryAmount = `₹${ppd.toFixed(2)}/delivery`;
      summaryBreakdown = [
        { l: "Original per delivery", v: `₹${origPerDel.toFixed(2)}`, strike: true },
        { l: `${widgetConfig.discount}% off`, v: `−₹${(origPerDel - ppd).toFixed(2)}`, green: true },
        { l: "You pay per delivery", v: `₹${ppd.toFixed(2)}`, bold: true },
      ];
    }
  } else if (widgetConfig?.intent === "onetime") {
    summaryActive = true;
    summaryLabel = "Add to Cart";
    summaryAmount = `₹${(price * quantity).toFixed(2)}`;
  } else if (!widgetConfig) {
    summaryLabel = "Choose a plan →";
  }

  return (
    <Overlay isOpen={isOpen} onClose={onClose}>
      <DrawerHeader
        title={view === "grid" ? "New Subscription" : "Configure Product"}
        onClose={onClose}
        onBack={view === "configure" ? () => setView("grid") : undefined}
      />
      {view === "grid" ? (
        <div className="flex-1 overflow-y-auto p-4">
          <p className="text-xs text-slate-500 mb-3">Choose a product to subscribe to</p>
          <PortalProductList mode="add_products" products={MOCK_PRODUCTS} currency="USD" onProductSelected={handleProductSelect} />
        </div>
      ) : (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto p-4">
            {/* Product details */}
            <div className="flex gap-3 items-start mb-4">
              <img src={selectedProduct?.image} alt="" className="w-20 h-20 rounded-lg object-cover bg-slate-100 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-900">{selectedProduct?.title}</p>
                <div className="flex items-center gap-2 mt-1">
                  {selectedProduct?.compareAtPrice && <span className="text-xs text-slate-400 line-through">{formatPrice(selectedProduct.compareAtPrice)}</span>}
                  <span className="text-sm font-semibold text-slate-900">{formatPrice(selectedVariant?.price || price)}</span>
                  {getDiscountPercent(selectedProduct?.compareAtPrice, selectedProduct?.price) && (
                    <span className="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">-{getDiscountPercent(selectedProduct.compareAtPrice, selectedProduct.price)}%</span>
                  )}
                </div>
              </div>
            </div>

            {/* Variant options */}
            {selectedProduct?.options?.filter(o => o.values.length > 1).map(opt => (
              <div key={opt.name} className="mb-3">
                <label className="text-xs font-medium text-slate-600 mb-1.5 block">{opt.name}</label>
                <div className="flex flex-wrap gap-1.5">
                  {opt.values.map(val => (
                    <button key={val} onClick={() => handleOptionChange(opt.name, val)}
                      className={cn("px-3 py-1.5 text-xs font-medium rounded-xl transition-all border",
                        selectedOptions[opt.name] === val ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:border-slate-300")}>
                      {val}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {/* Quantity */}
            <div className="mb-4">
              <label className="text-xs font-medium text-slate-600 mb-1.5 block">Quantity</label>
              <div className="inline-flex items-center rounded-xl border border-slate-200">
                <button onClick={() => setQuantity(Math.max(1, quantity - 1))} className="p-2 hover:bg-slate-50"><Minus size={14} /></button>
                <span className="px-4 py-1.5 text-sm font-medium text-slate-900 min-w-[3rem] text-center">{quantity}</span>
                <button onClick={() => setQuantity(quantity + 1)} className="p-2 hover:bg-slate-50"><Plus size={14} /></button>
              </div>
            </div>

            {/* StackBack Widget inline */}
            <InlineSubscriptionWidget
              product={selectedProduct}
              variant={selectedVariant}
              quantity={quantity}
              onConfigChange={setWidgetConfig}
              forceShipOpen={forceShipOpen}
              onForceShipConsumed={() => setForceShipOpen(false)}
            />
          </div>

          {/* Expandable sticky summary bar */}
          <div className="border-t border-slate-200 bg-white shrink-0 shadow-[0_-4px_20px_rgba(0,0,0,0.07)]">
            {subSummaryOpen && summaryBreakdown && (
              <div className="px-4 pt-3 pb-2 border-b border-slate-100">
                {summaryBreakdown.map((row, i) => (
                  <div key={i} className={cn("flex justify-between text-xs mb-1", row.bold && "border-t border-slate-100 pt-1.5 mt-1")}>
                    <span className="text-slate-500">{row.l}</span>
                    <span className={cn(
                      row.bold && "font-bold text-slate-900",
                      row.strike && "line-through text-slate-400",
                      row.green && "text-emerald-600 font-medium",
                      row.amber && "text-amber-600 font-medium",
                      !row.bold && !row.strike && !row.green && !row.amber && "text-slate-500"
                    )}>{row.v}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center px-4 py-3 gap-3">
              {summaryAmount ? (
                <button onClick={() => summaryBreakdown && setSubSummaryOpen(v => !v)} className="flex-1 text-left">
                  <p className="text-[11px] text-slate-500">{summaryLine}</p>
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-sm font-bold text-slate-900">{summaryAmount}</span>
                    {summaryBreakdown && <ChevronUp size={10} className={cn("text-slate-400 transition-transform", !subSummaryOpen && "rotate-180")} />}
                  </div>
                </button>
              ) : (
                <div className="flex-1 text-xs text-slate-400">{summaryLine}</div>
              )}
              <button onClick={handleAddToCart}
                className={cn("px-5 py-2.5 rounded-xl text-sm font-bold transition-colors shrink-0 whitespace-nowrap",
                  summaryActive ? "bg-slate-900 text-white hover:bg-slate-800" : "bg-slate-200 text-slate-400 cursor-not-allowed")}>
                {summaryLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </Overlay>
  );
};

// ============================================================
// BUNDLE CARD (with overlapping product thumbnails)
// ============================================================
const BundleCard = ({ bundle, onSelect }) => {
  const isFixed = bundle.type === "fixed";
  const isByob = bundle.type === "byob";
  const productCount = isFixed ? bundle.products.length : (bundle.byobProducts || []).length;
  const orig = isFixed ? bundle.products.reduce((a, p) => a + p.price * p.qty, 0) : 0;
  const final = isFixed ? (orig * (1 - bundle.discount / 100)).toFixed(2) : null;
  const displayProducts = isFixed ? bundle.products.slice(0, 4) : (bundle.byobProducts || []).slice(0, 4);
  const extraCount = Math.max(0, productCount - 4);
  const isFlat = isByob && bundle.discountMode === "flat";
  const maxTierDiscount = isByob && bundle.tiers?.length > 0 ? Math.max(...bundle.tiers.map(t => t.discount)) : 0;

  return (
    <button onClick={() => onSelect(bundle)}
      className="w-full text-left bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 hover:shadow-sm transition-all">
      {/* Type badge + discount info */}
      <div className="flex items-center justify-between mb-3">
        <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-full",
          isFixed ? "bg-purple-50 text-purple-700 border border-purple-200" : "bg-teal-50 text-teal-700 border border-teal-200")}>
          {isFixed ? "Fixed Bundle" : "Build Your Own"}
        </span>
        {isFixed && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">{bundle.discount}% OFF</span>}
        {isByob && isFlat && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">Flat {bundle.discount}% OFF</span>}
        {isByob && !isFlat && maxTierDiscount > 0 && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">Up to {maxTierDiscount}% OFF</span>}
      </div>

      {/* Bundle name */}
      <p className="text-sm font-semibold text-slate-900 mb-2.5">{bundle.name}</p>

      {/* Overlapping product circles — shown for both fixed and BYOB */}
      {displayProducts.length > 0 ? (
        <div className="flex items-center mb-3">
          <div className="flex -space-x-2.5">
            {displayProducts.map((p, i) => (
              <img key={i} src={p.image || p.img} alt="" className="w-9 h-9 rounded-full border-2 border-white object-cover bg-slate-100" style={{ zIndex: displayProducts.length - i }} />
            ))}
            {extraCount > 0 && (
              <div className="w-9 h-9 rounded-full border-2 border-white bg-slate-100 flex items-center justify-center text-[10px] font-bold text-slate-500" style={{ zIndex: 0 }}>
                +{extraCount}
              </div>
            )}
          </div>
          <span className="text-[10px] text-slate-500 ml-2.5">
            {isFixed ? `${productCount} product${productCount !== 1 ? "s" : ""}` : `Pick ${bundle.minProducts}–${bundle.maxProducts} products`}
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 mb-3">
          <div className="w-9 h-9 rounded-full bg-teal-50 border-2 border-teal-200 flex items-center justify-center">
            <Plus size={14} className="text-teal-600" />
          </div>
          <span className="text-[10px] text-slate-500">Pick {bundle.minProducts}–{bundle.maxProducts} products</span>
        </div>
      )}

      {/* Pricing */}
      {isFixed ? (
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-slate-400 line-through">₹{orig.toFixed(2)}</span>
          <span className="text-xs font-bold text-slate-900">₹{final}</span>
        </div>
      ) : isFlat ? (
        <p className="text-[10px] text-teal-600 font-medium">Flat {bundle.discount}% off on {bundle.minProducts}+ items</p>
      ) : (
        <p className="text-[10px] text-teal-600 font-medium">Discounts unlock as you add items</p>
      )}
    </button>
  );
};

// ============================================================
// NEW BUNDLE PURCHASE DRAWER
// ============================================================
const NewBundleDrawer = ({ isOpen, onClose, onCartAdd }) => {
  const [view, setView] = useState("grid"); // grid | configure_fixed | configure_byob
  const [selectedBundle, setSelectedBundle] = useState(null);
  const [bundleWidgetConfig, setBundleWidgetConfig] = useState(null);
  const [buyMode, setBuyMode] = useState("onetime"); // onetime | subscribe
  const [bundlePaymentType, setBundlePaymentType] = useState("prepaid");
  const [bundleSchedule, setBundleSchedule] = useState(null);
  // BYOB state
  const [byobSelections, setByobSelections] = useState({});
  // Variant state for fixed bundle products
  const [fixedVariants, setFixedVariants] = useState({});
  // Variant state for BYOB products
  const [byobVariants, setByobVariants] = useState({});
  // Shipping estimator for bundle subscribe prepaid
  const [bundleShipOpen, setBundleShipOpen] = useState(false);
  const [bundleShipCountry, setBundleShipCountry] = useState("India");
  const [bundleShipState, setBundleShipState] = useState("");
  const [bundleShipPin, setBundleShipPin] = useState("");
  const [bundleShipResult, setBundleShipResult] = useState(null);

  useEffect(() => {
    if (isOpen) { setView("grid"); setSelectedBundle(null); setBundleWidgetConfig(null); setBuyMode("onetime"); setByobSelections({}); setFixedVariants({}); setByobVariants({}); setBundleShipResult(null); }
  }, [isOpen]);

  const activeBundlePlan = WIDGET_BUNDLE_PLANS[0];
  const visibleBundleSchedules = activeBundlePlan.schedules.filter(s => s.paymentTypes.includes(bundlePaymentType));

  useEffect(() => {
    setBundleSchedule(visibleBundleSchedules[0] || null);
  }, [bundlePaymentType]);

  const handleBundleSelect = (bundle) => {
    setSelectedBundle(bundle);
    setBuyMode("onetime");
    setBundleWidgetConfig(null);
    if (bundle.type === "fixed") {
      setView("configure_fixed");
    } else {
      setByobSelections({});
      setView("configure_byob");
    }
  };

  // Compute bundle totals
  const isFixed = selectedBundle?.type === "fixed";
  const bundleProducts = isFixed ? selectedBundle?.products || [] : [];
  const bundleOrig = isFixed ? bundleProducts.reduce((a, p) => a + p.price * p.qty, 0) : 0;
  const bundleDiscount = isFixed ? selectedBundle?.discount || 0 : 0;
  const bundleFinal = isFixed ? bundleOrig * (1 - bundleDiscount / 100) : 0;

  // BYOB totals — variant-aware pricing, supports tiered or flat discount
  const byobTotal = Object.values(byobSelections).reduce((a, b) => a + b, 0);
  const byobProducts = (!isFixed && selectedBundle?.byobProducts) ? selectedBundle.byobProducts : MOCK_PRODUCTS;
  const getByobPrice = (p) => {
    const selectedOpts = byobVariants[p.id] || {};
    const hasOptions = (p.options || []).filter(o => o.values.length > 1).length > 0;
    if (!hasOptions) return p.price;
    const matched = p.variants.find(v => (p.options || []).every((opt, i) => v[`option${i + 1}`] === (selectedOpts[i] || opt.values[0])));
    return matched?.price || p.price;
  };
  const byobRaw = byobProducts.reduce((a, p) => a + getByobPrice(p) * (byobSelections[p.id] || 0), 0);
  const isFlatDiscount = selectedBundle?.discountMode === "flat";
  const byobTiers = selectedBundle?.tiers || [{ min: 3, discount: 15 }, { min: 4, discount: 20 }, { min: 6, discount: 30 }];
  const byobTier = isFlatDiscount
    ? (byobTotal >= (selectedBundle?.minProducts || 2) ? { discount: selectedBundle.discount, min: selectedBundle.minProducts } : null)
    : [...byobTiers].reverse().find(t => byobTotal >= t.min) || null;
  const byobFinal = byobTier ? byobRaw * (1 - byobTier.discount / 100) : byobRaw;
  const byobNextTier = isFlatDiscount
    ? (byobTotal < (selectedBundle?.minProducts || 2) ? { min: selectedBundle.minProducts, discount: selectedBundle.discount } : null)
    : byobTiers.find(t => byobTotal < t.min);

  const effectivePrice = isFixed ? bundleFinal : byobFinal;
  const effectiveDiscount = isFixed ? bundleDiscount : (byobTier?.discount || 0);

  // Subscribe pricing
  const subDiscount = bundleSchedule?.discount || 0;
  const subPrice = effectivePrice * (1 - subDiscount / 100);
  const subDeliveries = bundleSchedule?.deliveries || 1;

  const [bundleSummaryOpen, setBundleSummaryOpen] = useState(false);

  let bundleSummaryLine = `${isFixed ? "Fixed" : "Custom"} bundle · ${effectiveDiscount}% off`;
  let bundleSummaryAmount = `₹${effectivePrice.toFixed(2)}`;
  let bundleSummaryBreakdown = null;
  let bundleSummaryActive = false;
  let bundleSummaryLabel = "Add Bundle";
  const effectiveOrig = isFixed ? bundleOrig : byobRaw;

  const canCheckout = isFixed ? true : (byobTier !== null);
  const byobNotReady = !isFixed && !byobTier;

  if (byobNotReady) {
    bundleSummaryLabel = byobTotal > 0 ? `Add ${(byobTiers[0]?.min || 3) - byobTotal} more` : "Select items";
    bundleSummaryLine = byobTotal > 0 ? `${byobTotal} item${byobTotal !== 1 ? "s" : ""} selected` : "Select items to build your box";
    bundleSummaryAmount = byobTotal > 0 ? `₹${byobRaw.toFixed(2)}` : "";
  } else if (buyMode === "onetime") {
    bundleSummaryActive = true;
    bundleSummaryLabel = "Add Bundle";
    bundleSummaryLine = `${isFixed ? "Fixed Bundle" : `${byobTotal} items`} · ${effectiveDiscount}% OFF`;
    bundleSummaryAmount = `₹${effectivePrice.toFixed(2)}`;
    bundleSummaryBreakdown = [
      { l: "Original value", v: `₹${effectiveOrig.toFixed(2)}`, strike: true },
      { l: `${effectiveDiscount}% bundle discount`, v: `−₹${(effectiveOrig - effectivePrice).toFixed(2)}`, green: true },
      { l: "You pay", v: `₹${effectivePrice.toFixed(2)}`, bold: true },
    ];
  } else if (buyMode === "subscribe") {
    if (!bundleSchedule) {
      bundleSummaryLabel = "Choose a schedule →";
      bundleSummaryLine = `${isFixed ? "Fixed Bundle" : `${byobTotal} items`} · ${effectiveDiscount}% OFF`;
      bundleSummaryAmount = `₹${effectivePrice.toFixed(2)}`;
    } else {
      // Prepaid requires shipping — block CTA until resolved
      bundleSummaryActive = !(bundlePaymentType === "prepaid" && !bundleShipResult);
      bundleSummaryLabel = "Subscribe to Bundle";
      bundleSummaryLine = `${bundleSchedule.frequency} · ${subDeliveries} deliveries`;
      const shipFee = bundlePaymentType === "prepaid" ? (bundleShipResult?.fee || 0) : 0;
      if (bundlePaymentType === "prepaid") {
        const totalNoShip = subPrice * subDeliveries;
        if (!bundleShipResult) {
          bundleSummaryAmount = `₹${totalNoShip.toFixed(2)} + shipping`;
          bundleSummaryBreakdown = [
            { l: "Bundle/delivery", v: `₹${effectivePrice.toFixed(2)}`, strike: true },
            { l: `${subDiscount}% off`, v: `−₹${(effectivePrice - subPrice).toFixed(2)}/delivery`, green: true },
            { l: "Shipping & tax", v: "Add location ↑", amber: true },
            { l: "Total today", v: "Pending location", amber: true, bold: true },
          ];
        } else {
          const total = (subPrice + shipFee) * subDeliveries;
          bundleSummaryAmount = `₹${total.toFixed(2)} total`;
          bundleSummaryBreakdown = [
            { l: "Bundle/delivery", v: `₹${effectivePrice.toFixed(2)}`, strike: true },
            { l: `${subDiscount}% off`, v: `−₹${(effectivePrice - subPrice).toFixed(2)}/delivery`, green: true },
            { l: `Shipping ×${subDeliveries}`, v: `₹${(shipFee * subDeliveries).toFixed(2)}` },
            { l: "Total today", v: `₹${total.toFixed(2)}`, bold: true },
          ];
        }
      } else {
        bundleSummaryAmount = `₹${subPrice.toFixed(2)}/delivery`;
        bundleSummaryBreakdown = [
          { l: "Bundle/delivery", v: `₹${effectivePrice.toFixed(2)}`, strike: true },
          { l: `${subDiscount}% off`, v: `−₹${(effectivePrice - subPrice).toFixed(2)}`, green: true },
          { l: "Per delivery", v: `₹${subPrice.toFixed(2)}`, bold: true },
        ];
      }
    }
  }

  const [forceBundleShipOpen, setForceBundleShipOpen] = useState(false);

  const handleAddToCart = () => {
    if (!canCheckout) return;
    // If subscribe prepaid without shipping, force-open shipping estimator instead
    if (buyMode === "subscribe" && bundlePaymentType === "prepaid" && !bundleShipResult) {
      setBundleShipOpen(true);
      setForceBundleShipOpen(true);
      setTimeout(() => setForceBundleShipOpen(false), 2000);
      return;
    }
    const item = {
      id: `new-bundle-${Date.now()}`,
      type: buyMode === "subscribe" ? "subscription_bundle" : "onetime_bundle",
      title: selectedBundle?.name || "Custom Bundle",
      price: effectivePrice,
      quantity: 1,
      image: isFixed ? bundleProducts[0]?.image : PRODUCT_IMAGES["GEB"],
      products: isFixed
        ? bundleProducts.map(p => ({ title: p.name, variant: p.variant, price: p.price, quantity: p.qty }))
        : byobProducts.filter(p => byobSelections[p.id] > 0).map(p => ({ title: p.title, variant: p.variants?.[0]?.title || "", price: getByobPrice(p), quantity: byobSelections[p.id] })),
      ...(buyMode === "subscribe" && bundleSchedule ? {
        subscriptionPlan: {
          type: bundlePaymentType,
          label: `${bundlePaymentType === "prepaid" ? "Prepaid" : "PAYG"} · ${bundleSchedule.frequency}`,
          intervalCount: 1, interval: "month",
          totalCycles: subDeliveries,
          pricePerDelivery: subPrice,
          totalPrice: bundlePaymentType === "prepaid" ? subPrice * subDeliveries : null,
          discount: subDiscount,
        },
      } : {}),
    };
    onCartAdd?.(item);
    onClose();
  };

  return (
    <Overlay isOpen={isOpen} onClose={onClose}>
      <DrawerHeader
        title={view === "grid" ? "New Bundle" : (isFixed ? selectedBundle?.name : "Build Your Box")}
        onClose={onClose}
        onBack={view !== "grid" ? () => setView("grid") : undefined}
      />
      {view === "grid" ? (
        <div className="flex-1 overflow-y-auto p-4">
          <p className="text-xs text-slate-500 mb-3">Choose a bundle or build your own</p>
          <div className="grid grid-cols-1 gap-3">
            {WIDGET_FIXED_BUNDLES.map(bundle => (
              <BundleCard key={bundle.id} bundle={bundle} onSelect={handleBundleSelect} />
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto p-4">
            {/* Fixed bundle: show products */}
            {isFixed && (
              <>
                <div className="space-y-2 mb-4">
                  {bundleProducts.map((p, i) => (
                    <div key={i} className="p-3 bg-slate-50 rounded-xl">
                      <div className="flex items-start gap-3">
                        <img src={p.image} alt="" className="w-12 h-12 rounded-lg object-cover bg-white shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-medium text-slate-900">{p.name}</p>
                            <span className="text-[10px] font-semibold text-slate-500 bg-slate-200 px-2 py-0.5 rounded shrink-0">×{p.qty}</span>
                          </div>
                          {/* Variant dropdowns — cosmetic only in fixed bundles */}
                          {(p.variantLevels || []).length > 0 && (
                            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
                              {(p.variantLevels || []).map((lvl, lvlIdx) => (
                                <div key={lvlIdx} className="flex items-center gap-1">
                                  <span className="text-[10px] font-semibold text-slate-400">{lvl.name}:</span>
                                  <select
                                    value={(fixedVariants[i] || {})[lvlIdx] || lvl.options[0]}
                                    onChange={e => setFixedVariants(prev => ({ ...prev, [i]: { ...(prev[i] || {}), [lvlIdx]: e.target.value } }))}
                                    className="text-[11px] font-medium text-slate-900 bg-white border border-slate-200 rounded-md px-1.5 py-0.5 outline-none cursor-pointer">
                                    {lvl.options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                                  </select>
                                </div>
                              ))}
                            </div>
                          )}
                          <p className="text-[10px] text-slate-500 mt-1">₹{p.price.toFixed(2)} each</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between p-3 bg-emerald-50 rounded-xl border border-emerald-200 mb-4">
                  <div>
                    <span className="text-[10px] text-slate-400 line-through">₹{bundleOrig.toFixed(2)}</span>
                    <span className="text-xs font-bold text-emerald-700 ml-2">Save ₹{(bundleOrig - bundleFinal).toFixed(2)}</span>
                  </div>
                  <span className="text-sm font-bold text-slate-900">₹{bundleFinal.toFixed(2)}</span>
                </div>
              </>
            )}

            {/* BYOB: product picker */}
            {!isFixed && (
              <>
                {/* Discount progress — adapts for flat vs tiered */}
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 mb-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {byobTier
                        ? `🎉 ${byobTier.discount}% OFF ${isFlatDiscount ? "applied" : "unlocked"}`
                        : `Add ${((isFlatDiscount ? selectedBundle?.minProducts : byobTiers[0]?.min) || 3) - byobTotal} more to unlock ${(isFlatDiscount ? selectedBundle?.discount : byobTiers[0]?.discount) || 0}% off`}
                    </span>
                    {!isFlatDiscount && byobNextTier && <span className="text-[10px] text-slate-500">+{byobNextTier.min - byobTotal} for {byobNextTier.discount}%</span>}
                  </div>
                  <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div className={cn("h-full rounded-full transition-all", byobTier ? "bg-emerald-500" : "bg-slate-400")}
                      style={{ width: `${Math.min(100, (byobTotal / ((isFlatDiscount ? selectedBundle?.minProducts : byobTiers[byobTiers.length - 1]?.min) || 6)) * 100)}%` }} />
                  </div>
                  {!isFlatDiscount && byobTiers.length > 0 && (
                    <div className="flex justify-between mt-1.5">
                      {byobTiers.map((t, i) => <span key={i} className={cn("text-[9px] font-semibold", byobTotal >= t.min ? "text-emerald-600" : "text-slate-400")}>{t.min} items · {t.discount}% off</span>)}
                    </div>
                  )}
                </div>

                {/* Product list with variant selectors + qty steppers */}
                <div className="space-y-2 mb-4">
                  {byobProducts.map(p => {
                    const count = byobSelections[p.id] || 0;
                    const hasOptions = (p.options || []).filter(o => o.values.length > 1).length > 0;
                    // Get active variant price based on selected variant options
                    const selectedOpts = byobVariants[p.id] || {};
                    const matchedVariant = hasOptions
                      ? p.variants.find(v => (p.options || []).every((opt, i) => v[`option${i + 1}`] === (selectedOpts[i] || opt.values[0])))
                      : p.variants[0];
                    const activePrice = matchedVariant?.price || p.price;
                    return (
                      <div key={p.id} className="p-3 bg-white rounded-xl border border-slate-200">
                        <div className="flex items-start gap-3">
                          <img src={p.image} alt="" className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium text-slate-900 truncate">{p.title}</p>
                            {/* Variant dropdowns — price-changing for BYOB */}
                            {hasOptions && (
                              <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
                                {(p.options || []).filter(o => o.values.length > 1).map((opt, optIdx) => (
                                  <div key={optIdx} className="flex items-center gap-1">
                                    <span className="text-[10px] font-semibold text-slate-400">{opt.name}:</span>
                                    <select
                                      value={(byobVariants[p.id] || {})[optIdx] || opt.values[0]}
                                      onChange={e => setByobVariants(prev => ({ ...prev, [p.id]: { ...(prev[p.id] || {}), [optIdx]: e.target.value } }))}
                                      className="text-[11px] font-medium text-slate-900 bg-white border border-slate-200 rounded-md px-1.5 py-0.5 outline-none cursor-pointer">
                                      {opt.values.map(val => <option key={val} value={val}>{val}</option>)}
                                    </select>
                                  </div>
                                ))}
                              </div>
                            )}
                            <p className="text-[10px] text-slate-500 mt-1">₹{activePrice.toFixed(2)}</p>
                          </div>
                          <div className={cn("flex items-center border rounded-lg overflow-hidden shrink-0 transition-colors", count > 0 ? "border-slate-900" : "border-slate-200")}>
                            <button onClick={() => setByobSelections(prev => ({ ...prev, [p.id]: Math.max(0, (prev[p.id] || 0) - 1) }))}
                              className={cn("w-7 h-7 text-xs font-bold transition-colors", count > 0 ? "bg-slate-900 text-white" : "text-slate-300")}>−</button>
                            <span className="w-6 text-center text-xs font-bold">{count}</span>
                            <button onClick={() => setByobSelections(prev => ({ ...prev, [p.id]: (prev[p.id] || 0) + 1 }))}
                              className="w-7 h-7 text-xs font-bold bg-slate-50 text-slate-900">+</button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* BYOB price summary */}
                {byobTotal > 0 && (
                  <div className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 mb-4">
                    <span className="text-xs text-slate-500">{byobTotal} items {byobTier ? `· ${byobTier.discount}% off` : ""}</span>
                    <div className="flex items-center gap-2">
                      {byobTier && <span className="text-[10px] text-slate-400 line-through">₹{byobRaw.toFixed(2)}</span>}
                      <span className="text-sm font-bold text-slate-900">₹{byobFinal.toFixed(2)}</span>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Buy mode: One-time vs Subscribe */}
            {canCheckout && (
              <div className="border-t border-slate-200 pt-4 mt-2">
                <div className="flex items-center gap-2 mb-3">
                  <div className="flex-1 h-px bg-slate-200" />
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">How do you want to buy?</span>
                  <div className="flex-1 h-px bg-slate-200" />
                </div>
                <div className="flex gap-2 mb-4">
                  {[
                    { id: "onetime", label: "One-time", sub: `₹${effectivePrice.toFixed(2)}` },
                    { id: "subscribe", label: "Subscribe", sub: `Extra ${widgetMaxDiscount(WIDGET_BUNDLE_PLANS.flatMap(p => p.schedules))}% off` },
                  ].map(opt => (
                    <button key={opt.id} onClick={() => setBuyMode(opt.id)}
                      className={cn("flex-1 p-3 rounded-xl border-2 text-center transition-all",
                        buyMode === opt.id ? (opt.id === "subscribe" ? "border-purple-500 bg-purple-50" : "border-slate-900 bg-slate-50") : "border-slate-200")}>
                      <p className="text-xs font-semibold text-slate-900">{opt.label}</p>
                      <p className={cn("text-[10px] font-bold mt-0.5", opt.id === "subscribe" ? "text-emerald-600" : "text-slate-700")}>{opt.sub}</p>
                    </button>
                  ))}
                </div>

                {buyMode === "subscribe" && (
                  <>
                    <div className="flex bg-slate-100 rounded-xl p-1 gap-1 mb-3">
                      {["prepaid", "payg"].map(pt => (
                        <button key={pt} onClick={() => setBundlePaymentType(pt)}
                          className={cn("flex-1 py-2 rounded-lg text-xs font-medium transition-all",
                            bundlePaymentType === pt ? "bg-slate-900 text-white font-semibold" : "text-slate-500")}>
                          {pt === "prepaid" ? "Prepaid" : "Pay as you go"}
                        </button>
                      ))}
                    </div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 block">Pick your schedule</label>
                    {visibleBundleSchedules.map(s => (
                      <WidgetScheduleCard key={s.id} schedule={s} selected={bundleSchedule?.id === s.id}
                        onClick={() => setBundleSchedule(s)} />
                    ))}

                    {/* Shipping estimator for bundle prepaid */}
                    {bundlePaymentType === "prepaid" && bundleSchedule && (
                      <div className={cn("border-t border-slate-100 mt-3 pt-3 rounded-lg transition-all", forceBundleShipOpen && !bundleShipResult && "ring-2 ring-amber-400 ring-offset-2 bg-amber-50/40")}>
                        <button onClick={() => setBundleShipOpen(v => !v)} className="flex items-center gap-1.5 w-full text-left">
                          <MapPin size={12} className={bundleShipResult ? "text-emerald-500" : "text-slate-400"} />
                          <span className={cn("text-xs font-medium", bundleShipResult ? "text-emerald-600" : "text-slate-500")}>
                            {bundleShipResult ? `${bundleShipState || bundleShipCountry} · ₹${bundleShipResult.fee} shipping/delivery` : "Add location for shipping & tax estimate"}
                          </span>
                          {!bundleShipResult && <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 ml-1">Required</span>}
                          <ChevronDown size={11} className={cn("ml-auto text-slate-400 transition-transform", bundleShipOpen && "rotate-180")} />
                        </button>
                        {bundleShipOpen && (
                          <div className="mt-2.5 flex flex-col gap-2">
                            <select value={bundleShipCountry} onChange={e => { setBundleShipCountry(e.target.value); setBundleShipResult(null); }}
                              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 outline-none">
                              {WIDGET_COUNTRIES.map(c => <option key={c}>{c}</option>)}
                            </select>
                            {bundleShipCountry === "India" && (
                              <select value={bundleShipState} onChange={e => { setBundleShipState(e.target.value); setBundleShipResult(null); }}
                                className={cn("w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white outline-none", bundleShipState ? "text-slate-900" : "text-slate-400")}>
                                <option value="">Select state</option>
                                {WIDGET_STATES.map(s => <option key={s}>{s}</option>)}
                              </select>
                            )}
                            <div className="flex gap-2">
                              <input placeholder="Pincode / ZIP" value={bundleShipPin} onChange={e => setBundleShipPin(e.target.value)}
                                className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 outline-none" />
                              <button onClick={() => { if (bundleShipPin.length >= 4) { setBundleShipResult({ fee: 99 }); setBundleShipOpen(false); setForceBundleShipOpen(false); } }}
                                className="px-3 py-2 rounded-lg text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors">
                                Get Rates
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Expandable sticky summary bar */}
          <div className="border-t border-slate-200 bg-white shrink-0 shadow-[0_-4px_20px_rgba(0,0,0,0.07)]">
            {bundleSummaryOpen && bundleSummaryBreakdown && (
              <div className="px-4 pt-3 pb-2 border-b border-slate-100">
                {bundleSummaryBreakdown.map((row, i) => (
                  <div key={i} className={cn("flex justify-between text-xs mb-1", row.bold && "border-t border-slate-100 pt-1.5 mt-1")}>
                    <span className="text-slate-500">{row.l}</span>
                    <span className={cn(
                      row.bold && "font-bold text-slate-900",
                      row.strike && "line-through text-slate-400",
                      row.green && "text-emerald-600 font-medium",
                      row.amber && "text-amber-600 font-medium",
                      !row.bold && !row.strike && !row.green && !row.amber && "text-slate-500"
                    )}>{row.v}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center px-4 py-3 gap-3">
              {bundleSummaryAmount ? (
                <button onClick={() => bundleSummaryBreakdown && setBundleSummaryOpen(v => !v)} className="flex-1 text-left">
                  <p className="text-[11px] text-slate-500">{bundleSummaryLine}</p>
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-sm font-bold text-slate-900">{bundleSummaryAmount}</span>
                    {bundleSummaryBreakdown && <ChevronUp size={10} className={cn("text-slate-400 transition-transform", !bundleSummaryOpen && "rotate-180")} />}
                  </div>
                </button>
              ) : (
                <div className="flex-1 text-xs text-slate-400">{bundleSummaryLine}</div>
              )}
              <button onClick={handleAddToCart}
                className={cn("px-5 py-2.5 rounded-xl text-sm font-bold transition-colors shrink-0 whitespace-nowrap",
                  bundleSummaryActive ? (buyMode === "subscribe" ? "bg-purple-600 text-white hover:bg-purple-700" : "bg-slate-900 text-white hover:bg-slate-800") : "bg-slate-200 text-slate-400 cursor-not-allowed")}>
                {bundleSummaryLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </Overlay>
  );
};

// ════════════════════════════════════════════════════════════
// APP — Full Portal with navigation
// ════════════════════════════════════════════════════════════

export default function App() {
  // Navigation
  const [currentPage, setCurrentPage] = useState("subscriptions"); // subscriptions | detail | onetime_bundles | all_orders | new_subscription | new_bundle
  const [activeNav, setActiveNav] = useState("subscriptions");
  const [selectedSubscription, setSelectedSubscription] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);

  // Drawers
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSubscription, setDrawerSubscription] = useState(null);
  const [drawerTab, setDrawerTab] = useState("swap");
  const [cartOpen, setCartOpen] = useState(false);
  const [fullCartOpen, setFullCartOpen] = useState(false);
  const [newSubDrawerOpen, setNewSubDrawerOpen] = useState(false);
  const [newBundleDrawerOpen, setNewBundleDrawerOpen] = useState(false);

  // Cart
  const [cartItems, setCartItems] = useState([]);
  const [notification, setNotification] = useState(null);

  const showNotification = (msg) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3000);
  };

  const handleNavChange = (nav) => {
    setActiveNav(nav);
    setCurrentPage(nav);
  };

  const handleViewDetails = (sub) => {
    setSelectedSubscription(sub);
    setCurrentPage("detail");
  };

  const handleBackToList = () => {
    setCurrentPage("subscriptions");
    setActiveNav("subscriptions");
    setSelectedSubscription(null);
  };

  const handleViewOrderDetails = (order) => {
    // For the demo, merge with DETAIL_ORDER if it's the same order to get full detail fields
    const detail = order.id === DETAIL_ORDER.id ? { ...DETAIL_ORDER, ...order, orderSummary: DETAIL_ORDER.orderSummary, contactInfo: DETAIL_ORDER.contactInfo, shippingAddress: DETAIL_ORDER.shippingAddress, billingAddress: DETAIL_ORDER.billingAddress, shippingMethod: DETAIL_ORDER.shippingMethod, payment: DETAIL_ORDER.payment, timeline: DETAIL_ORDER.timeline, subscriptionProducts: DETAIL_ORDER.subscriptionProducts, onetimeProducts: DETAIL_ORDER.onetimeProducts } : order;
    setSelectedOrder(detail);
    setCurrentPage("order_detail");
  };

  const handleBackFromOrder = () => {
    setCurrentPage("all_orders");
    setActiveNav("all_orders");
    setSelectedOrder(null);
  };

  const handleOpenDrawer = (subscription, tab = "swap") => {
    setDrawerSubscription(subscription);
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const handleCartAdd = (item) => {
    setCartItems(prev => [...prev, item]);
    showNotification(`Added to cart: ${item.subscriptionTitle || item.title}`);
    setTimeout(() => setCartOpen(true), 400);
  };

  const handleAddToCart = (item) => {
    setCartItems(prev => [...prev, item]);
    showNotification(`Added to cart: ${item.title}`);
  };

  const handleRemoveCartItem = (id) => setCartItems(prev => prev.filter(i => i.id !== id));
  const handleUpdateCartQuantity = (id, qty) => setCartItems(prev => prev.map(i => i.id === id ? { ...i, quantity: qty } : i));

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Notification Toast */}
      {notification && (
        <div className="fixed top-4 right-4 z-[100] bg-slate-900 text-white px-4 py-2.5 rounded-lg shadow-xl text-sm font-medium flex items-center gap-2 animate-slideIn">
          <Check size={16} className="text-emerald-400" />
          {notification}
        </div>
      )}

      {/* Announcement Bar */}
      <AnnouncementBar />

      {/* Portal Header */}
      <PortalHeader
        onCartClick={() => setCartOpen(true)}
        cartCount={cartItems.length}
        onProfileClick={() => {}}
      />

      {/* Main Content */}
      <main className="flex-1">
        {(currentPage === "subscriptions" || currentPage === "all_orders") && (
          <SubscriptionListPage
            onViewDetails={handleViewDetails}
            onViewOrderDetails={handleViewOrderDetails}
            onAddToCart={handleAddToCart}
            onNavChange={handleNavChange}
            activeNav={activeNav}
            onNewSubscription={() => setNewSubDrawerOpen(true)}
            onNewBundle={() => setNewBundleDrawerOpen(true)}
          />
        )}

        {currentPage === "detail" && (
          <SubscriptionDetailsPage
            detail={DETAIL_SUBSCRIPTION}
            onBack={handleBackToList}
            onOpenDrawer={handleOpenDrawer}
          />
        )}

        {currentPage === "order_detail" && (
          <OrderDetailsPage
            order={selectedOrder || DETAIL_ORDER}
            onBack={handleBackFromOrder}
          />
        )}

        {currentPage === "onetime_bundles" && (
          <OnetimeBundlesPage onNavChange={handleNavChange} activeNav={activeNav} />
        )}

        {currentPage === "new_subscription" && (
          <NewSubscriptionPage onNavChange={handleNavChange} activeNav={activeNav} />
        )}

        {currentPage === "new_bundle" && (
          <NewBundlePage onNavChange={handleNavChange} activeNav={activeNav} />
        )}
      </main>

      {/* Footer */}
      {currentPage !== "detail" && currentPage !== "order_detail" && (
        <footer className="text-center py-6 text-xs text-slate-400 border-t border-slate-200 bg-white">
          <div className="flex items-center justify-center gap-2">
            <span>POWERED BY</span>
            <div className="flex items-center gap-1">
              <div className="w-4 h-4 bg-gradient-to-br from-green-400 to-emerald-600 rounded-sm flex items-center justify-center">
                <Zap size={8} className="text-white" />
              </div>
              <span className="font-bold text-slate-600">StackBack</span>
            </div>
          </div>
        </footer>
      )}

      {/* Edit Delivery Drawer */}
      <EditDeliveryDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        subscription={drawerSubscription || PORTAL_SUBSCRIPTIONS[0]?.subscription}
        deliveryIndex={1}
        onCartAdd={handleCartAdd}
        initialTab={drawerTab}
      />

      {/* Cart Drawer */}
      <PortalCart
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cartItems}
        onRemoveItem={handleRemoveCartItem}
        onUpdateQuantity={handleUpdateCartQuantity}
        onClearEdit={(item) => handleRemoveCartItem(item.id)}
      />

      {/* Full Cart View */}
      <FullCartDrawer isOpen={fullCartOpen} onClose={() => setFullCartOpen(false)} />

      {/* New Purchase Drawers */}
      <NewSubscriptionDrawer isOpen={newSubDrawerOpen} onClose={() => setNewSubDrawerOpen(false)} onCartAdd={handleCartAdd} />
      <NewBundleDrawer isOpen={newBundleDrawerOpen} onClose={() => setNewBundleDrawerOpen(false)} onCartAdd={handleCartAdd} />

      {/* CSS Animations */}
      <style>{`
        @keyframes slideIn { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
        .animate-slideIn { animation: slideIn 0.25s ease-out; }
        @keyframes expandDown { from { max-height: 0; opacity: 0; } to { max-height: 2000px; opacity: 1; } }
        .animate-expandDown { animation: expandDown 0.3s ease-out; overflow: hidden; }
        @keyframes pulseBorder { 0%, 100% { border-color: #e2e8f0; box-shadow: 0 0 0 0 rgba(30,41,59,0); } 50% { border-color: #1e293b; box-shadow: 0 0 0 3px rgba(30,41,59,0.08); } }
        .animate-pulseBorder { animation: pulseBorder 1.2s ease-in-out 5; }
        @keyframes floatingPill { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        .animate-floatingPill { animation: floatingPill 2s ease-in-out infinite; }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
      `}</style>
    </div>
  );
}
