// Custom-checkout adapter — orchestrator.
//
// Loads a plan's data, computes the (product × option) grid, and creates the
// dummy product. Fast path: parallel DB reads + one batched Shopify read + one
// productSet write. No per-cell IO.
//
// Does NOT yet: publish to channels or sync the metaobject — those are the next
// steps and will be chained in here once written.

import { and, eq } from "drizzle-orm";
import { db } from "../../db.server";
import {
  subscribeTable,
  subscribeProductTable,
  subscribePlanOptionTable,
  settingsTable,
} from "../../../drizzle/schema";
import { resolveEffectivePlanShipping } from "../../models/Subscribe.server";
import { buildVariantSpecs, type LiveSourceVariant } from "./grid.server";
import { createDummyProduct } from "./product.server";
import { getShippingProduct, shippingRateKey, mapRatesToShippingVariants } from "./shipping.server";
import { syncDummyVariantsToMetaobject, syncShippingVariantsToMetaobject } from "../subscribe-metaobject.server";
import type { SyncDummyProductResult } from "./types";

// Shopify default per-product variant cap. Grids larger than this need sharding
// (a later decision) — for now we refuse rather than fail mid-mutation.
const VARIANT_CEILING = 100;

const SOURCE_VARIANTS_QUERY = `#graphql
  query CustomCheckoutSourceVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id
        title
        price
        product { title }
      }
    }
  }`;

function err(variantCount: number, message: string): SyncDummyProductResult {
  return { ok: false, variantCount, variants: [], userErrors: [{ message }] };
}

/**
 * Build + create the dummy product for a single-product subscription plan.
 */
export async function syncDummyProduct(
  admin: { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> },
  shop: string,
  planId: number,
): Promise<SyncDummyProductResult> {
  // 1. Parallel DB reads.
  const [planRows, sourceRows, optionRows] = await Promise.all([
    db.select().from(subscribeTable)
      .where(and(eq(subscribeTable.id, planId), eq(subscribeTable.shop, shop)))
      .limit(1),
    db.select().from(subscribeProductTable)
      .where(eq(subscribeProductTable.subscribeId, planId)),
    db.select().from(subscribePlanOptionTable)
      .where(eq(subscribePlanOptionTable.subscribeId, planId)),
  ]);

  const plan = planRows[0];
  if (!plan) return err(0, "Plan not found.");
  if (sourceRows.length === 0) return err(0, "Add at least one product variant to the plan first.");
  if (optionRows.length === 0) return err(0, "Add at least one plan option first.");

  // 1b. Shipping gate — resolve the plan's effective shipping mode up front.
  // Sync (live carrier rates) can't be pre-baked → block the whole build.
  // Static needs the shared shipping product to already exist (built from Settings).
  const [settingsRow] = await db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
  const shopRules = (settingsRow?.shipping_rules as any) ?? {};
  const shopSync = (settingsRow?.shipping_sync as any) ?? null;
  const eff = resolveEffectivePlanShipping(plan as any, shopRules, shopSync);
  if (eff.mode === "sync") {
    return err(0, "Custom checkout doesn't support live (sync) shipping. Set this plan's shipping to static or free.");
  }
  if (eff.mode === "static" && eff.staticRates.length > 0) {
    const ship = await getShippingProduct(admin);
    if (!ship.exists) {
      return err(0, "Configure shipping for custom checkout in Settings first.");
    }
    const missing = eff.staticRates.filter((r: any) => !ship.variantByRateKey[shippingRateKey(r.name, r.price)]);
    if (missing.length > 0) {
      return err(0, "Shipping is out of date — re-adapt shipping in Settings.");
    }
  }

  // 2. One batched Shopify read for live title + price.
  const ids = sourceRows.map(r => r.productVariantId).filter(Boolean) as string[];
  let nodesJson: any;
  try {
    const res = await admin.graphql(SOURCE_VARIANTS_QUERY, { variables: { ids } });
    nodesJson = await res.json();
  } catch (e) {
    return err(0, `Failed to fetch source variants: ${e instanceof Error ? e.message : String(e)}`);
  }

  const liveVariants: LiveSourceVariant[] = (nodesJson?.data?.nodes ?? [])
    .filter((n: any) => n && n.id)
    .map((n: any) => ({
      id: n.id,
      title: n.title ?? "",
      price: n.price ?? "0",
      productTitle: n.product?.title ?? "",
    }));
  if (liveVariants.length === 0) return err(0, "Could not resolve any source variants from Shopify.");

  // 4. Build one full-price spec per source variant (pure). The per-option
  // subscription discount is a separate Shopify discount code (not baked here).
  const specs = buildVariantSpecs(liveVariants);
  const count = specs.length;

  // 5. Ceiling guard — refuse before attempting the mutation.
  if (count > VARIANT_CEILING) {
    return err(count, `Variant count (${count}) exceeds Shopify's ${VARIANT_CEILING}-variant cap.`);
  }

  // 6. Stable handle for idempotent upsert.
  const handle = `sb-cc-${plan.subscribe_code}`;

  // 7. Create (or update) the dummy product.
  const result = await createDummyProduct(admin, {
    title: plan.title,
    handle,
    variants: specs,
  });

  if (!result.ok) {
    return {
      ok: false,
      productId: result.productId,
      variantCount: count,
      variants: result.variants,
      userErrors: result.userErrors,
    };
  }

  // 8. Persist: product GID on the plan, one full-price dummy variant GID per source row.
  try {
    await db.update(subscribeTable)
      .set({ dummy_product_id: result.productId ?? null })
      .where(eq(subscribeTable.id, planId));

    for (const v of result.variants) {
      await db.update(subscribeProductTable)
        .set({ dummy_variant_id: v.shopifyVariantId })
        .where(and(
          eq(subscribeProductTable.subscribeId, planId),
          eq(subscribeProductTable.productVariantId, v.sourceVariantId),
        ));
    }
  } catch (e) {
    return err(count, `Built the product but failed to save it: ${e instanceof Error ? e.message : String(e)}`);
  }

  // 9. Project the dummy variant map into the subscribe metaobject (storefront read path).
  try {
    const metaResult = await syncDummyVariantsToMetaobject(admin, shop, planId);
    if (!metaResult.success) {
      return err(count, `Built + saved, but metaobject sync failed: ${metaResult.error ?? "unknown error"}`);
    }
  } catch (e) {
    return err(count, `Built + saved, but metaobject sync failed: ${e instanceof Error ? e.message : String(e)}`);
  }

  // 10. Shipping (static mode only): MAP this plan's rates to the existing shared
  // shipping product's variants (built from Settings — not created here), persist
  // the per-plan map, and enrich the metaobject's shipping_static_rates.
  // free → no shipping line; sync was blocked at step 1b.
  try {
    if (eff.mode === "static" && eff.staticRates.length > 0) {
      // Shared with the bundle build: map each rate to the shared shipping product's variant.
      const { enrichedRates, map } = await mapRatesToShippingVariants(admin, eff.staticRates);
      await db.update(subscribeTable)
        .set({ dummy_shipping_variants: map })
        .where(eq(subscribeTable.id, planId));
      const shipMeta = await syncShippingVariantsToMetaobject(admin, shop, planId, enrichedRates);
      if (!shipMeta.success) {
        return err(count, `Built + saved, but shipping metaobject sync failed: ${shipMeta.error ?? "unknown error"}`);
      }
    }
  } catch (e) {
    return err(count, `Built + saved, but shipping mapping failed: ${e instanceof Error ? e.message : String(e)}`);
  }

  return {
    ok: true,
    productId: result.productId,
    variantCount: count,
    variants: result.variants,
    userErrors: result.userErrors,
  };
}
