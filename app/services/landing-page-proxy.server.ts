/**
 * Landing Page Proxy Service
 *
 * Handles storefront delivery for landing pages mounted under the portal's
 * app proxy (`/apps/stackback-portal/lp/*`). Called from `app_proxy.$.tsx`
 * when the first splat segment is "lp".
 *
 * Two responsibilities:
 *   - serveLandingApi(...)   → JSON endpoints under /lp/api/*
 *   - serveLandingHtml(...)  → Liquid HTML shell for /lp/:slug
 *
 * The HTML shell mounts React into #portal-root (same id portal uses) and
 * declares `mode: "landing"` in the bootstrap JSON so the shared portal
 * entry knows which app to render.
 */

import { eq } from "drizzle-orm";
import { db } from "../db.server";
import { settingsTable } from "../../drizzle/schema";
import { getCompiledLandingPageByTemplateAndHandle } from "./landing-pages.server";
import { getCompiledPortalConfig } from "./portal-templates.server";
import { jsonResponse } from "../portal/utils/response";
import { renderPortalShell } from "./portal-shell.server";

export function landingCorsPreflight() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}

export async function serveLandingApi(
  request: Request,
  pathParts: string[],
  shop: string | null,
): Promise<Response> {
  const url = new URL(request.url);

  // GET /lp/api/config?slug=... — compiled config for the landing page
  if (pathParts[1] === "config" && request.method === "GET") {
    const slug = url.searchParams.get("slug");
    if (!shop || !slug) return jsonResponse({ success: false, error: "Missing shop or slug" }, 400);
    const config = await getCompiledLandingPageConfig(shop, slug);
    if (!config || !config.isActive) return jsonResponse({ success: false, error: "Not found" }, 404);
    return jsonResponse({
      success: true,
      template: { key: config.template.template_key, name: config.template.name },
      settings: config.settings,
      page: {
        slug: config.page.slug,
        title: config.page.title,
        productGid: config.page.product_gid,
      },
    });
  }

  return jsonResponse({ success: false, error: "Not implemented" }, 501);
}

// Emits the JSON block for a bundle metaobject resolved into `varName`. The
// caller is responsible for guarding with `{% if varName %}...{% else %}null{% endif %}`.
function bundleLiquidJsonBlock(varName: string): string {
  return `{
          "title": {{ ${varName}.title.value | json }},
          "bundleCode": {{ ${varName}.bundle_code.value | default: 0 }},
          "bundleType": {{ ${varName}.bundle_type.value | json }},
          "bundleConfig": {% if ${varName}.bundle_config.value %}{{ ${varName}.bundle_config.value | json }}{% else %}{}{% endif %},
          "productsJson": {% if ${varName}.products_json.value %}{{ ${varName}.products_json.value | json }}{% else %}[]{% endif %},
          "shipping": {
            "type": {{ ${varName}.shipping_type.value | default: "free" | json }},
            "countries": {% if ${varName}.shipping_zones.value %}{{ ${varName}.shipping_zones.value | json }}{% else %}[]{% endif %},
            "static_rates": {% if ${varName}.shipping_static_rates.value %}{{ ${varName}.shipping_static_rates.value | json }}{% else %}[]{% endif %}
          },
          "variants": [{% for v in ${varName}.variants.value %}{% unless forloop.first %},{% endunless %}{
            "id": {{ v.id | json }},
            "title": {{ v.title | json }},
            "price": {{ v.price | json }},
            "available": {{ v.available | json }},
            "image": {% if v.image %}"{{ v.image | image_url }}"{% else %}null{% endif %},
            "product": {
              "id": {{ v.product.id | json }},
              "title": {{ v.product.title | json }},
              "handle": {{ v.product.handle | json }},
              "image": {% if v.product.featured_image %}"{{ v.product.featured_image | image_url }}"{% else %}null{% endif %}
            }
          }{% endfor %}],
          "options": [{% for opt in ${varName}.plan_options.value %}{% unless forloop.first %},{% endunless %}{
            "optionCode": {{ opt.option_code.value | default: 0 }},
            "title": {{ opt.title.value | json }},
            "planFreq": { "value": {{ opt.freq_value.value | default: 1 }}, "unit": {{ opt.freq_unit.value | default: "months" | json }} },
            "planDuration": {{ opt.duration_min.value | default: 1 }},
            "plan_type": {% if opt.duration_type.value == "range" %}true{% else %}false{% endif %},
            "discount": { "type": {{ opt.discount_type.value | default: "none" | json }}, "value": {{ opt.discount_value.value | default: 0 }} },
            "subtype_config": {
              "prepaid": {% if opt.subtype.value == "prepaid" or opt.subtype.value == "both" %}true{% else %}false{% endif %},
              "pay_as_you_go": {% if opt.subtype.value == "pay_as_you_go" or opt.subtype.value == "both" %}true{% else %}false{% endif %}
            },
            "tag": { "label": {{ opt.tag_label.value | default: "" | json }}, "color": {{ opt.tag_color.value | default: "" | json }} }
          }{% endfor %}]
        }`;
}

export async function serveLandingHtml(
  _request: Request,
  templateKey: string,
  productHandle: string,
  shop: string,
): Promise<Response> {
  const config = await getCompiledLandingPageByTemplateAndHandle(shop, templateKey, productHandle);
  if (!config || !config.isActive) {
    return new Response("Landing page not found", {
      status: 404,
      headers: { "Content-Type": "text/plain" },
    });
  }

  const bootstrap = {
    route: {
      page: "landing" as const,
      id: config.page.slug,
      type: config.template.template_key,
    },
  };

  // Fetch active portal template config for shared tokens (colors, fonts,
  // announcement bar, widget theme, header logo). These are owned by the
  // portal template but shared across portal + landing pages.
  let portalTemplateSettings: any = {};
  let portalWidgetSettings: any = {};
  let portalMetaobjectType = "";
  let portalMetaobjectHandle = "";
  try {
    const portalConfig = await getCompiledPortalConfig(shop, "dashboard");
    portalTemplateSettings = portalConfig.globalSettings || {};
    portalTemplateSettings.key = portalConfig.template.template_key;
    portalWidgetSettings = portalConfig.widgetSettings || {};
  } catch (e) {
    console.warn("[landing] Failed to fetch portal config:", e);
  }

  // Landing pages always need the theme-wrapper reset so the page spans the full
  // viewport. Combined with any merchant-authored custom CSS.
  const landingFullWidthCss = `<style id="landing-full-width">
    .content-for-layout,
    #xo-main-content,
    #MainContent,
    #main-content,
    main.main-content,
    [role="main"] {
      max-width: none !important;
      padding: 0 !important;
      margin: 0 !important;
      width: 100% !important;
    }
  </style>`;
  const customCssBlock = landingFullWidthCss + (config.customCSS
    ? `<style id="landing-custom-css">${config.customCSS}</style>`
    : "");

  // Derive landing metaobject handle/type so Liquid can resolve banner images
  // and the full product (variants/options/images) at render time.
  const [appSettings] = await db
    .select({ installId: settingsTable.metaobject_install_id })
    .from(settingsTable)
    .where(eq(settingsTable.shop, shop))
    .limit(1);
  const installId = appSettings?.installId || "";
  const SHOPIFY_APP_ID = process.env.SHOPIFY_APP_ID;
  const shopBase = shop.replace(".myshopify.com", "");
  const productIdNumeric = (config.page.product_gid || "").replace(
    /^gid:\/\/shopify\/Product\//,
    "",
  );
  const landingMoTypeMap: Record<string, string> = {
    "og-subscription": `app--${SHOPIFY_APP_ID}--landing_og_subscription`,
    "bundle-builder": `app--${SHOPIFY_APP_ID}--landing_bundle_builder`,
  };
  const landingMoType = landingMoTypeMap[config.template.template_key] || "";

  // For bundles, product_gid is "bundle:1001" → handle is "b1001-{installId}"
  const itemId = (config.page.product_gid || "").startsWith("bundle:")
    ? `b${(config.page.product_gid || "").replace("bundle:", "")}`
    : productIdNumeric;
  const landingMoHandle = itemId && installId
    ? `${itemId}-${installId}`
    : itemId || "";
  const moLiquidAssign =
    landingMoType && landingMoHandle
      ? `{% assign landing_mo = shop.metaobjects['${landingMoType}']['${landingMoHandle}'] %}`
      : "";

  // Portal metaobject for Liquid-only fields (header logo image_url)
  portalMetaobjectType = `app--${SHOPIFY_APP_ID}--portal_modern`;
  portalMetaobjectHandle = installId ? `${shopBase}-${installId}` : shopBase;
  const portalMoAssign = portalMetaobjectType && portalMetaobjectHandle
    ? `{% assign portal_mo = shop.metaobjects['${portalMetaobjectType}']['${portalMetaobjectHandle}'] %}`
    : "";

  // ── Flash sale: resolve each window's bundle metaobject into w{idx}_bundle ──
  let flashSaleBlock = "null";
  let flashSaleAssigns = "";
  if (config.template.template_key === "flash-sale") {
    const BUNDLE_TYPE = `app--${SHOPIFY_APP_ID}--bundle`;
    const rawWindows: any[] = Array.isArray(config.settings?.windows?.items)
      ? config.settings.windows.items
      : [];
    const heroJson = JSON.stringify(config.settings?.hero ?? {});

    const assignLines: string[] = [];
    const windowJsonParts: string[] = [];
    rawWindows.forEach((w, idx) => {
      const bundleCode = Number(w?.bundle_code) || 0;
      if (bundleCode) {
        const handle = `${shopBase}-bundle-${bundleCode}${installId ? `-${installId}` : ""}`;
        assignLines.push(`{% assign w${idx}_bundle = shop.metaobjects['${BUNDLE_TYPE}']['${handle}'] %}`);
      }
      const label = JSON.stringify(w?.label ?? "");
      const date = JSON.stringify(w?.date ?? "");
      const start = Number(w?.window_start) || 0;
      const end = Number(w?.window_end) || 0;
      const bundleExpr = bundleCode
        ? `{% if w${idx}_bundle %}${bundleLiquidJsonBlock(`w${idx}_bundle`)}{% else %}null{% endif %}`
        : "null";
      windowJsonParts.push(`{
          "label": ${label},
          "date": ${date},
          "window_start": ${start},
          "window_end": ${end},
          "bundleCode": ${bundleCode},
          "bundle": ${bundleExpr}
        }`);
    });

    flashSaleAssigns = assignLines.join("\n  ");
    flashSaleBlock = `{
        "hero": ${heroJson},
        "windows": [${windowJsonParts.join(",")}]
      }`;
  }

  const bootstrapBody = `    {
      "shop": {
        "moneyFormat": {{ shop.money_format | json }},
        "domain": {{ shop.domain | json }},
        "name": {{ shop.name | json }},
        "taxesIncluded": {{ cart.taxes_included | json }}
      },
      "localization": {
        "country": {{ localization.country.iso_code | json }},
        "currency": {{ localization.country.currency.iso_code | json }},
        "language": {{ localization.language.iso_code | json }}
      },
      "customer": {
        "id": "{{ customer.id }}",
        "name": "{{ customer.name }}",
        "email": "{{ customer.email }}"
      },
      "loggedIn": {% if customer %}true{% else %}false{% endif %},
      "loginUrl": "{{ routes.account_login_url }}",
      "logoutUrl": "{{ routes.account_logout_url }}?logout_return=home",
      "route": ${JSON.stringify(bootstrap.route)},
      "template": ${JSON.stringify(portalTemplateSettings)},
      "widgetConfig": ${JSON.stringify(portalWidgetSettings)},
      "headerLogoUrl": "{% if portal_mo %}{{ portal_mo.header_logo.value | image_url }}{% endif %}",
      "landing": {
        "settings": ${JSON.stringify(config.settings)},
        "bannerOne": {
          "desktop": "{% if landing_mo.banner_one.value.desktop_banner.value != blank %}{{ landing_mo.banner_one.value.desktop_banner.value | image_url }}{% endif %}",
          "mobile":  "{% if landing_mo.banner_one.value.mobile_banner.value != blank %}{{ landing_mo.banner_one.value.mobile_banner.value | image_url }}{% endif %}"
        },
        "bannerTwo": {
          "desktop": "{% if landing_mo.banner_two.value.desktop_banner.value != blank %}{{ landing_mo.banner_two.value.desktop_banner.value | image_url }}{% endif %}",
          "mobile":  "{% if landing_mo.banner_two.value.mobile_banner.value != blank %}{{ landing_mo.banner_two.value.mobile_banner.value | image_url }}{% endif %}"
        },
        "productDetails": {% if landing_mo.product_details.value %}{{ landing_mo.product_details.value | json }}{% else %}[]{% endif %},
        "faq": {% if landing_mo.faq.value %}{{ landing_mo.faq.value | json }}{% else %}[]{% endif %},
        "product": {% if lp_product %}{
          "id": {{ lp_product.id | json }},
          "title": {{ lp_product.title | json }},
          "handle": {{ lp_product.handle | json }},
          "options": [{% for opt in lp_product.options_with_values %}{% unless forloop.first %},{% endunless %}{"name": {{ opt.name | json }}, "values": {{ opt.values | json }}}{% endfor %}],
          "images": [{% for img in lp_product.images %}{% unless forloop.first %},{% endunless %}{"src": "{{ img | image_url }}", "alt": {{ img.alt | default: "" | json }}}{% endfor %}],
          "variants": [{% for v in lp_product.variants %}{% unless forloop.first %},{% endunless %}{
            "id": {{ v.id | json }},
            "title": {{ v.title | json }},
            "price": {{ v.price | json }},
            "compareAtPrice": {% if v.compare_at_price %}{{ v.compare_at_price | json }}{% else %}null{% endif %},
            "available": {{ v.available | json }},
            "selectedOptions": [{% for val in v.options %}{% unless forloop.first %},{% endunless %}{"name": {{ lp_product.options[forloop.index0] | json }}, "value": {{ val | json }}}{% endfor %}],
            "image": {% if v.image %}"{{ v.image | image_url }}"{% else %}null{% endif %}
          }{% endfor %}]
        }{% else %}null{% endif %},
        "bundle": {% if bundle_data %}${bundleLiquidJsonBlock("bundle_data")}{% else %}null{% endif %},
        "flashSale": ${flashSaleBlock}
      }
    }`;

  const liquidPreamble = [
    moLiquidAssign,
    portalMoAssign,
    "{% if landing_mo.product.value %}{% assign lp_product = landing_mo.product.value %}{% endif %}",
    "{% if landing_mo.bundle_ref.value %}{% assign bundle_data = landing_mo.bundle_ref.value %}{% endif %}",
    flashSaleAssigns,
  ]
    .filter(Boolean)
    .join("\n  ");

  const liquidHtml = renderPortalShell({
    title: escapeHtml(config.page.title),
    bootstrapBody,
    liquidPreamble,
    customCssBlock,
  });

  return new Response(liquidHtml, {
    headers: { "Content-Type": "application/liquid" },
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
