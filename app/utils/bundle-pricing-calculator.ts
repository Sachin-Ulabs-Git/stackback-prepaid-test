/**
 * BundlePricingCalculator — single source of truth for all bundle pricing.
 *
 * Replaces:
 *  - calculateBundleSubtotal()    (widget-utils.ts:327)
 *  - applyBundlePricing()         (widget-utils.ts:193)
 *  - computeBundleFinalPrices()   (widget-utils.ts:266)
 *  - applyBundlePricing()         (subscription-processor.ts:484)
 *  - inline simPrices computation (app.bundle.$id.tsx:2717)
 *
 * Pure class, no side effects, no mutations, works in browser and server.
 */

// ── Types ──

export interface BundleProduct {
  productVariantId: string;
  variantPrice: string | number;
  quantity: number;
  productId?: string;
  productTitle?: string;
  variantOptions?: Array<{ name: string; value: string }>;
  siblings?: Array<{ id: string; price: string | number; options?: string[] }>;
  optionLevels?: any[];
}

export interface BundleTier {
  min_quantity: number;
  discount_type: "percentage" | "amount";
  discount_value: number;
}

export interface BundleConfig {
  pricing_type?: "static" | "buy_x_get_y" | "percentage_off" | "tiered" | "sum_of_products";
  static_price?: number;
  percentage_off?: number;
  free_products?: string[];
  tiers?: BundleTier[];
  min_products?: number;
  max_products?: number;
}

export interface BundlePricingInput {
  products: BundleProduct[];
  selectedProducts: Record<string, number>; // { variantId: qty }
  bundleType: "fixed" | "mix_and_match";
  bundleConfig: BundleConfig | null;
  // Optional: pre-built map { vid: { variantPrice, quantity } }
  // If provided, skips buildSelectedMap and uses this directly.
  // Used by handleWidgetCartAdd and calculatePaymentSummary which don't have the products array.
  prebuiltMap?: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }>;
}

export interface BundlePricingResult {
  // Subtotal (MRP before any discount)
  subtotal: number;

  // After bundle discount
  discountedTotal: number;
  discountAmount: number;
  discountLabel: string;
  freeProductsValue: number;

  // Per-product prices { vid: [qty, perUnitPrice, title] }
  perProductPrices: Record<string, [number, number, string, string]>;

  // Per-product map { vid: { variantPrice, quantity, title } }
  selectedMap: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }>;

  // Tier info (for progress bar)
  totalQty: number;
  applicableTier: BundleTier | null;
  nextTier: BundleTier | null;
}

// ── Class ──

export class BundlePricingCalculator {
  private products: BundleProduct[];
  private selectedProducts: Record<string, number>;
  private bundleType: "fixed" | "mix_and_match";
  private config: BundleConfig;
  private prebuiltMap?: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }>;

  constructor(input: BundlePricingInput) {
    this.products = input.products || [];
    this.selectedProducts = input.selectedProducts || {};
    this.bundleType = input.bundleType;
    this.config = input.bundleConfig || {};
    this.prebuiltMap = input.prebuiltMap;
  }

  calculate(): BundlePricingResult {
    const selectedMap = this.prebuiltMap || this.buildSelectedMap();
    const subtotal = this.computeSubtotal(selectedMap);
    const discount = this.applyBundleDiscount(subtotal, selectedMap);
    const perProductPrices = this.distributePerProduct(subtotal, discount.discountedTotal, selectedMap, discount.freeProductIds);
    const tierInfo = this.findTierInfo(selectedMap);

    return {
      subtotal,
      ...discount,
      perProductPrices,
      selectedMap,
      ...tierInfo,
    };
  }

  // ── Step 1: Build selected map ──
  // Fixed: all products. MAM: only selected.
  private buildSelectedMap(): Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }> {
    const map: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }> = {};

    if (this.bundleType === "fixed") {
      this.products.forEach(p => {
        map[p.productVariantId] = {
          variantPrice: parseFloat(String(p.variantPrice)) || 0,
          quantity: p.quantity || 1,
          productTitle: p.productTitle || "",
          variantTitle: (p.variantOptions || []).map((o: any) => o.value).filter(Boolean).join(" / ") || (p as any).variantTitle || "",
        };
      });
    } else {
      Object.keys(this.selectedProducts).forEach(vid => {
        const qty = this.selectedProducts[vid];
        if (qty <= 0) return;

        let price = 0;
        let productTitle = "";
        let variantTitle = "";
        for (const p of this.products) {
          if (p.productVariantId === vid) {
            price = parseFloat(String(p.variantPrice)) || 0;
            productTitle = p.productTitle || "";
            variantTitle = (p.variantOptions || []).map((o: any) => o.value).filter(Boolean).join(" / ") || (p as any).variantTitle || "";
            break;
          }
          if (p.siblings) {
            const sib = p.siblings.find(s => s.id === vid);
            if (sib) {
              price = parseFloat(String(sib.price)) || 0;
              productTitle = p.productTitle || "";
              variantTitle = (p.variantOptions || []).map((o: any) => o.value).filter(Boolean).join(" / ") || (p as any).variantTitle || "";
              break;
            }
          }
        }

        map[vid] = { variantPrice: price, quantity: qty, productTitle, variantTitle };
      });
    }

    return map;
  }

  // ── Step 2: Compute subtotal (MRP) ──
  private computeSubtotal(selectedMap: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }>): number {
    let total = 0;
    Object.values(selectedMap).forEach(({ variantPrice, quantity }) => {
      total += variantPrice * quantity;
    });
    return total;
  }

  // ── Step 3: Apply bundle discount ──
  // ONE switch on pricing_type. Single source of truth.
  private applyBundleDiscount(
    subtotal: number,
    selectedMap: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }>
  ): { discountedTotal: number; discountAmount: number; discountLabel: string; freeProductsValue: number; freeProductIds: string[] } {
    const pricingType = this.config.pricing_type || "sum_of_products";
    let discountedTotal = subtotal;
    let discountAmount = 0;
    let discountLabel = "";
    let freeProductsValue = 0;
    const freeProductIds: string[] = [];

    switch (pricingType) {
      case "static": {
        if (this.config.static_price) {
          discountedTotal = this.config.static_price;
          discountAmount = subtotal - discountedTotal;
          discountLabel = "Bundle Price";
        }
        break;
      }

      case "buy_x_get_y": {
        const freeIds = this.config.free_products || [];
        freeProductIds.push(...freeIds);
        discountedTotal = 0;
        Object.entries(selectedMap).forEach(([vid, { variantPrice, quantity }]) => {
          if (freeIds.includes(vid)) {
            freeProductsValue += variantPrice * quantity;
          } else {
            discountedTotal += variantPrice * quantity;
          }
        });
        discountAmount = freeProductsValue;
        discountLabel = "Free Products";
        break;
      }

      case "percentage_off": {
        const pct = this.config.percentage_off || 0;
        if (pct > 0) {
          discountedTotal = subtotal * (1 - pct / 100);
          discountAmount = subtotal - discountedTotal;
          discountLabel = pct + "% OFF";
        }
        break;
      }

      case "tiered": {
        const tiers = this.config.tiers || [];
        if (tiers.length > 0) {
          let totalQty = 0;
          Object.values(selectedMap).forEach(({ quantity }) => { totalQty += quantity; });

          const sortedTiers = [...tiers].sort((a, b) => b.min_quantity - a.min_quantity);
          let applicableTier: BundleTier | null = null;
          for (const tier of sortedTiers) {
            if (totalQty >= tier.min_quantity) {
              applicableTier = tier;
              break;
            }
          }

          if (applicableTier) {
            if (applicableTier.discount_type === "percentage") {
              discountedTotal = subtotal * (1 - applicableTier.discount_value / 100);
              discountAmount = subtotal - discountedTotal;
              discountLabel = applicableTier.discount_value + "% OFF";
            } else if (applicableTier.discount_type === "amount") {
              discountedTotal = Math.max(0, subtotal - applicableTier.discount_value);
              discountAmount = subtotal - discountedTotal;
              discountLabel = "Tiered Discount";
            }
          }
        }
        break;
      }

      case "sum_of_products":
      default:
        // No discount
        break;
    }

    return { discountedTotal, discountAmount, discountLabel, freeProductsValue, freeProductIds };
  }

  // ── Step 4: Distribute per product ──
  // Uses result of applyBundleDiscount — NO duplicate switch.
  private distributePerProduct(
    subtotal: number,
    discountedTotal: number,
    selectedMap: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }>,
    freeProductIds: string[]
  ): Record<string, [number, number, string, string]> {
    const result: Record<string, [number, number, string, string]> = {};
    const entries = Object.entries(selectedMap);

    if (entries.length === 0) return result;

    const pricingType = this.config.pricing_type || "sum_of_products";

    if (pricingType === "buy_x_get_y") {
      entries.forEach(([vid, { variantPrice, quantity, productTitle, variantTitle }]) => {
        result[vid] = [quantity, freeProductIds.includes(vid) ? 0 : variantPrice, productTitle, variantTitle];
      });
      return result;
    }

    if (pricingType === "sum_of_products") {
      entries.forEach(([vid, { variantPrice, quantity, productTitle, variantTitle }]) => {
        result[vid] = [quantity, variantPrice, productTitle, variantTitle];
      });
      return result;
    }

    const multiplier = subtotal > 0 ? discountedTotal / subtotal : 1;
    let running = 0;
    const lastIdx = entries.length - 1;

    entries.forEach(([vid, { variantPrice, quantity, productTitle, variantTitle }], idx) => {
      let perUnit = Math.round(variantPrice * multiplier * 100) / 100;
      if (idx === lastIdx) {
        const allocated = running + perUnit * quantity;
        const diff = Math.round((discountedTotal - allocated) * 100) / 100;
        perUnit = Math.round((perUnit + diff / quantity) * 100) / 100;
      }
      running += perUnit * quantity;
      result[vid] = [quantity, perUnit, productTitle, variantTitle];
    });

    return result;
  }

  // ── Step 5: Tier info (for progress bar) ──
  private findTierInfo(selectedMap: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }>): {
    totalQty: number;
    applicableTier: BundleTier | null;
    nextTier: BundleTier | null;
  } {
    let totalQty = 0;
    Object.values(selectedMap).forEach(({ quantity }) => { totalQty += quantity; });

    const tiers = this.config.tiers || [];
    if (tiers.length === 0) {
      return { totalQty, applicableTier: null, nextTier: null };
    }

    const sortedTiers = [...tiers].sort((a, b) => a.min_quantity - b.min_quantity);
    const applicableTier = [...sortedTiers].reverse().find(t => totalQty >= t.min_quantity) || null;
    const nextTier = sortedTiers.find(t => totalQty < t.min_quantity) || null;

    return { totalQty, applicableTier, nextTier };
  }
}
