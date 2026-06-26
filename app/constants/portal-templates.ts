/**
 * Portal Template Constants - Component-Based Architecture
 *
 * Each template has 5 components:
 * - Global: Header, footer CSS (header/footer HTML rendered in route)
 * - Dashboard: Main listing page with subscriptions/bundles
 * - Details: Individual subscription/bundle page with timeline
 * - Drawer: Action forms/modals for operations
 * - Cart: Shopping cart drawer
 *
 * Template Features:
 * - Static CSS/HTML templates with hardcoded values
 * - Dynamic settings come from Shopify Metaobjects (accessed via Liquid {{ }})
 * - TypeScript injection points for complex business logic
 *
 * Shopify Liquid Variables (processed by Shopify at render time):
 * - {{ portal.field_name }} - Metaobject fields for customization
 * - {{ customer.email }}, {{ shop.name }} - Shopify context variables
 *
 * TypeScript Injection Points:
 * - <div id="portal-purchases-list"></div>: Subscription/bundle cards
 * - <div id="portal-timeline-content"></div>: Order timeline
 * - <div id="portal-drawer-content"></div>: Dynamic drawer forms
 * - <div id="portal-upsell-products"></div>: Upsell products
 */


export interface PortalTemplateDefinition {
  template_key: string;
  name: string;
  description: string;
  preview_image: string | null;
  is_system: boolean;
  is_active: boolean;

  // Global component — brand chrome + nav visibility shared across every page
  global_settings_schema: any;
  global_default_settings: any;

  // Shop component (renamed from Dashboard in v2) — Shop tab + portal page config
  shop_settings_schema: any;
  shop_default_settings: any;

  // Widget component (purchase options widget settings)
  widget_settings_schema: any;
  widget_default_settings: any;
}

// ==================== MODERN TEMPLATE ====================
export const MODERN_TEMPLATE: PortalTemplateDefinition = {
  template_key: "modern",
  name: "Modern Template",
  description:
    "Clean, modern design with card-based layout and gradient accents",
  preview_image: "/template_preview.png",
  is_system: true,
  is_active: true,

  // ==================== GLOBAL COMPONENT ====================
  // Header/footer are rendered by the React portal; no HTML/CSS strings live on the template row anymore.
  global_settings_schema: {
    type: "object",
    properties: {
      // Fonts - JSON object
      fonts: {
        type: "object",
        title: "Fonts",
        description: "Font settings for the portal",
        properties: {
          body_font: {
            type: "string",
            title: "Body Font",
            enum: ["Inter", "Kumbh Sans", "Roboto", "Poppins", "Open Sans", "Lato", "Montserrat"],
            default: "Inter",
          },
          header_font: {
            type: "string",
            title: "Header Font",
            enum: ["Inter", "Kumbh Sans", "Roboto", "Poppins", "Open Sans", "Lato", "Montserrat"],
            default: "Inter",
          },
        },
      },
      // Colors - JSON object
      colors: {
        type: "object",
        title: "Colors",
        description: "Color settings for the portal",
        properties: {
          primary_brand_color: {
            type: "string",
            title: "Primary Brand Color",
            format: "color",
            default: "#041101",
          },
          primary_button_color: {
            type: "string",
            title: "Primary Button Color",
            format: "color",
            default: "#041101",
          },
          primary_button_text_color: {
            type: "string",
            title: "Primary Button Text Color",
            format: "color",
            default: "#ffffff",
          },
        },
      },
      // Announcement Bar - JSON object
      announcement_bar: {
        type: "object",
        title: "Announcement Bar",
        description: "Announcement bar settings",
        properties: {
          show: {
            type: "boolean",
            title: "Show Announcement Bar",
            default: false,
          },
          text: {
            type: "string",
            title: "Announcement Text",
            default: "Welcome to your customer portal!",
          },
          background_color: {
            type: "string",
            title: "Background Color",
            format: "color",
            default: "#bafb6d",
          },
          text_color: {
            type: "string",
            title: "Text Color",
            format: "color",
            default: "#041101",
          },
        },
      },
      // Header Logo - file reference (stored as URL/GID)
      header_logo: {
        type: "string",
        title: "Header Logo",
        format: "uri",
        description: "Upload your store logo for the portal header",
        default: "",
      },
      classic_login: {
        type: "boolean",
        title: "Use Classic Login",
        description: "Use /account/login instead of Shopify's new Customer Accounts auth. Enable if another app hijacks the login redirect.",
        default: false,
      },
      // Nav visibility — one bool per top-level tab. Lets merchants hide tabs
      // that don't apply (e.g. no bundles → hide All Bundles). flash_sale also
      // requires an active flash-sale landing page to actually render.
      nav_visibility: {
        type: "object",
        title: "Navigation Visibility",
        description: "Show or hide each tab in the portal header and sidebar",
        properties: {
          shop: { type: "boolean", title: "Shop", description: "Discovery home page", default: true },
          subscriptions_orders: { type: "boolean", title: "Your Subscriptions & Orders", description: "Customer's subscription + order management", default: true },
          all_bundles: { type: "boolean", title: "All Bundles", description: "Full catalogue of active bundle landing pages", default: true },
          all_subscriptions: { type: "boolean", title: "All Subscriptions", description: "Full catalogue of subscribable products", default: true },
          flash_sale: { type: "boolean", title: "Flash Sale", description: "Also requires an active flash-sale landing page to appear", default: false },
        },
      },
      cta_visibility: {
        type: "object",
        title: "CTA Button Visibility",
        description: "Show or hide the +New Bundle / +New Subscription buttons in the portal sidebar and mobile menu",
        properties: {
          new_bundle: { type: "boolean", title: "+ New Bundle", description: "Primary CTA that opens the new-bundle drawer", default: true },
          new_subscription: { type: "boolean", title: "+ New Subscription", description: "Secondary CTA that opens the product browser", default: true },
        },
      },
    },
  },

  global_default_settings: {
    fonts: {
      body_font: "Inter",
      header_font: "Inter",
    },
    colors: {
      primary_brand_color: "#041101",
      primary_button_color: "#041101",
      primary_button_text_color: "#ffffff",
    },
    announcement_bar: {
      show: false,
      text: "Welcome to your customer portal!",
      background_color: "#bafb6d",
      text_color: "#041101",
    },
    header_logo: "",
    classic_login: false,
    nav_visibility: {
      shop: true,
      subscriptions_orders: true,
      all_bundles: true,
      all_subscriptions: true,
      flash_sale: false,
    },
    cta_visibility: {
      new_bundle: true,
      new_subscription: true,
    },
  },

  // ==================== SHOP COMPONENT (renamed from Dashboard in v2) ====================
  // Shop UI is owned by the React portal; only schema + defaults live on the
  // template row. Array fields (promo_banners, special_discount_codes) collapsed
  // to single objects. featured_bundle removed — featured carousels are runtime
  // driven from active landing pages. New flash_sale_banner links to a flash-sale
  // landing page for countdown + CTA redirect; storage reuses $app:portal_banner_slide.
  shop_settings_schema: {
    type: "object",
    properties: {
      // Flash-sale hero banner on the Shop tab. Recursive object renderer
      // handles the layout — each child field uses its existing renderer:
      // linked_flash_sale (new dropdown), title/subtitle/cta_* (TextField),
      // desktop_banner/mobile_banner (format:uri image uploader).
      flash_sale_banner: {
        type: "object",
        title: "Flash Sale Banner",
        description:
          "Hero banner on the Shop tab wired to a specific flash sale. Timer + auto-CTA derive from the linked flash sale. Banner is hidden if no flash sale is linked or no desktop image is uploaded.",
        properties: {
          linked_flash_sale: {
            type: "flash_sale_reference",
            title: "Linked Flash Sale",
            description: "Pick the flash sale this banner represents. Timer + CTA URL are derived from it.",
          },
          title: { type: "string", title: "Headline" },
          subtitle: { type: "string", title: "Subheadline" },
          desktop_banner: {
            type: "string",
            format: "uri",
            title: "Desktop Banner",
            description: "Recommended 1920×600px. Banner is hidden until this is uploaded.",
          },
          mobile_banner: {
            type: "string",
            format: "uri",
            title: "Mobile Banner (optional)",
            description: "Falls back to desktop banner on mobile if empty.",
          },
          cta_text: { type: "string", title: "CTA Button Text" },
          cta_link: {
            type: "string",
            title: "CTA Link (optional)",
            description: "Optional override. If empty, auto-links to the selected flash sale's portal page.",
          },
        },
      },
      // Single discount code (was an array in v1). Hidden when all fields empty.
      special_discount_code: {
        type: "object",
        title: "Special Discount Code",
        description: "Single promotional code surfaced on the portal",
        properties: {
          name: { type: "string", title: "Discount Name" },
          badge_text: { type: "string", title: "Badge Text" },
          expires_on: { type: "string", title: "Expires On" },
          title_callout: { type: "string", title: "Title Callout" },
          subtitle: { type: "string", title: "Subtitle" },
          discount_code: { type: "string", title: "Discount Code" },
        },
      },
      // Single promo banner image (was an array in v1). Hidden if not set.
      promo_banner: {
        type: "string",
        format: "uri",
        title: "Promo Banner",
        description: "Single promotional banner image for the portal sidebar",
      },
      // Slideshow (unchanged from v1) — generic chrome, merchant-authored.
      banner_slides: {
        type: "array",
        title: "Banner Slides",
        description: "Slideshow banners with desktop and mobile images",
        format: "banner-slides",
        items: {
          type: "object",
          properties: {
            title: { type: "string", title: "Title (optional)" },
            subtitle: { type: "string", title: "Subtitle (optional)" },
            desktop_banner: {
              type: "object",
              title: "Desktop Banner",
              format: "image",
              properties: {
                url: { type: "string" },
                fileId: { type: "string" },
              },
            },
            mobile_banner: {
              type: "object",
              title: "Mobile Banner (optional)",
              format: "image",
              properties: {
                url: { type: "string" },
                fileId: { type: "string" },
              },
            },
            cta_text: { type: "string", title: "CTA Button Text" },
            cta_link: { type: "string", format: "uri", title: "CTA Button Link" },
          },
        },
        default: [],
      },
      // Collection reference (unchanged from v1) — drives the featured products
      // carousel in its new Shop-tab position.
      trending_now: {
        type: "collection_reference",
        title: "Trending Now Collection",
        description: "Collection shown as the featured products carousel",
        // Stored as { id: "gid://shopify/Collection/xxx", title: "Collection Name" }
        default: null,
      },
      show_build_bundle_banner: {
        type: "boolean",
        title: "Show Build Your Perfect Bundle Banner",
        description: "Toggles the BYOB call-to-action banner on the Shop tab.",
        default: true,
      },
    },
  },

  shop_default_settings: {
    show_welcome_banner: true,
    welcome_title: "Hey {{customer_name}}! Welcome Back,",
    welcome_subtitle: "Manage your subscriptions and scheduled deliveries below.",
    flash_sale_banner: null,
    special_discount_code: null,
    promo_banner: null,
    banner_slides: [],
    trending_now: null,
    show_build_bundle_banner: true,
  },

  // ==================== WIDGET COMPONENT ====================
  widget_settings_schema: {
    type: "object",
    properties: {
      widget_settings: {
        type: "object",
        title: "Widget Settings",
        properties: {
          group_bundle_variants: {
            type: "boolean",
            title: "Group bundle products by variant",
            description: "Combines variants of the same product into one row with a variant picker (mix & match bundles only)",
            default: false,
          },
          direct_checkout: {
            type: "boolean",
            title: "Direct checkout (theme block only)",
            description: "When enabled, the theme-block widget bypasses the cart drawer and redirects straight to checkout after add-to-cart. Only affects the storefront theme block — portal drawers, bundle configurator, and edit flows are unaffected.",
            default: false,
          },
          use_compare_at_price_for_discount_label: {
            type: "boolean",
            title: "Use compare-at price for discount labels",
            description: "Show the variant's compare-at price as the strikethrough MRP in the subscription breakdown, widening the displayed savings. Single-product subscriptions only — bundles, cart math, and checkout discounts are unchanged. Falls back to the variant price when compare-at is missing or not higher than the price.",
            default: false,
          },
          default_intent: {
            type: "string",
            enum: ["auto", "subscribe", "bundle", "onetime"],
            title: "Default purchase mode",
            description: "Which tab is pre-selected when the widget loads. \"auto\" picks the first available (subscribe, then bundle, then one-time). If the chosen mode isn't offered on a product, it falls back to auto.",
            default: "auto",
          },
          hide_onetime_option: {
            type: "boolean",
            title: "Hide the One-time tab",
            description: "Removes the One-time tab so customers can only pick subscribe/bundle. Ignored if One-time is the only available mode.",
            default: false,
          },
          hide_intent_selector: {
            type: "boolean",
            title: "Hide the purchase-mode selector bar",
            description: "Hides the entire top tab bar. Customers see only the default purchase mode and cannot switch.",
            default: false,
          },
          bundle_selector_tabs: {
            type: "boolean",
            title: "Show bundle selector as tabs",
            description: "When a variant is in multiple bundles of the same type, show them as a segmented tab bar (like the Fixed / Build-Your-Box toggle) instead of a dropdown.",
            default: false,
          },
          promo_line: {
            type: "string",
            title: "Promo line",
            description: "Optional one-line promotional message shown just above the widget's add-to-cart button (e.g. \"✨ Free shipping on your first order\"). Add an emoji at the start if you want an icon. Leave blank to hide.",
            default: "",
          },
          theme: {
            type: "object",
            title: "Widget Theme",
            properties: {
              colors: {
                type: "object",
                title: "Brand Colors",
                properties: {
                  primary: { type: "string", format: "color", title: "Primary", description: "CTA buttons, selected card borders, radio fill", default: "#0f172a" },
                  subscriptionAccent: { type: "string", format: "color", title: "Subscription Accent", description: "Bundle subscribe mode borders, radio, gradient bar", default: "#7c3aed" },
                  savings: { type: "string", format: "color", title: "Savings Color", description: "Discount badges, OFF tags, tier bar, savings text", default: "#16a34a" },
                },
              },
              surfaces: {
                type: "object",
                title: "Surfaces",
                properties: {
                  widgetBackground: { type: "string", format: "color", title: "Widget Background", description: "Outer widget fill", default: "#ffffff" },
                  mutedSurface: { type: "string", format: "color", title: "Muted Surface", description: "Section backgrounds, tier bar, shipping estimator", default: "#f8fafc" },
                  inputBackground: { type: "string", format: "color", title: "Input Background", description: "Dropdowns, text inputs", default: "#ffffff" },
                },
              },
              borders: {
                type: "object",
                title: "Borders",
                properties: {
                  default: { type: "string", format: "color", title: "Default Border", description: "Card borders, inputs, dividers", default: "#e2e8f0" },
                  strong: { type: "string", format: "color", title: "Selected Border", description: "Active/selected state borders", default: "#0f172a" },
                },
              },
              text: {
                type: "object",
                title: "Text Colors",
                properties: {
                  primary: { type: "string", format: "color", title: "Primary Text", description: "Product names, prices, headings", default: "#0f172a" },
                  secondary: { type: "string", format: "color", title: "Secondary Text", description: "Sub-labels, delivery count, variant text", default: "#64748b" },
                  muted: { type: "string", format: "color", title: "Muted Text", description: "Section caps, hint text, tier labels", default: "#94a3b8" },
                },
              },
              shape: {
                type: "object",
                title: "Shape",
                properties: {
                  radius: { type: "integer", title: "Corner Radius (px)", description: "0 = Sharp, 12 = Default, 20 = Rounded", default: 12 },
                },
              },
              chrome: {
                type: "object",
                title: "Widget Chrome",
                properties: {
                  borderVisible: { type: "boolean", title: "Show Outer Border", description: "Disable when widget sits inside a drawer/card", default: true },
                  borderColor: { type: "string", format: "color", title: "Border Color", description: "Outer border color when visible", default: "#e2e8f0" },
                  shadow: { type: "string", enum: ["none", "subtle", "elevated"], title: "Shadow", description: "Widget elevation", default: "subtle" },
                },
              },
              components: {
                type: "object",
                title: "Component Styles",
                properties: {
                  ctaButton: { type: "string", enum: ["solid", "outline"], title: "CTA Button Style", default: "solid" },
                  discountBadge: { type: "string", enum: ["filled", "pill-outline", "minimal"], title: "Discount Badge Style", default: "filled" },
                  selectedCardState: { type: "string", enum: ["border-only", "border-and-fill"], title: "Selected Card State", default: "border-and-fill" },
                  tabStyle: { type: "string", enum: ["pill", "underline", "flat"], title: "Tab Style", default: "pill" },
                },
              },
              typography: {
                type: "object",
                title: "Typography",
                properties: {
                  fontScale: { type: "integer", title: "Font Size Scale (%)", description: "Scales every text size in the widget uniformly. 100 = default. Recommended range 80–140.", default: 100 },
                },
              },
            },
          },
        },
      },
    },
  },

  widget_default_settings: {
    widget_settings: {
      group_bundle_variants: false,
      direct_checkout: false,
      use_compare_at_price_for_discount_label: false,
      default_intent: "auto",
      hide_onetime_option: false,
      hide_intent_selector: false,
      bundle_selector_tabs: false,
      promo_line: "",
      theme: {
        colors: { primary: "#0f172a", subscriptionAccent: "#7c3aed", savings: "#16a34a" },
        surfaces: { widgetBackground: "#ffffff", mutedSurface: "#f8fafc", inputBackground: "#ffffff" },
        borders: { default: "#e2e8f0", strong: "#0f172a" },
        text: { primary: "#0f172a", secondary: "#64748b", muted: "#94a3b8" },
        shape: { radius: 12 },
        chrome: { borderVisible: true, borderColor: "#e2e8f0", shadow: "subtle" },
        components: { ctaButton: "solid", discountBadge: "filled", selectedCardState: "border-and-fill", tabStyle: "pill" },
        typography: { fontScale: 100 },
      },
    },
  },

  // Drawer + Cart rendering is handled by the React portal — no template row fields needed.
};

// Export all templates
// To add a new template, create it following MODERN_TEMPLATE structure and add to this array
// See .claude/ADDING-NEW-PORTAL-TEMPLATES.md for detailed instructions
export const DEFAULT_TEMPLATES: PortalTemplateDefinition[] = [
  MODERN_TEMPLATE,
];
