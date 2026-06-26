import type { OrdersListResponse, OrderDetailResponse } from "./types";

const BASE = "/apps/stackback-portal";

export async function portalFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${BASE}/${path.replace(/^\//, "")}`;
  const res = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Portal API error ${res.status}: ${text}`);
  }
  return res.json();
}

export const api = {
  getSubscriptions: (page = 1, limit = 10, filter = "subscriptions") =>
    portalFetch(`api/subscriptions?page=${page}&limit=${limit}&filter=${filter}`),
  getSubscription: (id: string, type: string) =>
    portalFetch(`api/subscription/${type}/${id}`),
  getProducts: () => portalFetch("api/products"),
  getProduct: async (handle: string) => {
    const url = `/apps/stackback-portal/product-fragment?handle=${encodeURIComponent(handle)}`;
    const res = await fetch(url, { credentials: "include" });
    const html = await res.text();

    // Shopify wraps Liquid output in theme HTML — parse hidden JSON script tags
    const container = document.createElement("div");
    container.innerHTML = html;

    const errorEl = container.querySelector("[data-error]");
    if (errorEl) throw new Error(errorEl.getAttribute("data-error") || "Product not found");

    const productEl = container.querySelector(".drawer-product-data");
    const purchaseEl = container.querySelector(".drawer-purchase-options");

    const product = productEl ? JSON.parse(productEl.textContent || "{}") : null;
    const purchaseOptions = purchaseEl ? JSON.parse(purchaseEl.textContent || "{}") : {};

    if (!product) throw new Error("Product not found");
    return { product, purchaseOptions };
  },
  getTrending: (collectionId: string) =>
    portalFetch(`api/trending?collection=${encodeURIComponent(collectionId)}`),
  getSubscriptionLandings: (opts: { requireLanding?: boolean } = {}) => {
    const q = opts.requireLanding === false ? "?requireLanding=false" : "";
    return portalFetch<{ success: boolean; cards: Array<{
      productId: string;
      title: string;
      handle: string;
      image: string | null;
      mrp: number;
      currency: string;
      landingHandle: string;
      templateKey: string;
      maxPlanDiscount?: number;
      rating?: number;
      reviewCount?: number;
    }> }>(`api/subscription-landings${q}`);
  },
  getBundleShowcases: (opts: { requireLanding?: boolean } = {}) => {
    const q = opts.requireLanding === false ? "?requireLanding=false" : "";
    return portalFetch<{
      success: boolean;
      cards: Array<{
        bundleCode: number;
        landingHandle: string;
        templateKey: string;
        name: string;
        description: string;
        type: "fixed" | "bxgy" | "byob";
        maxPlanDiscount?: number;
        products?: Array<{ title: string; image: string | null; qty?: number }>;
        mrp?: number;
        onetimePrice?: number;
        byobProducts?: Array<{ title: string; image: string | null; qty?: number }>;
        discountMode?: "flat" | "tiered";
        tiers?: Array<{ min: number; discount: number }>;
        flatDiscount?: number;
        minProducts?: number;
        maxProducts?: number;
        buyProducts?: Array<{ title: string; image: string | null; qty?: number }>;
        getProducts?: Array<{ title: string; image: string | null; qty?: number }>;
        buyQty?: number;
        getQty?: number;
      }>;
    }>(`api/bundle-showcases${q}`);
  },
  getOrders: (after: string | null = null, first = 20): Promise<OrdersListResponse> => {
    const params = new URLSearchParams();
    params.set("first", String(first));
    if (after) params.set("after", after);
    return portalFetch<OrdersListResponse>(`api/orders?${params.toString()}`);
  },
  getOrder: (id: string): Promise<OrderDetailResponse> =>
    portalFetch<OrderDetailResponse>(`api/order?id=${encodeURIComponent(id)}`),
  calculateEditPrice: (data: any) =>
    portalFetch("calculate-edit-price", { method: "POST", body: JSON.stringify(data) }),
  confirmEdit: (data: any) =>
    portalFetch("confirm-edit", { method: "POST", body: JSON.stringify(data) }),
  getPendingEditState: (data: any) =>
    portalFetch("get-pending-edit-state", { method: "POST", body: JSON.stringify(data) }),
  clearPendingEdit: (data: any) =>
    portalFetch("clear-pending-edit", { method: "POST", body: JSON.stringify(data) }),
  calculateEditShipping: (data: any) =>
    portalFetch("calculate-edit-shipping", { method: "POST", body: JSON.stringify(data) }),
  reschedule: (data: any) =>
    portalFetch("reschedule", { method: "POST", body: JSON.stringify(data) }),
  pauseSubscription: (data: { subscriptionId: string; subscriptionType: string }) =>
    portalFetch("pause", { method: "POST", body: JSON.stringify(data) }),
  resumeSubscription: (data: { subscriptionId: string; subscriptionType: string }) =>
    portalFetch("resume", { method: "POST", body: JSON.stringify(data) }),
  cancelSubscription: (data: { subscriptionId: string; subscriptionType: string; reason: string; notes: string }) =>
    portalFetch("cancel", { method: "POST", body: JSON.stringify(data) }),
  getCancellationPolicy: (): Promise<{ success: boolean; cancellation_policy: string; error?: string }> =>
    portalFetch("api/cancellation-policy"),
};
