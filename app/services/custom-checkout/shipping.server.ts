// Custom-checkout adapter — shared shipping product.
//
// Shipping is charged as a separate cart line (the dummy product is
// requiresShipping:false). ONE shop-level shipping product holds a variant per
// distinct (rate name, price) across all adapted plans' effective static rates
// (+ a $0 "Free Shipping" variant for free-mode plans). Plan price-overrides
// mean the same rate can appear at multiple prices → multiple variants.
//
// Sync strategy: union-recompute. Each call gathers the effective rates of every
// adapted plan (subscribe rows with dummy_product_id set) and productSet-upserts
// the full set by handle — single mutation, no orphans, no clobber. Sync mode is
// skipped (live carrier rates have no fixed list).

import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db.server";
import { settingsTable, subscribeTable, bundleTable } from "../../../drizzle/schema";
import { resolveEffectivePlanShipping } from "../../models/Subscribe.server";

type Admin = { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> };

const SHIPPING_HANDLE = "sb-cc-shipping";
const SHIPPING_OPTION_NAME = "Shipping Rate";

export interface ShippingRate {
  name: string;
  price: number; // major units, shop currency
}

/** Stable key for a (rate name, price) pair. */
export function shippingRateKey(name: string, price: number): string {
  return `${name}::${Number(price).toFixed(2)}`;
}

/** Option value rendered on the variant (unique per name+price). */
function rateOptionValue(name: string, price: number): string {
  return `${name} — ${Number(price).toFixed(2)}`;
}

const PRODUCT_SET_MUTATION = `#graphql
  mutation CcShippingProductSet($input: ProductSetInput!, $identifier: ProductSetIdentifiers, $synchronous: Boolean!) {
    productSet(input: $input, identifier: $identifier, synchronous: $synchronous) {
      product {
        id
        variants(first: 250) {
          nodes { id price selectedOptions { name value } }
        }
      }
      userErrors { field message }
    }
  }`;

const PUBLICATIONS_QUERY = `#graphql
  query CcShippingPublications { publications(first: 50) { edges { node { id } } } }`;

const PUBLISH_MUTATION = `#graphql
  mutation CcShippingPublish($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) { userErrors { field message } }
  }`;

export interface SyncShippingResult {
  ok: boolean;
  productId?: string;
  /** Map: `${name}::${price}` → variant GID, for every rate in the product. */
  variantByRateKey: Record<string, string>;
  error?: string;
}

/**
 * Recompute the shared shipping product from the union of every adapted plan's
 * effective static/free rates. Returns the (rate→variant) map so callers can
 * resolve a specific plan's rate variants.
 */
export async function syncShippingProduct(admin: Admin, shop: string): Promise<SyncShippingResult> {
  // 1. Shop shipping config + all adapted plans.
  const [settingsRow] = await db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
  const shopRules = (settingsRow?.shipping_rules as any) ?? {};
  const shopSync = (settingsRow?.shipping_sync as any) ?? null;

  // All non-deleted plans + bundles so the Settings build covers every adapter's
  // effective static rates (incl. plan/bundle price overrides).
  const [allPlans, allBundles] = await Promise.all([
    db.select().from(subscribeTable)
      .where(and(eq(subscribeTable.shop, shop), isNull(subscribeTable.deletedAt))),
    db.select().from(bundleTable)
      .where(and(eq(bundleTable.shop, shop), isNull(bundleTable.deletedAt))),
  ]);

  // 2. Union of (name, price) across plans + bundles. resolveEffectivePlanShipping
  // reads `shipping_type` + `shipping_static_overrides`, which exist on both tables.
  const rateByKey = new Map<string, ShippingRate>();
  const collectRates = (row: any) => {
    const eff = resolveEffectivePlanShipping(row, shopRules, shopSync);
    if (eff.mode === "static") {
      for (const r of eff.staticRates) {
        rateByKey.set(shippingRateKey(r.name, r.price), { name: r.name, price: r.price });
      }
    }
    // free → no shipping line (nothing to charge); sync → no fixed rates. Skip both.
  };
  for (const plan of allPlans) collectRates(plan);
  for (const bundle of allBundles) collectRates(bundle);

  const rates = [...rateByKey.values()];
  if (rates.length === 0) {
    // Nothing to charge for (all sync / no rates). Leave the product alone.
    return { ok: true, variantByRateKey: {} };
  }

  // 3. productSet the shared product with the full variant set.
  const variantInputs = rates.map(r => ({
    optionValues: [{ optionName: SHIPPING_OPTION_NAME, name: rateOptionValue(r.name, r.price) }],
    price: r.price.toFixed(2),
    taxable: false,
    inventoryPolicy: "CONTINUE",
    inventoryItem: { requiresShipping: false, tracked: false },
  }));

  let json: any;
  try {
    const res = await admin.graphql(PRODUCT_SET_MUTATION, {
      variables: {
        synchronous: true,
        identifier: { handle: SHIPPING_HANDLE },
        input: {
          title: "Subscription Shipping",
          handle: SHIPPING_HANDLE,
          status: "UNLISTED",
          productType: "Subscription Shipping",
          vendor: "Subscription App",
          productOptions: [{ name: SHIPPING_OPTION_NAME, values: rates.map(r => ({ name: rateOptionValue(r.name, r.price) })) }],
          variants: variantInputs,
        },
      },
    });
    json = await res.json();
  } catch (e) {
    return { ok: false, variantByRateKey: {}, error: e instanceof Error ? e.message : String(e) };
  }

  const userErrors = json?.data?.productSet?.userErrors ?? [];
  if (userErrors.length > 0) {
    return { ok: false, variantByRateKey: {}, error: userErrors.map((e: any) => e.message).join(", ") };
  }

  const product = json?.data?.productSet?.product;
  if (!product?.id) return { ok: false, variantByRateKey: {}, error: "productSet returned no product." };

  // 4. Map variants back to rate keys via the option value.
  const valueToRateKey = new Map<string, string>();
  for (const r of rates) valueToRateKey.set(rateOptionValue(r.name, r.price), shippingRateKey(r.name, r.price));

  const variantByRateKey: Record<string, string> = {};
  for (const node of (product?.variants?.nodes ?? [])) {
    const val = (node.selectedOptions ?? []).find((o: any) => o.name === SHIPPING_OPTION_NAME)?.value;
    const key = val ? valueToRateKey.get(val) : undefined;
    if (key) variantByRateKey[key] = node.id;
  }

  // 5. Publish to all channels so it's purchasable wherever the dummy product is.
  try {
    const pubRes = await admin.graphql(PUBLICATIONS_QUERY);
    const pubJson: any = await pubRes.json();
    const pubIds = (pubJson?.data?.publications?.edges ?? []).map((e: any) => e?.node?.id).filter(Boolean);
    if (pubIds.length > 0) {
      await admin.graphql(PUBLISH_MUTATION, {
        variables: { id: product.id, input: pubIds.map((publicationId: string) => ({ publicationId })) },
      });
    }
  } catch {
    // Publishing failure is non-fatal — the variants exist; surface nothing.
  }

  return { ok: true, productId: product.id, variantByRateKey };
}

const PRODUCT_BY_HANDLE_QUERY = `#graphql
  query CcShippingByHandle {
    products(first: 1, query: "handle:${SHIPPING_HANDLE}") {
      nodes {
        id
        variants(first: 250) { nodes { id price selectedOptions { name value } } }
      }
    }
  }`;

/**
 * Read the existing shared shipping product (by handle). Returns existence + the
 * `${name}::${price}` → variant map, reconstructed from each variant's option
 * value + price. Used by the per-plan build (to map, not create) and the UIs.
 */
export async function getShippingProduct(
  admin: Admin,
): Promise<{ exists: boolean; productId?: string; variantByRateKey: Record<string, string> }> {
  let json: any;
  try {
    const res = await admin.graphql(PRODUCT_BY_HANDLE_QUERY);
    json = await res.json();
  } catch {
    return { exists: false, variantByRateKey: {} };
  }
  const product = json?.data?.products?.nodes?.[0];
  if (!product?.id) return { exists: false, variantByRateKey: {} };

  const sep = " — ";
  const variantByRateKey: Record<string, string> = {};
  for (const node of (product?.variants?.nodes ?? [])) {
    const val = (node.selectedOptions ?? []).find((o: any) => o.name === SHIPPING_OPTION_NAME)?.value ?? "";
    const idx = val.lastIndexOf(sep);
    const name = idx >= 0 ? val.slice(0, idx) : val;
    variantByRateKey[`${name}::${Number(node.price).toFixed(2)}`] = node.id;
  }
  return { exists: true, productId: product.id, variantByRateKey };
}

// ── Rate → shipping-variant enrichment (shared by single-product + bundle) ──

/** An effective static rate, with the shared shipping product's variant resolved. */
export type EnrichedShippingRate = { id: string; name: string; price: number; conditions?: any; variantId: string | null };
/** Persisted per-rate map: rate.id → { variantId, name, price }. */
export type DummyShippingVariants = Record<string, { variantId: string | null; name: string; price: number }>;

/**
 * BUILD-time: map each effective static rate to the shared shipping product's variant
 * (one Shopify read). Returns the enriched rates (for the metaobject) AND the rate.id-keyed
 * map (for persistence). Used by both `sync.server` (single) and `bundle-sync` (bundle).
 */
export async function mapRatesToShippingVariants(
  admin: Admin,
  staticRates: Array<{ id: string; name: string; price: number; conditions?: any }>,
): Promise<{ enrichedRates: EnrichedShippingRate[]; map: DummyShippingVariants }> {
  const ship = await getShippingProduct(admin);
  const map: DummyShippingVariants = {};
  const enrichedRates = staticRates.map((r) => {
    const variantId = ship.variantByRateKey[shippingRateKey(r.name, r.price)] ?? null;
    map[r.id] = { variantId, name: r.name, price: r.price };
    return { ...r, variantId };
  });
  return { enrichedRates, map };
}

/**
 * SAVE-time: re-attach persisted variantIds to effective rates without a Shopify read,
 * so a plain plan/bundle save doesn't wipe the metaobject's shipping_static_rates variantIds.
 * Used by subscribe-save, bundle-save, and pushBundleToMetaobject.
 */
export function enrichRatesWithPersistedVariants(
  staticRates: Array<{ id: string; name: string; price: number; conditions?: any }>,
  dummyShippingVariants: DummyShippingVariants | null | undefined,
): EnrichedShippingRate[] {
  const map = (dummyShippingVariants ?? {}) as DummyShippingVariants;
  return staticRates.map((r) => ({ ...r, variantId: map[r.id]?.variantId ?? null }));
}
