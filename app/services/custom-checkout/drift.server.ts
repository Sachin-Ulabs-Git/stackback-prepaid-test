// Custom-checkout adapter — drift detection (shared by BOTH adapt routes).
//
// Compares the CURRENT plan/bundle config to the BUILT/baked adapter state and
// returns a `changes[]` list + `syncState` for the "changed since the product was
// last built" banner. Covers three categories: source/member variant add-remove-price,
// shipping static-rate add-remove-change, and plan-option add/removal (discount-relevant).
// Pure — both loaders normalize their data into the inputs below and call this.

export type DriftVariant = { label: string; dummyVariantId: string | null; livePrice: string | number | null | undefined };
export type DriftRate = { id: string; name: string; price: number };
export type DriftOption = { label: string; supported: boolean; created: boolean };

export interface AdapterDriftInput {
  /** dummy_product_id present (the adapter has been built). */
  built: boolean;
  /** One per source variant (single) / member (bundle). */
  variants: DriftVariant[];
  /** Dummy product's live variant prices, keyed by dummy variant GID. */
  dummyVariantPrice: Map<string, string>;
  /** eff.mode — "static" | "sync" | "free". Shipping drift only runs for "static". */
  shippingMode: string;
  /** Current effective static rates. */
  effStaticRates: DriftRate[];
  /** Persisted built rate→variant map: rateId → { variantId, name, price }. */
  dummyShippingVariants?: Record<string, { variantId: string | null; name: string; price: number }> | null;
  /** One per plan option (with whether it needs a discount vs has one created). */
  options: DriftOption[];
}

const norm = (v: any) => Number(v ?? 0).toFixed(2);

// Shipping static rates — add / remove / price (static mode only). DB-only: both the
// effective rates and the built snapshot come from the database, no Shopify needed.
// Shared by detectAdapterDrift (live) and detectStructuralDrift (DB-only).
function shippingDrift(
  shippingMode: string,
  effStaticRates: DriftRate[],
  dummyShippingVariants?: Record<string, { variantId: string | null; name: string; price: number }> | null,
): string[] {
  if (shippingMode !== "static") return [];
  const changes: string[] = [];
  const built = (dummyShippingVariants ?? {}) as Record<string, { variantId: string | null; name: string; price: number }>;
  const effById = new Map(effStaticRates.map((r) => [r.id, r]));
  for (const r of effStaticRates) {
    const b = built[r.id];
    if (!b) { changes.push(`New shipping rate: ${r.name}`); continue; }
    if (norm(b.price) !== norm(r.price)) changes.push(`Shipping rate changed: ${r.name} (${b.price} → ${r.price})`);
    else if (!b.variantId) changes.push(`Shipping rate not provisioned: ${r.name}`);
  }
  for (const [id, b] of Object.entries(built)) {
    if (!effById.has(id)) changes.push(`Removed shipping rate: ${b.name}`);
  }
  return changes;
}

// Plan options — add / removal (discount-relevant: the per-option discount is the only
// option-level adapter artifact in the full-price model). DB-only. Shared by both detectors.
function optionDrift(options: DriftOption[]): string[] {
  const changes: string[] = [];
  for (const o of options) {
    if (o.supported && !o.created) changes.push(`New plan option needs a discount: ${o.label}`);
    if (!o.supported && o.created) changes.push(`Stale plan option discount: ${o.label}`);
  }
  return changes;
}

export function detectAdapterDrift(input: AdapterDriftInput): {
  syncState: "not_built" | "in_sync" | "out_of_sync";
  changes: string[];
} {
  const changes: string[] = [];
  if (!input.built) return { syncState: "not_built", changes };

  // 1. Source/member variants — add / remove / price.
  const referenced = new Set<string>();
  for (const v of input.variants) {
    if (!v.dummyVariantId) { changes.push(`New: ${v.label}`); continue; }
    referenced.add(v.dummyVariantId);
    const baked = input.dummyVariantPrice.get(v.dummyVariantId);
    if (baked == null) { changes.push(`Missing variant: ${v.label}`); continue; }
    if (norm(baked) !== norm(v.livePrice)) changes.push(`Price changed: ${v.label} (${baked} → ${v.livePrice})`);
  }
  for (const vid of input.dummyVariantPrice.keys()) {
    if (!referenced.has(vid)) changes.push("Removed (orphan variant in product)");
  }

  // 2. Shipping static rates + 3. plan options (shared, DB-only branches).
  changes.push(...shippingDrift(input.shippingMode, input.effStaticRates, input.dummyShippingVariants));
  changes.push(...optionDrift(input.options));

  return { syncState: changes.length === 0 ? "in_sync" : "out_of_sync", changes };
}

// DB-only drift for the list screen — no live Shopify data. Same shipping + option logic as
// detectAdapterDrift, but the variant branch can only flag source/member rows that have no
// dummy variant yet (price changes & orphan variants require live prices and are left to the
// detail page's full live check). Cheap enough to run per row on the list loader.
export interface StructuralDriftInput {
  built: boolean;
  /** One per source variant (single) / member (bundle); only dummyVariantId presence is used. */
  variants: { label: string; dummyVariantId: string | null }[];
  shippingMode: string;
  effStaticRates: DriftRate[];
  dummyShippingVariants?: Record<string, { variantId: string | null; name: string; price: number }> | null;
  options: DriftOption[];
}

export function detectStructuralDrift(input: StructuralDriftInput): {
  syncState: "not_built" | "in_sync" | "out_of_sync";
  changes: string[];
} {
  const changes: string[] = [];
  if (!input.built) return { syncState: "not_built", changes };

  for (const v of input.variants) {
    if (!v.dummyVariantId) changes.push(`New: ${v.label}`);
  }
  changes.push(...shippingDrift(input.shippingMode, input.effStaticRates, input.dummyShippingVariants));
  changes.push(...optionDrift(input.options));

  return { syncState: changes.length === 0 ? "in_sync" : "out_of_sync", changes };
}
