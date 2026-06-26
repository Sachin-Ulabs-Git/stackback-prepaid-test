// Custom-checkout adapter — full-price variant spec builder (the "input builder").
//
// Pure, synchronous. Given a plan's source variants (with live price + titles),
// produces ONE FULL-PRICE DummyVariantSpec per source variant — single "Product"
// axis, NO per-option grid, NO discount baked. The per-plan-option subscription
// discount is applied by a separate Shopify-discount code layer (bundle model).

import type { DummyVariantSpec } from "./types";

export interface LiveSourceVariant {
  /** Source product variant GID. */
  id: string;
  /** Variant title, e.g. "330ml". */
  title: string;
  /** Live variant price (string, major units). */
  price: string;
  /** Parent product title, e.g. "Amla Kombucha". */
  productTitle: string;
}

export interface PlanOptionLite {
  optionCode: number | string;
  title: string;
  /** { type: "percentage", value: number } | null. */
  discount: any;
}

/** Build unique axis labels keyed by an id, disambiguating collisions with a suffix. */
function uniqueLabeler(): (id: string, base: string) => string {
  const idToLabel = new Map<string, string>();
  const used = new Set<string>();
  return (id: string, base: string): string => {
    const existing = idToLabel.get(id);
    if (existing) return existing;
    let label = base;
    let n = 2;
    while (used.has(label)) label = `${base} (${n++})`;
    used.add(label);
    idToLabel.set(id, label);
    return label;
  };
}

/**
 * Build one full-price spec per source variant (single "Product" axis). Each
 * spec's price is the live source variant price, unmodified — the subscription
 * discount is applied as a separate Shopify discount code.
 */
export function buildVariantSpecs(liveVariants: LiveSourceVariant[]): DummyVariantSpec[] {
  const productLabelFor = uniqueLabeler();
  return liveVariants.map((v) => {
    const base = `${v.productTitle} - ${v.title}`.trim().replace(/^-\s*/, "");
    return {
      sourceVariantId: v.id,
      productLabel: productLabelFor(v.id, base || v.id),
      price: String(parseFloat(v.price) || 0),
    };
  });
}
