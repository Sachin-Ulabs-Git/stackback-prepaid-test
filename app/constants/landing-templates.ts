/**
 * Landing Page Template Constants
 *
 * Each template is a single-page design (hero + variant/plan picker + benefits + FAQ + CTA).
 * Unlike portal templates, landing pages are standalone conversion pages bound to a single product.
 *
 * React owns all markup and styling (CSS modules bundled via Vite). Templates only carry:
 *   (a) settings_schema — drives the admin settings editor UI
 *   (b) default_settings — initial values; merged with shop's custom_settings at render time
 * Styling tokens (colors, fonts, layout) from settings are injected as CSS variables by the
 * React entry at mount time via the bootstrap JSON.
 */

export interface LandingTemplateDefinition {
  template_key: string;
  type: string; // "single_product_subscription" | "bundle_builder" | ...
  name: string;
  description: string;
  preview_image: string | null;
  is_system: boolean;
  is_active: boolean;

  settings_schema: any;
  default_settings: any;
}

// ==================== OG SUBSCRIPTION TEMPLATE ====================
export const OG_SUBSCRIPTION_TEMPLATE: LandingTemplateDefinition = {
  template_key: "og-subscription",
  type: "single_product_subscription",
  name: "OG Subscription",
  description:
    "Standalone single-product subscription landing page with variant/plan picker and full conversion flow.",
  preview_image: null,
  is_system: true,
  is_active: true,

  settings_schema: {
    banners: {
      label: "Banners",
      description: "Two fixed banner placements on the page. Each has a desktop and mobile image.",
      fields: {
        banner_one: { type: "banner", label: "Banner 1" },
        banner_two: { type: "banner", label: "Banner 2" },
      },
    },
    product_details: {
      label: "Product Details",
      description: "Sections shown on the page (e.g. Ingredients, How to use).",
      fields: {
        items: {
          type: "item-list",
          itemSchema: { title: "string", content: "text", order: "number" },
        },
      },
    },
    faq: {
      label: "FAQ",
      description: "Frequently asked questions.",
      fields: {
        items: {
          type: "item-list",
          itemSchema: { question: "string", answer: "text", order: "number" },
        },
      },
    },
    hero: {
      label: "Hero",
      fields: {
        headline: { type: "text", label: "Headline", default: "Premium whey protein, delivered on your schedule" },
        subheadline: { type: "text", label: "Subheadline", default: "25g protein per scoop. Zero fillers." },
        badgeText: { type: "text", label: "Badge text", default: "Save up to 25%" },
      },
    },
    benefits: {
      label: "Benefits",
      fields: {
        title: { type: "text", label: "Section title", default: "Why subscribe" },
        items: {
          type: "list",
          label: "Benefit items",
          itemSchema: { icon: "text", title: "text", description: "text" },
          default: [
            { icon: "🚚", title: "Free shipping", description: "On every subscription order" },
            { icon: "💳", title: "Pay as you go", description: "Cancel, pause, or skip anytime" },
            { icon: "🎁", title: "Loyalty rewards", description: "Unlock gifts at 3rd and 8th delivery" },
          ],
        },
      },
    },
    plans: {
      label: "Plans",
      fields: {
        sectionTitle: { type: "text", label: "Section title", default: "Choose your plan" },
        sectionSubtitle: { type: "text", label: "Subtitle", default: "Flexible delivery, lock in your savings" },
      },
    },
    faq: {
      label: "FAQ",
      fields: {
        title: { type: "text", label: "Section title", default: "Frequently asked" },
        items: {
          type: "list",
          label: "FAQ items",
          itemSchema: { question: "text", answer: "text" },
          default: [],
        },
      },
    },
    colors: {
      label: "Colors",
      fields: {
        primary: { type: "color", label: "Primary", default: "#111111" },
        accent: { type: "color", label: "Accent", default: "#16a34a" },
        background: { type: "color", label: "Background", default: "#ffffff" },
        text: { type: "color", label: "Text", default: "#111111" },
      },
    },
    typography: {
      label: "Typography",
      fields: {
        headingFont: { type: "text", label: "Heading font", default: "system-ui, sans-serif" },
        bodyFont: { type: "text", label: "Body font", default: "system-ui, sans-serif" },
      },
    },
    layout: {
      label: "Layout",
      fields: {
        maxWidth: { type: "number", label: "Max width (px)", default: 1200 },
      },
    },
    components: {
      label: "Component Presets",
      fields: {
        planCardLayout: { type: "select", label: "Plan card density", options: ["compact", "comfortable"], default: "compact" },
        variantSelector: { type: "select", label: "Variant selector", options: ["chip", "image-chip", "dropdown"], default: "image-chip" },
        pricingSummaryPosition: { type: "select", label: "Pricing summary", options: ["inline", "floating-card"], default: "floating-card" },
      },
    },
    alerts: {
      label: "Alerts & Rewards",
      fields: {
        reward: { type: "color", label: "Reward", default: "#b45309" },
        rewardSubtle: { type: "color", label: "Reward subtle", default: "#fffbeb" },
        rewardBorder: { type: "color", label: "Reward border", default: "#fde68a" },
        warning: { type: "color", label: "Warning", default: "#d97706" },
        warningSubtle: { type: "color", label: "Warning subtle", default: "#fef3c7" },
        warningBorder: { type: "color", label: "Warning border", default: "#fde68a" },
        tagPopular: { type: "color", label: "Popular tag", default: "#2563eb" },
        tagFlexible: { type: "color", label: "Flexible tag", default: "#7c3aed" },
      },
    },
  },

  default_settings: {
    banners: {
      banner_one: { desktop_banner: null, mobile_banner: null },
      banner_two: { desktop_banner: null, mobile_banner: null },
    },
    product_details: { items: [] },
    faq: { items: [] },
    hero: {
      headline: "Premium whey protein, delivered on your schedule",
      subheadline: "25g protein per scoop. Zero fillers.",
      badgeText: "Save up to 25%",
    },
    benefits: {
      title: "Why subscribe",
      items: [
        { icon: "🚚", title: "Free shipping", description: "On every subscription order" },
        { icon: "💳", title: "Pay as you go", description: "Cancel, pause, or skip anytime" },
        { icon: "🎁", title: "Loyalty rewards", description: "Unlock gifts at 3rd and 8th delivery" },
      ],
    },
    plans: {
      sectionTitle: "Choose your plan",
      sectionSubtitle: "Flexible delivery, lock in your savings",
    },
    faq: {
      title: "Frequently asked",
      items: [],
    },
    colors: {
      primary: "#111111",
      accent: "#16a34a",
      background: "#ffffff",
      text: "#111111",
    },
    typography: {
      headingFont: "system-ui, sans-serif",
      bodyFont: "system-ui, sans-serif",
    },
    layout: {
      maxWidth: 1200,
    },
    components: {
      planCardLayout: "compact",
      variantSelector: "image-chip",
      pricingSummaryPosition: "floating-card",
    },
    alerts: {
      reward: "#b45309",
      rewardSubtle: "#fffbeb",
      rewardBorder: "#fde68a",
      warning: "#d97706",
      warningSubtle: "#fef3c7",
      warningBorder: "#fde68a",
      tagPopular: "#2563eb",
      tagFlexible: "#7c3aed",
    },
  },
};

// ==================== BUNDLE BUILDER TEMPLATE ====================
export const BUNDLE_BUILDER_TEMPLATE: LandingTemplateDefinition = {
  template_key: "bundle-builder",
  type: "bundle_builder",
  name: "Bundle Builder",
  description:
    "Standalone bundle building landing page. Supports Fixed (curated) and BYOB (build your own box) modes.",
  preview_image: null,
  is_system: true,
  is_active: true,

  settings_schema: {
    hero: {
      label: "Hero",
      fields: {
        headline: { type: "text", label: "Headline", default: "Build your own box" },
        subheadline: { type: "text", label: "Subheadline", default: "Pick your favourites and save more as you add." },
      },
    },
    components: {
      label: "Component Presets",
      fields: {
        productGridColumns: { type: "select", label: "Product grid columns", options: ["2", "3", "4"], default: "3" },
        variantSelector: { type: "select", label: "Variant selector", options: ["chip", "image-chip", "dropdown"], default: "dropdown" },
        planCardLayout: { type: "select", label: "Plan card density", options: ["compact", "comfortable"], default: "compact" },
        pricingSummaryPosition: { type: "select", label: "Pricing summary", options: ["inline", "floating-card"], default: "floating-card" },
      },
    },
    alerts: {
      label: "Alerts & Rewards",
      fields: {
        reward: { type: "color", label: "Reward", default: "#b45309" },
        rewardSubtle: { type: "color", label: "Reward subtle", default: "#fffbeb" },
        rewardBorder: { type: "color", label: "Reward border", default: "#fde68a" },
        warning: { type: "color", label: "Warning", default: "#d97706" },
        warningSubtle: { type: "color", label: "Warning subtle", default: "#fef3c7" },
        warningBorder: { type: "color", label: "Warning border", default: "#fde68a" },
        tagPopular: { type: "color", label: "Popular tag", default: "#2563eb" },
        tagFlexible: { type: "color", label: "Flexible tag", default: "#7c3aed" },
      },
    },
  },

  default_settings: {
    hero: {
      headline: "Build your own box",
      subheadline: "Pick your favourites and save more as you add.",
    },
    components: {
      productGridColumns: "3",
      variantSelector: "dropdown",
      planCardLayout: "compact",
      pricingSummaryPosition: "floating-card",
    },
    alerts: {
      reward: "#b45309",
      rewardSubtle: "#fffbeb",
      rewardBorder: "#fde68a",
      warning: "#d97706",
      warningSubtle: "#fef3c7",
      warningBorder: "#fde68a",
      tagPopular: "#2563eb",
      tagFlexible: "#7c3aed",
    },
  },
};

// ==================== FLASH SALE TEMPLATE ====================
// Time-sequenced wrapper around N flash-sale-flagged bundles. Each "window" in
// custom_settings maps a [start, end] time range to a bundle_code. The React
// portal picks the live window and mounts that bundle's UI; upcoming/ended
// windows render locked states.
export const FLASH_SALE_TEMPLATE: LandingTemplateDefinition = {
  template_key: "flash-sale",
  type: "flash_sale",
  name: "Flash Sale",
  description:
    "Multi-window time-boxed sale. Each window points to a flash-sale-flagged bundle and becomes live inside its [start, end] range.",
  preview_image: null,
  is_system: true,
  is_active: true,

  settings_schema: {
    hero: {
      label: "Hero",
      fields: {
        name: { type: "text", label: "Sale name", default: "Flash Sale" },
        subheadline: { type: "text", label: "Subheadline", default: "Limited-time bundles, back for a few hours only." },
      },
    },
    windows: {
      label: "Windows",
      description: "Ordered list of time-boxed bundles. Each row maps a window to a flash-sale bundle.",
      fields: {
        items: {
          type: "item-list",
          itemSchema: {
            label: "string",         // e.g. "Day 1"
            date: "string",          // display-only, e.g. "Monday, July 15"
            window_start: "number",  // Unix ms timestamp
            window_end: "number",    // Unix ms timestamp
            bundle_code: "number",   // References bundleTable.bundle_code (must have is_flash_sale_bundle=true)
          },
        },
      },
    },
  },

  default_settings: {
    hero: {
      name: "Flash Sale",
      subheadline: "Limited-time bundles, back for a few hours only.",
    },
    windows: {
      items: [],
    },
  },
};

export const DEFAULT_LANDING_TEMPLATES: LandingTemplateDefinition[] = [
  OG_SUBSCRIPTION_TEMPLATE,
  BUNDLE_BUILDER_TEMPLATE,
  FLASH_SALE_TEMPLATE,
];
