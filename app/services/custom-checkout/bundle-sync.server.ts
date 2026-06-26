// Custom-checkout adapter — bundle dummy product orchestrator.
//
// Builds, per bundle, ONE dummy Shopify product whose variants are the bundle's
// members at their NATURAL (full) price. No discount is baked into the variant —
// the bundle + subscription discounts are applied by a separate Shopify-discount
// layer (out of scope here). Mirrors sync.server.ts (single-product) but without
// the (product × option) grid: one variant per member, single "Product" axis.
//
// Does NOT publish to channels — like the single-product flow, the dummy product
// starts unpublished and the detail route's channels action handles publishing.

import { and, eq } from "drizzle-orm";
import { db } from "../../db.server";
import { bundleProductTable, bundleTable, settingsTable } from "../../../drizzle/schema";
import { getBundle } from "../../models/Bundle.server";
import { resolveEffectivePlanShipping } from "../../models/Subscribe.server";
import { createBundleDummyProduct } from "./product.server";
import { getShippingProduct, shippingRateKey, mapRatesToShippingVariants } from "./shipping.server";
import type { BundleDummyVariantSpec, SyncBundleDummyProductResult } from "./types";

const SOURCE_VARIANTS_QUERY = `#graphql
  query BundleCustomCheckoutSourceVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id
        title
        price
        product { title }
      }
    }
  }`;

function err(variantCount: number, message: string): SyncBundleDummyProductResult {
  return { ok: false, variantCount, variants: [], userErrors: [{ message }] };
}

/**
 * Build + create the full-price dummy product for a bundle.
 */
export async function syncBundleDummyProduct(
  admin: { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> },
  shop: string,
  bundleId: number,
): Promise<SyncBundleDummyProductResult> {
  // 1. Load bundle + members.
  const bundle = await getBundle(bundleId, shop);
  if (!bundle) return err(0, "Bundle not found.");
  const members = bundle.products ?? [];
  if (members.length === 0) return err(0, "Add at least one product to the bundle first.");

  // 1b. Shipping gate — same policy as single-product. Sync can't be pre-baked;
  // static needs the shared shipping product (built from Settings) to exist + cover the rates.
  const [settingsRow] = await db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
  const shopRules = (settingsRow?.shipping_rules as any) ?? {};
  const shopSync = (settingsRow?.shipping_sync as any) ?? null;
  const eff = resolveEffectivePlanShipping(bundle as any, shopRules, shopSync);
  if (eff.mode === "sync") {
    return err(0, "Custom checkout doesn't support live (sync) shipping. Set this bundle's shipping to static or free.");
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

  // 2. One batched Shopify read for live title + natural price.
  const ids = members.map((m: any) => m.productVariantId).filter(Boolean) as string[];
  let nodesJson: any;
  try {
    const res = await admin.graphql(SOURCE_VARIANTS_QUERY, { variables: { ids } });
    nodesJson = await res.json();
  } catch (e) {
    return err(0, `Failed to fetch member variants: ${e instanceof Error ? e.message : String(e)}`);
  }
  const liveById = new Map<string, { title: string; price: string; productTitle: string }>();
  for (const n of (nodesJson?.data?.nodes ?? [])) {
    if (n?.id) {
      liveById.set(n.id, { title: n.title ?? "", price: n.price ?? "0", productTitle: n.product?.title ?? "" });
    }
  }
  if (liveById.size === 0) return err(0, "Could not resolve any bundle member variants from Shopify.");

  // 3. One spec per member at natural price, with unique "Product" axis labels.
  const seenLabels = new Map<string, number>();
  const specs: BundleDummyVariantSpec[] = [];
  for (const m of members as any[]) {
    const live = liveById.get(m.productVariantId);
    if (!live) continue; // member variant not resolvable (e.g. deleted) — skip
    const base =
      live.title && live.title !== "Default Title"
        ? `${live.productTitle} - ${live.title}`
        : live.productTitle || `Product ${m.id}`;
    const n = seenLabels.get(base) ?? 0;
    seenLabels.set(base, n + 1);
    const productLabel = n === 0 ? base : `${base} (${n + 1})`;
    specs.push({
      memberId: m.id,
      sourceVariantId: m.productVariantId,
      productLabel,
      price: String(live.price),
    });
  }
  if (specs.length === 0) return err(0, "Could not resolve any bundle member variants from Shopify.");

  // 4. Create (or idempotently update) the dummy product.
  const handle = `sb-cc-bundle-${bundle.bundle_code}`;
  const result = await createBundleDummyProduct(admin, { title: bundle.title, handle, variants: specs });
  if (!result.ok) {
    return {
      ok: false,
      productId: result.productId,
      variantCount: specs.length,
      variants: result.variants,
      userErrors: result.userErrors,
    };
  }

  // 5. Persist: product GID on the bundle, variant GID on each member row.
  try {
    await db.update(bundleTable)
      .set({ dummy_product_id: result.productId ?? null })
      .where(eq(bundleTable.id, bundleId));
    for (const v of result.variants) {
      await db.update(bundleProductTable)
        .set({ dummy_variant_id: v.shopifyVariantId })
        .where(and(
          eq(bundleProductTable.id, v.memberId),
          eq(bundleProductTable.bundleId, bundleId),
        ));
    }
  } catch (e) {
    return err(specs.length, `Built the product but failed to save it: ${e instanceof Error ? e.message : String(e)}`);
  }

  // 6. Shipping (static mode only): map this bundle's rates to the shared shipping
  // product's variants and persist the map (same as single-product). The metaobject's
  // shipping_static_rates is enriched from this map by pushBundleToMetaobject.
  try {
    if (eff.mode === "static" && eff.staticRates.length > 0) {
      const { map } = await mapRatesToShippingVariants(admin, eff.staticRates);
      await db.update(bundleTable)
        .set({ dummy_shipping_variants: map })
        .where(eq(bundleTable.id, bundleId));
    }
  } catch (e) {
    return err(specs.length, `Built + saved, but shipping mapping failed: ${e instanceof Error ? e.message : String(e)}`);
  }

  return {
    ok: true,
    productId: result.productId,
    variantCount: specs.length,
    variants: result.variants,
    userErrors: result.userErrors,
  };
}
