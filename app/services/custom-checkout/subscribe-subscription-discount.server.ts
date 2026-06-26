// Custom-checkout adapter — per (single-product plan × plan option) subscription discount.
//
// Full-price model: the dummy product variants are FULL price; the per-plan-option
// subscription discount is applied as a separate Shopify "Amount off products" Basic
// CODE discount scoped to the dummy product. Mirrors bundle-subscription-discount,
// but SIMPLER — single product has no bundle discount to combine, so the value is
// just the plan option's percentage (percentage-only, matching applyPlanDiscount).

import { and, eq } from "drizzle-orm";
import { db } from "../../db.server";
import { subscribeTable, subscribePlanOptionTable } from "../../../drizzle/schema";

type Admin = { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> };

export type DiscountMethod = "code" | "automatic";

export interface SubscriptionDiscountOptions {
  name?: string;
}

export interface SubscriptionDiscountPreview {
  type: string;
  supported: boolean;
  label: string;
  mechanism: string;
  summary: string;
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

// ── Mutations ──
const BASIC_CODE_CREATE = `#graphql
  mutation CcSubSubDiscountBasicCode($input: DiscountCodeBasicInput!) {
    discountCodeBasicCreate(basicCodeDiscount: $input) {
      codeDiscountNode { id }
      userErrors { field message }
    }
  }`;

const CODE_DELETE = `#graphql
  mutation CcSubSubDiscountCodeDelete($id: ID!) {
    discountCodeDelete(id: $id) {
      deletedCodeDiscountId
      userErrors { field message }
    }
  }`;

const COMBINES_WITH = { orderDiscounts: true, productDiscounts: true, shippingDiscounts: true };

function defaultName(subscribeCode: number | null | undefined, optionCode: number): string {
  return `SB-SUB-${subscribeCode ?? "X"}-OPT-${optionCode}`;
}

function err(message: string): SubscriptionDiscountResult {
  return { ok: false, userErrors: [{ message }] };
}

/** Pure: describe the discount that would be created for ONE plan option. */
export function previewSubscriptionDiscount(option: { discount?: any }): SubscriptionDiscountPreview {
  const d = option?.discount as any;
  const value = Number(d?.value ?? 0);
  if (!d || d.type !== "percentage" || value <= 0) {
    return {
      type: "none",
      supported: false,
      label: "No discount",
      mechanism: "(none)",
      summary: "This plan option has no percentage discount configured.",
    };
  }
  return {
    type: "percentage",
    supported: true,
    label: `${value}% off`,
    mechanism: "Amount off products — Basic",
    summary: `Creates a ${value}% off discount scoped to the plan's dummy product.`,
  };
}

async function loadPlanAndOption(shop: string, subscribeId: number, optionCode: number) {
  const [planRows, optRows] = await Promise.all([
    db.select().from(subscribeTable)
      .where(and(eq(subscribeTable.id, subscribeId), eq(subscribeTable.shop, shop))).limit(1),
    db.select().from(subscribePlanOptionTable)
      .where(and(
        eq(subscribePlanOptionTable.subscribeId, subscribeId),
        eq(subscribePlanOptionTable.optionCode, optionCode),
      )).limit(1),
  ]);
  return { plan: planRows[0], option: optRows[0] };
}

async function deleteExisting(admin: Admin, existing: any): Promise<void> {
  if (!existing?.id) return;
  try { await admin.graphql(CODE_DELETE, { variables: { id: existing.id } }); } catch { /* best-effort */ }
}

/**
 * Create (idempotently) the subscription discount for ONE plan option. Requires the
 * plan's dummy product to be built (the discount targets it). Forced CODE method —
 * an automatic per-option discount would apply to every cart.
 */
export async function syncSubscriptionDiscount(
  admin: Admin,
  shop: string,
  subscribeId: number,
  optionCode: number,
  options?: SubscriptionDiscountOptions,
): Promise<SubscriptionDiscountResult> {
  const { plan, option } = await loadPlanAndOption(shop, subscribeId, optionCode);
  if (!plan) return err("Plan not found.");
  if (!plan.dummy_product_id) return err("Build the custom checkout product first.");
  if (!option) return err("Plan option not found.");

  const d = option.discount as any;
  const subPct = Number(d?.value ?? 0);
  if (!d || d.type !== "percentage" || subPct <= 0) {
    return err("This plan option has no percentage discount configured.");
  }

  const title = (options?.name?.trim() || defaultName(plan.subscribe_code, optionCode));
  const code = title;
  const input = {
    title,
    code,
    startsAt: new Date().toISOString(),
    combinesWith: COMBINES_WITH,
    customerSelection: { all: true },
    customerGets: {
      value: { percentage: subPct / 100 },
      items: { products: { productsToAdd: [plan.dummy_product_id] } },
    },
  };

  await deleteExisting(admin, option.dummy_discount);

  let discountId: string | undefined;
  try {
    const res = await admin.graphql(BASIC_CODE_CREATE, { variables: { input } });
    const json: any = await res.json();
    const payload = json?.data?.discountCodeBasicCreate;
    const userErrors = payload?.userErrors ?? [];
    if (userErrors.length > 0) return { ok: false, optionCode, type: "percentage", method: "code", userErrors };
    discountId = payload?.codeDiscountNode?.id;
    if (!discountId) return err("Discount created but no id returned.");
  } catch (e) {
    return err(`Failed to create discount: ${e instanceof Error ? e.message : String(e)}`);
  }

  const createdAt = new Date().toISOString();
  try {
    await db.update(subscribePlanOptionTable)
      .set({
        dummy_discount: { id: discountId, code, title, method: "code", type: "percentage", value: subPct, createdAt },
      })
      .where(and(
        eq(subscribePlanOptionTable.subscribeId, subscribeId),
        eq(subscribePlanOptionTable.optionCode, optionCode),
      ));
  } catch (e) {
    return err(`Created the discount but failed to save it: ${e instanceof Error ? e.message : String(e)}`);
  }

  return { ok: true, optionCode, code, title, method: "code", type: "percentage", discountId, userErrors: [] };
}

/** Delete one plan option's subscription discount (Shopify + DB). */
export async function deleteSubscriptionDiscount(
  admin: Admin,
  shop: string,
  subscribeId: number,
  optionCode: number,
): Promise<SubscriptionDiscountResult> {
  const { option } = await loadPlanAndOption(shop, subscribeId, optionCode);
  if (!option) return err("Plan option not found.");
  const existing = (option.dummy_discount ?? null) as any;
  if (!existing?.id) return { ok: true, optionCode, userErrors: [] };

  await deleteExisting(admin, existing);

  try {
    await db.update(subscribePlanOptionTable)
      .set({ dummy_discount: null })
      .where(and(
        eq(subscribePlanOptionTable.subscribeId, subscribeId),
        eq(subscribePlanOptionTable.optionCode, optionCode),
      ));
  } catch (e) {
    return err(`Deleted on Shopify but failed to clear it locally: ${e instanceof Error ? e.message : String(e)}`);
  }

  return { ok: true, optionCode, userErrors: [] };
}
