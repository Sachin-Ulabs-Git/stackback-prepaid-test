import { useMemo } from "react";
import { usePortal } from "~/portal/context/PortalContext";
import { BundlePricingCalculator, type BundlePricingResult } from "../../../../utils/bundle-pricing-calculator";
import { widgetFormatPrice } from "~/portal/utils/widget-utils";

// ── Types ──

export interface BundleVariant {
  id: string;
  title: string;
  price: number; // cents
  available: boolean;
  image: string | null;
  options: Array<{ name: string; value: string }>;
}

export interface BundleProduct {
  productId: string;
  title: string;
  handle: string;
  image: string | null;
  variants: BundleVariant[];
  defaultVariantId: string;
  role?: "buy" | "get"; // BxGy
  fixedQty?: number; // fixed bundles
}

export interface NormalizedBundle {
  title: string;
  bundleCode: number;
  bundleType: "fixed" | "mix_and_match";
  bundleConfig: any;
  pricingMode: string;
  products: BundleProduct[];
  shipping: { type: string; flatRate: number; countries: any[] };
  hasSubscription: boolean;
  options: any[]; // raw options from bootstrap — pass to transformSchedule
  minItems: number;
  maxItems: number;
  tiers: Array<{ min: number; discount: number }>;
  staticPrice: number;
  percentageOff: number;
  freeProductIds: string[];
}

// ── Helpers ──

function parsePricingMode(pricingType: string | undefined): string {
  switch (pricingType) {
    case "static": return "static";
    case "percentage_off": return "percentage";
    case "tiered": return "tiered";
    case "buy_x_get_y": return "bxgy";
    case "sum_of_products": return "sum";
    default: return "sum";
  }
}

/** Parse a raw Liquid-emitted variant into the normalized shape the UI consumes.
 *
 * The Liquid bootstrap emits raw numeric variant IDs (e.g. "51531148001576").
 * Downstream consumers (cart-transform, webhook) expect GID format because
 * `_selected_products` keys must match `merchandise.id` on the cart line.
 * Normalize here so the rest of the pipeline gets GIDs everywhere.
 */
function parseVariant(v: any): BundleVariant {
  const parts = String(v.title || "").split(" / ").map((s: string) => s.trim());
  const rawId = String(v.id);
  const id = rawId.startsWith("gid://") ? rawId : `gid://shopify/ProductVariant/${rawId}`;
  return {
    id,
    title: String(v.title || ""),
    price: typeof v.price === "string" ? parseInt(v.price) || 0 : (v.price || 0),
    available: v.available !== false,
    image: v.image || null,
    options: parts.map((val, i) => ({ name: `Option ${i + 1}`, value: val })),
  };
}

/**
 * Turn the bootstrap's flat variant list into the card-level entries the UI
 * renders.
 *
 * Fixed bundles — **one card per configured variant** (no grouping). Each
 * entry carries that variant's merchant-configured quantity from
 * `products_json` so the summary, pricing, and checkout all line up with
 * what the merchant set in admin. Grouping caused two bugs: (a) a dropdown
 * suggested the customer could pick between variants of the same product
 * when both were actually required, and (b) only the first variant of each
 * group got a quantity entry — subsequent variants were silently dropped.
 *
 * Mix-and-match bundles — group by product so the user can pick a variant
 * via the dropdown. Quantity comes from the user's stepper.
 */
function groupVariantsByProduct(
  variants: any[],
  bundleConfig: any,
  bundleType: string,
  productsJson: Array<{ variantId?: string; quantity?: number }>,
): BundleProduct[] {
  const freeIds = new Set<string>(bundleConfig?.free_products || []);

  // Quick lookup: configured quantity per variant id (fixed bundles).
  const qtyByVariant = new Map<string, number>();
  for (const p of productsJson || []) {
    if (!p?.variantId) continue;
    qtyByVariant.set(String(p.variantId), Number(p.quantity) || 1);
  }

  if (bundleType === "fixed") {
    return variants.map((v: any) => {
      const parsed = parseVariant(v);
      const isFree = freeIds.has(parsed.id);
      return {
        // `${productId}:${variantId}` keeps downstream Map keys unique when
        // two variants share a product, so init loops + selection state
        // don't collapse them.
        productId: `${String(v.product?.id ?? "")}:${parsed.id}`,
        title: v.product?.title || "Untitled",
        handle: v.product?.handle || "",
        image: v.product?.image || parsed.image || null,
        variants: [parsed],
        defaultVariantId: parsed.id,
        role: isFree ? ("get" as const) : undefined,
        fixedQty: qtyByVariant.get(parsed.id) ?? 1,
      };
    });
  }

  // Mix-and-match — group by product, keep option dropdown, customer picks.
  const byProduct = new Map<string, { product: any; variants: any[] }>();
  for (const v of variants) {
    const pid = String(v.product?.id ?? "");
    if (!pid) continue;
    if (!byProduct.has(pid)) {
      byProduct.set(pid, { product: v.product, variants: [] });
    }
    byProduct.get(pid)!.variants.push(v);
  }

  return Array.from(byProduct.entries()).map(([pid, { product, variants: pvs }]) => {
    const parsedVariants: BundleVariant[] = pvs.map(parseVariant);
    const firstAvailable = parsedVariants.find((v) => v.available) || parsedVariants[0];
    const isFree = pvs.some((v: any) => freeIds.has(String(v.id)));

    return {
      productId: pid,
      title: product?.title || "Untitled",
      handle: product?.handle || "",
      image: product?.image || parsedVariants[0]?.image || null,
      variants: parsedVariants,
      defaultVariantId: firstAvailable?.id || parsedVariants[0]?.id || "",
      role: isFree
        ? ("get" as const)
        : bundleConfig?.pricing_type === "buy_x_get_y"
          ? ("buy" as const)
          : undefined,
      fixedQty: undefined,
    };
  });
}

function normalizeTiers(bundleConfig: any): Array<{ min: number; discount: number }> {
  const tiers = bundleConfig?.tiers;
  if (!Array.isArray(tiers) || tiers.length === 0) return [];
  return tiers
    .map((t: any) => ({
      min: t.min_quantity || 0,
      discount: t.discount_value || 0,
    }))
    .sort((a: any, b: any) => a.min - b.min);
}

// ── Main Hook ──

export function useBundleData() {
  const portal = usePortal();
  const raw = portal.landing?.bundle;
  const moneyFormat = portal.shop?.moneyFormat || "{{amount}}";
  const shopCurrency = portal.localization?.currency || "USD";

  const bundle = useMemo<NormalizedBundle | null>(() => {
    if (!raw) return null;

    const bundleConfig = raw.bundleConfig || {};
    const bundleType = raw.bundleType === "mix_and_match" ? "mix_and_match" : "fixed";
    const pricingMode = parsePricingMode(bundleConfig.pricing_type);
    const productsJson = Array.isArray((raw as any).productsJson) ? (raw as any).productsJson : [];
    const products = groupVariantsByProduct(raw.variants || [], bundleConfig, bundleType, productsJson);
    const options = raw.options || [];

    return {
      title: raw.title || "Bundle",
      bundleCode: raw.bundleCode || 0,
      bundleType,
      bundleConfig,
      pricingMode,
      products,
      shipping: raw.shipping || { type: "free", flatRate: 0, countries: [] },
      hasSubscription: options.length > 0,
      options,
      minItems: bundleConfig.min_products || products.length,
      maxItems: bundleConfig.max_products || Infinity,
      tiers: normalizeTiers(bundleConfig),
      staticPrice: bundleConfig.static_price || 0,
      percentageOff: bundleConfig.percentage_off || 0,
      freeProductIds: bundleConfig.free_products || [],
    };
  }, [raw]);

  const formatPrice = useMemo(() => {
    return (cents: number) => widgetFormatPrice(cents, moneyFormat, shopCurrency);
  }, [moneyFormat, shopCurrency]);

  const computePricing = useMemo(() => {
    return (selectedProducts: Record<string, number>): BundlePricingResult | null => {
      if (!bundle) return null;
      const totalQty = Object.values(selectedProducts).reduce((a, b) => a + b, 0);
      if (totalQty === 0) return null;

      // Build the prebuiltMap that BundlePricingCalculator needs
      const prebuiltMap: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }> = {};
      const allVariants = bundle.products.flatMap(p => p.variants);

      for (const [vid, qty] of Object.entries(selectedProducts)) {
        if (qty <= 0) continue;
        const variant = allVariants.find(v => v.id === vid);
        if (!variant) continue;
        const product = bundle.products.find(p => p.variants.some(v => v.id === vid));
        prebuiltMap[vid] = {
          variantPrice: variant.price / 100, // calculator expects dollars
          quantity: qty,
          productTitle: product?.title || "",
          variantTitle: variant.title || "",
        };
      }

      return new BundlePricingCalculator({
        products: [],
        selectedProducts: {},
        bundleType: bundle.bundleType,
        bundleConfig: bundle.bundleConfig,
        prebuiltMap,
      }).calculate();
    };
  }, [bundle]);

  return { bundle, formatPrice, computePricing };
}
