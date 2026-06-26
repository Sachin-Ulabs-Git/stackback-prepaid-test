/**
 * Portal Products Service
 *
 * Handles fetching products from Shopify Admin API for the customer portal.
 * Used by the drawer to display products for add/swap operations.
 */

import { unauthenticated } from "../shopify.server";
import { db } from "../db.server";
import {
  subscribeTable,
  subscribePlanOptionTable,
  bundleTable,
  bundlePlanOptionTable,
  bundleProductTable,
  settingsTable,
  subscribeProductTable,
  shopLandingPagesTable,
  landingTemplatesTable,
} from "../../drizzle/schema";
import { eq, and, isNull, inArray } from "drizzle-orm";
import { resolveEffectivePlanShipping } from "../models/Subscribe.server";

export interface PortalProduct {
  productId: string;
  variantId: string;
  title: string;
  handle: string;
  image: string | null;
  price: number;
  compareAtPrice: number | null;
  currency: string;
  availableForSale: boolean;
  quantityAvailable: number | null;
  inventoryPolicy: string; // "CONTINUE" | "DENY"
  sellingPlanGroupIds?: string[]; // Shopify GIDs of selling plan groups
}

/**
 * Get dummy product IDs that should be excluded from portal
 * These are internal products: "Future Deliveries" and "Order Edits"
 */
async function getExcludedProductIds(shop: string): Promise<string[]> {
  try {
    const settings = await db
      .select({
        dummy_product_id: settingsTable.dummy_product_id,
        order_edits_product_id: settingsTable.order_edits_product_id,
      })
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    const excludedIds: string[] = [];
    if (settings.length > 0) {
      if (settings[0].dummy_product_id) {
        excludedIds.push(settings[0].dummy_product_id);
      }
      if (settings[0].order_edits_product_id) {
        excludedIds.push(settings[0].order_edits_product_id);
      }
    }
    return excludedIds;
  } catch (error) {
    console.error("Error fetching excluded product IDs:", error);
    return [];
  }
}

/**
 * In-memory cache for store products (per shop, 5-minute TTL).
 * Product data rarely changes, so caching avoids a 2-3s Shopify API call on every page load.
 */
const _storeProductsCache = new Map<string, { data: PortalProduct[]; ts: number }>();
const STORE_PRODUCTS_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Fetch all available products from Shopify store
 * Excludes internal dummy products (Future Deliveries, Order Edits)
 */
export async function fetchStoreProducts(admin: any, shop: string, limit: number = 50): Promise<PortalProduct[]> {
  // Check cache first
  const cacheKey = `${shop}:${limit}`;
  const cached = _storeProductsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < STORE_PRODUCTS_TTL) {
    console.log(`[fetchStoreProducts] Cache hit for ${shop} (${cached.data.length} products, age ${Math.round((Date.now() - cached.ts) / 1000)}s)`);
    return cached.data;
  }

  console.log(`[fetchStoreProducts] Cache miss for ${shop}, fetching from Shopify`);
  try {
    const excludedProductIds = await getExcludedProductIds(shop);

    // Fetch in pages of 5 to stay under Shopify's 1000 query-cost limit.
    // Cost per batch ≈ 5 × (100 variants + 10 sellingPlanGroups) = 550 < 1000.
    const PER_PAGE = 5;
    const result: PortalProduct[] = [];
    let cursor: string | null = null;
    let totalProductsFetched = 0;

    while (totalProductsFetched < limit) {
      const batchSize = Math.min(PER_PAGE, limit - totalProductsFetched);
      const response = await admin.graphql(`
        query getProducts($first: Int!, $after: String) {
          products(first: $first, after: $after, query: "status:active") {
            pageInfo {
              hasNextPage
              endCursor
            }
            nodes {
              id
              title
              handle
              featuredImage {
                url
              }
              priceRange {
                minVariantPrice {
                  amount
                  currencyCode
                }
              }
              variants(first: 100) {
                nodes {
                  id
                  price
                  compareAtPrice
                  availableForSale
                  inventoryQuantity
                  inventoryPolicy
                }
              }
              sellingPlanGroups(first: 10) {
                nodes {
                  id
                  name
                }
              }
            }
          }
        }
      `, {
        variables: { first: batchSize, after: cursor }
      });

      const data = await response.json();
      const page = data?.data?.products;
      const products = page?.nodes || [];

      for (const p of products) {
        if (excludedProductIds.includes(p.id)) continue;
        const variants = p.variants?.nodes || [];
        for (const v of variants) {
          if (!v.id || !v.availableForSale) continue;
          result.push({
            productId: p.id,
            variantId: v.id,
            title: p.title,
            handle: p.handle,
            image: p.featuredImage?.url || null,
            price: parseFloat(v.price || p.priceRange?.minVariantPrice?.amount || '0'),
            compareAtPrice: v.compareAtPrice ? parseFloat(v.compareAtPrice) : null,
            currency: p.priceRange?.minVariantPrice?.currencyCode || 'USD',
            availableForSale: v.availableForSale,
            quantityAvailable: v.inventoryQuantity ?? null,
            inventoryPolicy: v.inventoryPolicy || 'DENY',
            sellingPlanGroupIds: p.sellingPlanGroups?.nodes?.map((g: any) => g.id) || [],
          });
        }
      }

      totalProductsFetched += products.length;
      if (!page?.pageInfo?.hasNextPage || products.length === 0) break;
      cursor = page.pageInfo.endCursor;
    }

    console.log(`[fetchStoreProducts] ${totalProductsFetched} products → ${result.length} variant entries (flattened, cached for ${STORE_PRODUCTS_TTL / 1000}s)`);
    _storeProductsCache.set(cacheKey, { data: result, ts: Date.now() });
    return result;
  } catch (error) {
    console.error("[fetchStoreProducts] ERROR:", error);
    return [];
  }
}

/**
 * Fetch products from a specific collection
 * Excludes internal dummy products (Future Deliveries, Order Edits)
 */
export async function fetchCollectionProducts(shop: string, collectionId: string, limit: number = 20): Promise<PortalProduct[]> {
  try {
    const { admin } = await unauthenticated.admin(shop);

    // Get dummy product IDs to exclude
    const excludedProductIds = await getExcludedProductIds(shop);

    const response = await admin.graphql(`
      query getCollectionProducts($id: ID!, $first: Int!) {
        collection(id: $id) {
          products(first: $first) {
            nodes {
              id
              title
              handle
              featuredImage {
                url
              }
              priceRange {
                minVariantPrice {
                  amount
                  currencyCode
                }
              }
              variants(first: 100) {
                nodes {
                  id
                  price
                  compareAtPrice
                  availableForSale
                  inventoryQuantity
                  inventoryPolicy
                }
              }
            }
          }
        }
      }
    `, {
      variables: { id: collectionId, first: limit }
    });

    const data = await response.json();
    const products = data?.data?.collection?.products?.nodes || [];

    const result: PortalProduct[] = [];
    for (const p of products) {
      if (excludedProductIds.includes(p.id)) continue;
      const variants = p.variants?.nodes || [];
      const availableCount = variants.filter((v: any) => v.availableForSale).length;
      console.log(`[fetchCollectionProducts] ${p.title} | variants: ${variants.length} (${availableCount} available)`);
      for (const v of variants) {
        if (!v.id) continue;
        result.push({
          productId: p.id,
          variantId: v.id,
          title: p.title,
          handle: p.handle,
          image: p.featuredImage?.url || null,
          price: parseFloat(v.price || p.priceRange?.minVariantPrice?.amount || '0'),
          compareAtPrice: v.compareAtPrice ? parseFloat(v.compareAtPrice) : null,
          currency: p.priceRange?.minVariantPrice?.currencyCode || 'USD',
          availableForSale: v.availableForSale,
          quantityAvailable: v.inventoryQuantity ?? null,
          inventoryPolicy: v.inventoryPolicy || 'DENY',
        });
      }
    }
    return result;
  } catch (error) {
    console.error("Error fetching collection products:", error);
    return [];
  }
}

/**
 * Generate JSON script tag for embedding products in page
 */
export function generateProductsScript(products: PortalProduct[]): string {
  return `
<script>
  window.PORTAL_PRODUCTS = ${JSON.stringify(products)};
</script>
  `.trim();
}

/**
 * Generate portal config script with dummy variant ID (Future Items) and other settings
 */
export function generatePortalConfigScript(config: {
  dummyVariantId?: string | null;
  shop?: string;
}): string {
  return `
<script>
  window.PORTAL_CONFIG = {
    dummyVariantId: ${config.dummyVariantId ? `"${config.dummyVariantId}"` : 'null'},
    shop: ${config.shop ? `"${config.shop}"` : 'null'}
  };
</script>
  `.trim();
}

/**
 * Fetch all plan options (subscriptions and bundles) for a shop
 * Returns a map from selling_plan_group_id to plan configuration
 */
export async function fetchPlanOptions(shop: string): Promise<Record<string, any>> {
  const planOptions: Record<string, any> = {};

  try {
    // Fetch subscription plans with their options
    const subscriptions = await db
      .select({
        plan: subscribeTable,
        option: subscribePlanOptionTable,
      })
      .from(subscribeTable)
      .leftJoin(subscribePlanOptionTable, eq(subscribeTable.id, subscribePlanOptionTable.subscribeId))
      .where(and(eq(subscribeTable.shop, shop), isNull(subscribeTable.deletedAt)));

    // Group by selling plan group ID
    const subscriptionsByGroup: Record<string, any> = {};
    for (const row of subscriptions) {
      const groupId = row.plan.shopify_selling_plan_group_id;
      if (!groupId) continue;

      if (!subscriptionsByGroup[groupId]) {
        subscriptionsByGroup[groupId] = {
          type: "subscription",
          planId: row.plan.id,
          title: row.plan.title,
          active: row.plan.active,
          options: [],
        };
      }

      if (row.option) {
        subscriptionsByGroup[groupId].options.push({
          optionCode: row.option.optionCode,
          title: row.option.title,
          planFreq: row.option.planFreq,
          planDuration: row.option.planDuration,
          discount: row.option.discount,
          freebies: row.option.freebies,
          tag: row.option.tag,
          plan_type: row.option.plan_type,
          subtype: row.option.subtype,
          subtype_config: row.option.subtype_config,
        });
      }
    }

    Object.assign(planOptions, subscriptionsByGroup);

    // Fetch bundle plans with their options
    const bundles = await db
      .select({
        bundle: bundleTable,
        option: bundlePlanOptionTable,
      })
      .from(bundleTable)
      .leftJoin(bundlePlanOptionTable, eq(bundleTable.id, bundlePlanOptionTable.bundleId))
      .where(and(eq(bundleTable.shop, shop), isNull(bundleTable.deletedAt)));

    // Group by selling plan group ID
    const bundlesByGroup: Record<string, any> = {};
    for (const row of bundles) {
      const groupId = row.bundle.shopify_selling_plan_group_id;
      if (!groupId) continue;

      if (!bundlesByGroup[groupId]) {
        bundlesByGroup[groupId] = {
          type: "bundle",
          bundleId: row.bundle.id,
          title: row.bundle.title,
          bundleCode: row.bundle.bundle_code,
          bundleType: row.bundle.bundle_type,
          bundleConfig: row.bundle.bundle_config,
          active: row.bundle.active,
          options: [],
        };
      }

      if (row.option) {
        bundlesByGroup[groupId].options.push({
          optionCode: row.option.optionCode,
          title: row.option.title,
          planFreq: row.option.planFreq,
          planDuration: row.option.planDuration,
          discount: row.option.discount,
          plan_type: row.option.plan_type,
          subtype: row.option.subtype,
          subtype_config: row.option.subtype_config,
        });
      }
    }

    Object.assign(planOptions, bundlesByGroup);

  } catch (error) {
    console.error("Error fetching plan options:", error);
  }

  return planOptions;
}

/**
 * Generate script tag for embedding plan options in page
 */
export function generatePlanOptionsScript(planOptions: Record<string, any>): string {
  return `
<script>
  window.PORTAL_PLAN_OPTIONS = ${JSON.stringify(planOptions)};
</script>
  `.trim();
}

/**
 * Fetch subscription products with full Shopify data.
 * Queries subscribeProductTable for unique product GIDs, then fetches details via Admin API nodes() query.
 */
export async function fetchSubscriptionProducts(admin: any, shop: string): Promise<PortalProduct[]> {
  try {
    const subscribeProducts = await db
      .select({ productId: subscribeProductTable.productId })
      .from(subscribeProductTable)
      .innerJoin(subscribeTable, eq(subscribeProductTable.subscribeId, subscribeTable.id))
      .where(eq(subscribeProductTable.shop, shop));

    const productIds = [...new Set(subscribeProducts.map(p => p.productId))];
    if (productIds.length === 0) return [];

    const excludedProductIds = await getExcludedProductIds(shop);

    const response = await admin.graphql(`
      query getNodesByIds($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on Product {
            id
            title
            handle
            featuredImage { url }
            priceRange { minVariantPrice { amount currencyCode } }
            variants(first: 100) {
              nodes {
                id price compareAtPrice availableForSale
                inventoryQuantity inventoryPolicy
              }
            }
          }
        }
      }
    `, { variables: { ids: productIds } });

    const data = await response.json();
    const nodes = data?.data?.nodes || [];

    const result: PortalProduct[] = [];
    for (const p of nodes) {
      if (!p?.id || excludedProductIds.includes(p.id)) continue;
      const variants = p.variants?.nodes || [];
      for (const v of variants) {
        if (!v.id || !v.availableForSale) continue;
        result.push({
          productId: p.id,
          variantId: v.id,
          title: p.title,
          handle: p.handle,
          image: p.featuredImage?.url || null,
          price: parseFloat(v.price || p.priceRange?.minVariantPrice?.amount || '0'),
          compareAtPrice: v.compareAtPrice ? parseFloat(v.compareAtPrice) : null,
          currency: p.priceRange?.minVariantPrice?.currencyCode || 'USD',
          availableForSale: v.availableForSale,
          quantityAvailable: v.inventoryQuantity ?? null,
          inventoryPolicy: v.inventoryPolicy || 'DENY',
        });
      }
    }

    console.log(`[fetchSubscriptionProducts] ${productIds.length} product GIDs → ${result.length} variant entries`);
    return result;
  } catch (error) {
    console.error("Error fetching subscription products:", error);
    return [];
  }
}

// ==================== WIDGET CANDIDATE PRODUCTS ====================

export interface WidgetCandidateProduct {
  productId: string;
  title: string;
  handle: string;
}

/**
 * Products a product-entity widget category can be activated on, scoped by `applies_to`. Union of:
 *   - products with subscription plans (when scope.subscriptions), and
 *   - member products of active, show_on_pdp, non-flash bundles whose bundle_type is in scope.
 * Mirrors the storefront PDP rule. For the one-time category (no subs / no bundles in scope) use
 * fetchStoreProducts instead — every product is buyable. Hydrates title/handle via one nodes() call.
 */
export async function getWidgetCandidateProducts(
  admin: any,
  shop: string,
  appliesTo: { subscriptions?: boolean; bundle_types?: "all" | string[] } | null | undefined,
): Promise<WidgetCandidateProduct[]> {
  const subscriptions = appliesTo?.subscriptions ?? true;
  const bundleTypes: "all" | string[] = appliesTo?.bundle_types ?? "all";

  const productIds = new Set<string>();

  if (subscriptions) {
    const rows = await db
      .select({ productId: subscribeProductTable.productId })
      .from(subscribeProductTable)
      .innerJoin(subscribeTable, eq(subscribeProductTable.subscribeId, subscribeTable.id))
      .where(eq(subscribeProductTable.shop, shop));
    for (const r of rows) if (r.productId) productIds.add(r.productId);
  }

  const wantsBundles = bundleTypes === "all" || (Array.isArray(bundleTypes) && bundleTypes.length > 0);
  if (wantsBundles) {
    const conds = [
      eq(bundleTable.shop, shop),
      eq(bundleTable.active, true),
      eq(bundleTable.show_on_pdp, true),
      eq(bundleTable.is_flash_sale_bundle, false),
      isNull(bundleTable.deletedAt),
    ];
    if (Array.isArray(bundleTypes)) conds.push(inArray(bundleTable.bundle_type, bundleTypes));
    const rows = await db
      .select({ productId: bundleProductTable.productId })
      .from(bundleProductTable)
      .innerJoin(bundleTable, eq(bundleProductTable.bundleId, bundleTable.id))
      .where(and(...conds));
    for (const r of rows) if (r.productId) productIds.add(r.productId);
  }

  if (productIds.size === 0) return [];

  const excluded = new Set(await getExcludedProductIds(shop));
  const ids = [...productIds].filter((id) => !excluded.has(id));
  if (ids.length === 0) return [];

  const response = await admin.graphql(
    `query getNodesByIds($ids: [ID!]!) { nodes(ids: $ids) { ... on Product { id title handle } } }`,
    { variables: { ids } },
  );
  const data = await response.json();
  const nodes = data?.data?.nodes || [];

  const result: WidgetCandidateProduct[] = [];
  for (const p of nodes) {
    if (!p?.id) continue;
    result.push({ productId: p.id, title: p.title, handle: p.handle });
  }
  return result;
}

// ==================== SUBSCRIPTION LANDING CARDS ====================

export interface SubscriptionLandingCard {
  productId: string;
  title: string;
  handle: string;
  image: string | null;
  mrp: number; // major units (dollars)
  currency: string;
  landingHandle: string; // shop_landing_pages.product_handle (URL segment)
  templateKey: string;   // landing_templates.template_key (URL segment)
  // Max subscribe plan-option discount (drives discount pill + savings line).
  maxPlanDiscount?: number;
  // Product-review metafields (Shopify "reviews" namespace). Rendered only when
  // both present — if the shop has no reviews app installed or the product has
  // no reviews, these stay undefined and the rating pill isn't drawn.
  rating?: number;
  reviewCount?: number;
}

/**
 * Fetch single-product subscription cards for the portal.
 *
 * Two modes:
 *   - requireLanding: true (default) — product must have a subscribe plan AND
 *     an active landing page. Used by Shop-tab Featured carousel; clicks
 *     navigate to the landing URL.
 *   - requireLanding: false — product only needs a subscribe plan. Used by
 *     All Subscriptions nav; clicks open the choose_options drawer. Cards
 *     without a landing have empty landingHandle + templateKey.
 */
export async function fetchSubscriptionLandingCards(
  shop: string,
  options: { requireLanding?: boolean } = {},
): Promise<SubscriptionLandingCard[]> {
  const requireLanding = options.requireLanding ?? true;
  try {
    // Step 1: all active single-product landing pages for this shop,
    // joined to landing_templates for the template_key. Used for landing
    // info; also serves as the eligibility filter when requireLanding=true.
    const landingRows = await db
      .select({
        product_gid: shopLandingPagesTable.product_gid,
        product_handle: shopLandingPagesTable.product_handle,
        template_key: landingTemplatesTable.template_key,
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
        ),
      );

    // Keep only rows backed by a real Shopify Product GID (excludes bundle:<code>).
    const productRows = landingRows.filter(
      (r) => r.product_gid?.startsWith("gid://shopify/Product/") && r.product_handle,
    );
    if (requireLanding && productRows.length === 0) return [];

    // Map GID → landing info (used whenever requireLanding=false to decorate
    // cards that happen to have a landing).
    const landingByGid = new Map(productRows.map((r) => [r.product_gid!, r]));

    // Step 2: products that have a subscribe plan. requireLanding=true
    // restricts to GIDs with landings; false returns all subscribe products.
    const subscribeProductQuery = db
      .select({
        productId: subscribeProductTable.productId,
        subscribeId: subscribeProductTable.subscribeId,
      })
      .from(subscribeProductTable)
      .innerJoin(subscribeTable, eq(subscribeProductTable.subscribeId, subscribeTable.id));
    const subscribeProducts = requireLanding
      ? await subscribeProductQuery.where(
          and(
            eq(subscribeProductTable.shop, shop),
            inArray(subscribeProductTable.productId, productRows.map((r) => r.product_gid!)),
          ),
        )
      : await subscribeProductQuery.where(eq(subscribeProductTable.shop, shop));

    if (subscribeProducts.length === 0) return [];

    // Eligible rows for card assembly — one entry per product GID with a
    // subscribe plan. Each has landing info attached if available.
    type Eligible = {
      product_gid: string;
      product_handle: string | null;
      template_key: string;
    };
    const eligible: Eligible[] = [];
    const seenGids = new Set<string>();
    for (const sp of subscribeProducts) {
      if (seenGids.has(sp.productId)) continue;
      seenGids.add(sp.productId);
      const landing = landingByGid.get(sp.productId);
      if (requireLanding && !landing) continue;
      eligible.push({
        product_gid: sp.productId,
        product_handle: landing?.product_handle ?? null,
        template_key: landing?.template_key ?? "",
      });
    }
    if (eligible.length === 0) return [];

    // Subscribe IDs for these products → fetch plan-option max discount.
    const subscribeIdsForEligible = new Set<number>();
    const subscribeIdByProductId = new Map<string, number>();
    for (const sp of subscribeProducts) {
      subscribeIdsForEligible.add(sp.subscribeId);
      subscribeIdByProductId.set(sp.productId, sp.subscribeId);
    }
    const planOptions = subscribeIdsForEligible.size > 0
      ? await db
          .select({
            subscribeId: subscribePlanOptionTable.subscribeId,
            discount: subscribePlanOptionTable.discount,
          })
          .from(subscribePlanOptionTable)
          .where(
            and(
              eq(subscribePlanOptionTable.shop, shop),
              inArray(subscribePlanOptionTable.subscribeId, [...subscribeIdsForEligible]),
            ),
          )
      : [];
    const maxPlanDiscountBySubscribeId = new Map<number, number>();
    for (const opt of planOptions) {
      const d = (opt.discount ?? {}) as { type?: string; value?: number };
      if (d.type !== "percentage") continue;
      const v = Number(d.value ?? 0) || 0;
      const cur = maxPlanDiscountBySubscribeId.get(opt.subscribeId) ?? 0;
      if (v > cur) maxPlanDiscountBySubscribeId.set(opt.subscribeId, v);
    }

    // Step 3: enrich with Shopify Admin API for title/image/price + reviews metafields.
    // `status` ("ACTIVE" | "DRAFT" | "ARCHIVED") is the Admin API's signal for
    // publish state — used to drop draft/archived products so dead cards don't
    // surface on Shop tabs. (Storefront API's `availableForSale` is not a field
    // on Admin Product.)
    const { admin } = await unauthenticated.admin(shop);
    const response = await admin.graphql(`
      query getNodesByIds($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on Product {
            id
            title
            handle
            status
            featuredImage { url }
            priceRange { minVariantPrice { amount currencyCode } }
            rating: metafield(namespace: "reviews", key: "rating") { value type }
            ratingCount: metafield(namespace: "reviews", key: "rating_count") { value }
          }
        }
      }
    `, { variables: { ids: [...new Set(eligible.map((r) => r.product_gid!))] } });

    const data = await response.json();
    const productsById = new Map<string, any>();
    for (const p of data?.data?.nodes || []) {
      if (p?.id) productsById.set(p.id, p);
    }

    const cards: SubscriptionLandingCard[] = [];
    for (const row of eligible) {
      const product = productsById.get(row.product_gid!);
      if (!product) continue;
      // Drop cards whose product is drafted / archived — the subscription
      // can't actually complete so the card shouldn't appear.
      if (product.status && product.status !== "ACTIVE") continue;

      // Parse rating metafield. Shopify "rating" type stores JSON: {"value":"4.5","scale_min":"1.0","scale_max":"5.0"}.
      let rating: number | undefined;
      try {
        const raw = product.rating?.value;
        if (raw) {
          const parsed = JSON.parse(raw);
          const v = Number(parsed?.value);
          if (!Number.isNaN(v) && v > 0) rating = v;
        }
      } catch {
        /* ignore malformed rating */
      }
      const reviewCountRaw = product.ratingCount?.value;
      const reviewCount = reviewCountRaw ? Number(reviewCountRaw) : undefined;

      const subscribeId = subscribeIdByProductId.get(product.id);
      const maxPlanDiscount = subscribeId !== undefined
        ? maxPlanDiscountBySubscribeId.get(subscribeId)
        : undefined;

      cards.push({
        productId: product.id,
        title: product.title,
        handle: product.handle,
        image: product.featuredImage?.url || null,
        mrp: parseFloat(product.priceRange?.minVariantPrice?.amount || "0"),
        currency: product.priceRange?.minVariantPrice?.currencyCode || "USD",
        // Empty when this product has no landing page (requireLanding=false mode).
        landingHandle: row.product_handle ?? "",
        templateKey: row.template_key ?? "",
        maxPlanDiscount: maxPlanDiscount && maxPlanDiscount > 0 ? maxPlanDiscount : undefined,
        rating,
        reviewCount: reviewCount && !Number.isNaN(reviewCount) ? reviewCount : undefined,
      });
    }

    console.log(`[fetchSubscriptionLandingCards] ${cards.length} card(s) for ${shop}`);
    return cards;
  } catch (error) {
    console.error("Error fetching subscription landing cards:", error);
    return [];
  }
}

// ==================== BUNDLE SHOWCASE CARDS ====================

export type BundleShowcaseType = "fixed" | "bxgy" | "byob";

export interface BundleShowcaseTile {
  title: string;
  image: string | null;
  qty?: number;
}

export interface BundleShowcaseTier {
  min: number;
  discount: number;
}

export interface BundleShowcaseCard {
  bundleCode: number;
  // Empty when the card isn't tied to a landing page (all-bundles mode).
  landingHandle: string;
  templateKey: string;
  name: string;
  description: string;
  type: BundleShowcaseType;
  // Max plan-option subscription discount (drives the right-side pill on all types)
  maxPlanDiscount?: number;
  // Fixed
  products?: BundleShowcaseTile[];
  // Fixed price row — MRP (cents) and discounted one-time price (cents).
  // Only populated when type="fixed"; undefined for byob + bxgy.
  mrp?: number;
  onetimePrice?: number;
  // BYOB
  byobProducts?: BundleShowcaseTile[];
  discountMode?: "flat" | "tiered";
  tiers?: BundleShowcaseTier[];
  flatDiscount?: number;
  minProducts?: number;
  maxProducts?: number;
  // BXGY
  buyProducts?: BundleShowcaseTile[];
  getProducts?: BundleShowcaseTile[];
  buyQty?: number;
  getQty?: number;
}

/**
 * Fetch bundle showcase cards for the portal.
 *
 * Two modes:
 *   - requireLanding: true (default) — only bundles with an active bundle-builder
 *     landing page are returned. Used by Shop-tab Featured carousel where card
 *     clicks navigate to the landing URL.
 *   - requireLanding: false — all active non-flash-sale bundles are returned,
 *     regardless of whether they have a landing page. Used by All Bundles nav
 *     where card clicks open the configurator drawer (no landing needed).
 *
 * When requireLanding=false, landingHandle + templateKey are empty strings on
 * bundles without a landing page. Callers use that to decide click behavior.
 */
export async function fetchBundleShowcaseCards(
  shop: string,
  options: { requireLanding?: boolean } = {},
): Promise<BundleShowcaseCard[]> {
  const requireLanding = options.requireLanding ?? true;
  try {
    // Step 1 — active bundle-builder landing pages for this shop. Used to
    // populate landingHandle/templateKey/description on matching bundles; also
    // serves as the hard filter when requireLanding=true.
    const landingRows = await db
      .select({
        product_gid: shopLandingPagesTable.product_gid,
        product_handle: shopLandingPagesTable.product_handle,
        template_key: landingTemplatesTable.template_key,
        custom_settings: shopLandingPagesTable.custom_settings,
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
          eq(landingTemplatesTable.template_key, "bundle-builder"),
        ),
      );

    // Keep only rows whose product_gid carries a "bundle:<code>" pointer.
    const bundleLandingRows = landingRows
      .map((r) => {
        const gid = r.product_gid ?? "";
        const match = gid.match(/^bundle:(\d+)$/);
        if (!match || !r.product_handle) return null;
        return {
          bundleCode: parseInt(match[1], 10),
          landingHandle: r.product_handle,
          templateKey: r.template_key,
          customSettings: (r.custom_settings ?? {}) as Record<string, any>,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    const landingByCode = new Map(bundleLandingRows.map((r) => [r.bundleCode, r]));

    if (requireLanding && bundleLandingRows.length === 0) return [];

    // Step 2 — bundles. Exclude flash-sale-flagged bundles in both modes.
    // requireLanding=true also restricts to bundle_codes that have a landing.
    const bundleCodesWithLanding = bundleLandingRows.map((r) => r.bundleCode);
    const bundles = await db
      .select({
        id: bundleTable.id,
        title: bundleTable.title,
        bundle_type: bundleTable.bundle_type,
        bundle_code: bundleTable.bundle_code,
        bundle_config: bundleTable.bundle_config,
      })
      .from(bundleTable)
      .where(
        requireLanding
          ? and(
              eq(bundleTable.shop, shop),
              eq(bundleTable.active, true),
              eq(bundleTable.is_flash_sale_bundle, false),
              isNull(bundleTable.deletedAt),
              inArray(bundleTable.bundle_code, bundleCodesWithLanding),
            )
          : and(
              eq(bundleTable.shop, shop),
              eq(bundleTable.active, true),
              eq(bundleTable.is_flash_sale_bundle, false),
              isNull(bundleTable.deletedAt),
            ),
      );
    if (bundles.length === 0) return [];
    const bundleIds = bundles.map((b) => b.id);

    // Step 3 — products per bundle.
    const bundleProducts = await db
      .select({
        bundleId: bundleProductTable.bundleId,
        productId: bundleProductTable.productId,
        productVariantId: bundleProductTable.productVariantId,
        quantity: bundleProductTable.quantity,
      })
      .from(bundleProductTable)
      .where(
        and(
          eq(bundleProductTable.shop, shop),
          inArray(bundleProductTable.bundleId, bundleIds),
        ),
      );

    // Step 4 — batched Shopify enrichment for every product + variant GID across
    // all bundles. Product → title/image/status. Variant → price (FIXED MRP).
    // `status` is the Admin API's publish-state signal (ACTIVE/DRAFT/ARCHIVED);
    // Storefront API's `availableForSale` is not a field on Admin Product.
    const uniqueProductGids = [...new Set(bundleProducts.map((p) => p.productId))];
    const uniqueVariantGids = [...new Set(bundleProducts.map((p) => p.productVariantId).filter(Boolean))];
    const productsById = new Map<string, { title: string; image: string | null; status: string }>();
    const variantPrices = new Map<string, number>(); // variantGid → price in cents
    const enrichIds = [...uniqueProductGids, ...uniqueVariantGids];
    if (enrichIds.length > 0) {
      try {
        const { admin } = await unauthenticated.admin(shop);
        const res = await admin.graphql(`
          query getNodesByIds($ids: [ID!]!) {
            nodes(ids: $ids) {
              ... on Product {
                id
                title
                status
                featuredImage { url }
              }
              ... on ProductVariant {
                id
                price
              }
            }
          }
        `, { variables: { ids: enrichIds } });
        const data = await res.json();
        for (const node of data?.data?.nodes || []) {
          if (!node?.id) continue;
          if (typeof node.price === "string") {
            // ProductVariant — price is a Money scalar string in major units (e.g. "29.99")
            const cents = Math.round(parseFloat(node.price) * 100);
            if (!Number.isNaN(cents)) variantPrices.set(node.id, cents);
          } else if (node.title !== undefined) {
            productsById.set(node.id, {
              title: node.title || "",
              image: node.featuredImage?.url || null,
              // Default to ACTIVE so missing/unknown enrichment doesn't hide
              // the bundle — we only hide on explicit DRAFT/ARCHIVED.
              status: node.status || "ACTIVE",
            });
          }
        }
      } catch (e) {
        console.warn("[fetchBundleShowcaseCards] Shopify enrichment failed:", e);
      }
    }

    // Plan options keyed by bundleId → max subscription discount for the pill.
    const planOptions = await db
      .select({
        bundleId: bundlePlanOptionTable.bundleId,
        discount: bundlePlanOptionTable.discount,
      })
      .from(bundlePlanOptionTable)
      .where(
        and(
          eq(bundlePlanOptionTable.shop, shop),
          inArray(bundlePlanOptionTable.bundleId, bundleIds),
        ),
      );
    const maxPlanDiscountByBundle = new Map<number, number>();
    for (const opt of planOptions) {
      const d = (opt.discount ?? {}) as { type?: string; value?: number };
      if (d.type !== "percentage") continue;
      const v = Number(d.value ?? 0) || 0;
      const cur = maxPlanDiscountByBundle.get(opt.bundleId) ?? 0;
      if (v > cur) maxPlanDiscountByBundle.set(opt.bundleId, v);
    }

    // Group products by bundle.
    const productsByBundleId = new Map<number, typeof bundleProducts>();
    for (const bp of bundleProducts) {
      const arr = productsByBundleId.get(bp.bundleId) ?? [];
      arr.push(bp);
      productsByBundleId.set(bp.bundleId, arr);
    }

    // Step 5 — assemble cards.
    const cards: BundleShowcaseCard[] = [];
    for (const bundle of bundles) {
      if (!bundle.bundle_code) continue;
      const landing = landingByCode.get(bundle.bundle_code);
      if (requireLanding && !landing) continue;

      const config = (bundle.bundle_config ?? {}) as Record<string, any>;
      const pricingType = config.pricing_type as string | undefined;
      const description = landing?.customSettings?.hero?.subheadline ?? "";

      const productsForBundle = productsByBundleId.get(bundle.id) ?? [];

      // Drop bundles whose constituent products include anything drafted or
      // archived. A shopper can't complete a bundle that references a dead
      // product, so surfacing the card leads to errors at add-to-cart.
      // Applies to fixed, bxgy, and byob alike — merchant should re-activate
      // the product or remove it from the bundle before the card comes back.
      const hasUnavailableProduct = productsForBundle.some((p) => {
        const enrich = productsById.get(p.productId);
        return enrich?.status && enrich.status !== "ACTIVE";
      });
      if (hasUnavailableProduct) continue;
      const toTile = (p: { productId: string; quantity: number | null }): BundleShowcaseTile => {
        const enrich = productsById.get(p.productId);
        return {
          title: enrich?.title || "Product",
          image: enrich?.image ?? null,
          qty: p.quantity ?? 1,
        };
      };

      const maxPlanDiscount = maxPlanDiscountByBundle.get(bundle.id);
      const base = {
        bundleCode: bundle.bundle_code,
        landingHandle: landing?.landingHandle ?? "",
        templateKey: landing?.templateKey ?? "",
        name: bundle.title,
        description,
        maxPlanDiscount,
      };

      if (bundle.bundle_type === "fixed" && pricingType === "buy_x_get_y") {
        // Spec "bxgy" — split by free-product list inside bundle_config.
        const freeVariantIds = new Set<string>(
          Array.isArray(config.free_products)
            ? config.free_products.map((p: any) => String(p.variantId ?? p.productVariantId ?? "")).filter(Boolean)
            : [],
        );
        const buyProducts: BundleShowcaseTile[] = [];
        const getProducts: BundleShowcaseTile[] = [];
        for (const p of productsForBundle) {
          const tile = toTile(p);
          if (freeVariantIds.has(p.productVariantId)) getProducts.push(tile);
          else buyProducts.push(tile);
        }
        cards.push({
          ...base,
          type: "bxgy",
          buyProducts,
          getProducts,
          buyQty: Number(config.buy_qty ?? buyProducts.length) || 1,
          getQty: Number(config.get_qty ?? getProducts.length) || 1,
        });
      } else if (bundle.bundle_type === "mix_and_match") {
        // Spec "byob" — tiered vs flat is driven by pricing_type.
        const byobProducts = productsForBundle.map(toTile);
        const discountMode: "flat" | "tiered" = pricingType === "tiered" ? "tiered" : "flat";
        cards.push({
          ...base,
          type: "byob",
          byobProducts,
          discountMode,
          minProducts: Number(config.min_products ?? 1),
          maxProducts: Number(config.max_products ?? (byobProducts.length || 1)),
          tiers: discountMode === "tiered" && Array.isArray(config.tiers)
            ? config.tiers.map((t: any) => ({
                // Stored keys are `min_quantity` / `discount_value` (written
                // by app.bundle.$id.tsx; same normalization as use-bundle-data.ts).
                min: Number(t.min_quantity ?? 0),
                discount: Number(t.discount_value ?? 0),
              }))
            : undefined,
          flatDiscount: discountMode === "flat"
            ? Number(config.percentage_off ?? config.discount ?? 0) || undefined
            : undefined,
        });
      } else {
        // Spec "fixed" — remaining branches (bundle_type='fixed', pricing_type in static/percentage_off).
        // Price row: MRP = Σ(variant price × qty); onetimePrice applies bundle-level discount.
        const mrp = productsForBundle.reduce((sum, p) => {
          const price = variantPrices.get(p.productVariantId) ?? 0;
          const qty = p.quantity ?? 1;
          return sum + price * qty;
        }, 0);
        // static_price / percentage_off persist as strings from FormData (see
        // app.bundle.$id.tsx:377-378,389-390). Coerce before checking.
        let onetimePrice = mrp;
        if (pricingType === "static") {
          const staticPrice = Number(config.static_price);
          if (config.static_price != null && !isNaN(staticPrice)) {
            onetimePrice = Math.round(staticPrice * 100);
          }
        } else if (pricingType === "percentage_off") {
          const pct = Number(config.percentage_off);
          if (config.percentage_off != null && !isNaN(pct)) {
            onetimePrice = Math.round(mrp * (1 - pct / 100));
          }
        }
        cards.push({
          ...base,
          type: "fixed",
          products: productsForBundle.map(toTile),
          mrp: mrp > 0 ? mrp : undefined,
          onetimePrice: mrp > 0 ? onetimePrice : undefined,
        });
      }
    }

    console.log(`[fetchBundleShowcaseCards] ${cards.length} card(s) for ${shop}`);
    return cards;
  } catch (error) {
    console.error("Error fetching bundle showcase cards:", error);
    return [];
  }
}

// ==================== BUNDLE DATA FOR PORTAL ====================

export interface BundleProductForPortal {
  productId: string;
  productVariantId: string;
  productHandle: string;
  quantity: number;
  required: boolean;
  group: string | null;
  display_only?: boolean;
  // Enriched from Shopify (added by fetchActiveBundles when admin provided)
  productTitle?: string;
  productImage?: string | null;
  variantPrice?: string;
  variantTitle?: string;
  available?: boolean;
  image?: string | null; // alias for BundleCard thumbnails
}

export interface BundlePlanOptionForPortal {
  optionCode: number;
  title: string;
  planFreq: { value: number; unit: string } | null;
  planDuration: number | null;
  discount: { type: string; value: number } | null;
  plan_type: boolean;
  subtype: string | null;
  subtype_config: Record<string, any> | null;
  tag: { label: string; color: string } | null;
  image: { url: string; fileId: string } | null;
}

export interface BundleForPortal {
  id: number;
  title: string;
  bundle_type: string;
  bundle_code: number;
  bundle_config: Record<string, any> | null;
  products: BundleProductForPortal[];
  options: BundlePlanOptionForPortal[];
  // Effective shipping config (mode + zones + static rates) resolved from
  // shop settings and bundle-level overrides. Same shape the bundle
  // metaobject carries at the storefront surface — lets BundleConfigurator
  // in the portal dashboard render country + state dropdowns the same way
  // PurchaseOptionsWidget does on product pages.
  shipping: {
    type: "sync" | "static" | "free";
    countries: Array<{
      code: string;
      name: string;
      provinces: Array<{ code: string; name: string }>;
    }>;
    static_rates: Array<{
      id: string;
      name: string;
      price: number;
      conditions: any;
    }>;
  };
}

/**
 * Fetch active bundles with their products and plan options for portal.
 * If admin is provided, enriches products with Shopify data (title, image, price, availability).
 */
export async function fetchActiveBundles(shop: string, admin?: any): Promise<BundleForPortal[]> {
  try {
    const bundlesData = await db
      .select()
      .from(bundleTable)
      .where(and(eq(bundleTable.shop, shop), isNull(bundleTable.deletedAt)));

    // Exclude flash-sale-flagged bundles from regular bundle surfaces (bundle-landing
    // picker, portal "New Bundle" browse drawer, etc.). They're only surfaced inside
    // flash-sale landing pages.
    const activeBundles = bundlesData.filter((b) => b.active && b.bundle_code && !b.is_flash_sale_bundle);
    if (activeBundles.length === 0) return [];

    const bundleProducts = await db
      .select()
      .from(bundleProductTable)
      .where(eq(bundleProductTable.shop, shop));

    const bundleOptions = await db
      .select()
      .from(bundlePlanOptionTable)
      .where(eq(bundlePlanOptionTable.shop, shop));

    // Shop-level shipping config (default mode + static rate library) and
    // cached delivery profiles (country/province pool). Fed into
    // resolveEffectivePlanShipping per bundle below.
    const [shopSettingsRow] = await db
      .select({
        shipping_rules: settingsTable.shipping_rules,
        shipping_sync: settingsTable.shipping_sync,
      })
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);
    const shopShippingRules = (shopSettingsRow?.shipping_rules as any) ?? {};
    const shopShipping = (shopSettingsRow?.shipping_sync as any) ?? null;

    // Enrich products with Shopify data if admin is available
    let shopifyData: Record<string, any> = {};
    if (admin) {
      const uniqueProductIds = [...new Set(bundleProducts.map(p => p.productId))];
      if (uniqueProductIds.length > 0) {
        try {
          const response = await admin.graphql(`
            query getNodesByIds($ids: [ID!]!) {
              nodes(ids: $ids) {
                ... on Product {
                  id
                  title
                  handle
                  featuredImage { url }
                  variants(first: 100) {
                    nodes {
                      id title price availableForSale
                    }
                  }
                }
              }
            }
          `, { variables: { ids: uniqueProductIds } });
          const data = await response.json();
          for (const node of (data?.data?.nodes || [])) {
            if (!node?.id) continue;
            const variantMap: Record<string, any> = {};
            for (const v of (node.variants?.nodes || [])) {
              variantMap[v.id] = { title: v.title, price: v.price, available: v.availableForSale };
            }
            shopifyData[node.id] = { title: node.title, image: node.featuredImage?.url || null, variants: variantMap };
          }
        } catch (e) {
          console.error("[fetchActiveBundles] Shopify enrichment failed:", e);
        }
      }
    }

    const bundles: BundleForPortal[] = activeBundles.map(bundle => {
      const products = bundleProducts
        .filter(p => p.bundleId === bundle.id)
        .map(p => {
          const shopify = shopifyData[p.productId];
          const variant = shopify?.variants?.[p.productVariantId];
          return {
            productId: p.productId,
            productVariantId: p.productVariantId,
            productHandle: p.productHandle,
            quantity: p.quantity,
            required: p.required,
            group: p.group,
            display_only: (p as any).display_only === true,
            productTitle: shopify?.title || p.productHandle,
            productImage: shopify?.image || null,
            image: shopify?.image || null,
            variantPrice: variant?.price || "0",
            variantTitle: variant?.title || "",
            available: variant?.available !== false,
          };
        });

      const options = bundleOptions
        .filter(o => o.bundleId === bundle.id)
        .map(o => ({
          optionCode: o.optionCode,
          title: o.title,
          planFreq: o.planFreq as { value: number; unit: string } | null,
          planDuration: o.planDuration,
          discount: o.discount as { type: string; value: number } | null,
          plan_type: o.plan_type,
          subtype: o.subtype,
          subtype_config: o.subtype_config as Record<string, any> | null,
          tag: o.tag as { label: string; color: string } | null,
          image: o.image as { url: string; fileId: string } | null,
        }));

      // Effective shipping — same helper the admin save + storefront
      // metaobject sync use, so portal-dashboard data matches what
      // customers see on the product page.
      const {
        mode: shippingMode,
        countries: shippingCountries,
        staticRates: shippingStaticRates,
      } = resolveEffectivePlanShipping(
        bundle as any,
        shopShippingRules,
        shopShipping,
      );

      return {
        id: bundle.id,
        title: bundle.title,
        bundle_type: bundle.bundle_type,
        bundle_code: bundle.bundle_code!,
        bundle_config: bundle.bundle_config as Record<string, any> | null,
        products,
        options,
        shipping: {
          type: shippingMode,
          countries: shippingCountries,
          static_rates: shippingStaticRates,
        },
      };
    });

    return bundles;
  } catch (error) {
    console.error("Error fetching active bundles:", error);
    return [];
  }
}

/**
 * Generate script tag for bundles data
 */
export function generateBundlesScript(bundles: BundleForPortal[]): string {
  return `
<script>
  window.PORTAL_BUNDLES = ${JSON.stringify(bundles)};
</script>
  `.trim();
}
