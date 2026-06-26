import { createContext, useContext, useMemo, type ReactNode } from "react";

export interface NavVisibility {
  shop: boolean;
  subscriptions_orders: boolean;
  all_bundles: boolean;
  all_subscriptions: boolean;
  flash_sale: boolean;
}

export interface CtaVisibility {
  new_bundle: boolean;
  new_subscription: boolean;
}

export interface TemplateSettings {
  key: string;
  fonts: { body_font: string; header_font: string };
  colors: { primary_brand_color: string; primary_button_color: string; primary_button_text_color: string };
  announcement_bar: { background_color: string; text_color: string; text: string; show: boolean };
  header_logo: string;
  classic_login?: boolean;
  nav_visibility: NavVisibility;
  cta_visibility: CtaVisibility;
  // Legacy fields kept for backward compat with existing consumers — will be
  // removed once Shop-tab consumers migrate off portal.template.
  special_discount_codes: any[];
  trending_now: string;
}

export interface RouteInfo {
  page: "list" | "detail" | "landing";
  id: string;
  type: string;
}

export interface LandingBootstrap {
  bannerOne?: { desktop?: string; mobile?: string };
  bannerTwo?: { desktop?: string; mobile?: string };
  product?: {
    id?: string;
    title?: string;
    handle?: string;
    options?: Array<{ name: string; values: string[] }>;
    images?: Array<{ src: string; alt?: string }>;
    variants?: Array<{
      id: string;
      title: string;
      price: string;
      compareAtPrice: string | null;
      available: boolean;
      selectedOptions: Array<{ name: string; value: string }>;
      image: string | null;
    }>;
  };
  productDetails?: Array<{ title: string; content: string; order?: number }>;
  faq?: Array<{ question: string; answer: string; order?: number }>;
  settings?: Record<string, any>;
  bundle?: any;
  flashSale?: {
    hero?: { name?: string; subheadline?: string };
    windows?: Array<{
      label?: string;
      date?: string;
      window_start: number;
      window_end: number;
      bundleCode: number;
      bundle: any | null;
    }>;
  } | null;
}

export interface PageConfig {
  show_welcome_banner?: boolean;
  welcome_title?: string;
  welcome_subtitle?: string;
  [key: string]: any;
}

export interface WidgetTheme {
  colors: { primary: string; subscriptionAccent: string; savings: string };
  surfaces: { widgetBackground: string; mutedSurface: string; inputBackground: string };
  borders: { default: string; strong: string };
  text: { primary: string; secondary: string; muted: string };
  shape: { radius: number };
  chrome: { borderVisible: boolean; borderColor: string; shadow: string };
  components: { ctaButton: string; discountBadge: string; selectedCardState: string; tabStyle: string };
  typography?: { fontScale: number };
}

// Bundle-builder Group 8 — three incentive sub-palettes (tier / gift / warning)
// per Specs/landing-pages/bundle-builder-token-spec.md. All fields optional —
// defaults live in app/portal/landing/utils/bundle-builder-theme.ts.
export interface BundleBuilderIncentives {
  tier?: string;
  tierSubtle?: string;
  tierBorder?: string;
  gift?: string;
  giftSubtle?: string;
  giftBorder?: string;
  warning?: string;
  warningSubtle?: string;
  warningBorder?: string;
}

export interface WidgetConfig {
  group_bundle_variants: boolean;
  use_compare_at_price_for_discount_label?: boolean;
  theme?: WidgetTheme;
}

export interface PortalBootstrap {
  shop: {
    moneyFormat: string;
    domain?: string;
    name?: string;
    taxesIncluded?: boolean;
  };
  localization: {
    country: string;
    currency?: string;
    language?: string;
  };
  customer: {
    id: string;
    name: string;
    email: string;
  };
  // Top-level duplicate of customer.id. Always present regardless of login
  // state (empty string when logged out). Required by surfaces that don't
  // want to reach into the nested customer object — e.g. cart flows,
  // tracking, add-to-cart attribution. The subscription-list login gate is
  // independent of this.
  customerId: string;
  loggedIn: boolean;
  loginUrl: string;
  logoutUrl: string;
  route: RouteInfo;
  template: TemplateSettings;
  pageConfig: PageConfig;
  widgetConfig: WidgetConfig;
  portalConfig: { dummyVariantId: string };
  headerLogoUrl: string;
  bannerSlides: Array<{ title: string; subtitle: string; desktopImage: string; mobileImage: string; ctaText: string; ctaLink: string }>;
  subscriptionProducts: any[];
  activeBundles: any[];
  landing?: LandingBootstrap;
  // Shop-tab v2: handle of the most recently-updated active flash-sale landing
  // page for this shop. Drives flash_sale nav visibility + nav click target.
  flashSaleNavHandle?: string | null;
  // Shop-tab flash-sale banner — Liquid-resolved slide data from the linked
  // portal_banner_slide metaobject. Null when no slide is linked or no
  // desktop image is uploaded.
  flashSaleBanner?: {
    title?: string;
    subtitle?: string;
    desktopImage?: string;
    mobileImage?: string;
    ctaText?: string;
    ctaLink?: string;
  } | null;
  // Time windows driving the flash-sale banner countdown (fetched from the
  // linked flash-sale landing's custom_settings.windows.items).
  flashSaleWindows?: Array<{
    label?: string;
    date?: string;
    window_start: number;
    window_end: number;
    bundle_code?: number;
  }>;
  // Handle of the specifically-linked flash-sale landing (for banner CTA
  // fallback). Distinct from flashSaleNavHandle which is shop-wide.
  flashSaleHandle?: string | null;
  // Single promo banner image URL (Liquid-resolved). Empty string when unset.
  promoBannerUrl?: string;
}

const defaultNavVisibility: NavVisibility = {
  shop: true,
  subscriptions_orders: true,
  all_bundles: true,
  all_subscriptions: true,
  flash_sale: false,
};

const defaultCtaVisibility: CtaVisibility = {
  new_bundle: true,
  new_subscription: true,
};

const defaultTemplate: TemplateSettings = {
  key: "modern",
  fonts: { body_font: "Inter", header_font: "Inter" },
  colors: { primary_brand_color: "#041101", primary_button_color: "#041101", primary_button_text_color: "#ffffff" },
  announcement_bar: { background_color: "#bafb6d", text_color: "#041101", text: "Welcome to your customer portal!", show: false },
  header_logo: "",
  classic_login: false,
  nav_visibility: defaultNavVisibility,
  cta_visibility: defaultCtaVisibility,
  special_discount_codes: [],
  trending_now: "",
};

const defaultPageConfig: PageConfig = {
  show_welcome_banner: true,
  welcome_title: "Hey {{customer_name}}! Welcome Back,",
  welcome_subtitle: "Manage your subscriptions and scheduled deliveries below.",
};

const defaultWidgetConfig: WidgetConfig = {
  group_bundle_variants: false,
};

const defaults: PortalBootstrap = {
  shop: { moneyFormat: "" },
  localization: { country: "" },
  customer: { id: "", name: "", email: "" },
  customerId: "",
  loggedIn: false,
  loginUrl: "/account/login",
  logoutUrl: "/account/logout?logout_return=home",
  route: { page: "list", id: "", type: "" },
  template: defaultTemplate,
  pageConfig: defaultPageConfig,
  widgetConfig: defaultWidgetConfig,
  portalConfig: { dummyVariantId: "" },
  headerLogoUrl: "",
  bannerSlides: [],
  subscriptionProducts: [],
  activeBundles: [],
};

const PortalContext = createContext<PortalBootstrap>(defaults);

function parseJsonField(value: any, fallback: any): any {
  if (!value) return fallback;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

export function PortalProvider({ children }: { children: ReactNode }) {
  const el = document.getElementById("portal-bootstrap");
  let data = defaults;
  if (el) {
    try {
      const parsed = JSON.parse(el.textContent || "{}");
      const t = parsed.template || {};
      // Shopify's "HTML with currency" money_format wraps the amount in
      // <span class="money">…</span>. We render prices ourselves, so strip
      // tags and leave just the currency template (e.g. "₹{{amount}}");
      // otherwise the wrapper gets text-escaped by React downstream.
      const rawMoneyFormat = (parsed.shop?.moneyFormat ?? "") as string;
      const cleanMoneyFormat = rawMoneyFormat.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
      data = {
        ...defaults,
        ...parsed,
        shop: {
          ...defaults.shop,
          ...(parsed.shop || {}),
          moneyFormat: cleanMoneyFormat,
        },
        template: {
          key: t.key || defaultTemplate.key,
          fonts: parseJsonField(t.fonts, defaultTemplate.fonts),
          colors: parseJsonField(t.colors, defaultTemplate.colors),
          announcement_bar: parseJsonField(t.announcement_bar, defaultTemplate.announcement_bar),
          header_logo: t.header_logo || "",
          classic_login: !!t.classic_login,
          nav_visibility: { ...defaultNavVisibility, ...parseJsonField(t.nav_visibility, defaultNavVisibility) },
          cta_visibility: { ...defaultCtaVisibility, ...parseJsonField(t.cta_visibility, defaultCtaVisibility) },
          special_discount_codes: parseJsonField(t.special_discount_codes, []),
          trending_now: t.trending_now || "",
        },
        pageConfig: { ...defaultPageConfig, ...parseJsonField(parsed.pageConfig, defaultPageConfig) },
        widgetConfig: { ...defaultWidgetConfig, ...(parseJsonField(parsed.widgetConfig, {}).widget_settings || parseJsonField(parsed.widgetConfig, defaultWidgetConfig)) },
        portalConfig: { dummyVariantId: parsed.portalConfig?.dummyVariantId || "" },
        bannerSlides: Array.isArray(parsed.bannerSlides) ? parsed.bannerSlides : [],
        subscriptionProducts: Array.isArray(parsed.subscriptionProducts) ? parsed.subscriptionProducts : [],
        activeBundles: Array.isArray(parsed.activeBundles) ? parsed.activeBundles : [],
      };
    } catch {}
  }
  return <PortalContext.Provider value={data}>{children}</PortalContext.Provider>;
}

export function usePortal(): PortalBootstrap {
  return useContext(PortalContext);
}

// Wraps children with a scoped portal context whose `landing.bundle` is replaced
// by the given bundle payload. Used by the flash-sale template to render the
// bundle configurator per active window without a separate hook refactor.
export function PortalLandingBundleOverride({ bundle, children }: { bundle: any | null; children: ReactNode }) {
  const current = useContext(PortalContext);
  const value = useMemo<PortalBootstrap>(() => ({
    ...current,
    landing: { ...(current.landing ?? {}), bundle },
  }), [current, bundle]);
  return <PortalContext.Provider value={value}>{children}</PortalContext.Provider>;
}

export function useTemplate(): TemplateSettings {
  return useContext(PortalContext).template;
}

export function usePageConfig(): PageConfig {
  return useContext(PortalContext).pageConfig;
}

export function useWidgetConfig(): WidgetConfig {
  return useContext(PortalContext).widgetConfig;
}

export function useRoute(): RouteInfo {
  return useContext(PortalContext).route;
}
