import type { LoaderFunctionArgs } from "@remix-run/node";
import { unauthenticated, authenticate } from "../shopify.server";
import { db } from "../db.server";
import { subscriptionDetailsTable, bundleDetailsTable, settingsTable, subscribePlanOptionTable, bundlePlanOptionTable, subscribeTable, bundleTable, customerTable } from "../../drizzle/schema";
import { getCompiledPortalConfig } from "../services/portal-templates.server";
import { getResolvedWidgetsForHandleAndCategory } from "../services/widgets.server";
import { eq, and, isNull, isNotNull, desc } from "drizzle-orm";
import { parseTimeline, buildStatuses } from "../portal/utils/timeline";
import { getFrequencyText, formatDateShort, calcDiscount } from "../portal/utils/format";
import { normalizeGid, fetchVariantImages } from "../portal/utils/shopify";
import { jsonResponse } from "../portal/utils/response";
import { findPendingUpdate, parsePendingChanges } from "../utils/edit-context";
import { PriceCalculator } from "../utils/price-calculator";
import { TimelineEditManager } from "../utils/timeline-edit-manager";
import { ShippingEstimator } from "../services/shipping-estimator.server";
import { fetchStoreProducts, fetchCollectionProducts, fetchSubscriptionProducts, fetchActiveBundles, fetchSubscriptionLandingCards, fetchBundleShowcaseCards } from "../services/portal-products.server";
import { fetchSubscriptionTransactions } from "../services/subscription-transactions.server";
import { getChooseOptionsLiquidFragment } from "../constants/portal-drawer-choose-options";
import { getBundleLiquidFragment } from "../constants/portal-drawer-bundle-fragment";
import { createAdminNotification } from "../services/admin-notifications.server";
import { rescheduleDeliveryInTimeline, rescheduleTimelineDates, getPlanOptionFrequency } from "../utils/subscription-resume.server";
import { SubscriptionJobManager } from "../utils/subscription-job-manager";
// email-notifications direct imports no longer needed — all go through dispatchNotification
import { dispatchNotification } from "../services/notification-dispatcher.server";
import { clearSubscriptionJobs, clearBundleJobs } from "../services/queue/job-cleanup";
import { serveLandingApi, serveLandingHtml, landingCorsPreflight } from "../services/landing-page-proxy.server";
import { renderPortalShell } from "../services/portal-shell.server";

const SHOPIFY_APP_ID = process.env.SHOPIFY_APP_ID;
const PURCHASE_OPTIONS_NAMESPACE = `app--${SHOPIFY_APP_ID}--purchase_options`;
const processedChooseOptionsLiquidFragment = getChooseOptionsLiquidFragment().replace(
  /\{\{PURCHASE_OPTIONS_NAMESPACE\}\}/g,
  PURCHASE_OPTIONS_NAMESPACE
);

// ==========================================
// PORTAL REACT APP — served via Shopify App Proxy
//
// Architecture:
// - Page loads → returns application/liquid HTML shell
//   Shopify renders Liquid (shop.money_format, localization, customer)
//   Browser gets final HTML with <div id="portal-root"> + bootstrap JSON + React bundle
//
// - API calls → returns JSON (no Liquid)
//   React app fetches data from /apps/stackback-portal/api/...
//   Same endpoints as legacy portal (confirm-edit, calculate-edit-price, etc.)
// ==========================================

// Derive portal-facing order metadata (orderType, tag pills, linked subscription) from a Shopify
// Admin Order GraphQL node. Input must have `tags` (string[]) and `lineItems.edges[].node.customAttributes`.
// See cart transform + scheduler for where these attributes are set. Documented source-of-truth:
// - `_sb_subscription=true` on line item → order has subscription intent
// - `_bundle_reference_code` / `_bundle_code` on line item → bundle
// - `_payment_method=prepaid` on line item → prepaid flow
// - `_subscription_id` on line item → explicit subscription id (used on edit orders)
// - `order.tags` containing `id-{N}` → subscription id (set by scheduler.ts for auto-placed orders)
// - `order.tags` containing `automated` / `scheduler` → auto-placed
function deriveOrderMeta(node: any): {
  orderType: "Subscription" | "Bundle Subscription" | "One-time Bundle" | null;
  tags: string[];
  linkedSubscriptionId: string | null;
  linkedType: "subscription" | "bundle" | null;
} {
  const lineItems: any[] = (node?.lineItems?.edges || []).map((e: any) => e?.node).filter(Boolean);
  const orderTags: string[] = Array.isArray(node?.tags) ? node.tags : [];

  const flatAttrs: { key: string; value: string }[] = [];
  for (const li of lineItems) {
    for (const a of (li?.customAttributes || [])) {
      if (a?.key) flatAttrs.push(a);
    }
  }
  const hasAttr = (key: string, value?: string) =>
    flatAttrs.some(a => a.key === key && (value === undefined || a.value === value));
  const firstAttr = (key: string) =>
    flatAttrs.find(a => a.key === key)?.value ?? null;

  const isSubscription = hasAttr("_sb_subscription", "true");
  const isBundle = hasAttr("_bundle_reference_code") || hasAttr("_bundle_code");
  const isPrepaid = hasAttr("_payment_method", "prepaid");
  const hasOneTimeItem = lineItems.some((li: any) =>
    !((li?.customAttributes || []).some((a: any) => a?.key === "_sb_subscription" && a?.value === "true"))
  );
  const isAuto = orderTags.includes("automated") || orderTags.includes("scheduler");

  let orderType: "Subscription" | "Bundle Subscription" | "One-time Bundle" | null = null;
  if (isSubscription && isBundle) orderType = "Bundle Subscription";
  else if (isSubscription && !isBundle) orderType = "Subscription";
  else if (!isSubscription && isBundle) orderType = "One-time Bundle";

  const derivedTags: string[] = [];
  if (isPrepaid) derivedTags.push("Prepaid");
  if (isSubscription && hasOneTimeItem) derivedTags.push("Mixed");
  if (isAuto) derivedTags.push("Auto");

  // Type resolution — attribute-first, tag-fallback.
  //
  // 1. `_subscription_type` line-item attr (authoritative for edit + PAYG
  //    renewal carts; set by subscribe-transform when it expands `_sb_edit`).
  // 2. `_bundle_code` / `_bundle_reference_code` — initial bundle contract
  //    cart (type is implied by presence of the bundle-code attribute).
  // 3. `_sb_subscription=true` — initial single-subscription contract cart.
  //
  // Id resolution — same ordering, different source:
  // 1. `_subscription_id` line-item attr (DB pk, written on edit + renewal).
  // 2. Order tag `bundle-id-{N}` / `id-{N}` — written by the orders-create
  //    webhook AFTER the DB record is created, N is the DB primary key.
  let linkedSubscriptionId: string | null = null;
  let linkedType: "subscription" | "bundle" | null = null;

  const subTypeAttr = firstAttr("_subscription_type");
  if (subTypeAttr === "bundle" || subTypeAttr === "subscription") {
    linkedType = subTypeAttr;
  } else if (isBundle) {
    linkedType = "bundle";
  } else if (isSubscription) {
    linkedType = "subscription";
  }

  const subIdAttr = firstAttr("_subscription_id");
  if (subIdAttr) {
    linkedSubscriptionId = subIdAttr;
  } else {
    const bundleIdTag = orderTags.find(t => /^bundle-id-\d+$/.test(t));
    const subIdTag = orderTags.find(t => /^id-\d+$/.test(t));
    if (bundleIdTag) {
      linkedSubscriptionId = bundleIdTag.slice("bundle-id-".length);
      if (!linkedType) linkedType = "bundle";
    } else if (subIdTag) {
      linkedSubscriptionId = subIdTag.slice(3);
      if (!linkedType) linkedType = "subscription";
    }
  }

  return { orderType, tags: derivedTags, linkedSubscriptionId, linkedType };
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const splatPath = params["*"] || "";
  const pathParts = splatPath.split("/").filter(Boolean);

  const shop = url.searchParams.get("shop");
  const customerId = url.searchParams.get("logged_in_customer_id");

  console.log("[portal-auth]", {
    shop,
    customerId,
    path: splatPath,
    method: request.method,
  });

  // CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    });
  }

  // ==================== LANDING PAGES BRANCH ====================
  // /apps/stackback-portal/lp/* → delegate to landing page proxy service.
  // Uses the same portal bundle; discriminated by bootstrap `mode: "landing"`.
  // /lp/{templateKey}/{productHandle} → landing page
  // /lp/api/* → landing JSON endpoints
  if (pathParts[0] === "lp") {
    const subParts = pathParts.slice(1);
    if (subParts[0] === "api") {
      return serveLandingApi(request, subParts, shop);
    }
    const templateKey = subParts[0];
    const productHandle = subParts[1];
    if (!templateKey || !productHandle || !shop) {
      return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
    }
    return serveLandingHtml(request, templateKey, productHandle, shop);
  }

  // ==================== JSON API ENDPOINTS ====================

  // GET /api/widget-config?handle=<productHandle>&category=<categoryKey> — public, no auth.
  // Explicit-only: returns a widget only where an activated entity covers this product+category
  // (no default / no legacy fallback). Absent category ⇒ "master".
  if (pathParts[0] === "api" && pathParts[1] === "widget-config") {
    const handle = url.searchParams.get("handle");
    const category = url.searchParams.get("category") || "master";
    if (handle && shop) {
      try {
        const widgets = await getResolvedWidgetsForHandleAndCategory(shop, handle, category);
        return jsonResponse({ success: true, widgets });
      } catch {
        return jsonResponse({ success: true, widgets: [] });
      }
    }
    return jsonResponse({ success: true, widgets: [] });
  }

  // GET /api/cancellation-policy — merchant-configured policy text shown in
  // PurchaseOptionsWidget footer popup and CancelDrawerContent.
  if (pathParts[0] === "api" && pathParts[1] === "cancellation-policy") {
    if (!shop) return jsonResponse({ success: false, cancellation_policy: "" }, 400);
    try {
      const [row] = await db
        .select({ cancellation_policy: settingsTable.cancellation_policy })
        .from(settingsTable)
        .where(eq(settingsTable.shop, shop))
        .limit(1);
      if (!row || !row.cancellation_policy) {
        return jsonResponse({ success: false, cancellation_policy: "" });
      }
      return jsonResponse({ success: true, cancellation_policy: row.cancellation_policy });
    } catch (e: any) {
      console.error("[api/cancellation-policy] failed:", e);
      return jsonResponse({ success: false, cancellation_policy: "", error: e?.message || "Failed" }, 500);
    }
  }

  // GET /api/subscription-landings — subscription product cards.
  //   ?requireLanding=false → includes all subscribe products regardless of
  //   landing page presence (used by the All Subscriptions nav, which opens
  //   the choose_options drawer on click). Default true matches the Shop-tab
  //   Featured carousel behavior (landing-page redirect on click).
  if (pathParts[0] === "api" && pathParts[1] === "subscription-landings") {
    if (!shop) return jsonResponse({ success: false, error: "Missing shop", cards: [] }, 400);
    try {
      const requireLanding = url.searchParams.get("requireLanding") !== "false";
      const cards = await fetchSubscriptionLandingCards(shop, { requireLanding });
      return jsonResponse({ success: true, cards });
    } catch (e: any) {
      console.error("[api/subscription-landings] failed:", e);
      return jsonResponse({ success: false, error: e?.message || "Failed", cards: [] }, 500);
    }
  }

  // GET /api/bundle-showcases — bundle cards.
  //   ?requireLanding=false → includes all active non-flash-sale bundles
  //   regardless of landing page (used by All Bundles nav; clicks open the
  //   configurator drawer). Default true matches the Shop-tab Featured
  //   carousel behavior (landing-page redirect on click).
  if (pathParts[0] === "api" && pathParts[1] === "bundle-showcases") {
    if (!shop) return jsonResponse({ success: false, error: "Missing shop", cards: [] }, 400);
    try {
      const requireLanding = url.searchParams.get("requireLanding") !== "false";
      const cards = await fetchBundleShowcaseCards(shop, { requireLanding });
      return jsonResponse({ success: true, cards });
    } catch (e: any) {
      console.error("[api/bundle-showcases] failed:", e);
      return jsonResponse({ success: false, error: e?.message || "Failed", cards: [] }, 500);
    }
  }

  // GET /api/customer-subscriptions — lightweight list for customer account extension (stackback-summary)
  if (pathParts[0] === "api" && pathParts[1] === "customer-subscriptions") {
    let resolvedShop = shop;
    let resolvedCustomerId = customerId;

    // Fall back to token query param or Bearer header (extension worker may strip headers)
    if (!resolvedShop || !resolvedCustomerId) {
      const tokenParam = url.searchParams.get("token");
      const authHeader = request.headers.get("Authorization");
      const token = tokenParam || (authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null);
      if (token) {
        try {
          const payload = JSON.parse(atob(token.split(".")[1]));
          console.log("[customer-subscriptions] JWT dest:", payload.dest, "sub:", payload.sub);
          if (!resolvedShop && payload.dest) {
            resolvedShop = payload.dest.includes("://") ? new URL(payload.dest).host : payload.dest;
          }
          if (!resolvedCustomerId && payload.sub) {
            resolvedCustomerId = payload.sub.replace("gid://shopify/Customer/", "");
          }
        } catch (e) {
          console.error("[customer-subscriptions] Failed to decode token:", e);
        }
      }
    }
    console.log("[customer-subscriptions] resolved shop:", resolvedShop, "customerId:", resolvedCustomerId);

    if (!resolvedShop || !resolvedCustomerId) {
      return new Response(JSON.stringify({ success: false, error: "Missing shop or customer ID" }), {
        status: 401,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" },
      });
    }

    try {
      const [subs, bundles] = await Promise.all([
        db.select({
          id: subscriptionDetailsTable.id,
          details: subscriptionDetailsTable.details,
          planStatus: subscriptionDetailsTable.planStatus,
          parent_order_id: subscriptionDetailsTable.parent_order_id,
          cancellation_requested_at: subscriptionDetailsTable.cancellation_requested_at,
        })
        .from(subscriptionDetailsTable)
        .where(and(eq(subscriptionDetailsTable.shop, resolvedShop), eq(subscriptionDetailsTable.shopify_customer_id, resolvedCustomerId)))
        .orderBy(desc(subscriptionDetailsTable.id)),

        db.select({
          id: bundleDetailsTable.id,
          details: bundleDetailsTable.details,
          parent_order_id: bundleDetailsTable.parent_order_id,
          cancellation_requested_at: bundleDetailsTable.cancellation_requested_at,
          paused_at: bundleDetailsTable.paused_at,
        })
        .from(bundleDetailsTable)
        .where(and(eq(bundleDetailsTable.shop, resolvedShop), eq(bundleDetailsTable.shopify_customer_id, resolvedCustomerId)))
        .orderBy(desc(bundleDetailsTable.id)),
      ]);

      const transformSub = (sub: any, type: "subscription" | "bundle") => {
        let productTitle = "";
        let orderStats = { completed: 0, total: 0 };
        let nextDeliveryDate: string | null = null;

        if (sub.details && typeof sub.details === "string") {
          try {
            const timeline = JSON.parse(sub.details);
            if (Array.isArray(timeline)) {
              const entries = timeline.filter((d: any) => d !== null);
              orderStats.total = entries.length;
              orderStats.completed = entries.filter((d: any) => d.status === 1).length;
              if (entries.length > 0 && entries[0].products?.length > 0) {
                const products = entries[0].products;
                productTitle = type === "bundle" && products.length > 2
                  ? `${products[0].productTitle} + ${products.length - 1} more`
                  : products.map((p: any) => p.productTitle).join(", ");
              }
              const upcoming = entries.filter((d: any) => d.status === 0).sort((a: any, b: any) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime());
              if (upcoming.length > 0) nextDeliveryDate = upcoming[0].datetime;
            }
          } catch {}
        }

        const status = type === "bundle"
          ? (sub.cancellation_requested_at ? "cancelled" : sub.paused_at ? "paused" : "active")
          : (sub.planStatus || "active");

        return {
          id: sub.id,
          type,
          parentOrderId: sub.parent_order_id || "",
          productTitle,
          planStatus: status,
          nextDeliveryDate: nextDeliveryDate || "TBD",
          orderStats,
        };
      };

      const allSubscriptions = [
        ...subs.map((s: any) => transformSub(s, "subscription")),
        ...bundles.map((b: any) => transformSub(b, "bundle")),
      ];

      const corsHeaders = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" };
      return new Response(JSON.stringify({ success: true, subscriptions: allSubscriptions, total: allSubscriptions.length, shop: resolvedShop }), { status: 200, headers: corsHeaders });
    } catch (error) {
      console.error("[api/customer-subscriptions] Error:", error);
      return new Response(JSON.stringify({ success: false, error: "Failed to fetch subscriptions" }), {
        status: 500,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization" },
      });
    }
  }

  // GET /api/subscriptions — list customer subscriptions (enriched, paginated)
  if (pathParts[0] === "api" && pathParts[1] === "subscriptions") {
    if (!shop || !customerId) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1"));
    const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get("limit") || "10")));
    const filter = url.searchParams.get("filter") || "subscriptions";

    try {
      // "all_orders" = stub (empty for now)
      if (filter === "all_orders") {
        return jsonResponse({ success: true, subscriptions: [], pagination: { page, limit, total: 0, totalPages: 0 } });
      }

      // "subscriptions" = single subs + bundle subs (plan_option_code IS NOT NULL)
      // "onetime_bundles" = bundles with plan_option_code IS NULL
      const subRows = filter === "onetime_bundles" ? [] : await db
        .select({ subscription: subscriptionDetailsTable, planOption: subscribePlanOptionTable })
        .from(subscriptionDetailsTable)
        .leftJoin(subscribePlanOptionTable, and(
          eq(subscriptionDetailsTable.plan_option_code, subscribePlanOptionTable.optionCode),
          eq(subscriptionDetailsTable.shop, subscribePlanOptionTable.shop)
        ))
        .where(and(
          eq(subscriptionDetailsTable.shop, shop),
          eq(subscriptionDetailsTable.shopify_customer_id, customerId),
        ));

      const bundleRows = await db
        .select({ bundle: bundleDetailsTable, planOption: bundlePlanOptionTable })
        .from(bundleDetailsTable)
        .leftJoin(bundlePlanOptionTable, and(
          eq(bundleDetailsTable.plan_option_code, bundlePlanOptionTable.optionCode),
          eq(bundleDetailsTable.shop, bundlePlanOptionTable.shop)
        ))
        .where(and(
          eq(bundleDetailsTable.shop, shop),
          eq(bundleDetailsTable.shopify_customer_id, customerId),
          filter === "onetime_bundles"
            ? isNull(bundleDetailsTable.plan_option_code)
            : isNotNull(bundleDetailsTable.plan_option_code),
        ));

      // Parse subscriptions
      const parsedSubs = subRows.map(({ subscription: sub, planOption }) => {
        const { nextDelivery, paymentMethod, products, currency, paymentAmount, hasCompletedEntries, nextDeliveryIndex } = parseTimeline(sub.details);
        const frequency = getFrequencyText(planOption?.planFreq);
        return {
          id: sub.id,
          type: "subscription" as const,
          subscriptionId: `#SC-${sub.subscriptionCode || sub.id}`,
          statuses: buildStatuses(sub.planStatus, nextDelivery, paymentMethod, hasCompletedEntries),
          orderType: "Subscription",
          planType: paymentMethod === "prepaid" ? "Prepaid" : paymentMethod === "pay_as_you_go" ? "PAYG" : null,
          freebiesIncluded: products.some((p: any) => parseFloat(p.price) === 0),
          orderLabel: nextDelivery ? "Expected delivery" : "No upcoming delivery",
          upcomingOrder: nextDelivery ? formatDateShort(nextDelivery.datetime) : null,
          paymentLink: nextDeliveryIndex != null ? `/apps/stackback-portal/pay/subscription/${sub.id}/${nextDeliveryIndex}` : null,
          paymentAmount,
          _nextDeliveryDate: nextDelivery?.datetime || null,
          frequency,
          currency,
          products: products.map((p: any) => ({
            title: p.productTitle || "Product",
            variant: "",
            qty: p.quantity || 1,
            originalPrice: parseFloat(p.originalPrice) || 0,
            price: parseFloat(p.price) || 0,
            discount: calcDiscount(p.originalPrice, p.price),
            image: p.productImage || null,
            variantId: p.variantId,
          })),
        };
      });

      // Parse bundles
      const parsedBundles = bundleRows.map(({ bundle, planOption }) => {
        const { nextDelivery, paymentMethod, products, currency, paymentAmount, hasCompletedEntries, nextDeliveryIndex } = parseTimeline(bundle.details);
        const frequency = getFrequencyText(planOption?.planFreq);
        return {
          id: bundle.id,
          type: "bundle" as const,
          subscriptionId: `#BN-${bundle.bundleCode || bundle.id}`,
          statuses: buildStatuses(bundle.status || (bundle.active ? "active" : "cancelled"), nextDelivery, paymentMethod, hasCompletedEntries),
          orderType: "Bundle",
          planType: paymentMethod === "prepaid" ? "Prepaid" : paymentMethod === "pay_as_you_go" ? "PAYG" : "Bundle",
          freebiesIncluded: products.some((p: any) => parseFloat(p.price) === 0),
          orderLabel: nextDelivery ? "Expected delivery" : "No upcoming delivery",
          upcomingOrder: nextDelivery ? formatDateShort(nextDelivery.datetime) : null,
          paymentLink: nextDeliveryIndex != null ? `/apps/stackback-portal/pay/bundle/${bundle.id}/${nextDeliveryIndex}` : null,
          paymentAmount,
          _nextDeliveryDate: nextDelivery?.datetime || null,
          frequency,
          currency,
          products: products.map((p: any) => ({
            title: p.productTitle || "Product",
            variant: "",
            qty: p.quantity || 1,
            originalPrice: parseFloat(p.originalPrice) || 0,
            price: parseFloat(p.price) || 0,
            discount: calcDiscount(p.originalPrice, p.price),
            image: p.productImage || null,
            variantId: p.variantId,
          })),
        };
      });

      // Merge and sort: closest next delivery first, no delivery at bottom (newest first)
      const allParsed = [...parsedSubs, ...parsedBundles].sort((a, b) => {
        if (a._nextDeliveryDate && b._nextDeliveryDate) {
          return new Date(a._nextDeliveryDate).getTime() - new Date(b._nextDeliveryDate).getTime();
        }
        if (a._nextDeliveryDate) return -1;
        if (b._nextDeliveryDate) return 1;
        return b.id - a.id;
      });
      const total = allParsed.length;
      const totalPages = Math.ceil(total / limit);
      const offset = (page - 1) * limit;
      const paged = allParsed.slice(offset, offset + limit);

      // Collect variant IDs for image fetching (only for current page)
      const pageVariantIds = paged
        .flatMap(s => s.products.map(p => p.variantId))
        .filter(Boolean);

      // Fetch images from Shopify
      let imageMap = new Map<string, string>();
      if (pageVariantIds.length > 0) {
        try {
          const { admin } = await unauthenticated.admin(shop);
          imageMap = await fetchVariantImages(admin, pageVariantIds);
        } catch (e) {
          console.error("[api/subscriptions] Image fetch error:", e);
        }
      }

      // Attach images to products
      const subscriptions = paged.map(sub => ({
        ...sub,
        products: sub.products.map(p => ({
          ...p,
          image: p.image || (p.variantId ? imageMap.get(normalizeGid(p.variantId)) || null : null),
        })),
      }));

      return jsonResponse({ success: true, subscriptions, pagination: { page, limit, total, totalPages } });
    } catch (error) {
      console.error("[api/subscriptions] Error:", error);
      return jsonResponse({ error: "Failed to fetch subscriptions" }, 500);
    }
  }

  // GET /api/subscription/:type/:id — enriched subscription detail with timeline
  if (pathParts[0] === "api" && pathParts[1] === "subscription" && pathParts[2] && pathParts[3]) {
    const type = pathParts[2]; // "subscription" or "bundle"
    const id = pathParts[3];

    if (!shop || !customerId) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    try {
      // Fetch record with plan option + parent table join
      let record: any;
      let planOption: any = null;
      let planTitle = "";
      let customerRecord: any = null;

      if (type === "bundle") {
        const [row] = await db
          .select({ bundle: bundleDetailsTable, planOption: bundlePlanOptionTable, parentBundle: bundleTable, customerRecord: customerTable })
          .from(bundleDetailsTable)
          .leftJoin(bundlePlanOptionTable, and(
            eq(bundleDetailsTable.plan_option_code, bundlePlanOptionTable.optionCode),
            eq(bundleDetailsTable.shop, bundlePlanOptionTable.shop)
          ))
          .leftJoin(bundleTable, eq(bundleDetailsTable.bundleId, bundleTable.id))
          .leftJoin(customerTable, eq(bundleDetailsTable.shopify_customer_id, customerTable.shopify_customer_id))
          .where(eq(bundleDetailsTable.id, parseInt(id)))
          .limit(1);
        if (!row) {
          console.warn(`[api/subscription] bundle not found — id=${id} shop=${shop} customerId=${customerId}`);
          return jsonResponse({ error: "Not found" }, 404);
        }
        record = row.bundle;
        planOption = row.planOption;
        planTitle = row.parentBundle?.title || "";
        customerRecord = row.customerRecord;
      } else {
        const [row] = await db
          .select({ subscription: subscriptionDetailsTable, planOption: subscribePlanOptionTable, parentPlan: subscribeTable, customerRecord: customerTable })
          .from(subscriptionDetailsTable)
          .leftJoin(subscribePlanOptionTable, and(
            eq(subscriptionDetailsTable.plan_option_code, subscribePlanOptionTable.optionCode),
            eq(subscriptionDetailsTable.shop, subscribePlanOptionTable.shop)
          ))
          .leftJoin(subscribeTable, eq(subscriptionDetailsTable.planId, subscribeTable.id))
          .leftJoin(customerTable, eq(subscriptionDetailsTable.shopify_customer_id, customerTable.shopify_customer_id))
          .where(eq(subscriptionDetailsTable.id, parseInt(id)))
          .limit(1);
        if (!row) {
          console.warn(`[api/subscription] subscription not found — id=${id} shop=${shop} customerId=${customerId}`);
          return jsonResponse({ error: "Not found" }, 404);
        }
        record = row.subscription;
        planOption = row.planOption;
        planTitle = row.parentPlan?.title || "";
        customerRecord = row.customerRecord;
      }

      const customerFullName = customerRecord
        ? [customerRecord.first_name, customerRecord.last_name].filter(Boolean).join(" ")
        : record.customer || "";

      if (record.shopify_customer_id !== customerId) {
        console.warn(`[api/subscription] customer mismatch — ${type} id=${id} recordCustomer=${record.shopify_customer_id} requester=${customerId}`);
        return jsonResponse({ error: "Unauthorized" }, 403);
      }

      // Parse timeline + enrich (same as list endpoint)
      const { nextDelivery, paymentMethod, products, currency, paymentAmount, hasCompletedEntries, nextDeliveryIndex } = parseTimeline(record.details);
      const frequency = getFrequencyText(planOption?.planFreq);
      const planStatus = type === "bundle" ? (record.status || "active") : (record.planStatus || "active");
      const statuses = buildStatuses(planStatus, nextDelivery, paymentMethod, hasCompletedEntries);
      const paymentLink = nextDeliveryIndex != null ? `/apps/stackback-portal/pay/${type}/${id}/${nextDeliveryIndex}` : null;

      const timeline: any[] = record.details ? JSON.parse(record.details) : [];

      // Calculate full subscription summary across all deliveries
      const timelineEntries = timeline.filter((e: any) => e);
      const summary = {
        subtotalAmount: timelineEntries.reduce((s: number, e: any) => s + (parseFloat(e.subtotalAmount) || 0), 0),
        shippingCost: timelineEntries.reduce((s: number, e: any) => s + (parseFloat(e.shippingCost) || 0), 0),
        taxAmount: timelineEntries.reduce((s: number, e: any) => s + (parseFloat(e.taxAmount) || 0), 0),
        totalAmount: timelineEntries.reduce((s: number, e: any) => s + (parseFloat(e.totalAmount) || 0), 0),
        taxesIncluded: timelineEntries[0]?.taxesIncluded || false,
      };

      // Collect all variant IDs from all timeline entries for image fetching
      const allVariantIds: string[] = [];
      const allFreebieIds: string[] = [];
      timeline.forEach((entry: any) => {
        if (!entry) return;
        (entry.products || []).forEach((p: any) => { if (p.variantId) allVariantIds.push(p.variantId); });
        (entry.additionalProducts || []).forEach((p: any) => { if (p.variantId) allVariantIds.push(p.variantId); });
        (entry.freebieIds || []).forEach((id: string) => { if (id) allFreebieIds.push(id); });
      });
      const uniqueFreebieIds = [...new Set(allFreebieIds)];

      // Fetch images + freebie product details from Shopify
      let imageMap = new Map<string, string>();
      let freebieDataMap = new Map<string, { productTitle: string; productImage: string | null; productPrice: string }>();
      if (allVariantIds.length > 0 || uniqueFreebieIds.length > 0) {
        try {
          const { admin } = await unauthenticated.admin(shop);
          if (allVariantIds.length > 0) {
            imageMap = await fetchVariantImages(admin, allVariantIds);
          }
          if (uniqueFreebieIds.length > 0) {
            freebieDataMap = await fetchProductDataBatch(admin, uniqueFreebieIds);
          }
        } catch (e) {
          console.error("[api/subscription] Image/freebie fetch error:", e);
        }
      }

      // Attach images to products + hydrate freebies in each timeline entry
      const enrichedTimeline = timeline.map((entry: any) => {
        if (!entry) return null;
        return {
          ...entry,
          products: (entry.products || []).map((p: any) => ({
            ...p,
            productImage: p.productImage || (p.variantId ? imageMap.get(normalizeGid(p.variantId)) || null : null),
          })),
          additionalProducts: (entry.additionalProducts || []).map((p: any) => ({
            ...p,
            productImage: p.productImage || (p.variantId ? imageMap.get(normalizeGid(p.variantId)) || null : null),
          })),
          freebies: (entry.freebieIds || []).map((variantId: string) => {
            const gid = String(variantId).startsWith("gid://") ? variantId : `gid://shopify/ProductVariant/${variantId}`;
            const data = freebieDataMap.get(gid);
            return {
              variantId,
              title: data?.productTitle || "Freebie",
              productImage: data?.productImage || null,
              price: 0,
              originalPrice: parseFloat(data?.productPrice || "0"),
              quantity: 1,
            };
          }).filter((f: any) => f.variantId),
        };
      });

      // Build shipping address from DB columns (both subscriptions and bundles)
      const hasAddress = record.shipping_address_line1 || record.shipping_city || record.shipping_country;
      const shippingAddress = hasAddress ? {
        line1: record.shipping_address_line1 || "",
        line2: record.shipping_address_line2 || "",
        city: record.shipping_city || "",
        state: record.shipping_state || "",
        postalCode: record.shipping_postal_code || "",
        country: record.shipping_country || "",
        phone: record.shipping_phone || "",
      } : null;

      // Per-delivery pricing snapshot for the FocusBar. Uses the first
      // upcoming delivery (falls back to the latest past one) — enough to
      // show merchants "what each delivery costs" with the pre-discount
      // strikethrough.
      const pricingEntry = enrichedTimeline.find((e: any) => e && e.status === 0)
        || [...enrichedTimeline].reverse().find((e: any) => e && e.status === 1);
      const pricing = pricingEntry
        ? (() => {
            const mainProducts = (pricingEntry.products || []).filter((p: any) => {
              const freebieIds: string[] = pricingEntry.freebieIds || [];
              if (freebieIds.includes(p.variantId)) return false;
              if (parseFloat(p.price) === 0 && parseFloat(p.originalPrice) > 0) return false;
              return true;
            });
            const originalPrice = mainProducts.reduce((s: number, p: any) => s + (parseFloat(p.originalPrice) || 0) * (p.quantity || 1), 0);
            const price = mainProducts.reduce((s: number, p: any) => s + (parseFloat(p.price) || 0) * (p.quantity || 1), 0);
            return originalPrice > price
              ? { label: "Per delivery", originalPrice, price }
              : null;
          })()
        : null;

      // Transaction history — merged stream across contract + PAYG renewals
      // + edits. One Admin GraphQL call for the contract order, rest from
      // the timeline JSON we already have loaded.
      let transactions: any[] = [];
      try {
        transactions = await fetchSubscriptionTransactions(
          shop,
          { id: record.id, parent_order_id: record.parent_order_id || null },
          type as "subscription" | "bundle",
          timeline,
          planTitle,
          currency,
        );
      } catch (e) {
        console.error("[api/subscription] transactions build failed:", e);
      }

      return jsonResponse({
        success: true,
        subscription: {
          id: record.id,
          type,
          subscriptionCode: type === "bundle"
            ? `#BN-${record.bundleCode || record.id}`
            : `#SC-${record.subscriptionCode || record.id}`,
          planTitle,
          customer: customerFullName,
          customerEmail: record.customerEmail,
          planStatus,
          statuses,
          isPaused: planStatus === "paused",
          frequency,
          currency,
          paymentMethod,
          paymentLink,
          paymentAmount,
          upcomingOrder: nextDelivery ? formatDateShort(nextDelivery.datetime) : null,
          cancellationRequestedAt: record.cancellation_requested_at || null,
          shippingAddress,
          summary,
          pricing,
          timeline: enrichedTimeline,
          transactions,
        },
      });
    } catch (error) {
      console.error("[api/subscription] Error:", error);
      return jsonResponse({ error: "Failed to fetch subscription" }, 500);
    }
  }

  // GET /api/trending — trending products from a collection
  if (pathParts[0] === "api" && pathParts[1] === "trending") {
    if (!shop) return jsonResponse({ error: "Missing shop" }, 400);
    const rawCollection = url.searchParams.get("collection");
    if (!rawCollection) return jsonResponse({ success: true, products: [] });

    // Parse collection ID — could be a GID string or JSON object string
    let collectionId = rawCollection;
    try {
      const parsed = JSON.parse(rawCollection);
      collectionId = parsed.id || rawCollection;
    } catch {}

    // Validate it's a proper GID
    if (!collectionId.startsWith("gid://shopify/Collection/")) {
      return jsonResponse({ success: true, products: [] });
    }

    try {
      const products = await fetchCollectionProducts(shop, collectionId, 20);
      return jsonResponse({ success: true, products });
    } catch (error) {
      console.error("[api/trending] Error:", error);
      return jsonResponse({ success: true, products: [] });
    }
  }

  // GET /api/products — available store products
  if (pathParts[0] === "api" && pathParts[1] === "products") {
    if (!shop) return jsonResponse({ error: "Missing shop" }, 400);

    try {
      const { admin } = await unauthenticated.admin(shop);
      const products = await fetchStoreProducts(admin, shop, 50);
      return jsonResponse({ success: true, products });
    } catch (error) {
      console.error("[api/products] Error:", error);
      return jsonResponse({ error: "Failed to fetch products" }, 500);
    }
  }

  // GET /api/orders?first=N&after=cursor — paginated list of customer orders (Shopify Admin)
  if (pathParts[0] === "api" && pathParts[1] === "orders") {
    if (!shop || !customerId) return jsonResponse({ error: "Unauthorized" }, 401);

    const first = Math.min(Math.max(parseInt(url.searchParams.get("first") || "20", 10), 1), 50);
    const after = url.searchParams.get("after");
    const customerGid = `gid://shopify/Customer/${customerId}`;

    try {
      const { admin } = await unauthenticated.admin(shop);
      const response = await admin.graphql(
        `#graphql
        query CustomerOrders($id: ID!, $first: Int!, $after: String) {
          customer(id: $id) {
            orders(first: $first, after: $after, sortKey: PROCESSED_AT, reverse: true) {
              edges {
                cursor
                node {
                  id
                  name
                  createdAt
                  cancelledAt
                  tags
                  displayFinancialStatus
                  displayFulfillmentStatus
                  totalPriceSet { shopMoney { amount currencyCode } }
                  fulfillments(first: 10) {
                    createdAt
                    displayStatus
                  }
                  lineItems(first: 20) {
                    edges {
                      node {
                        title
                        variantTitle
                        quantity
                        image { url }
                        originalUnitPriceSet { shopMoney { amount currencyCode } }
                        discountedUnitPriceSet { shopMoney { amount currencyCode } }
                        customAttributes { key value }
                      }
                    }
                  }
                }
              }
              pageInfo { hasNextPage endCursor }
            }
          }
        }`,
        { variables: { id: customerGid, first, after } }
      );
      const data = await response.json();
      const ordersConn = data?.data?.customer?.orders;
      if (!ordersConn) {
        return jsonResponse({ success: true, orders: [], pageInfo: { hasNextPage: false, endCursor: null } });
      }
      const orders = ordersConn.edges.map((e: any) => {
        const n = e.node;
        const meta = deriveOrderMeta(n);
        const allLineItems = (n.lineItems?.edges || []).map((le: any) => ({
          title: le.node.title,
          variantTitle: le.node.variantTitle || null,
          quantity: le.node.quantity,
          image: le.node.image?.url || null,
          originalUnitPrice: le.node.originalUnitPriceSet?.shopMoney?.amount || "0",
          discountedUnitPrice: le.node.discountedUnitPriceSet?.shopMoney?.amount || "0",
          currencyCode: le.node.originalUnitPriceSet?.shopMoney?.currencyCode || "USD",
        }));
        // orderState — cancelled is the only non-open state we surface; spec
        // hides both "open" and "closed" (closed is admin-only archive flag).
        const orderState = n.cancelledAt ? "cancelled" : null;

        // shipment — Shopify's Order.fulfillments is a plain list; pick the
        // latest one's displayStatus. Passed through lowercased so StatusBadge
        // can style known values and fall back to default styling otherwise.
        const fulfillments = (n.fulfillments || []) as Array<{ createdAt: string; displayStatus: string | null }>;
        const latestFulfillment = fulfillments.length > 0
          ? fulfillments.reduce((latest, f) => (
              !latest || new Date(f.createdAt).getTime() > new Date(latest.createdAt).getTime() ? f : latest
            ), null as { createdAt: string; displayStatus: string | null } | null)
          : null;
        const shipment = latestFulfillment?.displayStatus
          ? latestFulfillment.displayStatus.toLowerCase()
          : null;

        return {
          id: String(n.id).split("/").pop() || n.id,
          orderNumber: n.name,
          createdAt: n.createdAt,
          financial: n.displayFinancialStatus || null,
          fulfillment: n.displayFulfillmentStatus || null,
          orderState,
          shipment,
          totalAmount: n.totalPriceSet?.shopMoney?.amount || "0",
          currencyCode: n.totalPriceSet?.shopMoney?.currencyCode || "USD",
          products: allLineItems.slice(0, 3),  // list card only displays first 3
          orderType: meta.orderType,
          tags: meta.tags,
          linkedSubscriptionId: meta.linkedSubscriptionId,
          linkedType: meta.linkedType,
        };
      });
      return jsonResponse({
        success: true,
        orders,
        pageInfo: {
          hasNextPage: !!ordersConn.pageInfo?.hasNextPage,
          endCursor: ordersConn.pageInfo?.endCursor || null,
        },
      });
    } catch (error) {
      console.error("[api/orders] Error:", error);
      return jsonResponse({ error: "Failed to fetch orders" }, 500);
    }
  }

  // GET /api/order?id=<numericOrderId> — single order detail (Shopify Admin)
  if (pathParts[0] === "api" && pathParts[1] === "order") {
    if (!shop || !customerId) return jsonResponse({ error: "Unauthorized" }, 401);
    const orderIdParam = url.searchParams.get("id");
    if (!orderIdParam) {
      return jsonResponse({ error: "Missing order id" }, 400);
    }
    const orderGid = orderIdParam.startsWith("gid://") ? orderIdParam : `gid://shopify/Order/${orderIdParam}`;
    const customerGid = `gid://shopify/Customer/${customerId}`;

    try {
      const { admin } = await unauthenticated.admin(shop);
      const response = await admin.graphql(
        `#graphql
        query OrderDetail($id: ID!) {
          order(id: $id) {
            id
            name
            createdAt
            cancelledAt
            processedAt
            tags
            displayFinancialStatus
            displayFulfillmentStatus
            paymentGatewayNames
            totalPriceSet { shopMoney { amount currencyCode } }
            subtotalPriceSet { shopMoney { amount currencyCode } }
            totalShippingPriceSet { shopMoney { amount currencyCode } }
            totalTaxSet { shopMoney { amount currencyCode } }
            customer { id firstName lastName email }
            shippingAddress { name address1 address2 city province country zip phone }
            billingAddress { name address1 address2 city province country zip }
            shippingLine { title }
            fulfillments(first: 10) {
              createdAt
              displayStatus
            }
            lineItems(first: 50) {
              edges {
                node {
                  title
                  variantTitle
                  quantity
                  image { url }
                  originalUnitPriceSet { shopMoney { amount currencyCode } }
                  discountedUnitPriceSet { shopMoney { amount currencyCode } }
                  customAttributes { key value }
                }
              }
            }
          }
        }`,
        { variables: { id: orderGid } }
      );
      const data = await response.json();
      const order = data?.data?.order;
      if (!order) return jsonResponse({ error: "Order not found" }, 404);

      // Security: ensure this order belongs to the logged-in customer
      if (order.customer?.id !== customerGid) {
        return jsonResponse({ error: "Not authorized for this order" }, 403);
      }

      const meta = deriveOrderMeta(order);
      const currency = order.totalPriceSet?.shopMoney?.currencyCode || "USD";

      // Line items — preserve the flat `products` array AND split into
      // subscription vs one-time buckets for the mixed-order UI. Flag comes
      // from the `_sb_subscription=true` cart attribute stamped by the
      // widget when a line is a subscription commitment.
      const allLineItemRows = (order.lineItems?.edges || []).map((le: any) => {
        const attrs = le.node.customAttributes || [];
        const isSubscriptionLine = attrs.some(
          (a: any) => a?.key === "_sb_subscription" && a?.value === "true"
        );
        const item = {
          title: le.node.title,
          variantTitle: le.node.variantTitle || null,
          quantity: le.node.quantity,
          image: le.node.image?.url || null,
          originalUnitPrice: le.node.originalUnitPriceSet?.shopMoney?.amount || "0",
          discountedUnitPrice: le.node.discountedUnitPriceSet?.shopMoney?.amount || "0",
          currencyCode: le.node.originalUnitPriceSet?.shopMoney?.currencyCode || currency,
        };
        return { item, isSubscriptionLine };
      });
      const products = allLineItemRows.map(r => r.item);
      const subscriptionProducts = allLineItemRows.filter(r => r.isSubscriptionLine).map(r => r.item);
      const onetimeProducts = allLineItemRows.filter(r => !r.isSubscriptionLine).map(r => r.item);

      // orderState / shipment — same treatment as /api/orders list. orderState
      // is "cancelled" when cancelledAt is set, else null (open/closed hidden
      // by UI). shipment is the latest fulfillment's displayStatus.
      const orderState = order.cancelledAt ? "cancelled" : null;
      const fulfillments = (order.fulfillments || []) as Array<{ createdAt: string; displayStatus: string | null }>;
      const latestFulfillment = fulfillments.length > 0
        ? fulfillments.reduce((latest, f) => (
            !latest || new Date(f.createdAt).getTime() > new Date(latest.createdAt).getTime() ? f : latest
          ), null as { createdAt: string; displayStatus: string | null } | null)
        : null;
      const shipment = latestFulfillment?.displayStatus
        ? latestFulfillment.displayStatus.toLowerCase()
        : null;

      const subtotalItems = allLineItemRows.reduce(
        (s: number, r) => s + (r.item.quantity || 0),
        0,
      );
      const orderSummary = order.subtotalPriceSet
        ? {
            subtotal: parseFloat(order.subtotalPriceSet.shopMoney?.amount || "0"),
            subtotalItems,
            shipping: parseFloat(order.totalShippingPriceSet?.shopMoney?.amount || "0"),
            tax: parseFloat(order.totalTaxSet?.shopMoney?.amount || "0"),
            total: parseFloat(order.totalPriceSet?.shopMoney?.amount || "0"),
            currency,
          }
        : null;

      const contactInfo = order.customer
        ? {
            name:
              [order.customer.firstName, order.customer.lastName].filter(Boolean).join(" ") ||
              order.shippingAddress?.name ||
              "",
            email: order.customer.email || "",
          }
        : null;

      const payment = (order.paymentGatewayNames || []).length > 0
        ? {
            method: order.paymentGatewayNames.join(", "),
            amount: parseFloat(order.totalPriceSet?.shopMoney?.amount || "0"),
            date: order.processedAt || order.createdAt,
          }
        : null;

      const shippingMethod = order.shippingLine?.title || null;

      const transformed = {
        id: String(order.id).split("/").pop() || order.id,
        orderNumber: order.name,
        createdAt: order.createdAt,
        financial: order.displayFinancialStatus || null,
        fulfillment: order.displayFulfillmentStatus || null,
        orderState,
        shipment,
        totalAmount: order.totalPriceSet?.shopMoney?.amount || "0",
        currencyCode: currency,
        shippingAddress: order.shippingAddress || null,
        billingAddress: order.billingAddress || null,
        products,
        subscriptionProducts,
        onetimeProducts,
        orderSummary,
        contactInfo,
        payment,
        shippingMethod,
        orderType: meta.orderType,
        tags: meta.tags,
        linkedSubscriptionId: meta.linkedSubscriptionId,
        linkedType: meta.linkedType,
      };
      return jsonResponse({ success: true, order: transformed });
    } catch (error) {
      console.error("[api/order] Error:", error);
      return jsonResponse({ error: "Failed to fetch order" }, 500);
    }
  }

  // GET /pay/{type}/{id}/{deliveryIndex} — payment redirect (URL masking for PAYG payment links)
  if (pathParts[0] === "pay" && pathParts.length >= 4) {
    const payType = pathParts[1];
    const paySubId = parseInt(pathParts[2]);
    const payDeliveryIdx = parseInt(pathParts[3]);

    if (payType !== "subscription" && payType !== "bundle") return renderPaymentError("invalid_type");
    if (isNaN(paySubId) || isNaN(payDeliveryIdx) || payDeliveryIdx < 1) return renderPaymentError("invalid_params");

    const isPayBundle = payType === "bundle";
    const payTable = isPayBundle ? bundleDetailsTable : subscriptionDetailsTable;

    const [paySub] = await db
      .select({
        details: payTable.details,
        ...(isPayBundle
          ? { cancellation_requested_at: (bundleDetailsTable as any).cancellation_requested_at }
          : { planStatus: (subscriptionDetailsTable as any).planStatus }),
      })
      .from(payTable)
      .where(and(eq(payTable.id, paySubId), eq(payTable.shop, shop)))
      .limit(1);

    if (!paySub) return renderPaymentError("not_found");

    const isCancelled = isPayBundle
      ? !!(paySub as any).cancellation_requested_at
      : (paySub as any).planStatus === "cancelled";
    if (isCancelled) return renderPaymentError("cancelled");

    let payTimeline: any[] = [];
    try { payTimeline = paySub.details ? JSON.parse(paySub.details) : []; } catch { return renderPaymentError("parse_error"); }

    const payEntry = payTimeline[payDeliveryIdx];
    if (!payEntry) return renderPaymentError("delivery_not_found");
    if (payEntry.status === 1) return renderPaymentError("already_paid");

    const paymentLink = payEntry.latest_payment_link;
    if (!paymentLink) return renderPaymentError("no_link");

    return new Response(null, { status: 302, headers: { Location: paymentLink, "Cache-Control": "no-cache, no-store" } });
  }

  // GET /product-fragment?handle=X — full product data via Liquid (same as backup)
  if (pathParts[0] === "product-fragment") {
    const handle = url.searchParams.get("handle");
    if (!handle) {
      return new Response("Missing handle parameter", { status: 400, headers: { "Content-Type": "text/plain" } });
    }

    const escapedHandle = handle.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

    let groupBundleVariants = false;
    if (shop) {
      try {
        const config = await getCompiledPortalConfig(shop);
        groupBundleVariants = config.widgetSettings?.widget_settings?.group_bundle_variants === true;
      } catch {}
    }

    const liquidTemplate = `
{% assign handle = '${escapedHandle}' %}
{% assign group_bundle_variants = ${groupBundleVariants} %}
{% assign product = all_products[handle] %}

{% if product %}
  ${processedChooseOptionsLiquidFragment}
{% else %}
  <div class="drawer-choose-options-error" data-error="not-found">
    Product not found
  </div>
{% endif %}
    `.trim();

    return new Response(liquidTemplate, {
      headers: {
        "Content-Type": "application/liquid",
        "Cache-Control": "public, max-age=300",
      },
    });
  }

  // GET /bundle-fragment?code=X — bundle data via Liquid (shipping, currency, options)
  if (pathParts[0] === "bundle-fragment") {
    const bundleCode = url.searchParams.get("code");
    if (!bundleCode || !/^\d+$/.test(bundleCode)) {
      return new Response("Missing or invalid code parameter", { status: 400, headers: { "Content-Type": "text/plain" } });
    }

    const shopHandle = (shop || "").replace(".myshopify.com", "");
    let installId = "";
    try {
      const [bundleSettings] = await db
        .select({ installId: settingsTable.metaobject_install_id })
        .from(settingsTable)
        .where(eq(settingsTable.shop, shop!))
        .limit(1);
      installId = bundleSettings?.installId || "";
    } catch {}

    const liquidTemplate = `
{% assign bundle_code_param = '${bundleCode}' %}
${getBundleLiquidFragment(SHOPIFY_APP_ID, shopHandle, installId)}
    `.trim();

    return new Response(liquidTemplate, {
      headers: {
        "Content-Type": "application/liquid",
        "Cache-Control": "public, max-age=300",
      },
    });
  }

  // Static assets — serve portal bundle files
  if (pathParts[0] === "assets") {
    const filePath = pathParts.slice(1).join("/");
    try {
      const fs = await import("fs");
      const path = await import("path");
      const fullPath = path.resolve("public/portal", filePath);
      const content = fs.readFileSync(fullPath);
      const ext = path.extname(filePath);
      const contentType = ext === ".js" ? "application/javascript"
        : ext === ".css" ? "text/css"
        : "application/octet-stream";

      return new Response(content, {
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=3600",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  }

  // ==================== LIQUID HTML SHELL ====================
  // All other paths → return the React app shell
  // Shopify renders the Liquid before sending to browser

  // Parse path for client-side routing
  let routePage = "list";
  let routeId = "";
  let routeType = "";
  if (pathParts[0] === "subscription" && pathParts[1]) {
    routePage = "detail";
    routeType = "subscription";
    routeId = pathParts[1];
  } else if (pathParts[0] === "bundle" && pathParts[1]) {
    routePage = "detail";
    routeType = "bundle";
    routeId = pathParts[1];
  }

  // Logged-out customers always see list page (login prompt) — deep links work after login
  if (!customerId && routePage === "detail") {
    routePage = "list";
    routeId = "";
    routeType = "";
  }

  // Fetch template config from DB (same pattern as backup)
  let templateSettings: any = {};
  let pageSettings: any = {};
  let widgetSettings: any = {};
  let metaobjectHandle = shop ? shop.replace(".myshopify.com", "") : "";
  let metaobjectType = "";
  const SHOPIFY_APP_ID = process.env.SHOPIFY_APP_ID;
  try {
    if (shop) {
      const config = await getCompiledPortalConfig(shop, 'shop');
      templateSettings = config.globalSettings || {};
      templateSettings.key = config.template.template_key;
      pageSettings = config.pageSettings || {};
      widgetSettings = config.widgetSettings || {};

      // Flash-sale banner: if merchant linked a flash-sale landing, fetch its
      // window timer data for the live countdown + the handle for auto-CTA.
      var flashSaleWindows: any[] = [];
      var flashSaleHandle: string | null = null;
      try {
        const linkedId = pageSettings?.flash_sale_banner?.linked_flash_sale?.id;
        if (linkedId) {
          const { shopLandingPagesTable, landingTemplatesTable } = await import("../../drizzle/schema");
          const rows = await db
            .select({
              custom_settings: shopLandingPagesTable.custom_settings,
              product_handle: shopLandingPagesTable.product_handle,
              is_active: shopLandingPagesTable.is_active,
              template_key: landingTemplatesTable.template_key,
            })
            .from(shopLandingPagesTable)
            .innerJoin(
              landingTemplatesTable,
              eq(shopLandingPagesTable.template_id, landingTemplatesTable.id),
            )
            .where(eq(shopLandingPagesTable.id, Number(linkedId)))
            .limit(1);
          const row = rows[0];
          if (row && row.is_active && row.template_key === "flash-sale") {
            const s = (row.custom_settings ?? {}) as Record<string, any>;
            flashSaleWindows = Array.isArray(s?.windows?.items) ? s.windows.items : [];
            flashSaleHandle = row.product_handle ?? null;
          }
        }
      } catch (e) {
        console.warn("[portal] Failed to fetch flash-sale windows:", e);
      }

      // Flash-sale NAV target — independent of the shop-tab banner link.
      // If ≥1 active flash-sale landing exists for this shop, emit the handle
      // so the portal nav (when nav_visibility.flash_sale is on) has somewhere
      // to navigate to.
      var flashSaleNavHandle: string | null = null;
      try {
        const { shopLandingPagesTable, landingTemplatesTable } = await import("../../drizzle/schema");
        const navRows = await db
          .select({
            product_handle: shopLandingPagesTable.product_handle,
            updated_at: shopLandingPagesTable.updated_at,
          })
          .from(shopLandingPagesTable)
          .innerJoin(
            landingTemplatesTable,
            eq(shopLandingPagesTable.template_id, landingTemplatesTable.id),
          )
          .where(
            and(
              eq(shopLandingPagesTable.shop, shop),
              eq(shopLandingPagesTable.is_active, true),
              eq(landingTemplatesTable.template_key, "flash-sale"),
            ),
          )
          .orderBy(desc(shopLandingPagesTable.updated_at))
          .limit(1);
        flashSaleNavHandle = navRows[0]?.product_handle ?? null;
      } catch (e) {
        console.warn("[portal] Failed to fetch flash-sale nav handle:", e);
      }

      // Banner slides resolved via Liquid (below in bootstrap JSON), not server-side

      // Fetch subscription products + bundles for both logged-in and logged-out users
      var subscriptionProducts: any[] = [];
      var activeBundlesData: any[] = [];
      try {
        const { admin: subAdmin } = await unauthenticated.admin(shop);
        [subscriptionProducts, activeBundlesData] = await Promise.all([
          fetchSubscriptionProducts(subAdmin, shop),
          fetchActiveBundles(shop, subAdmin),
        ]);
      } catch {}

      // Build metaobject reference for Liquid-only fields (image_url filter)
      metaobjectType = `app--${SHOPIFY_APP_ID}--portal_modern`;
      const [appSettings] = await db
        .select({ metaobject_install_id: settingsTable.metaobject_install_id, dummy_variant_id: settingsTable.dummy_variant_id })
        .from(settingsTable)
        .where(eq(settingsTable.shop, shop))
        .limit(1);
      const installId = appSettings?.metaobject_install_id || "";
      if (installId) metaobjectHandle = `${metaobjectHandle}-${installId}`;
      var dummyVariantId = appSettings?.dummy_variant_id || "";
    }
  } catch (e) {
    console.error("[portal] Failed to fetch template config:", e);
  }

  // Liquid assign for file reference fields (image_url filter is Liquid-only)
  const moLiquid = metaobjectType && metaobjectHandle
    ? `{% assign portal_mo = shop.metaobjects['${metaobjectType}']['${metaobjectHandle}'] %}`
    : "";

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
      "customerId": "{{ customer.id }}",
      "loggedIn": {% if customer %}true{% else %}false{% endif %},
      "loginUrl": "${templateSettings.classic_login ? `/account/login?return_to=${encodeURIComponent("/apps/stackback-portal" + (pathParts[0] ? "/" + pathParts.join("/") : ""))}` : `{{ routes.storefront_login_url }}?return_to=${encodeURIComponent("/apps/stackback-portal" + (pathParts[0] ? "/" + pathParts.join("/") : ""))}`}",
      "logoutUrl": "{{ routes.account_logout_url }}?logout_return=home",
      "route": {
        "page": "${routePage}",
        "id": "${routeId}",
        "type": "${routeType}"
      },
      "template": ${JSON.stringify(templateSettings)},
      "pageConfig": ${JSON.stringify(pageSettings)},
      "widgetConfig": ${JSON.stringify(widgetSettings)},
      "portalConfig": { "dummyVariantId": "${dummyVariantId || ""}" },
      "subscriptionProducts": ${JSON.stringify(subscriptionProducts || [])},
      "activeBundles": ${JSON.stringify(activeBundlesData || [])},
      "headerLogoUrl": "{% if portal_mo %}{{ portal_mo.header_logo.value | image_url }}{% endif %}",
      "bannerSlides": [{% if portal_mo %}{% assign slides = portal_mo.banner_slides.value %}{% if slides != blank %}{% for slide in slides %}{% unless forloop.first %},{% endunless %}{"title":{{ slide.title.value | default: "" | json }},"subtitle":{{ slide.subtitle.value | default: "" | json }},"desktopImage":"{{ slide.desktop_banner.value | image_url }}","mobileImage":"{% if slide.mobile_banner.value %}{{ slide.mobile_banner.value | image_url }}{% endif %}","ctaText":{{ slide.cta_text.value | default: "" | json }},"ctaLink":{{ slide.cta_link.value | default: "" | json }}}{% endfor %}{% endif %}{% endif %}],
      "flashSaleBanner": {% if portal_mo %}{% assign fsb = portal_mo.flash_sale_banner.value %}{% if fsb != blank %}{"title":{{ fsb.title.value | default: "" | json }},"subtitle":{{ fsb.subtitle.value | default: "" | json }},"desktopImage":"{{ fsb.desktop_banner.value | image_url }}","mobileImage":"{% if fsb.mobile_banner.value %}{{ fsb.mobile_banner.value | image_url }}{% endif %}","ctaText":{{ fsb.cta_text.value | default: "" | json }},"ctaLink":{{ fsb.cta_link.value | default: "" | json }}}{% else %}null{% endif %}{% else %}null{% endif %},
      "flashSaleWindows": ${JSON.stringify(flashSaleWindows)},
      "flashSaleHandle": ${JSON.stringify(flashSaleHandle)},
      "flashSaleNavHandle": ${JSON.stringify(flashSaleNavHandle)},
      "promoBannerUrl": "{% if portal_mo %}{{ portal_mo.promo_banner.value | image_url }}{% endif %}"
    }`;

  const liquidHtml = renderPortalShell({
    title: "Customer Portal",
    bootstrapBody,
    liquidPreamble: moLiquid,
    fonts: {
      body_font: templateSettings?.fonts?.body_font,
      header_font: templateSettings?.fonts?.header_font,
    },
  });

  return new Response(liquidHtml, {
    headers: {
      "Content-Type": "application/liquid",
    },
  });
}

// ==================== POST HANDLER ====================
// Handles all POST endpoints (edit operations, shipping, etc.)

export async function action({ request, params }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const splatPath = params["*"] || "";
  const pathParts = splatPath.split("/").filter(Boolean);
  const shop = url.searchParams.get("shop");
  const customerId = url.searchParams.get("logged_in_customer_id");

  if (request.method === "OPTIONS") return landingCorsPreflight();

  // Landing pages branch — only /lp/api/* uses action for POSTs.
  if (pathParts[0] === "lp") {
    const subParts = pathParts.slice(1);
    if (subParts[0] === "api") return serveLandingApi(request, subParts, shop);
    return new Response("Method not allowed", { status: 405 });
  }

  if (!shop) return jsonResponse({ error: "Missing shop" }, 400);

  // TODO: Migrate POST handlers here as components are built
  // POST /shipping-rates — calculate shipping rates
  if (pathParts[0] === "shipping-rates" || pathParts[0] === "shipping-rates-test") {
    try {
      const { admin } = await authenticate.public.appProxy(request);

      const body = await request.json();
      const {
        type, subscribeCode, bundleCode, variantId,
        optionCode, duration, country, province, postalCode,
        appliedDiscount, presentmentCurrency, shopCurrency,
      } = body;

      // Get customer info if logged in
      let customerGid: string | undefined;
      let customerFirstName: string | undefined;
      let customerEmail: string | undefined;
      if (customerId) {
        const customer = await getCustomerInfo(admin, customerId);
        if (customer) {
          customerGid = customer.id;
          customerFirstName = customer.firstName;
          customerEmail = customer.email;
        }
      }

      if (!type || !country) {
        return jsonResponse({ success: false, rates: [], error: "Missing required fields: type, country" }, 400);
      }
      if (type === "subscription" && !subscribeCode) {
        return jsonResponse({ success: false, rates: [], error: "Missing subscribeCode for subscription type" }, 400);
      }
      if (type === "bundle" && !bundleCode) {
        return jsonResponse({ success: false, rates: [], error: "Missing bundleCode for bundle type" }, 400);
      }

      const estimator = new ShippingEstimator({
        type, subscribeCode, bundleCode, variantId,
        optionCode: optionCode || 0,
        duration: duration || 1,
        shop,
        appliedDiscount,
        presentmentCurrencyCode: presentmentCurrency,
        customerGid, customerFirstName, customerEmail,
      });

      await estimator.initialize();
      const result = await estimator.calculateRatesWithTax(
        { country, province, postalCode },
        admin,
        10000
      );

      return jsonResponse({
        success: true,
        rates: result.rates,
        estimatedTax: result.estimatedTax,
        debug: { config: estimator.getConfig() },
      });
    } catch (error) {
      console.error("[shipping-rates] Error:", error);
      return jsonResponse({
        success: false, rates: [],
        error: error instanceof Error ? error.message : "Unknown error",
      }, 500);
    }
  }

  // POST /tax-estimate — estimate tax only (draftOrderCalculate), for
  // static/free shipping modes on tax-excluded shops. Reuses the sync-mode
  // function and filters the response down to the tax payload.
  if (pathParts[0] === "tax-estimate") {
    try {
      const { admin } = await authenticate.public.appProxy(request);

      const body = await request.json();
      const {
        type, subscribeCode, bundleCode, variantId,
        optionCode, duration, country, province, postalCode,
        appliedDiscount, presentmentCurrency, shopCurrency,
      } = body;

      let customerGid: string | undefined;
      let customerFirstName: string | undefined;
      let customerEmail: string | undefined;
      if (customerId) {
        const customer = await getCustomerInfo(admin, customerId);
        if (customer) {
          customerGid = customer.id;
          customerFirstName = customer.firstName;
          customerEmail = customer.email;
        }
      }

      if (!type || !country) {
        return jsonResponse({ success: false, estimatedTax: null, error: "Missing required fields: type, country" }, 400);
      }
      if (type === "subscription" && !subscribeCode) {
        return jsonResponse({ success: false, estimatedTax: null, error: "Missing subscribeCode for subscription type" }, 400);
      }
      if (type === "bundle" && !bundleCode) {
        return jsonResponse({ success: false, estimatedTax: null, error: "Missing bundleCode for bundle type" }, 400);
      }

      const estimator = new ShippingEstimator({
        type, subscribeCode, bundleCode, variantId,
        optionCode: optionCode || 0,
        duration: duration || 1,
        shop,
        appliedDiscount,
        presentmentCurrencyCode: presentmentCurrency,
        customerGid, customerFirstName, customerEmail,
      });

      await estimator.initialize();
      const result = await estimator.calculateRatesWithTax(
        { country, province, postalCode },
        admin,
        10000,
      );

      return jsonResponse({
        success: true,
        estimatedTax: result.estimatedTax ?? null,
      });
    } catch (error) {
      console.error("[tax-estimate] Error:", error);
      return jsonResponse({
        success: false, estimatedTax: null,
        error: error instanceof Error ? error.message : "Unknown error",
      }, 500);
    }
  }

  // POST /calculate-edit-price — server-side price calculation for delivery edits
  if (pathParts[0] === "calculate-edit-price") {
    try {
      const body = await request.json();
      const { subscriptionId, subscriptionType, deliveryIndex, productSwap, bundleSwaps, additionalProducts, shippingChange, taxChange } = body;

      if (!subscriptionId || deliveryIndex === undefined) {
        return jsonResponse({ error: "Missing subscriptionId or deliveryIndex" }, 400);
      }

      const isBundle = subscriptionType === "bundle";
      const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
      const [subscription] = await db.select().from(table).where(eq(table.id, parseInt(subscriptionId))).limit(1);
      if (!subscription) return jsonResponse({ error: "Subscription not found" }, 404);
      if (!customerId || subscription.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

      const timeline = JSON.parse(subscription.details || "[]");
      const rawTimelineEntry = timeline[deliveryIndex];
      if (!rawTimelineEntry) return jsonResponse({ error: "Timeline entry not found" }, 404);

      const { admin } = await unauthenticated.admin(shop);
      const validated = await validateEditPrices(admin, rawTimelineEntry, { productSwap, bundleSwaps, additionalProducts });

      const calculator = new PriceCalculator({
        subscriptionId, subscriptionType: subscriptionType || "subscription", deliveryIndex,
        timelineEntry: rawTimelineEntry,
        productSwap: validated.productSwap || null,
        bundleSwaps: validated.bundleSwaps || null,
        additionalProducts: (validated.additionalProducts || []).map((p: any) => ({
          variantId: p.variantId, productId: p.productId, title: p.title, price: p.price, quantity: p.quantity || 1,
        })),
        shippingChange: shippingChange || undefined,
        taxChange: taxChange || undefined,
      });

      const result = calculator.calculate();
      const { update: pendingUpdate } = findPendingUpdate(rawTimelineEntry.updates || []);

      return jsonResponse({ success: true, ...result, hasPendingEdit: pendingUpdate !== null, pendingUpdate: pendingUpdate || null });
    } catch (error) {
      console.error("[calculate-edit-price] Error:", error);
      return jsonResponse({ error: "Failed to calculate price" }, 500);
    }
  }

  // POST /confirm-edit — save pending edit via TimelineEditManager
  if (pathParts[0] === "confirm-edit") {
    try {
      const body = await request.json();
      const { subscriptionId, subscriptionType, deliveryIndex, productSwap, bundleSwaps: incomingBundleSwaps, additionalProducts, removedProducts, quantityChanges, shippingChange, taxChange } = body;

      if (!subscriptionId || deliveryIndex === undefined) return jsonResponse({ error: "Missing required fields" }, 400);

      const isBundle = subscriptionType === "bundle";
      const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
      const [subscription] = await db.select().from(table).where(eq(table.id, parseInt(subscriptionId))).limit(1);
      if (!subscription) return jsonResponse({ error: "Subscription not found" }, 404);
      if (!customerId || subscription.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

      const timeline = JSON.parse(subscription.details || "[]");
      const rawTimelineEntry = timeline[deliveryIndex];

      const { admin } = await unauthenticated.admin(shop);
      const validated = await validateEditPrices(admin, rawTimelineEntry, { productSwap, bundleSwaps: incomingBundleSwaps, additionalProducts });

      // Convert bundle productSwap to bundleSwaps format
      let bundleSwaps: Record<number, any> = {};
      let finalProductSwap = validated.productSwap || null;

      if (isBundle && validated.bundleSwaps && Object.keys(validated.bundleSwaps).length > 0) {
        bundleSwaps = validated.bundleSwaps as Record<number, any>;
        finalProductSwap = null;
      } else if (isBundle && validated.productSwap?.productIndex !== undefined) {
        bundleSwaps[validated.productSwap.productIndex] = {
          index: validated.productSwap.productIndex,
          originalVariantId: validated.productSwap.originalVariantId, originalTitle: validated.productSwap.originalTitle, originalPrice: validated.productSwap.originalPrice,
          newVariantId: validated.productSwap.newVariantId, newProductId: validated.productSwap.newProductId, newTitle: validated.productSwap.newTitle, newPrice: validated.productSwap.newPrice,
          priceDifference: validated.productSwap.newPrice - validated.productSwap.originalPrice,
        };
        finalProductSwap = null;
      }

      // Fetch dummyVariantId
      const [appSettings] = await db.select({ dummy_variant_id: settingsTable.dummy_variant_id }).from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
      const dummyVariantId = appSettings?.dummy_variant_id || "";

      // Resolve plan/bundle title for the customer-visible Info attribute on
      // the cart line. Mirrors the pattern in app.timeline-order-v3.
      let planTitle: string;
      if (isBundle) {
        const [b] = await db.select({ title: bundleTable.title })
          .from(bundleTable).where(eq(bundleTable.id, (subscription as any).bundleId)).limit(1);
        planTitle = b?.title || "Bundle";
      } else {
        const [p] = await db.select({ title: subscribeTable.title })
          .from(subscribeTable).where(eq(subscribeTable.id, (subscription as any).planId)).limit(1);
        planTitle = p?.title || "Subscription";
      }

      const manager = new TimelineEditManager({
        subscriptionId: parseInt(subscriptionId), subscriptionType: isBundle ? "bundle" : "subscription",
        deliveryIndex, timeline, subscription, shop, dummyVariantId, initiatedBy: "customer", planTitle,
      });

      // Portal sends removedProducts as variantId[] and quantityChanges as
      // Record<variantId, newQty>. Enrich both with titles/prices/quantities
      // from the timeline entry's products so savePendingEdit gets the typed
      // shape (and the customer-visible change summary on the cart line has
      // proper labels instead of bare IDs).
      const entryProducts: any[] = Array.isArray(rawTimelineEntry?.products) ? rawTimelineEntry.products : [];
      const productByVariant: Record<string, any> = {};
      for (const p of entryProducts) productByVariant[String(p.variantId)] = p;

      const enrichedRemoved = Array.isArray(removedProducts)
        ? removedProducts.map((r: any) => {
            // Already typed (from prior callers)
            if (r && typeof r === "object" && r.title) return r;
            const variantId = typeof r === "string" ? r : r?.variantId;
            const src = productByVariant[String(variantId)] || {};
            return {
              variantId: String(variantId),
              title: src.productTitle || src.title || "",
              price: Number(src.price) || 0,
              quantity: Number(src.quantity) || 1,
            };
          })
        : [];

      let enrichedQuantityChanges: any[] = [];
      if (Array.isArray(quantityChanges)) {
        enrichedQuantityChanges = quantityChanges;
      } else if (quantityChanges && typeof quantityChanges === "object") {
        enrichedQuantityChanges = Object.entries(quantityChanges as Record<string, number>).map(([variantId, toQuantity]) => {
          const src = productByVariant[String(variantId)] || {};
          return {
            variantId: String(variantId),
            title: src.productTitle || src.title || "",
            price: Number(src.price) || 0,
            fromQuantity: Number(src.quantity) || 1,
            toQuantity: Number(toQuantity) || 0,
          };
        });
      }

      const hasChanges = finalProductSwap || Object.keys(bundleSwaps || {}).length > 0
        || (validated.additionalProducts || []).length > 0 || enrichedRemoved.length > 0
        || enrichedQuantityChanges.length > 0 || shippingChange;
      if (!hasChanges) return jsonResponse({ success: true, message: "No changes to save", noNewChanges: true });

      const result = await manager.savePendingEdit({
        productSwap: finalProductSwap || undefined,
        bundleSwaps: Object.keys(bundleSwaps || {}).length > 0 ? bundleSwaps : undefined,
        additionalProducts: validated.additionalProducts || [],
        removedProducts: enrichedRemoved,
        quantityChanges: enrichedQuantityChanges,
        shippingChange: shippingChange || undefined,
        taxChange: taxChange || undefined,
        clientTotalCharge: body.clientTotalCharge,
        clientBreakdown: body.clientBreakdown,
        clientUseConsolidatedPricing: body.clientUseConsolidatedPricing,
      });

      if (!result.success) return jsonResponse({ error: result.error }, 400);

      try {
        await createAdminNotification(shop, "edit_applied", {
          delivery_number: rawTimelineEntry?.deliveryNumber || deliveryIndex,
          customer_name: subscription?.customer || "", summary: result.message || "Edit applied",
          subscription_id: subscriptionId, is_bundle: isBundle,
        });
      } catch (_) {}

      return jsonResponse({
        success: true, updateIndex: result.updateIndex, totalCharge: result.totalCharge,
        useConsolidatedPricing: body.clientUseConsolidatedPricing || false,
        requiresPayment: result.requiresPayment, requiresRefund: result.requiresRefund,
        refundAmount: result.refundAmount, message: result.message,
        displayProperties: result.displayProperties,
      });
    } catch (error) {
      console.error("[confirm-edit] Error:", error);
      return jsonResponse({ error: "Failed to confirm edit" }, 500);
    }
  }

  // POST /get-pending-edit-state — fetch parsed pending edit state
  if (pathParts[0] === "get-pending-edit-state") {
    try {
      const body = await request.json();
      const { subscriptionId, subscriptionType, deliveryIndex } = body;
      if (!subscriptionId || deliveryIndex === undefined) return jsonResponse({ error: "Missing required fields" }, 400);

      const isBundle = subscriptionType === "bundle";
      const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
      const [subscription] = await db.select().from(table).where(eq(table.id, parseInt(subscriptionId))).limit(1);
      if (!subscription) return jsonResponse({ success: true, hasPendingUpdate: false });
      if (!customerId || subscription.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

      const timeline = JSON.parse(subscription.details || "[]");
      const timelineEntry = timeline[deliveryIndex];
      if (!timelineEntry) return jsonResponse({ success: true, hasPendingUpdate: false });

      const { update: pendingUpdate, index: updateIndex } = findPendingUpdate(timelineEntry.updates || []);
      if (!pendingUpdate) return jsonResponse({ success: true, hasPendingUpdate: false });

      const parsed = parsePendingChanges(pendingUpdate);
      const shippingChange = pendingUpdate.shipping ? {
        originalCost: pendingUpdate.shipping.original || 0, newCost: pendingUpdate.shipping.new || 0,
        service: pendingUpdate.shipping.service || "", isExisting: true,
      } : null;

      const calculatedResult = {
        totalCharge: parseFloat(pendingUpdate.total_charge) || 0,
        useConsolidatedPricing: pendingUpdate.use_consolidated_pricing || false,
        breakdown: pendingUpdate.breakdown || [],
      };

      return jsonResponse({
        success: true, hasPendingUpdate: true, updateIndex,
        pendingState: {
          productSwap: parsed.productSwap, bundleSwaps: parsed.bundleSwaps,
          additionalProducts: parsed.additionalProducts, removedProducts: parsed.removedProducts,
          quantityChanges: parsed.quantityChanges, shippingChange, taxChange: parsed.taxChange, calculatedResult,
          initiatedBy: pendingUpdate.initiated_by || "merchant",
        },
      });
    } catch (error) {
      console.error("[get-pending-edit-state] Error:", error);
      return jsonResponse({ error: "Failed to get pending edit state" }, 500);
    }
  }

  // POST /clear-pending-edit — clear pending edit when user removes from cart
  if (pathParts[0] === "clear-pending-edit") {
    try {
      const body = await request.json();
      const { subscriptionId, subscriptionType, deliveryIndex, updateIndex } = body;
      if (!subscriptionId || deliveryIndex === undefined) return jsonResponse({ error: "Missing required fields" }, 400);

      const isBundle = subscriptionType === "bundle";
      const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
      const [subscription] = await db.select().from(table).where(eq(table.id, parseInt(subscriptionId))).limit(1);
      if (!subscription) return jsonResponse({ error: "Subscription not found" }, 404);
      if (!customerId || subscription.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

      const timeline = JSON.parse(subscription.details || "[]");
      const manager = new TimelineEditManager({
        subscriptionId: parseInt(subscriptionId), subscriptionType: isBundle ? "bundle" : "subscription",
        deliveryIndex: parseInt(deliveryIndex), timeline, subscription, shop, dummyVariantId: "", initiatedBy: "customer",
      });

      const result = await manager.clearPendingEdit(updateIndex !== undefined ? parseInt(updateIndex) : undefined);
      if (!result.success) return jsonResponse({ error: result.error }, 400);

      return jsonResponse({ success: true });
    } catch (error) {
      console.error("[clear-pending-edit] Error:", error);
      return jsonResponse({ error: "Failed to clear pending edit" }, 500);
    }
  }

  // POST /calculate-edit-shipping — server-side shipping calculation for order edits
  if (pathParts[0] === "calculate-edit-shipping") {
    try {
      const { admin } = await authenticate.public.appProxy(request);
      const body = await request.json();
      const { subscriptionId, subscriptionType, products, deliveryIndex: shippingDeliveryIndex } = body;

      if (!subscriptionId || !products || products.length === 0) {
        return jsonResponse({ success: false, availableRates: [], error: "Missing required fields" }, 400);
      }

      const isBundle = subscriptionType === "bundle";
      const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
      const [subscription] = await db.select().from(table).where(and(eq(table.id, parseInt(subscriptionId)), eq(table.shop, shop))).limit(1);
      if (!subscription) return jsonResponse({ success: false, availableRates: [], error: "Subscription not found" }, 404);
      if (!customerId || subscription.shopify_customer_id !== customerId) return jsonResponse({ success: false, availableRates: [], error: "Unauthorized" }, 403);

      let timeline: any[] = [];
      try { timeline = subscription.details ? JSON.parse(subscription.details) : []; } catch {}
      const firstDelivery = timeline.find((t: any) => t && t.deliveryNumber === 1);
      const targetDelivery = (shippingDeliveryIndex !== undefined && timeline[shippingDeliveryIndex]) ? timeline[shippingDeliveryIndex] : firstDelivery;
      const originalShippingCost = firstDelivery?.shippingCost || 0;
      const originalShippingService = firstDelivery?.shippingTitles?.[0];
      const originalTaxAmount = targetDelivery?.taxesIncluded ? 0 : (targetDelivery?.taxAmount || 0);

      const shippingAddress = {
        address1: (subscription as any).shipping_address_line1,
        city: (subscription as any).shipping_city,
        province: (subscription as any).shipping_state,
        country: (subscription as any).shipping_country || "US",
        postalCode: (subscription as any).shipping_postal_code,
      };

      const customerGid = subscription.shopify_customer_id ? `gid://shopify/Customer/${subscription.shopify_customer_id}` : undefined;
      const customerFirstName = subscription.customer ? (subscription.customer as string).split(" ")[0] : undefined;
      const customerEmail = subscription.customerEmail || undefined;

      const { calculateEditShipping } = await import("../services/shipping-estimator.server");
      const result = await calculateEditShipping(admin, {
        products,
        shippingAddress,
        originalShippingCost,
        originalShippingService,
        originalTaxAmount,
        customerGid, customerFirstName, customerEmail,
      });

      return jsonResponse(result);
    } catch (error) {
      console.error("[calculate-edit-shipping] Error:", error);
      return jsonResponse({ success: false, availableRates: [], error: error instanceof Error ? error.message : "Unknown error" }, 500);
    }
  }

  // POST /reschedule — reschedule delivery date (V3 pattern with job manager + emails)
  if (pathParts[0] === "reschedule") {
    try {
      const body = await request.json();
      const { subscriptionId, subscriptionType, deliveryIndex, newDate, rescheduleMode = "current" } = body;

      if (!subscriptionId || deliveryIndex === undefined || !newDate) {
        return jsonResponse({ error: "Missing required fields" }, 400);
      }

      const isBundle = subscriptionType === "bundle";
      const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
      const [subscription] = await db.select().from(table).where(eq(table.id, parseInt(subscriptionId))).limit(1);
      if (!subscription) return jsonResponse({ error: "Subscription not found" }, 404);
      if (!customerId || subscription.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

      const timeline = JSON.parse(subscription.details || "[]");
      const timelineEntry = timeline[deliveryIndex];
      if (!timelineEntry) return jsonResponse({ error: "Timeline entry not found" }, 404);
      if (timelineEntry.status === 1) return jsonResponse({ error: "Cannot reschedule completed delivery" }, 400);

      const newDateTime = new Date(newDate);
      if (isNaN(newDateTime.getTime()) || newDateTime.getTime() <= Date.now()) {
        return jsonResponse({ error: "Please select a valid future date" }, 400);
      }

      const originalDate = new Date(timelineEntry.datetime);
      let updatedTimeline: any[];
      let affectedCount: number;

      if (rescheduleMode === "shift_all") {
        const sub = subscription as any;
        const planOptionCode = sub.plan_option_code;
        const parentId = isBundle ? sub.bundleId : sub.planId;
        const frequency = await getPlanOptionFrequency(planOptionCode, parentId, isBundle);
        if (!frequency) return jsonResponse({ error: "Could not determine delivery frequency" }, 400);

        const { updatedTimeline: finalTimeline, rescheduledCount } = rescheduleTimelineDates([...timeline], frequency, newDateTime, { startAtIndex: deliveryIndex });
        updatedTimeline = finalTimeline;
        affectedCount = rescheduledCount;
      } else {
        const result = rescheduleDeliveryInTimeline(timeline, deliveryIndex, newDateTime, "current");
        updatedTimeline = result.updatedTimeline;
        affectedCount = result.affectedCount;
      }

      await db.update(table).set({ details: JSON.stringify(updatedTimeline) } as any).where(eq(table.id, parseInt(subscriptionId)));

      // Reschedule Redis jobs (V3 pattern)
      try {
        const sub = subscription as any;
        const subscriptionCode = isBundle ? sub.bundleCode : sub.subscriptionCode;
        const jobManager = new SubscriptionJobManager({
          shop, subscriptionId: parseInt(subscriptionId),
          subscriptionCode: subscriptionCode || `SUB-${subscriptionId}`,
          subscriptionType: isBundle ? "bundle" : "subscription",
          customerEmail: subscription.customerEmail,
          timeline: updatedTimeline,
        });
        await jobManager.rescheduleAllJobs();
      } catch (jobError) {
        console.error("[reschedule] Failed to reschedule Redis jobs:", jobError);
      }

      // Send confirmation email via dispatcher (non-blocking)
      try {
        const sub = subscription as any;
        const customerData = { email: sub.customerEmail || "", name: sub.customer || "Customer", firstName: sub.customer?.split(" ")[0] || "Customer" };
        const subscriptionCode = isBundle ? sub.bundleCode : sub.subscriptionCode;
        if (rescheduleMode === "shift_all") {
          await dispatchNotification('reschedule_all_confirm', shop, {
            subscriptionId: String(subscriptionId), customerData,
            rescheduleData: { deliveryNumber: deliveryIndex, previousDate: originalDate.toISOString(), newDate: newDateTime.toISOString(), affectedCount, planName: subscriptionCode || "Subscription" },
            subscriptionType: isBundle ? "bundle" : "subscription",
          });
        } else {
          await dispatchNotification('reschedule_single_confirm', shop, {
            subscriptionId: String(subscriptionId), deliveryIndex, customerData,
            rescheduleData: { previousDate: originalDate.toISOString(), newDate: newDateTime.toISOString(), planName: subscriptionCode || "Subscription" },
            subscriptionType: isBundle ? "bundle" : "subscription",
          });
        }
      } catch (_) {}

      // Admin notification
      try {
        await createAdminNotification(shop, "reschedule_requested", {
          delivery_number: timelineEntry?.deliveryNumber || deliveryIndex,
          old_date: originalDate.toISOString(), new_date: newDateTime.toISOString(),
          customer_name: subscription?.customer || "", subscription_id: subscriptionId, is_bundle: isBundle,
        });
      } catch (_) {}

      const message = rescheduleMode === "shift_all"
        ? `${affectedCount} deliveries rescheduled`
        : `Delivery rescheduled to ${newDateTime.toLocaleDateString()}`;

      return jsonResponse({ success: true, message, affectedCount, updatedDate: newDateTime.toISOString() });
    } catch (error) {
      console.error("[reschedule] Error:", error);
      return jsonResponse({ error: "Failed to reschedule delivery" }, 500);
    }
  }

  // POST /pause — pause a subscription (clears all scheduled jobs)
  if (pathParts[0] === "pause") {
    try {
      const body = await request.json();
      const { subscriptionId, subscriptionType } = body;

      if (!subscriptionId) return jsonResponse({ error: "Missing subscriptionId" }, 400);
      if (!customerId) return jsonResponse({ error: "Unauthorized" }, 401);

      const isBundle = subscriptionType === "bundle";
      const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
      const statusField = isBundle ? "status" : "planStatus";

      const [record] = await db.select().from(table).where(eq(table.id, parseInt(subscriptionId))).limit(1);
      if (!record) return jsonResponse({ error: "Subscription not found" }, 404);
      if (record.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

      const currentStatus = (record as any)[statusField];
      if (currentStatus === "paused") return jsonResponse({ error: "Already paused" }, 400);

      // Update status to paused
      await db.update(table).set({ [statusField]: "paused" } as any).where(eq(table.id, parseInt(subscriptionId)));

      // Clear scheduled jobs
      const sub = record as any;
      const code = isBundle ? (sub.bundleCode || `BUNDLE-${subscriptionId}`) : (sub.subscriptionCode || `SUB-${subscriptionId}`);
      try {
        if (isBundle) {
          await clearBundleJobs(shop, code, record.details || "[]", "subscription_paused");
        } else {
          await clearSubscriptionJobs(shop, code, record.details || "[]", "subscription_paused");
        }
      } catch (jobError) {
        console.error("[pause] Failed to clear jobs:", jobError);
      }

      // Admin notification
      try {
        await createAdminNotification(shop, "pause_activated", {
          subscription_code: code, customer_name: sub.customer || "",
          subscription_id: subscriptionId, is_bundle: isBundle,
        });
      } catch (_) {}

      // Customer email via dispatcher
      try {
        const timeline = JSON.parse(record.details || "[]");
        const paymentMode = timeline[1]?.payment_method || "prepaid";
        await dispatchNotification('pause_confirm', shop, {
          subscriptionId,
          customerData: {
            email: sub.customerEmail || "",
            name: sub.customer || "Customer",
            firstName: (sub.customer || "").split(" ")[0] || "Customer",
          },
          pauseData: { planName: code, paymentMode, actor: "customer" },
          subscriptionType: isBundle ? "bundle" : "subscription",
        });
      } catch (_) {}

      return jsonResponse({ success: true, message: "Subscription paused successfully" });
    } catch (error) {
      console.error("[pause] Error:", error);
      return jsonResponse({ error: "Failed to pause subscription" }, 500);
    }
  }

  // POST /resume — resume a paused subscription (recalculates dates, reschedules jobs)
  if (pathParts[0] === "resume") {
    try {
      const body = await request.json();
      const { subscriptionId, subscriptionType } = body;

      if (!subscriptionId) return jsonResponse({ error: "Missing subscriptionId" }, 400);
      if (!customerId) return jsonResponse({ error: "Unauthorized" }, 401);

      const isBundle = subscriptionType === "bundle";
      const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
      const statusField = isBundle ? "status" : "planStatus";

      const [record] = await db.select().from(table).where(eq(table.id, parseInt(subscriptionId))).limit(1);
      if (!record) return jsonResponse({ error: "Subscription not found" }, 404);
      if (record.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

      const currentStatus = (record as any)[statusField];
      if (currentStatus !== "paused") return jsonResponse({ error: "Subscription is not paused" }, 400);

      // Determine resume date (tomorrow 10 AM)
      const resumeDate = new Date();
      resumeDate.setDate(resumeDate.getDate() + 1);
      resumeDate.setHours(10, 0, 0, 0);

      // Get frequency from plan option
      const sub = record as any;
      const planOptionCode = sub.plan_option_code;
      const parentId = isBundle ? sub.bundleId : sub.planId;
      const frequency = await getPlanOptionFrequency(planOptionCode, parentId, isBundle) || { value: 1, unit: "month" };

      // Recalculate timeline dates
      const timeline = JSON.parse(record.details || "[]");
      const originalNextDate = timeline.find((d: any) => d && d.status === 0)?.datetime || "";
      const { updatedTimeline } = rescheduleTimelineDates(timeline, frequency, resumeDate);

      // Update DB: status + new timeline
      await db.update(table).set({ [statusField]: "active", details: JSON.stringify(updatedTimeline) } as any).where(eq(table.id, parseInt(subscriptionId)));

      // Reschedule jobs
      const code = isBundle ? (sub.bundleCode || `BUNDLE-${subscriptionId}`) : (sub.subscriptionCode || `SUB-${subscriptionId}`);
      try {
        const jobManager = new SubscriptionJobManager({
          shop, subscriptionId: parseInt(subscriptionId),
          subscriptionCode: code,
          subscriptionType: isBundle ? "bundle" : "subscription",
          customerEmail: record.customerEmail,
          timeline: updatedTimeline,
        });
        await jobManager.scheduleAllJobs();
      } catch (jobError) {
        console.error("[resume] Failed to schedule jobs:", jobError);
      }

      // Admin notification
      try {
        await createAdminNotification(shop, "subscription_resumed", {
          subscription_code: code, customer_name: sub.customer || "",
          subscription_id: subscriptionId, is_bundle: isBundle,
        });
      } catch (_) {}

      // Customer email via dispatcher
      try {
        const pendingCount = updatedTimeline.filter((d: any) => d && d.status === 0).length;
        await dispatchNotification('reschedule_all_confirm', shop, {
          subscriptionId,
          customerData: {
            email: sub.customerEmail || "",
            name: sub.customer || "Customer",
            firstName: (sub.customer || "").split(" ")[0] || "Customer",
          },
          rescheduleData: {
            deliveryNumber: 0,
            previousDate: originalNextDate,
            newDate: resumeDate.toISOString(),
            affectedCount: pendingCount,
            planName: code,
          },
          subscriptionType: isBundle ? "bundle" : "subscription",
        });
      } catch (_) {}

      return jsonResponse({ success: true, message: "Subscription resumed successfully" });
    } catch (error) {
      console.error("[resume] Error:", error);
      return jsonResponse({ error: "Failed to resume subscription" }, 500);
    }
  }

  // POST /cancel — customer cancellation request (two-stage: request → admin approval)
  if (pathParts[0] === "cancel") {
    try {
      const body = await request.json();
      const { subscriptionId, subscriptionType, reason, notes } = body;

      if (!subscriptionId) return jsonResponse({ error: "Missing subscriptionId" }, 400);
      if (!customerId) return jsonResponse({ error: "Unauthorized" }, 401);

      const isBundle = subscriptionType === "bundle";

      if (isBundle) {
        const [bundleDetails] = await db
          .select()
          .from(bundleDetailsTable)
          .where(eq(bundleDetailsTable.id, parseInt(subscriptionId)))
          .limit(1);

        if (!bundleDetails) return jsonResponse({ error: "Bundle not found" }, 404);
        if (bundleDetails.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

        const cancellationReason = notes ? `${reason}: ${notes}` : reason;
        await db
          .update(bundleDetailsTable)
          .set({ cancellation_requested_at: new Date(), cancellation_reason: cancellationReason })
          .where(eq(bundleDetailsTable.id, parseInt(subscriptionId)));

        // Admin notification
        try {
          await createAdminNotification(shop, "cancel_request_received", {
            subscription_code: bundleDetails.bundleCode || subscriptionId,
            customer_name: bundleDetails.customer || "",
            subscription_id: subscriptionId,
            is_bundle: true,
          });
        } catch (_) {}

        // Customer email via dispatcher
        try {
          await dispatchNotification('cancel_request_received', shop, {
            subscriptionId,
            customerData: {
              email: bundleDetails.customerEmail || "",
              name: bundleDetails.customer || "Customer",
              firstName: (bundleDetails.customer || "").split(" ")[0] || "Customer",
            },
            cancelData: { planName: bundleDetails.bundleCode || "" },
            subscriptionType: "bundle",
          });
        } catch (_) {}

        return jsonResponse({ success: true, message: "Cancellation request submitted. Our team will review and process your request." });

      } else {
        const [subscription] = await db
          .select()
          .from(subscriptionDetailsTable)
          .where(eq(subscriptionDetailsTable.id, parseInt(subscriptionId)))
          .limit(1);

        if (!subscription) return jsonResponse({ error: "Subscription not found" }, 404);
        if (subscription.shopify_customer_id !== customerId) return jsonResponse({ error: "Unauthorized" }, 403);

        const cancellationReason = notes ? `${reason}: ${notes}` : reason;
        await db
          .update(subscriptionDetailsTable)
          .set({ cancellation_requested_at: new Date(), cancellation_reason: cancellationReason })
          .where(eq(subscriptionDetailsTable.id, parseInt(subscriptionId)));

        // Admin notification
        try {
          await createAdminNotification(shop, "cancel_request_received", {
            subscription_code: subscription.subscriptionCode || subscriptionId,
            customer_name: subscription.customer || "",
            subscription_id: subscriptionId,
            is_bundle: false,
          });
        } catch (_) {}

        // Customer email via dispatcher
        try {
          await dispatchNotification('cancel_request_received', shop, {
            subscriptionId,
            customerData: {
              email: subscription.customerEmail || "",
              name: subscription.customer || "Customer",
              firstName: (subscription.customer || "").split(" ")[0] || "Customer",
            },
            cancelData: { planName: subscription.subscriptionCode || "" },
            subscriptionType: "subscription",
          });
        } catch (_) {}

        return jsonResponse({ success: true, message: "Cancellation request submitted. Our team will review and process your request." });
      }
    } catch (error) {
      console.error("[cancel] Error:", error);
      return jsonResponse({ error: "Failed to submit cancellation request" }, 500);
    }
  }

  return jsonResponse({ error: "Unknown endpoint" }, 404);
}

// ========== HELPERS ==========

// Validate client-provided prices against Shopify Admin API (migrated from backup)
async function validateEditPrices(
  admin: any, timelineEntry: any,
  input: { productSwap?: any; bundleSwaps?: Record<string, any>; additionalProducts?: any[] }
) {
  const { productSwap, bundleSwaps, additionalProducts } = input;
  const timelineProducts = timelineEntry?.products || [];
  const variantIdsToFetch: string[] = [];

  if (productSwap?.newVariantId) variantIdsToFetch.push(productSwap.newVariantId);
  if (bundleSwaps) { for (const swap of Object.values(bundleSwaps)) { if (swap?.newVariantId) variantIdsToFetch.push(swap.newVariantId); } }
  if (additionalProducts) { for (const p of additionalProducts) { if (p?.variantId) variantIdsToFetch.push(p.variantId); } }

  const priceMap = variantIdsToFetch.length > 0 ? await fetchProductDataBatch(admin, variantIdsToFetch) : new Map();

  const getVerifiedPrice = (variantId: string): number | null => {
    const gid = String(variantId).startsWith("gid://") ? variantId : `gid://shopify/ProductVariant/${variantId}`;
    const data = priceMap.get(gid);
    return data ? parseFloat(data.productPrice) : null;
  };

  const getTimelinePrice = (variantId: string): number | null => {
    const product = timelineProducts.find((p: any) => p.variantId === variantId);
    return product ? product.price : null;
  };

  let validatedProductSwap = productSwap;
  if (productSwap) {
    const verifiedNewPrice = getVerifiedPrice(productSwap.newVariantId);
    const timelineOriginalPrice = getTimelinePrice(productSwap.originalVariantId);
    validatedProductSwap = { ...productSwap, originalPrice: timelineOriginalPrice ?? productSwap.originalPrice, newPrice: verifiedNewPrice ?? productSwap.newPrice };
    if (validatedProductSwap.priceDifference !== undefined) validatedProductSwap.priceDifference = validatedProductSwap.newPrice - validatedProductSwap.originalPrice;
  }

  let validatedBundleSwaps = bundleSwaps;
  if (bundleSwaps && Object.keys(bundleSwaps).length > 0) {
    validatedBundleSwaps = {} as Record<string, any>;
    for (const [key, swap] of Object.entries(bundleSwaps)) {
      const verifiedNewPrice = getVerifiedPrice(swap.newVariantId);
      const timelineOriginalPrice = getTimelinePrice(swap.originalVariantId);
      (validatedBundleSwaps as any)[key] = { ...swap, originalPrice: timelineOriginalPrice ?? swap.originalPrice, newPrice: verifiedNewPrice ?? swap.newPrice, priceDifference: (verifiedNewPrice ?? swap.newPrice) - (timelineOriginalPrice ?? swap.originalPrice) };
    }
  }

  let validatedAdditionalProducts = additionalProducts;
  if (additionalProducts && additionalProducts.length > 0) {
    validatedAdditionalProducts = additionalProducts.map((p: any) => ({ ...p, price: getVerifiedPrice(p.variantId) ?? p.price }));
  }

  return { productSwap: validatedProductSwap, bundleSwaps: validatedBundleSwaps, additionalProducts: validatedAdditionalProducts };
}

// Payment redirect error page
function renderPaymentError(type: string): Response {
  const messages: Record<string, { title: string; desc: string }> = {
    cancelled: { title: "Subscription Cancelled", desc: "This subscription has been cancelled. Payment is no longer accepted." },
    not_found: { title: "Not Found", desc: "Subscription not found." },
    already_paid: { title: "Already Paid", desc: "This delivery has already been paid." },
    no_link: { title: "Not Available", desc: "Payment link is not available yet." },
    delivery_not_found: { title: "Not Found", desc: "Delivery not found." },
    invalid_type: { title: "Invalid", desc: "Invalid subscription type." },
    invalid_params: { title: "Invalid", desc: "Invalid parameters." },
    parse_error: { title: "Error", desc: "Could not load subscription data." },
  };
  const { title, desc } = messages[type] || { title: "Error", desc: "Something went wrong." };
  const html = `<!DOCTYPE html><html><head><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0;background:#f6f6f7}.box{text-align:center;padding:40px;background:#fff;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.1);max-width:400px;margin:20px}h1{margin:0 0 16px;font-size:24px;color:#202223}p{color:#6d7175;margin:0;line-height:1.5}</style></head><body><div class="box"><h1>${title}</h1><p>${desc}</p></div></body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html" } });
}

// Batch fetch product data from Shopify Admin API (migrated from backup)
async function fetchProductDataBatch(admin: any, variantIds: string[]): Promise<Map<string, { productTitle: string; productImage: string | null; productPrice: string }>> {
  const map = new Map<string, { productTitle: string; productImage: string | null; productPrice: string }>();
  if (!admin || !variantIds || variantIds.length === 0) return map;

  const uniqueGids = [...new Set(variantIds.filter(Boolean).map(id => { const s = String(id); return s.startsWith("gid://") ? s : `gid://shopify/ProductVariant/${s}`; }))];
  if (uniqueGids.length === 0) return map;

  try {
    const response = await admin.graphql(`
      query GetVariantsBatch($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on ProductVariant {
            id
            title
            price
            compareAtPrice
            image { url altText }
            product { id title featuredImage { url altText } }
            selectedOptions { name value }
          }
        }
      }
    `, { variables: { ids: uniqueGids } });

    const { data } = await response.json();
    for (const node of (data?.nodes || [])) {
      if (node?.id && node?.product) {
        map.set(node.id, { productTitle: node.product.title, productImage: node.image?.url || node.product.featuredImage?.url || null, productPrice: node.price });
      }
    }
  } catch (error) {
    console.error(`[fetchProductDataBatch] ERROR for ${uniqueGids.length} variants:`, error);
  }

  return map;
}

async function getCustomerInfo(admin: any, customerId: string) {
  try {
    const response = await admin.graphql(`
      query getCustomer($id: ID!) {
        customer(id: $id) {
          id
          firstName
          lastName
          email
          phone
          defaultAddress {
            address1
            address2
            city
            province
            zip
            country
          }
        }
      }
    `, {
      variables: { id: `gid://shopify/Customer/${customerId}` },
    });
    const data = await response.json();
    return data?.data?.customer;
  } catch (error) {
    console.error("Error fetching customer:", error);
    return null;
  }
}
