/**
 * Product Store — module-level cache for product browsing + search
 *
 * Three levels:
 * 1. getProducts() — cached store catalog (from Admin API /api/products)
 * 2. searchProducts(query) — Shopify Predictive Search (/search/suggest.json)
 * 3. getProductDetail(handle) — cached product fragment (/product-fragment)
 *
 * Cache persists across drawer opens (module-level, not React state).
 */

import { portalFetch } from "~/portal/api/client";

export interface StoreProduct {
  productId: string;
  variantId: string;
  title: string;
  handle: string;
  image: string | null;
  price: number;
  compareAtPrice?: number | null;
  currency: string;
  availableForSale: boolean;
}

// ── Module-level caches ──
let _cachedProducts: StoreProduct[] | null = null;
let _fetchPromise: Promise<StoreProduct[]> | null = null;
const _productDetailCache: Record<string, any> = {};

/**
 * Get store products (cached). First call fetches from server, subsequent calls return cache.
 * Multiple concurrent calls share the same fetch promise (no duplicate requests).
 */
export async function getProducts(): Promise<StoreProduct[]> {
  if (_cachedProducts) return _cachedProducts;

  // Deduplicate concurrent fetches
  if (_fetchPromise) return _fetchPromise;

  _fetchPromise = portalFetch("api/products")
    .then((data: any) => {
      _cachedProducts = data.products || [];
      _fetchPromise = null;
      return _cachedProducts;
    })
    .catch((err) => {
      _fetchPromise = null;
      console.error("[product-store] Failed to fetch products:", err);
      return [];
    });

  return _fetchPromise;
}

/**
 * Search products using Shopify Predictive Search API (/search/suggest.json).
 * Runs client-side, no auth needed — works from app proxy pages (same storefront domain).
 * Falls back to local filter on cached products if search fails.
 *
 * Mirrors old portal: portal-product-list-component.ts lines 487-548
 */
export async function searchProducts(query: string): Promise<StoreProduct[]> {
  if (!query || query.length < 2) return _cachedProducts || [];

  try {
    const res = await fetch(
      "/search/suggest.json?q=" + encodeURIComponent(query) +
      "&resources[type]=product&resources[limit]=10&resources[options][unavailable_products]=hide"
    );

    if (!res.ok) throw new Error("Search failed");

    const data = await res.json();
    const results = data.resources?.results?.products || [];

    if (results.length === 0) return [];

    return results.map(transformPredictiveResult);
  } catch {
    // Fallback: local filter on cached products
    const q = query.toLowerCase();
    return (_cachedProducts || []).filter(p =>
      p.title.toLowerCase().includes(q)
    );
  }
}

/**
 * Get full product detail by handle (cached per handle).
 * Uses /product-fragment endpoint (Liquid-rendered, returns product + purchaseOptions).
 *
 * Mirrors old portal: PortalChooseOptions._productCache
 */
export async function getProductDetail(handle: string): Promise<{ product: any; purchaseOptions: any }> {
  if (_productDetailCache[handle]) return _productDetailCache[handle];

  const url = `/apps/stackback-portal/product-fragment?handle=${encodeURIComponent(handle)}`;
  const res = await fetch(url, { credentials: "include" });
  const html = await res.text();

  const container = document.createElement("div");
  container.innerHTML = html;

  const errorEl = container.querySelector("[data-error]");
  if (errorEl) throw new Error(errorEl.getAttribute("data-error") || "Product not found");

  const productEl = container.querySelector(".drawer-product-data");
  const purchaseEl = container.querySelector(".drawer-purchase-options");

  const product = productEl ? JSON.parse(productEl.textContent || "{}") : null;
  const purchaseOptions = purchaseEl ? JSON.parse(purchaseEl.textContent || "{}") : {};

  if (!product) throw new Error("Product not found");

  const result = { product, purchaseOptions };
  _productDetailCache[handle] = result;
  return result;
}

/**
 * Clear all caches (useful on page navigation or when data might be stale).
 */
export function clearProductCache() {
  _cachedProducts = null;
  _fetchPromise = null;
  Object.keys(_productDetailCache).forEach(k => delete _productDetailCache[k]);
}

// ── Transform Predictive Search result to StoreProduct ──
// Mirrors old portal: portal-product-list-component.ts lines 514-523
function transformPredictiveResult(p: any): StoreProduct {
  const compareAt = parseFloat(p.compare_at_price_max || "0");
  return {
    productId: "gid://shopify/Product/" + p.id,
    variantId: p.variants?.[0]?.id ? "gid://shopify/ProductVariant/" + p.variants[0].id : "",
    title: p.title,
    handle: p.handle,
    image: p.image || p.featured_image?.url || null,
    price: parseFloat(p.price_min || p.price || "0"),
    compareAtPrice: compareAt > 0 ? compareAt : null,
    currency: "USD",
    availableForSale: p.available !== false,
  };
}
