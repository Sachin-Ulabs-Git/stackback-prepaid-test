// Custom-checkout adapter — per-bundle Shopify discount.
//
// The bundle dummy product has FULL-PRICE variants. This module creates a Shopify
// discount whose shape is chosen by detecting bundle_config.pricing_type, scoped
// to the dummy product / its variants. The merchant picks the method (code vs
// automatic) and the name.
//
//   percentage_off → Amount off products — Basic (percentage)
//   static         → Amount off products — Basic (fixed amount = naturalSubtotal − static_price)
//   buy_x_get_y    → Buy X Get Y (dummy variants of free_products at 100% off)
//   sum_of_products→ none (priced at sum)
//   tiered         → not creatable as a single discount (per-tier codes is a later step)
//
// Discount Functions and cart transform don't run for custom checkout, so we only
// use native admin discount classes (Basic / BxGy) which Gokwik can honor.

import { eq } from "drizzle-orm";
import { db } from "../../db.server";
import { bundleTable } from "../../../drizzle/schema";
import { getBundle } from "../../models/Bundle.server";

type Admin = { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> };

export type DiscountMethod = "code" | "automatic";

export interface BundleDiscountOptions {
  name?: string;          // becomes title always, + code when method === "code"
  method?: DiscountMethod;
  tierCodes?: string[];   // tiered only: per-tier code, positional (aligned to the usable-tier order)
}

export interface BundleDiscountPreview {
  type: string;        // pricing_type
  supported: boolean;  // can we create a code for this type?
  label: string;       // short e.g. "20% off"
  mechanism: string;   // e.g. "Amount off products — Basic", "Buy X Get Y"
  summary: string;     // sentence for the UI
}

export interface BundleDiscountResult {
  ok: boolean;
  code?: string | null;
  title?: string;
  method?: DiscountMethod;
  type?: string;
  discountId?: string;
  userErrors: { field?: string[] | null; message: string }[];
}

// ── Mutations ──

const BASIC_CODE_CREATE = `#graphql
  mutation CcBundleDiscountBasicCode($input: DiscountCodeBasicInput!) {
    discountCodeBasicCreate(basicCodeDiscount: $input) {
      codeDiscountNode { id }
      userErrors { field message }
    }
  }`;

const BXGY_CODE_CREATE = `#graphql
  mutation CcBundleDiscountBxgyCode($input: DiscountCodeBxgyInput!) {
    discountCodeBxgyCreate(bxgyCodeDiscount: $input) {
      codeDiscountNode { id }
      userErrors { field message }
    }
  }`;

const BASIC_AUTO_CREATE = `#graphql
  mutation CcBundleDiscountBasicAuto($input: DiscountAutomaticBasicInput!) {
    discountAutomaticBasicCreate(automaticBasicDiscount: $input) {
      automaticDiscountNode { id }
      userErrors { field message }
    }
  }`;

const BXGY_AUTO_CREATE = `#graphql
  mutation CcBundleDiscountBxgyAuto($input: DiscountAutomaticBxgyInput!) {
    discountAutomaticBxgyCreate(automaticBxgyDiscount: $input) {
      automaticDiscountNode { id }
      userErrors { field message }
    }
  }`;

const CODE_DELETE = `#graphql
  mutation CcBundleDiscountCodeDelete($id: ID!) {
    discountCodeDelete(id: $id) {
      deletedCodeDiscountId
      userErrors { field message }
    }
  }`;

const AUTO_DELETE = `#graphql
  mutation CcBundleDiscountAutoDelete($id: ID!) {
    discountAutomaticDelete(id: $id) {
      deletedAutomaticDiscountId
      userErrors { field message }
    }
  }`;

const DUMMY_VARIANTS_QUERY = `#graphql
  query CcBundleDiscountDummyVariants($id: ID!) {
    product(id: $id) { variants(first: 250) { nodes { id price } } }
  }`;

const COMBINES_WITH = { orderDiscounts: true, productDiscounts: true, shippingDiscounts: true };

function defaultName(bundleCode: number | null | undefined): string {
  return `SB-BUNDLE-${bundleCode ?? "X"}`;
}

function normalizeMethod(m: any): DiscountMethod {
  return m === "automatic" ? "automatic" : "code";
}

/** Compose the per-method common fields onto an input shape. */
function withMethodFields(
  base: Record<string, any>,
  method: DiscountMethod,
  title: string,
  code: string | null,
): Record<string, any> {
  const out: Record<string, any> = {
    ...base,
    title,
    startsAt: new Date().toISOString(),
    combinesWith: COMBINES_WITH,
  };
  if (method === "code") {
    out.code = code;
    out.customerSelection = { all: true };
  }
  return out;
}

/**
 * Pure: describe the discount that detection would create for this bundle.
 * `members` carry live price + quantity (the route loader already has them).
 */
export function previewBundleDiscount(
  bundle: { bundle_config?: any; bundle_type?: string },
  members: Array<{ price?: string | number; quantity?: number }>,
): BundleDiscountPreview {
  const cfg = (bundle.bundle_config ?? {}) as any;
  const bundleType = bundle.bundle_type ?? "fixed";
  const type = cfg.pricing_type ?? "sum_of_products";

  switch (type) {
    case "percentage_off": {
      const pct = Number(cfg.percentage_off ?? 0);
      return {
        type,
        supported: pct > 0,
        label: `${pct}% off`,
        mechanism: "Amount off products — Basic",
        summary: `Creates a ${pct}% off discount scoped to the bundle's dummy product.`,
      };
    }
    case "static": {
      // BYOB static is out of scope — the natural subtotal isn't fixed at adapt time.
      if (bundleType === "mix_and_match") {
        return {
          type,
          supported: false,
          label: "Static (BYOB)",
          mechanism: "(out of scope)",
          summary: "BYOB static pricing is out of scope for custom checkout.",
        };
      }
      const subtotal = members.reduce((s, m) => s + Number(m.price ?? 0) * Number(m.quantity ?? 1), 0);
      const target = Number(cfg.static_price ?? 0);
      const amount = Math.max(0, subtotal - target);
      return {
        type,
        supported: amount > 0,
        label: `${amount.toFixed(2)} off`,
        mechanism: "Amount off products — Basic",
        summary: `Bundle price ${target.toFixed(2)} vs natural subtotal ${subtotal.toFixed(2)} → a ${amount.toFixed(2)}-off discount.`,
      };
    }
    case "buy_x_get_y": {
      const free = (cfg.free_products ?? []).length;
      return {
        type,
        supported: free > 0,
        label: "Buy X get Y",
        mechanism: "Buy X Get Y",
        summary: `Creates a Buy X Get Y discount making ${free} product(s) free.`,
      };
    }
    case "tiered": {
      const tiers = (Array.isArray(cfg.tiers) ? cfg.tiers : []) as any[];
      const rows = tiers
        .filter((t) => Number(t?.discount_value ?? 0) > 0)
        .map((t) => {
          const v = Number(t.discount_value ?? 0);
          const valLabel = t.discount_type === "amount" ? `${v} off` : `${v}% off`;
          return `≥${Number(t.min_quantity ?? 0)} → ${valLabel}`;
        });
      return {
        type,
        supported: rows.length > 0,
        label: `${rows.length} tier${rows.length === 1 ? "" : "s"}`,
        mechanism: "Per-tier codes — Amount off products",
        summary: rows.length > 0
          ? `One discount code per tier: ${rows.join(", ")}.`
          : "No tiers with a discount configured.",
      };
    }
    case "sum_of_products":
    default:
      return {
        type: "sum_of_products",
        supported: false,
        label: "Sum of products",
        mechanism: "(no discount needed)",
        summary: "Priced at the sum of products — no bundle discount needed.",
      };
  }
}

function err(message: string): BundleDiscountResult {
  return { ok: false, userErrors: [{ message }] };
}

/** Delete any existing discount for this bundle (correct mutation per its method). */
async function deleteExisting(admin: Admin, existing: any): Promise<void> {
  if (!existing) return;
  // Tiered: one CODE discount per tier.
  if (existing.type === "tiered") {
    for (const t of (existing.tiers ?? [])) {
      if (!t?.id) continue;
      try { await admin.graphql(CODE_DELETE, { variables: { id: t.id } }); } catch { /* best-effort */ }
    }
    return;
  }
  if (!existing.id) return;
  const mutation = existing.method === "automatic" ? AUTO_DELETE : CODE_DELETE;
  try {
    await admin.graphql(mutation, { variables: { id: existing.id } });
  } catch {
    // non-fatal — we proceed to recreate
  }
}

/**
 * Create (idempotently) the bundle's discount. Deletes any existing one first.
 * Requires the dummy product to be built (the discount targets it).
 */
export async function syncBundleDiscount(
  admin: Admin,
  shop: string,
  bundleId: number,
  options?: BundleDiscountOptions,
): Promise<BundleDiscountResult> {
  const bundle = await getBundle(bundleId, shop);
  if (!bundle) return err("Bundle not found.");
  if (!bundle.dummy_product_id) return err("Build the custom checkout product first.");

  const cfg = (bundle.bundle_config ?? {}) as any;
  const type = cfg.pricing_type ?? "sum_of_products";
  const bundleType = (bundle as any).bundle_type ?? "fixed";
  const members = (bundle.products ?? []) as any[];

  // Custom-checkout one-time bundles put the REAL product variants on the cart line
  // (not the dummy product), so the bundle discount targets those real variants —
  // variant-scoped so sibling variants of the same product aren't discounted. The
  // BxGy case (below) additionally keeps the dummy variants, since subscription BxGy
  // bundles still ride dummy lines.
  const realVariantTargets = members.map((m) => m.productVariantId).filter(Boolean) as string[];

  // BYOB static — out of scope (natural subtotal isn't fixed at adapt time).
  if (type === "static" && bundleType === "mix_and_match") {
    return err("BYOB static pricing is out of scope.");
  }

  // Tiered — multiple per-tier CODE discounts, each gated by a minimum quantity.
  // Forced code method; only the qualifying tier's code is pushed at cart-add.
  if (type === "tiered") {
    if (!bundle.dummy_product_id) return err("Build the custom checkout product first.");
    const tiers = (Array.isArray(cfg.tiers) ? cfg.tiers : []) as any[];
    const usable = tiers.filter((t) => Number(t?.discount_value ?? 0) > 0);
    if (usable.length === 0) return err("Bundle has no tiers with a discount configured.");

    const baseTitle = (options?.name?.trim() || defaultName(bundle.bundle_code));

    // Resolve each tier's code positionally: merchant-supplied code wins, else a
    // unique index-based default (NOT min_quantity — two tiers can share one).
    const resolvedCodes = usable.map((_t, i) =>
      (options?.tierCodes?.[i]?.trim()) || `${baseTitle}-T${i + 1}`,
    );
    // Guard before touching Shopify: every code present and unique (case-insensitive).
    if (resolvedCodes.some((c) => !c)) return err("Every tier needs a non-empty discount code.");
    const lowered = resolvedCodes.map((c) => c.toLowerCase());
    if (new Set(lowered).size !== lowered.length) return err("Tier discount codes must be unique.");

    // Idempotent: remove any existing record (single OR tiered) first.
    await deleteExisting(admin, bundle.dummy_discount);

    const createdTiers: Array<{ id: string; code: string; min_quantity: number; discount_type: string; value: number }> = [];
    const rollback = async () => {
      for (const t of createdTiers) {
        try { await admin.graphql(CODE_DELETE, { variables: { id: t.id } }); } catch { /* best-effort */ }
      }
    };

    for (const [i, t] of usable.entries()) {
      const v = Number(t.discount_value ?? 0);
      const minQty = Number(t.min_quantity ?? 0);
      const tierCode = resolvedCodes[i];
      const tierTitle = `${baseTitle} (≥${minQty})`;
      const value = t.discount_type === "amount"
        ? { discountAmount: { amount: v.toFixed(2), appliesOnEachItem: false } }
        : { percentage: v / 100 };
      const tierInput = withMethodFields({
        customerGets: {
          value,
          items: { products: { productVariantsToAdd: realVariantTargets } },
        },
        minimumRequirement: { quantity: { greaterThanOrEqualToQuantity: String(minQty) } },
      }, "code", tierTitle, tierCode);
      try {
        const res = await admin.graphql(BASIC_CODE_CREATE, { variables: { input: tierInput } });
        const json: any = await res.json();
        const payload = json?.data?.discountCodeBasicCreate;
        const userErrors = payload?.userErrors ?? [];
        if (userErrors.length > 0) { await rollback(); return { ok: false, type, method: "code", userErrors }; }
        const id = payload?.codeDiscountNode?.id;
        if (!id) { await rollback(); return err("Tier discount created but no id returned."); }
        createdTiers.push({ id, code: tierCode, min_quantity: minQty, discount_type: t.discount_type ?? "percentage", value: v });
      } catch (e) {
        await rollback();
        return err(`Failed to create tier discount: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    const createdAt = new Date().toISOString();
    try {
      await db.update(bundleTable)
        .set({ dummy_discount: { type: "tiered", method: "code", createdAt, tiers: createdTiers } as any })
        .where(eq(bundleTable.id, bundleId));
    } catch (e) {
      await rollback();
      return err(`Created the tier discounts but failed to save them: ${e instanceof Error ? e.message : String(e)}`);
    }

    return { ok: true, code: null, title: baseTitle, method: "code", type, userErrors: [] };
  }

  const method = normalizeMethod(options?.method);
  const title = (options?.name?.trim() || defaultName(bundle.bundle_code));
  const code = method === "code" ? title : null;

  // Build the type-specific mutation + input.
  let mutation: string;
  let input: Record<string, any>;
  let isAutomatic = method === "automatic";

  if (type === "percentage_off") {
    const pct = Number(cfg.percentage_off ?? 0);
    if (pct <= 0) return err("Bundle has no percentage configured.");
    mutation = isAutomatic ? BASIC_AUTO_CREATE : BASIC_CODE_CREATE;
    input = withMethodFields({
      customerGets: {
        value: { percentage: pct / 100 },
        items: { products: { productVariantsToAdd: realVariantTargets } },
      },
    }, method, title, code);
  } else if (type === "static") {
    // naturalSubtotal from the dummy product's (full-price) variants.
    const priceByDummyId = new Map<string, number>();
    try {
      const res = await admin.graphql(DUMMY_VARIANTS_QUERY, { variables: { id: bundle.dummy_product_id } });
      const json: any = await res.json();
      for (const n of (json?.data?.product?.variants?.nodes ?? [])) {
        if (n?.id) priceByDummyId.set(n.id, Number(n.price ?? 0));
      }
    } catch (e) {
      return err(`Failed to read dummy variant prices: ${e instanceof Error ? e.message : String(e)}`);
    }
    const subtotal = members.reduce(
      (s, m) => s + (priceByDummyId.get(m.dummy_variant_id) ?? 0) * Number(m.quantity ?? 1),
      0,
    );
    const target = Number(cfg.static_price ?? 0);
    const amount = Math.max(0, subtotal - target);
    if (amount <= 0) return err("Static price isn't below the natural subtotal — nothing to discount.");
    mutation = isAutomatic ? BASIC_AUTO_CREATE : BASIC_CODE_CREATE;
    input = withMethodFields({
      customerGets: {
        value: { discountAmount: { amount: amount.toFixed(2), appliesOnEachItem: false } },
        items: { products: { productVariantsToAdd: realVariantTargets } },
      },
    }, method, title, code);
  } else if (type === "buy_x_get_y") {
    const freeSet = new Set<string>(cfg.free_products ?? []);
    // BxGy bundle discounts are pushed for one-time (real variant lines) AND
    // subscription (dummy variant lines), so each member contributes BOTH its real
    // variant and its dummy variant to the buy/get sets.
    const freeTargets: string[] = [];
    const buyTargets: string[] = [];
    let freeQty = 0;
    let buyQty = 0;
    for (const m of members) {
      const targets = [m.productVariantId, m.dummy_variant_id].filter(Boolean) as string[];
      if (targets.length === 0) continue;
      if (freeSet.has(m.productVariantId)) {
        freeTargets.push(...targets);
        freeQty += Number(m.quantity ?? 1);
      } else {
        buyTargets.push(...targets);
        buyQty += Number(m.quantity ?? 1);
      }
    }
    if (freeTargets.length === 0) return err("Bundle has no free products configured.");
    if (buyTargets.length === 0) return err("Bundle has no paid products to require for the buy condition.");
    mutation = isAutomatic ? BXGY_AUTO_CREATE : BXGY_CODE_CREATE;
    input = withMethodFields({
      customerBuys: {
        value: { quantity: String(buyQty || 1) },
        items: { products: { productVariantsToAdd: buyTargets } },
      },
      customerGets: {
        value: { discountOnQuantity: { quantity: String(freeQty || 1), effect: { percentage: 1.0 } } },
        items: { products: { productVariantsToAdd: freeTargets } },
      },
    }, method, title, code);
  } else {
    return err(
      type === "tiered"
        ? "Tiered pricing needs per-tier codes — not creatable as a single discount yet."
        : "This bundle is priced at the sum of products — no discount needed.",
    );
  }

  // Idempotent: remove any existing discount before creating the new one (using
  // the correct delete mutation for the EXISTING record's method).
  await deleteExisting(admin, bundle.dummy_discount);

  // Create.
  let discountId: string | undefined;
  try {
    const res = await admin.graphql(mutation, { variables: { input } });
    const json: any = await res.json();
    const payload =
      json?.data?.discountCodeBasicCreate ??
      json?.data?.discountCodeBxgyCreate ??
      json?.data?.discountAutomaticBasicCreate ??
      json?.data?.discountAutomaticBxgyCreate;
    const userErrors = payload?.userErrors ?? [];
    if (userErrors.length > 0) return { ok: false, type, method, userErrors };
    discountId = (payload?.codeDiscountNode ?? payload?.automaticDiscountNode)?.id;
    if (!discountId) return err("Discount created but no id returned.");
  } catch (e) {
    return err(`Failed to create discount: ${e instanceof Error ? e.message : String(e)}`);
  }

  // Persist.
  const createdAt = new Date().toISOString();
  try {
    await db.update(bundleTable)
      .set({
        dummy_discount: {
          id: discountId,
          code,
          title,
          method,
          type,
          value: type === "percentage_off" ? Number(cfg.percentage_off ?? 0) : null,
          createdAt,
        },
      })
      .where(eq(bundleTable.id, bundleId));
  } catch (e) {
    return err(`Created the discount but failed to save it: ${e instanceof Error ? e.message : String(e)}`);
  }

  return { ok: true, code, title, method, type, discountId, userErrors: [] };
}

/** Delete the bundle's discount (Shopify + DB). */
export async function deleteBundleDiscount(
  admin: Admin,
  shop: string,
  bundleId: number,
): Promise<BundleDiscountResult> {
  const bundle = await getBundle(bundleId, shop);
  if (!bundle) return err("Bundle not found.");
  const existing = (bundle.dummy_discount ?? null) as any;
  const hasAny = !!existing && (existing.id || (existing.type === "tiered" && (existing.tiers ?? []).length > 0));
  if (!hasAny) return { ok: true, userErrors: [] };

  // Delete on Shopify (best-effort, tiered-aware: one code per tier).
  await deleteExisting(admin, existing);

  try {
    await db.update(bundleTable).set({ dummy_discount: null }).where(eq(bundleTable.id, bundleId));
  } catch (e) {
    return err(`Deleted on Shopify but failed to clear it locally: ${e instanceof Error ? e.message : String(e)}`);
  }

  return { ok: true, userErrors: [] };
}
