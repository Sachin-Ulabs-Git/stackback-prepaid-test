// Shared types for the custom-checkout adapter (production).
//
// The custom-checkout flow provisions, per single-product subscription plan, a
// dummy Shopify product with ONE FULL-PRICE variant per source product variant
// (single "Product" axis — no per-option grid). The per-plan-option subscription
// discount is applied by a separate Shopify-discount code layer (not baked into
// the price), matching the bundle model. Variants are taxable:false,
// requiresShipping:false; shipping is handled separately, outside the variant.

/** One source product variant → one full-price dummy variant. */
export interface DummyVariantSpec {
  /** Source product variant GID this dummy variant maps back to. Pass-through identity. */
  sourceVariantId: string;
  /** Option value on the "Product" axis (human readable, disambiguated). */
  productLabel: string;
  /** Natural (full) live price for this source variant. Used verbatim. */
  price: string;
}

export interface CreateDummyProductParams {
  /** Product title = plan title. */
  title: string;
  /** Stable handle for idempotent upsert, e.g. `sb-cc-{subscribe_code}`. */
  handle: string;
  /** One full-price spec per source variant. */
  variants: DummyVariantSpec[];
}

/** A variant after creation, with its Shopify GID resolved and identity echoed back. */
export interface CreatedDummyVariant {
  shopifyVariantId: string;
  sourceVariantId: string;
  productLabel: string;
  price: string;
}

export interface DummyProductUserError {
  field?: string[] | null;
  message: string;
}

export interface CreateDummyProductResult {
  ok: boolean;
  productId?: string;
  variants: CreatedDummyVariant[];
  userErrors: DummyProductUserError[];
}

// ===== Sync (orchestrator) result =====

export interface SyncDummyProductResult {
  ok: boolean;
  productId?: string;
  /** products × options. */
  variantCount: number;
  variants: CreatedDummyVariant[];
  userErrors: DummyProductUserError[];
}

// ===== Bundle custom-checkout adapter =====
//
// Unlike single-product, the bundle dummy product is NOT a (product × option)
// grid: it has ONE variant per bundle member, priced at the member's NATURAL
// (full) price. No discount is baked — the bundle + subscription discounts are
// applied by a separate Shopify-discount layer (out of scope here). One option
// axis only ("Product"). Variants are taxable:false, requiresShipping:false.

/** One bundle member → one full-price dummy variant. */
export interface BundleDummyVariantSpec {
  /** bundleProductTable row id this dummy variant maps back to. */
  memberId: number;
  /** Source product variant GID (bundleProductTable.productVariantId). */
  sourceVariantId: string;
  /** Option value on the "Product" axis (human readable, disambiguated). */
  productLabel: string;
  /** Natural (full) live price for this member. Used verbatim. */
  price: string;
}

export interface CreateBundleDummyProductParams {
  /** Product title = bundle title. */
  title: string;
  /** Stable handle for idempotent upsert, e.g. `sb-cc-bundle-{bundle_code}`. */
  handle: string;
  /** One spec per bundle member. */
  variants: BundleDummyVariantSpec[];
}

export interface CreatedBundleDummyVariant {
  shopifyVariantId: string;
  memberId: number;
  sourceVariantId: string;
  productLabel: string;
  price: string;
}

export interface CreateBundleDummyProductResult {
  ok: boolean;
  productId?: string;
  variants: CreatedBundleDummyVariant[];
  userErrors: DummyProductUserError[];
}

export interface SyncBundleDummyProductResult {
  ok: boolean;
  productId?: string;
  /** number of members (= variant count). */
  variantCount: number;
  variants: CreatedBundleDummyVariant[];
  userErrors: DummyProductUserError[];
}
