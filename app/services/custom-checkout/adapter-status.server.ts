// Custom-checkout adapter — per-configuration STATUS for the admin ops inspector.
//
// Read-only. For one subscribe plan / bundle, reports whether the adapter's real
// Shopify objects (the sb-cc-{code} full-price dummy product, its per-variant dummy
// variants, the native discount codes, the shared shipping variants) EXIST and match
// the DB. Reuses the shared detectAdapterDrift engine for price/structural drift and
// layers explicit Shopify existence checks on top (deleted product / deleted or
// inactive discount). Does NOT touch the merchant adapt routes.

import { and, eq } from "drizzle-orm";
import { db } from "../../db.server";
import {
  subscribeTable,
  subscribeProductTable,
  subscribePlanOptionTable,
  settingsTable,
} from "../../../drizzle/schema";
import { getBundle } from "../../models/Bundle.server";
import { resolveEffectivePlanShipping } from "../../models/Subscribe.server";
import { getShippingProduct, shippingRateKey } from "./shipping.server";
import { detectAdapterDrift, type DriftRate } from "./drift.server";
import { previewSubscriptionDiscount as previewSubSub } from "./subscribe-subscription-discount.server";
import { previewSubscriptionDiscount as previewBundleSub } from "./bundle-subscription-discount.server";

type Admin = { graphql: (query: string, opts?: { variables?: any }) => Promise<Response> };

// ── Types ──
export type AdapterArtifactStatus = "ok" | "drift" | "missing" | "inactive" | "off" | "na";

export interface AdapterArtifact {
  label: string;
  kind: "flag" | "product" | "variant" | "discount" | "shipping";
  status: AdapterArtifactStatus;
  detail?: string;
}

export interface AdapterStatus {
  kind: "subscribe" | "bundle";
  id: number;
  code: number | null;
  title: string;
  enabled: boolean; // custom_checkout_active
  built: boolean; // dummy_product_id present
  rollup: "not_enabled" | "not_built" | "broken" | "out_of_sync" | "in_sync";
  artifacts: AdapterArtifact[];
  changes: string[]; // detectAdapterDrift changes
  checkedAt: string;
  error?: string;
}

// ── GraphQL ──
const SOURCE_VARIANTS_QUERY = `#graphql
  query AdapterStatusSourceVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant { id title price product { title } }
    }
  }`;

const DUMMY_PRODUCT_QUERY = `#graphql
  query AdapterStatusDummyProduct($id: ID!) {
    product(id: $id) { id status variants(first: 250) { nodes { id price } } }
  }`;

const DISCOUNT_NODES_QUERY = `#graphql
  query AdapterStatusDiscounts($ids: [ID!]!) {
    nodes(ids: $ids) {
      id
      __typename
      ... on DiscountCodeNode { codeDiscount { __typename
        ... on DiscountCodeBasic { status }
        ... on DiscountCodeBxgy { status }
      } }
      ... on DiscountAutomaticNode { automaticDiscount { __typename
        ... on DiscountAutomaticBasic { status }
        ... on DiscountAutomaticBxgy { status }
      } }
    }
  }`;

// ── Normalized gather (shared shape for subscribe + bundle) ──
interface Gathered {
  title: string;
  code: number | null;
  enabled: boolean;
  built: boolean;
  productId: string | null;
  // one per source variant / member
  variants: { label: string; sourceVariantId: string; dummyVariantId: string | null; livePrice: string | number | null | undefined }[];
  shippingMode: string;
  effStaticRates: DriftRate[];
  dummyShippingVariants: any;
  // for detectAdapterDrift option branch
  driftOptions: { label: string; supported: boolean; created: boolean }[];
  // for existence verification (per-option + bundle-level)
  discountChecks: { label: string; gid: string | null; supported: boolean; created: boolean }[];
}

function gidsFromDiscountRecord(rec: any): string[] {
  if (!rec) return [];
  const out: string[] = [];
  if (rec.id) out.push(rec.id);
  if (Array.isArray(rec.tiers)) for (const t of rec.tiers) if (t?.id) out.push(t.id);
  return out;
}

async function gatherSubscribe(admin: Admin, shop: string, id: number): Promise<Gathered | null> {
  const [planRows, sourceRows, optionRows, settingsRows] = await Promise.all([
    db.select().from(subscribeTable).where(and(eq(subscribeTable.id, id), eq(subscribeTable.shop, shop))).limit(1),
    db.select().from(subscribeProductTable).where(eq(subscribeProductTable.subscribeId, id)),
    db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.subscribeId, id)),
    db.select({ shipping_rules: settingsTable.shipping_rules, shipping_sync: settingsTable.shipping_sync }).from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1),
  ]);
  const plan = planRows[0];
  if (!plan) return null;

  const live = await fetchSourceVariants(admin, sourceRows.map((r) => r.productVariantId).filter(Boolean) as string[]);
  const labelFor = (vid: string) => {
    const p = live.get(vid);
    return p ? `${p.productTitle}${p.variantTitle && p.variantTitle !== "Default Title" ? ` — ${p.variantTitle}` : ""}` : vid;
  };
  const eff = resolveEffectivePlanShipping(plan as any, (settingsRows[0]?.shipping_rules as any) ?? {}, (settingsRows[0]?.shipping_sync as any) ?? null);

  return {
    title: plan.internal_title || plan.title || `Plan ${plan.id}`,
    code: plan.subscribe_code,
    enabled: (plan as any).custom_checkout_active ?? true,
    built: !!plan.dummy_product_id,
    productId: plan.dummy_product_id ?? null,
    variants: sourceRows.map((r) => ({ label: labelFor(r.productVariantId), sourceVariantId: r.productVariantId, dummyVariantId: r.dummy_variant_id ?? null, livePrice: live.get(r.productVariantId)?.price })),
    shippingMode: eff.mode,
    effStaticRates: eff.staticRates as any,
    dummyShippingVariants: (plan as any).dummy_shipping_variants,
    driftOptions: optionRows.map((o) => ({ label: o.title ?? `Option ${o.optionCode}`, supported: previewSubSub(o).supported, created: !!(o.dummy_discount as any)?.id })),
    discountChecks: optionRows.map((o) => ({ label: o.title ?? `Option ${o.optionCode}`, gid: (o.dummy_discount as any)?.id ?? null, supported: previewSubSub(o).supported, created: !!(o.dummy_discount as any)?.id })),
  };
}

async function gatherBundle(admin: Admin, shop: string, id: number): Promise<Gathered | null> {
  const bundle = await getBundle(id, shop);
  if (!bundle) return null;
  const members = (bundle.products ?? []) as any[];
  const options = (bundle.options ?? []) as any[];

  const [settingsRows] = await db.select({ shipping_rules: settingsTable.shipping_rules, shipping_sync: settingsTable.shipping_sync }).from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
  const live = await fetchSourceVariants(admin, members.map((m) => m.productVariantId).filter(Boolean) as string[]);
  const memberLabel = (m: any) => {
    const p = live.get(m.productVariantId);
    return p ? `${p.productTitle}${p.variantTitle && p.variantTitle !== "Default Title" ? ` — ${p.variantTitle}` : ""}` : m.productVariantId;
  };
  const eff = resolveEffectivePlanShipping(bundle as any, (settingsRows?.shipping_rules as any) ?? {}, (settingsRows?.shipping_sync as any) ?? null);

  // Per-option discount checks + the bundle-level discount (may be tiered → multiple gids).
  const discountChecks: Gathered["discountChecks"] = options.map((o) => {
    const ex = (o.dummy_discount ?? null) as any;
    return { label: o.title ?? `Option ${o.optionCode}`, gid: ex?.id ?? null, supported: previewBundleSub(o, bundle).supported, created: !!ex && (ex.id || ex.type === "tiered") };
  });
  const bundleDiscount = (bundle.dummy_discount ?? null) as any;
  for (const gid of gidsFromDiscountRecord(bundleDiscount)) {
    discountChecks.push({ label: `Bundle discount${bundleDiscount?.type ? ` (${bundleDiscount.type})` : ""}`, gid, supported: true, created: true });
  }

  return {
    title: bundle.internal_title || bundle.title || `Bundle ${bundle.id}`,
    code: bundle.bundle_code,
    enabled: (bundle as any).custom_checkout_active ?? true,
    built: !!bundle.dummy_product_id,
    productId: bundle.dummy_product_id ?? null,
    variants: members.map((m) => ({ label: memberLabel(m), sourceVariantId: m.productVariantId, dummyVariantId: m.dummy_variant_id ?? null, livePrice: live.get(m.productVariantId)?.price })),
    shippingMode: eff.mode,
    effStaticRates: eff.staticRates as any,
    dummyShippingVariants: (bundle as any).dummy_shipping_variants,
    driftOptions: options.map((o) => { const ex = (o.dummy_discount ?? null) as any; return { label: o.title ?? `Option ${o.optionCode}`, supported: previewBundleSub(o, bundle).supported, created: !!ex && (ex.id || ex.type === "tiered") }; }),
    discountChecks,
  };
}

async function fetchSourceVariants(admin: Admin, ids: string[]): Promise<Map<string, { productTitle: string; variantTitle: string; price: string }>> {
  const map = new Map<string, { productTitle: string; variantTitle: string; price: string }>();
  if (!ids.length) return map;
  try {
    const res = await admin.graphql(SOURCE_VARIANTS_QUERY, { variables: { ids } });
    const data: any = await res.json();
    for (const n of data?.data?.nodes ?? []) {
      if (n?.id) map.set(n.id, { productTitle: n.product?.title ?? "(unknown product)", variantTitle: n.title ?? "", price: n.price ?? "0" });
    }
  } catch { /* leave empty → drift will flag */ }
  return map;
}

// ── Main entry ──
export async function checkConfigAdapter(admin: Admin, shop: string, kind: "subscribe" | "bundle", id: number): Promise<AdapterStatus> {
  const checkedAt = new Date().toISOString();
  const base = { kind, id, code: null as number | null, title: kind === "bundle" ? `Bundle ${id}` : `Plan ${id}`, enabled: true, built: false };

  try {
    const g = kind === "subscribe" ? await gatherSubscribe(admin, shop, id) : await gatherBundle(admin, shop, id);
    if (!g) {
      return { ...base, rollup: "not_built", artifacts: [], changes: [], checkedAt, error: "Configuration not found" };
    }

    base.code = g.code;
    base.title = g.title;
    base.enabled = g.enabled;
    base.built = g.built;

    const artifacts: AdapterArtifact[] = [];
    artifacts.push({ label: "Custom checkout active", kind: "flag", status: g.enabled ? "ok" : "off", detail: g.enabled ? "on" : "off (storefront uses normal checkout)" });

    // Not built → nothing to verify against Shopify.
    if (!g.built || !g.productId) {
      return { ...base, rollup: g.enabled ? "not_built" : "not_enabled", artifacts, changes: [], checkedAt };
    }

    // 1. Dummy product existence + its live variant prices.
    let productExists = false;
    const dummyVariantPrice = new Map<string, string>();
    try {
      const res = await admin.graphql(DUMMY_PRODUCT_QUERY, { variables: { id: g.productId } });
      const data: any = await res.json();
      const prod = data?.data?.product;
      if (prod?.id) {
        productExists = true;
        for (const n of prod.variants?.nodes ?? []) if (n?.id) dummyVariantPrice.set(n.id, n.price ?? "0");
      }
    } catch { /* productExists stays false */ }
    artifacts.push({ label: "Dummy product", kind: "product", status: productExists ? "ok" : "missing", detail: productExists ? g.productId : `not found in Shopify (${g.productId})` });

    // 2. Discount existence + active status (batched).
    const gids = Array.from(new Set(g.discountChecks.map((d) => d.gid).filter((x): x is string => !!x)));
    const discountStatusByGid = new Map<string, string | null>(); // gid → status ("ACTIVE"/…) or null if node missing
    if (gids.length) {
      try {
        const res = await admin.graphql(DISCOUNT_NODES_QUERY, { variables: { ids: gids } });
        const data: any = await res.json();
        const nodes = data?.data?.nodes ?? [];
        for (let i = 0; i < gids.length; i++) {
          const node = nodes[i];
          const status = node?.codeDiscount?.status ?? node?.automaticDiscount?.status ?? null;
          discountStatusByGid.set(gids[i], node ? (status ?? "UNKNOWN") : null);
        }
      } catch { /* leave map empty → treated as missing */ }
    }

    // 3. Reuse the shared drift engine for price/structural drift.
    const { changes } = detectAdapterDrift({
      built: true,
      variants: g.variants.map((v) => ({ label: v.label, dummyVariantId: v.dummyVariantId, livePrice: v.livePrice })),
      dummyVariantPrice,
      shippingMode: g.shippingMode,
      effStaticRates: g.effStaticRates,
      dummyShippingVariants: g.dummyShippingVariants,
      options: g.driftOptions,
    });

    // Variant artifacts.
    const norm = (v: any) => Number(v ?? 0).toFixed(2);
    for (const v of g.variants) {
      let status: AdapterArtifactStatus = "ok";
      let detail: string | undefined;
      if (!v.dummyVariantId) { status = "drift"; detail = "no dummy variant yet"; }
      else if (!dummyVariantPrice.has(v.dummyVariantId)) { status = "missing"; detail = "dummy variant not in product"; }
      else if (norm(dummyVariantPrice.get(v.dummyVariantId)) !== norm(v.livePrice)) { status = "drift"; detail = `price ${dummyVariantPrice.get(v.dummyVariantId)} → ${v.livePrice}`; }
      artifacts.push({ label: v.label, kind: "variant", status, detail });
    }

    // Discount artifacts.
    for (const d of g.discountChecks) {
      let status: AdapterArtifactStatus;
      let detail: string | undefined;
      if (d.supported && !d.created) { status = "drift"; detail = "discount needed, not created"; }
      else if (!d.supported && d.created) { status = "drift"; detail = "stale discount (option no longer needs it)"; }
      else if (!d.created) { status = "na"; detail = "no discount"; }
      else {
        const s = d.gid ? discountStatusByGid.get(d.gid) : undefined;
        if (s === undefined || s === null) { status = "missing"; detail = "discount deleted in Shopify"; }
        else if (s === "ACTIVE" || s === "UNKNOWN") { status = "ok"; detail = "active"; }
        else { status = "inactive"; detail = `Shopify status: ${s}`; }
      }
      artifacts.push({ label: `Discount — ${d.label}`, kind: "discount", status, detail });
    }

    // Shipping artifact.
    if (g.shippingMode === "static") {
      let ok = false;
      try {
        const ship = await getShippingProduct(admin);
        ok = ship.exists && g.effStaticRates.every((r) => !!ship.variantByRateKey[shippingRateKey(r.name, r.price)]);
      } catch { /* ok stays false */ }
      artifacts.push({ label: "Shipping variants", kind: "shipping", status: ok ? "ok" : "drift", detail: ok ? "all rates provisioned" : "shared shipping product missing or rates not covered" });
    } else {
      artifacts.push({ label: "Shipping variants", kind: "shipping", status: "na", detail: `${g.shippingMode} mode` });
    }

    // Rollup.
    const hasBroken = artifacts.some((a) => a.status === "missing" || a.status === "inactive") || !productExists;
    const hasDrift = artifacts.some((a) => a.status === "drift") || changes.length > 0;
    const rollup: AdapterStatus["rollup"] = hasBroken ? "broken" : hasDrift ? "out_of_sync" : "in_sync";

    return { ...base, rollup, artifacts, changes, checkedAt };
  } catch (error: any) {
    return { ...base, rollup: "broken", artifacts: [], changes: [], checkedAt, error: error?.message ?? String(error) };
  }
}
