// Custom-checkout adapter — per (bundle × plan option) subscription discount.
//
// The second of the "two discounts": one Shopify "Amount off products" Basic
// discount per plan option, applied on top of the bundle discount, scoped to
// the bundle's dummy product. Code or automatic per merchant choice. Combines
// with the bundle discount via combinesWith.productDiscounts:true.
//
// Only Basic (percentage / fixed amount) — plan-option discounts don't carry
// a BxGy shape. Functions/cart-transform are off-limits for custom checkout.

import { and, eq } from "drizzle-orm";
import { db } from "../../db.server";
import { bundlePlanOptionTable } from "../../../drizzle/schema";
import { getBundle } from "../../models/Bundle.server";

type Admin = { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> };

export type DiscountMethod = "code" | "automatic";

export interface SubscriptionDiscountOptions {
  name?: string;
  method?: DiscountMethod;
  tierCodes?: string[];   // tiered bundle only: per-tier code, positional (usable-tier order)
}

export interface SubscriptionDiscountPreview {
  type: string;
  supported: boolean;
  label: string;
  mechanism: string;
  summary: string;
  /** Tiered bundles only: the combined (bundle⊕sub) percentage per quantity tier. */
  tiers: Array<{ min_quantity: number; combined: number }>;
}

export interface SubscriptionDiscountResult {
  ok: boolean;
  optionCode?: number;
  code?: string | null;
  title?: string;
  method?: DiscountMethod;
  type?: string;
  discountId?: string;
  userErrors: { field?: string[] | null; message: string }[];
}

// ── Mutations (mirror bundle-discount.server.ts; only Basic + delete used here) ──

const BASIC_CODE_CREATE = `#graphql
  mutation CcSubDiscountBasicCode($input: DiscountCodeBasicInput!) {
    discountCodeBasicCreate(basicCodeDiscount: $input) {
      codeDiscountNode { id }
      userErrors { field message }
    }
  }`;

const CODE_DELETE = `#graphql
  mutation CcSubDiscountCodeDelete($id: ID!) {
    discountCodeDelete(id: $id) {
      deletedCodeDiscountId
      userErrors { field message }
    }
  }`;

const AUTO_DELETE = `#graphql
  mutation CcSubDiscountAutoDelete($id: ID!) {
    discountAutomaticDelete(id: $id) {
      deletedAutomaticDiscountId
      userErrors { field message }
    }
  }`;

const DUMMY_VARIANTS_QUERY = `#graphql
  query CcSubDiscountDummyVariants($id: ID!) {
    product(id: $id) { variants(first: 250) { nodes { id price } } }
  }`;

const COMBINES_WITH = { orderDiscounts: true, productDiscounts: true, shippingDiscounts: true };

function defaultName(bundleCode: number | null | undefined, optionCode: number): string {
  return `SB-BUNDLE-${bundleCode ?? "X"}-OPT-${optionCode}`;
}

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
 * Pure: describe the discount that detection would create for ONE plan option.
 * The created discount BAKES IN the bundle discount (one code, no same-line
 * stacking), so the preview reports the COMBINED value, driven by the bundle's
 * pricing type. Sub discounts are percentage-only (matching applyPlanDiscount).
 */
export function previewSubscriptionDiscount(
  option: { discount?: any },
  bundle?: { bundle_config?: any; bundle_type?: string },
): SubscriptionDiscountPreview {
  const d = option?.discount as any;
  const subPct = Number(d?.value ?? 0);
  if (!d || d.type !== "percentage" || subPct <= 0) {
    return {
      type: "none",
      supported: false,
      label: "No discount",
      mechanism: "(none)",
      summary: "This plan option has no percentage discount configured.",
      tiers: [],
    };
  }

  const cfg = (bundle?.bundle_config ?? {}) as any;
  const bundleType = bundle?.bundle_type ?? "fixed";
  const pricingType = cfg.pricing_type ?? "sum_of_products";
  const combine = (b: number) => Math.round((1 - (1 - b / 100) * (1 - subPct / 100)) * 10000) / 100;

  if (pricingType === "tiered") {
    const tiers = ((Array.isArray(cfg.tiers) ? cfg.tiers : []) as any[])
      .filter((t) => Number(t?.discount_value ?? 0) > 0)
      .map((t) => ({ min_quantity: Number(t.min_quantity ?? 0), combined: combine(Number(t.discount_value ?? 0)) }));
    return {
      type: "tiered",
      supported: tiers.length > 0,
      label: `${tiers.length} tier${tiers.length === 1 ? "" : "s"}`,
      mechanism: "Per-tier codes — bundle + subscription combined",
      summary: tiers.length > 0
        ? `One code per tier, bundle⊕${subPct}% sub combined: ${tiers.map((t) => `≥${t.min_quantity} → ${t.combined}%`).join(", ")}.`
        : "No tiers with a discount configured.",
      tiers,
    };
  }
  if (pricingType === "percentage_off") {
    const c = combine(Number(cfg.percentage_off ?? 0));
    return {
      type: "percentage",
      supported: c > 0,
      label: `${c}% off`,
      mechanism: "Amount off products — Basic (combined)",
      summary: `Bundle ${Number(cfg.percentage_off ?? 0)}% ⊕ subscription ${subPct}% = ${c}% off.`,
      tiers: [],
    };
  }
  if (pricingType === "static") {
    if (bundleType === "mix_and_match") {
      return { type: "static", supported: false, label: "Static (BYOB)", mechanism: "(out of scope)", summary: "BYOB static pricing is out of scope.", tiers: [] };
    }
    return {
      type: "amount",
      supported: true,
      label: "Bundle + sub",
      mechanism: "Amount off products — Basic (combined)",
      summary: `Combined fixed-bundle price with the ${subPct}% subscription discount.`,
      tiers: [],
    };
  }
  if (pricingType === "buy_x_get_y") {
    return {
      type: "buy_x_get_y",
      supported: false,
      label: "Not adaptable",
      mechanism: "(unsupported)",
      summary: "Subscription discounts can't be adapted for Buy X Get Y bundles — a % discount doesn't stack with the Buy X Get Y discount. Remove any existing one.",
      tiers: [],
    };
  }
  // sum_of_products / none → no bundle discount; the subscription % stands alone.
  return {
    type: "percentage",
    supported: subPct > 0,
    label: `${subPct}% off`,
    mechanism: "Amount off products — Basic",
    summary: `Subscription ${subPct}% off (no bundle discount to combine).`,
    tiers: [],
  };
}

function err(message: string): SubscriptionDiscountResult {
  return { ok: false, userErrors: [{ message }] };
}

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
    // non-fatal — proceed to recreate
  }
}

/**
 * Create (idempotently) the subscription discount for ONE plan option.
 * Requires the bundle's dummy product to be built (the discount targets it).
 */
export async function syncSubscriptionDiscount(
  admin: Admin,
  shop: string,
  bundleId: number,
  optionCode: number,
  options?: SubscriptionDiscountOptions,
): Promise<SubscriptionDiscountResult> {
  const bundle = await getBundle(bundleId, shop);
  if (!bundle) return err("Bundle not found.");
  if (!bundle.dummy_product_id) return err("Build the custom checkout product first.");
  const opt = (bundle.options ?? []).find((o: any) => Number(o.optionCode) === Number(optionCode)) as any;
  if (!opt) return err("Plan option not found.");

  const d = opt.discount as any;
  const subPct = Number(d?.value ?? 0);
  // Plan-option (subscription) discounts are percentage-only (see applyPlanDiscount);
  // native applies nothing otherwise, so a combined code would mismatch.
  if (!d || d.type !== "percentage" || subPct <= 0) {
    return err("This plan option has no percentage discount configured.");
  }

  const cfg = (bundle.bundle_config ?? {}) as any;
  const bundleType = (bundle as any).bundle_type ?? "fixed";
  const pricingType = cfg.pricing_type ?? "sum_of_products";

  // Custom checkout can't stack two product discounts on one line, so the per-option
  // subscription discount BAKES IN the bundle discount — multiplicative, bundle first,
  // matching the native flow: final = full × (1−b%/100) × (1−s%/100). One code, both.
  const combinePct = (bundlePct: number): number =>
    Math.round((1 - (1 - bundlePct / 100) * (1 - subPct / 100)) * 10000) / 100;

  // Forced CODE method: an automatic per-option discount would apply to every cart
  // (all options, one-time too). The cart pushes the right code only when this
  // option/tier is selected.
  const baseTitle = (options?.name?.trim() || defaultName(bundle.bundle_code, optionCode));

  // ── Tiered bundle → per-tier COMBINED codes (mirrors bundle-discount tiered) ──
  if (pricingType === "tiered") {
    const tiers = (Array.isArray(cfg.tiers) ? cfg.tiers : []) as any[];
    const usable = tiers.filter((t) => Number(t?.discount_value ?? 0) > 0);
    if (usable.length === 0) return err("Bundle has no tiers with a discount configured.");

    const resolvedCodes = usable.map((_t, i) =>
      (options?.tierCodes?.[i]?.trim()) || `${baseTitle}-T${i + 1}`,
    );
    if (resolvedCodes.some((c) => !c)) return err("Every tier needs a non-empty discount code.");
    const lowered = resolvedCodes.map((c) => c.toLowerCase());
    if (new Set(lowered).size !== lowered.length) return err("Tier discount codes must be unique.");

    await deleteExisting(admin, opt.dummy_discount);

    const createdTiers: Array<{ id: string; code: string; min_quantity: number; discount_type: string; value: number }> = [];
    const rollback = async () => {
      for (const t of createdTiers) {
        try { await admin.graphql(CODE_DELETE, { variables: { id: t.id } }); } catch { /* best-effort */ }
      }
    };

    for (const [i, t] of usable.entries()) {
      const minQty = Number(t.min_quantity ?? 0);
      const combined = combinePct(Number(t.discount_value ?? 0));
      const tierCode = resolvedCodes[i];
      const tierInput = withMethodFields({
        customerGets: {
          value: { percentage: combined / 100 },
          items: { products: { productsToAdd: [bundle.dummy_product_id] } },
        },
        minimumRequirement: { quantity: { greaterThanOrEqualToQuantity: String(minQty) } },
      }, "code", `${baseTitle} (≥${minQty})`, tierCode);
      try {
        const res = await admin.graphql(BASIC_CODE_CREATE, { variables: { input: tierInput } });
        const json: any = await res.json();
        const payload = json?.data?.discountCodeBasicCreate;
        const userErrors = payload?.userErrors ?? [];
        if (userErrors.length > 0) { await rollback(); return { ok: false, optionCode, type: "tiered", method: "code", userErrors }; }
        const id = payload?.codeDiscountNode?.id;
        if (!id) { await rollback(); return err("Tier discount created but no id returned."); }
        createdTiers.push({ id, code: tierCode, min_quantity: minQty, discount_type: "percentage", value: combined });
      } catch (e) {
        await rollback();
        return err(`Failed to create tier discount: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    const createdAt = new Date().toISOString();
    try {
      await db.update(bundlePlanOptionTable)
        .set({ dummy_discount: { type: "tiered", method: "code", createdAt, tiers: createdTiers } as any })
        .where(and(eq(bundlePlanOptionTable.id, opt.id), eq(bundlePlanOptionTable.bundleId, bundleId)));
    } catch (e) {
      await rollback();
      return err(`Created the tier discounts but failed to save them: ${e instanceof Error ? e.message : String(e)}`);
    }
    return { ok: true, optionCode, code: null, title: baseTitle, method: "code", type: "tiered", userErrors: [] };
  }

  // ── Non-tiered → ONE combined code; value shape depends on the bundle pricing type ──
  let valueShape: any;
  let persistType: string;
  let persistValue: number;
  if (pricingType === "percentage_off") {
    const combined = combinePct(Number(cfg.percentage_off ?? 0));
    valueShape = { percentage: combined / 100 };
    persistType = "percentage"; persistValue = combined;
  } else if (pricingType === "static") {
    // BYOB static is out of scope; FIXED static has a fixed subtotal → combined AMOUNT off.
    if (bundleType === "mix_and_match") return err("BYOB static pricing is out of scope.");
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
    const members = (bundle.products ?? []) as any[];
    const subtotal = members.reduce(
      (s, m) => s + (priceByDummyId.get(m.dummy_variant_id) ?? 0) * Number(m.quantity ?? 1), 0,
    );
    const target = Number(cfg.static_price ?? 0);
    // final = static_price × (1−s%/100); amount off the full subtotal = subtotal − final.
    const amount = Math.round((subtotal - target * (1 - subPct / 100)) * 100) / 100;
    if (amount <= 0) return err("Combined discount isn't below the natural subtotal — nothing to discount.");
    valueShape = { discountAmount: { amount: amount.toFixed(2), appliesOnEachItem: false } };
    persistType = "amount"; persistValue = amount;
  } else if (pricingType === "buy_x_get_y") {
    // Subscription discounts CAN'T be adapted for Buy X Get Y bundles: a Basic %
    // (product discount) does not stack with the Buy X Get Y discount on the cart,
    // even when scoped to disjoint (paid-only) variants — verified empirically.
    return err("Subscription discounts can't be adapted for Buy X Get Y bundles.");
  } else {
    // sum_of_products / none → no bundle discount; the subscription % stands alone.
    valueShape = { percentage: subPct / 100 };
    persistType = "percentage"; persistValue = subPct;
  }

  const code = baseTitle;
  const input = withMethodFields({
    customerGets: {
      value: valueShape,
      items: { products: { productsToAdd: [bundle.dummy_product_id] } },
    },
  }, "code", baseTitle, code);

  // Idempotent: remove any existing record (single OR tiered) before creating.
  await deleteExisting(admin, opt.dummy_discount);

  let discountId: string | undefined;
  try {
    const res = await admin.graphql(BASIC_CODE_CREATE, { variables: { input } });
    const json: any = await res.json();
    const payload = json?.data?.discountCodeBasicCreate;
    const userErrors = payload?.userErrors ?? [];
    if (userErrors.length > 0) return { ok: false, optionCode, type: persistType, method: "code", userErrors };
    discountId = payload?.codeDiscountNode?.id;
    if (!discountId) return err("Discount created but no id returned.");
  } catch (e) {
    return err(`Failed to create discount: ${e instanceof Error ? e.message : String(e)}`);
  }

  const createdAt = new Date().toISOString();
  try {
    await db.update(bundlePlanOptionTable)
      .set({
        dummy_discount: {
          id: discountId,
          code,
          title: baseTitle,
          method: "code",
          type: persistType,
          value: persistValue,
          createdAt,
        },
      })
      .where(and(eq(bundlePlanOptionTable.id, opt.id), eq(bundlePlanOptionTable.bundleId, bundleId)));
  } catch (e) {
    return err(`Created the discount but failed to save it: ${e instanceof Error ? e.message : String(e)}`);
  }

  return { ok: true, optionCode, code, title: baseTitle, method: "code", type: persistType, discountId, userErrors: [] };
}

/** Delete one plan option's subscription discount (Shopify + DB). */
export async function deleteSubscriptionDiscount(
  admin: Admin,
  shop: string,
  bundleId: number,
  optionCode: number,
): Promise<SubscriptionDiscountResult> {
  const bundle = await getBundle(bundleId, shop);
  if (!bundle) return err("Bundle not found.");
  const opt = (bundle.options ?? []).find((o: any) => Number(o.optionCode) === Number(optionCode)) as any;
  if (!opt) return err("Plan option not found.");
  const existing = (opt.dummy_discount ?? null) as any;
  const hasAny = !!existing && (existing.id || (existing.type === "tiered" && (existing.tiers ?? []).length > 0));
  if (!hasAny) return { ok: true, optionCode, userErrors: [] };

  // Delete on Shopify (best-effort, tiered-aware: one code per tier).
  await deleteExisting(admin, existing);

  try {
    await db.update(bundlePlanOptionTable)
      .set({ dummy_discount: null })
      .where(and(eq(bundlePlanOptionTable.id, opt.id), eq(bundlePlanOptionTable.bundleId, bundleId)));
  } catch (e) {
    return err(`Deleted on Shopify but failed to clear it locally: ${e instanceof Error ? e.message : String(e)}`);
  }

  return { ok: true, optionCode, userErrors: [] };
}
