/**
 * Email Variables Helper
 * Builds complete variable objects for email templates by merging
 * brand settings with customer and delivery-specific data
 */

import { and, eq } from "drizzle-orm";
import { db } from "../db.server";
import {
  bundleDetailsTable,
  bundlePlanOptionTable,
  bundleTable,
  subscribePlanOptionTable,
  subscribeTable,
  subscriptionDetailsTable,
} from "../../drizzle/schema";
import { getBrandSettings } from "../models/Subscribe.server";

export interface CustomerData {
  email: string;
  name: string;
  firstName?: string;
}

export interface DeliveryData {
  deliveryNumber?: number;
  datetime?: string;
  totalAmount?: number;
  price?: number;
  currency?: string;
  productTitle?: string;
  variantTitle?: string;
  quantity?: number;
  products?: Array<{
    productTitle?: string;
    title?: string;
    variantTitle?: string;
    quantity?: number;
    price?: number;
  }>;
  // Timeline stores freebieIds as a flat string[] of variant IDs. Older
  // call sites also pass enriched objects with title/quantity. Accept
  // either shape; hydration to titles happens in buildEmailVariables.
  freebieIds?: Array<string | { title?: string; quantity?: number; variantId?: string }>;
  latest_payment_link?: string;

  // PAYG breakdown fields (from timeline entry). Surfaced as
  // subtotal / shipping_cost / tax_amount template variables so the
  // payment emails can render the full breakdown alongside the total.
  subtotalAmount?: number;
  shippingCost?: number;
  taxAmount?: number;
  taxesIncluded?: boolean;
}

/**
 * Lookup map for hydrating freebie variant IDs into product titles.
 * Sourced from the plan-option's freebies JSON (subscribePlanOptionTable
 * or bundlePlanOptionTable).
 *
 * Key is the bare numeric variant ID OR the full GID — buildEmailVariables
 * normalises lookups by stripping/adding the "gid://shopify/ProductVariant/"
 * prefix, so callers can pass either shape.
 */
export type FreebiesCatalog = Record<string, { productTitle: string; quantity?: number }>;

function gidVariantId(id: string): string {
  return id.startsWith("gid://") ? id : `gid://shopify/ProductVariant/${id}`;
}
function bareVariantId(id: string): string {
  return id.startsWith("gid://") ? id.split("/").pop() || id : id;
}

function lookupFreebieTitle(catalog: FreebiesCatalog | undefined, variantId: string): string | null {
  if (!catalog) return null;
  return catalog[variantId]?.productTitle
    || catalog[gidVariantId(variantId)]?.productTitle
    || catalog[bareVariantId(variantId)]?.productTitle
    || null;
}

/**
 * Fetch the plan-option's freebies and return a {variantId → productTitle}
 * catalog. Looks up the subscription/bundle by id, reads its
 * plan_option_code + parent reference, then joins the plan-option row.
 * Returns an empty catalog on miss so callers can unconditionally pass
 * the result to buildEmailVariables.
 */
export async function fetchFreebiesCatalog(
  shop: string,
  subscriptionId: number | string,
  subscriptionType: 'subscription' | 'bundle',
): Promise<FreebiesCatalog> {
  const subId = typeof subscriptionId === 'string' ? parseInt(subscriptionId, 10) : subscriptionId;
  if (!subId || Number.isNaN(subId)) return {};

  try {
    let freebiesJson: any = null;

    if (subscriptionType === 'bundle') {
      const [detail] = await db
        .select({ bundleId: bundleDetailsTable.bundleId, planOptionCode: bundleDetailsTable.plan_option_code })
        .from(bundleDetailsTable)
        .where(and(eq(bundleDetailsTable.id, subId), eq(bundleDetailsTable.shop, shop)))
        .limit(1);
      if (!detail?.bundleId || !detail.planOptionCode) return {};

      const [row] = await db
        .select({ freebies: bundlePlanOptionTable.freebies })
        .from(bundlePlanOptionTable)
        .where(and(
          eq(bundlePlanOptionTable.shop, shop),
          eq(bundlePlanOptionTable.bundleId, detail.bundleId),
          eq(bundlePlanOptionTable.optionCode, detail.planOptionCode),
        ))
        .limit(1);
      freebiesJson = row?.freebies;
    } else {
      const [detail] = await db
        .select({ planId: subscriptionDetailsTable.planId, planOptionCode: subscriptionDetailsTable.plan_option_code })
        .from(subscriptionDetailsTable)
        .where(and(eq(subscriptionDetailsTable.id, subId), eq(subscriptionDetailsTable.shop, shop)))
        .limit(1);
      if (!detail?.planId || !detail.planOptionCode) return {};

      const [row] = await db
        .select({ freebies: subscribePlanOptionTable.freebies })
        .from(subscribePlanOptionTable)
        .where(and(
          eq(subscribePlanOptionTable.shop, shop),
          eq(subscribePlanOptionTable.subscribeId, detail.planId),
          eq(subscribePlanOptionTable.optionCode, detail.planOptionCode),
        ))
        .limit(1);
      freebiesJson = row?.freebies;
    }

    if (!Array.isArray(freebiesJson)) return {};

    const catalog: FreebiesCatalog = {};
    for (const fb of freebiesJson) {
      const vid = (fb as any)?.variantId;
      const title = (fb as any)?.productTitle;
      if (vid && title) {
        catalog[vid] = { productTitle: title };
      }
    }
    return catalog;
  } catch (e) {
    console.warn("[email-variables] Failed to fetch freebies catalog:", e);
    return {};
  }
}

/**
 * Build items array from delivery data
 * Handles both formats: products array (new) and productTitle (legacy)
 */
export function buildItemsArray(
  deliveryData: DeliveryData
): Array<{ title: string; variant: string; qty: number; price: string }> {
  const amount = deliveryData.totalAmount || deliveryData.price || 0;

  if (deliveryData.products && Array.isArray(deliveryData.products)) {
    return deliveryData.products.map((p) => ({
      title: p.productTitle || p.title || "Product",
      variant: p.variantTitle || "",
      qty: p.quantity || 1,
      price: typeof p.price === "number" ? p.price.toFixed(2) : String(p.price || 0),
    }));
  }

  if (deliveryData.productTitle) {
    return [
      {
        title: deliveryData.productTitle,
        variant: deliveryData.variantTitle || "",
        qty: deliveryData.quantity || 1,
        price: typeof amount === "number" ? amount.toFixed(2) : String(amount),
      },
    ];
  }

  return [
    {
      title: "Subscription Item",
      variant: "",
      qty: 1,
      price: typeof amount === "number" ? amount.toFixed(2) : String(amount),
    },
  ];
}

/**
 * Build complete email variables object
 * Merges brand settings with customer and delivery-specific data
 */
export async function buildEmailVariables(
  shop: string,
  customerData: CustomerData,
  deliveryData?: DeliveryData,
  extraVariables?: Record<string, any>,
  freebiesCatalog?: FreebiesCatalog,
): Promise<Record<string, any>> {
  // Get brand settings from database
  const brandSettings = await getBrandSettings(shop);

  // Base variables from brand settings
  const variables: Record<string, any> = {
    // Brand variables
    merchant_name: brandSettings.merchant_name || shop.replace(".myshopify.com", ""),
    support_email: brandSettings.support_email || `support@${shop}`,
    shop_domain: brandSettings.shop_domain || shop,
    shop_name: brandSettings.merchant_name || shop.replace(".myshopify.com", ""),
    brand_logo_url: brandSettings.brand_logo_url || "",
    brand_primary_color: brandSettings.brand_primary_color || "#005bd3",
    brand_secondary_color: brandSettings.brand_secondary_color || "#1a1a1a",

    // Merchant address (for email footer)
    merchant_address_line1: brandSettings.merchant_address_line1 || "",
    merchant_address_line2: brandSettings.merchant_address_line2 || "",
    merchant_city: brandSettings.merchant_city || "",
    merchant_state: brandSettings.merchant_state || "",
    merchant_postcode: brandSettings.merchant_postcode || "",
    merchant_country: brandSettings.merchant_country || "",

    // Customer variables
    customer_email: customerData.email,
    customer_name: customerData.name || "Customer",
    customer_first_name: customerData.firstName || customerData.name?.split(" ")[0] || "Customer",

    // Legacy customer variables for backwards compatibility
    customerName: customerData.name || "Customer",
    customerEmail: customerData.email,
    shopName: brandSettings.merchant_name || shop.replace(".myshopify.com", ""),
  };

  // Add delivery-specific variables if provided
  if (deliveryData) {
    const deliveryDateObj = deliveryData.datetime ? new Date(deliveryData.datetime) : new Date();
    const currency = deliveryData.currency || "USD";
    const amount = deliveryData.totalAmount || deliveryData.price || 0;

    // Build items array
    const items = buildItemsArray(deliveryData);

    // Get main product title
    const mainProductTitle =
      deliveryData.products?.[0]?.productTitle ||
      deliveryData.products?.[0]?.title ||
      deliveryData.productTitle ||
      "Your subscription";

    // Subtotal / shipping / tax for PAYG payment emails. The full breakdown
    // is rendered via paymentBreakdown() in the templates; the conditional
    // {{#if}} guards mean rows only show when their value is set + non-zero.
    const subtotalNum = deliveryData.subtotalAmount;
    const shippingNum = deliveryData.shippingCost;
    const taxNum = deliveryData.taxAmount;
    const taxIsIncluded = !!deliveryData.taxesIncluded;
    const subtotalStr = typeof subtotalNum === "number" && subtotalNum > 0 ? subtotalNum.toFixed(2) : "";
    const shippingStr = typeof shippingNum === "number" && shippingNum > 0 ? shippingNum.toFixed(2) : "";
    // Tax line is suppressed on tax-inclusive shops — the customer-facing
    // total already includes it; surfacing it as a separate row would be
    // double-counted from the customer's perspective.
    const taxStr = !taxIsIncluded && typeof taxNum === "number" && taxNum > 0 ? taxNum.toFixed(2) : "";

    Object.assign(variables, {
      // Delivery variables
      delivery_number: deliveryData.deliveryNumber || 1,
      delivery_date: deliveryDateObj.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      }),
      amount_due: typeof amount === "number" ? amount.toFixed(2) : amount,
      subtotal: subtotalStr,
      shipping_cost: shippingStr,
      tax_amount: taxStr,
      currency,
      items,
      freebies:
        deliveryData.freebieIds?.map((f) => {
          // Two shapes: bare variant ID strings (timeline) or {title, quantity, variantId} objects.
          if (typeof f === "string") {
            return {
              title: lookupFreebieTitle(freebiesCatalog, f) || "Freebie",
              qty: 1,
            };
          }
          const vid = f.variantId;
          return {
            title: f.title || (vid ? lookupFreebieTitle(freebiesCatalog, vid) : null) || "Freebie",
            qty: f.quantity || 1,
          };
        }) || [],
      invoice_link_url: deliveryData.latest_payment_link || "",
      product_title: mainProductTitle,

      // Legacy delivery variables
      deliveryNumber: deliveryData.deliveryNumber || 1,
      deliveryDate: deliveryDateObj.toLocaleDateString(),
      totalAmount: `${currency} ${typeof amount === "number" ? amount.toFixed(2) : amount}`,
      invoiceUrl: deliveryData.latest_payment_link || "",
      productTitle: mainProductTitle,
    });
  }

  // Merge extra variables (these take highest priority)
  if (extraVariables) {
    Object.assign(variables, extraVariables);
  }

  return variables;
}

