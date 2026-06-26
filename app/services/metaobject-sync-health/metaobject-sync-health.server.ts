/**
 * Metaobject Sync Health — read-only field-level drift detector.
 *
 * For one shop, compares each Postgres config entity against its Shopify
 * metaobject and reports, granularly, what is out of sync:
 *   - in_sync : metaobject matches the DB
 *   - drifted : metaobject exists but ≥1 field differs (with expected vs live)
 *   - missing : DB row exists, no metaobject
 *   - orphan  : metaobject/handle exists for this shop, no DB row
 *
 * The "expected" payload is produced by the SAME pure builders the writers use
 * (buildSubscribeFields / buildPlanOptionFields / buildBundleFields), fed with
 * full-fidelity DB inputs — so a clean shop reports zero drift and any diff is a
 * real DB↔metaobject mismatch (or a writer bug to chase, which is the point).
 *
 * Pure read: no writes, no healing. Heal is a downstream concern (resync).
 *
 * NOTE: covers subscribe plans, bundles, and their (shared-type) plan options.
 * Portal settings, banner slides, and variant purchase-option metafields are
 * added in a follow-up step.
 */

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";
import { eq, and, isNull } from "drizzle-orm";
import { db } from "../../db.server";
import {
  subscribeTable,
  subscribePlanOptionTable,
  subscribeProductTable,
  bundleTable,
  bundlePlanOptionTable,
  bundleProductTable,
  settingsTable,
} from "../../../drizzle/schema";
import { resolveEffectivePlanShipping } from "../../models/Subscribe.server";
import {
  buildSubscribeFields,
  buildPlanOptionFields,
  buildAdapterDummyVariantsMap,
  subscribeToHandle,
  planOptionToHandle,
  SUBSCRIBE_METAOBJECT_CONFIG,
  PLAN_OPTION_METAOBJECT_CONFIG,
  type SubscribeForMetaobject,
} from "../subscribe-metaobject.server";
import {
  buildBundleFields,
  bundleToHandle,
  bundlePlanOptionHandle,
  BUNDLE_METAOBJECT_CONFIG,
  type BundleForMetaobject,
} from "../bundle-metaobject.server";
import { listMetaobjectsWithFields, getMetaobjectByHandle } from "../../utils/shopify-metaobject.server";

// ==========================================
// TYPES
// ==========================================

export type EntityType =
  | "subscribe_plan"
  | "subscribe_plan_option"
  | "bundle"
  | "bundle_plan_option";
// (future) | "portal_modern" | "portal_banner_slide" | "variant_purchase_options"

export type FieldKind = "scalar" | "json" | "gidSet" | "fileRef";

export interface FieldComparison {
  key: string;
  kind: FieldKind;
  expected: string;
  live: string;
  drifted: boolean;
  note?: string;
}

export type EntityStatus = "in_sync" | "drifted" | "missing" | "orphan";

export interface EntityResult {
  entityType: EntityType;
  entityId: number | string; // DB id / "planId:optionCode" / orphan handle
  handle: string;
  status: EntityStatus;
  fields: FieldComparison[]; // ALL compared fields, each flagged drifted or not
}

export interface EntityCounts {
  total: number;
  inSync: number;
  drifted: number;
  missing: number;
  orphan: number;
}

export interface RecurringDrift {
  entityType: EntityType;
  key: string;
  count: number;
  sampleHandles: string[];
}

export interface MetaobjectSyncReport {
  shop: string;
  installId: string;
  checkedAt: string;
  counts: Record<EntityType, EntityCounts>;
  entities: EntityResult[];
  recurring: RecurringDrift[];
  error?: string;
}

// ==========================================
// FIELD COMPARISON (reformat/reorder-safe)
// ==========================================

/** Recursively sort object keys so JSON re-serialization is order-insensitive. */
function canonical(v: any): any {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") {
    const out: Record<string, any> = {};
    for (const k of Object.keys(v).sort()) out[k] = canonical(v[k]);
    return out;
  }
  return v;
}

function parseJson(s: string): { ok: boolean; val?: any } {
  const t = (s ?? "").trim();
  if (t === "") return { ok: true, val: null }; // unset / empty
  try {
    return { ok: true, val: JSON.parse(t) };
  } catch {
    return { ok: false };
  }
}

function isEmptyVal(v: any): boolean {
  return (
    v == null ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0)
  );
}

function jsonEqual(a: string, b: string): boolean {
  const pa = parseJson(a);
  const pb = parseJson(b);
  if (!pa.ok || !pb.ok) return (a ?? "").trim() === (b ?? "").trim(); // unparseable → raw compare
  if (isEmptyVal(pa.val) && isEmptyVal(pb.val)) return true; // "" ↔ "[]" ↔ "{}"
  return JSON.stringify(canonical(pa.val)) === JSON.stringify(canonical(pb.val));
}

function gidSetEqual(a: string, b: string): boolean {
  const pa = parseJson(a);
  const pb = parseJson(b);
  const arrA = Array.isArray(pa.val) ? pa.val : [];
  const arrB = Array.isArray(pb.val) ? pb.val : [];
  const sa = new Set(arrA.map((x: any) => String(x)));
  const sb = new Set(arrB.map((x: any) => String(x)));
  if (sa.size !== sb.size) return false;
  for (const x of sa) if (!sb.has(x)) return false;
  return true;
}

export function equalByKind(expected: string, live: string, kind: FieldKind): boolean {
  switch (kind) {
    case "json":
      return jsonEqual(expected, live);
    case "gidSet":
      return gidSetEqual(expected, live);
    case "scalar":
    case "fileRef":
    default:
      return (expected ?? "").trim() === (live ?? "").trim();
  }
}

/**
 * Compare the builder's expected fields against the live metaobject fields.
 * Returns a row for EVERY expected field (not just drifted ones) so the UI can
 * show the full picture with per-field labels.
 */
export function compareFields(
  expected: { key: string; value: string }[],
  live: Record<string, string>,
  kindOf: (key: string) => FieldKind,
): FieldComparison[] {
  return expected.map(({ key, value }) => {
    const liveVal = live[key] ?? "";
    const kind = kindOf(key);
    return { key, kind, expected: value, live: liveVal, drifted: !equalByKind(value, liveVal, kind) };
  });
}

// Field-kind maps. Any key not listed defaults to "scalar".
const SUBSCRIBE_PLAN_KINDS: Record<string, FieldKind> = {
  variants: "gidSet",
  products_json: "json",
  plan_options: "gidSet",
  shipping_zones: "json",
  shipping_static_rates: "json",
};
const BUNDLE_KINDS: Record<string, FieldKind> = {
  variants: "gidSet",
  products_json: "json",
  bundle_config: "json",
  plan_options: "gidSet",
  shipping_zones: "json",
  shipping_static_rates: "json",
};
const PLAN_OPTION_KINDS: Record<string, FieldKind> = {
  freebies2: "json",
  image: "fileRef",
};
const kindOf = (map: Record<string, FieldKind>) => (key: string): FieldKind => map[key] ?? "scalar";

// ==========================================
// RECONCILIATION
// ==========================================

interface ExpectedEntity {
  entityId: number | string;
  handle: string;
  fields: { key: string; value: string }[];
}

interface LiveMetaobject {
  handle: string;
  fields: Record<string, string>;
}

function emptyCounts(): EntityCounts {
  return { total: 0, inSync: 0, drifted: 0, missing: 0, orphan: 0 };
}

/**
 * Reconcile expected (DB) entities against live metaobjects of a type.
 * `belongsToSection` selects which live handles are in scope for orphan
 * detection (the plan-option type is shared by subscribe + bundle, so each
 * section only owns its handle pattern).
 */
function reconcile(
  entityType: EntityType,
  expected: ExpectedEntity[],
  live: LiveMetaobject[],
  belongsToSection: (handle: string) => boolean,
  fieldKind: (key: string) => FieldKind,
): EntityResult[] {
  const liveMap = new Map(live.map((l) => [l.handle, l.fields]));
  const expectedHandles = new Set(expected.map((e) => e.handle));
  const results: EntityResult[] = [];

  for (const e of expected) {
    const lf = liveMap.get(e.handle);
    if (!lf) {
      results.push({
        entityType,
        entityId: e.entityId,
        handle: e.handle,
        status: "missing",
        fields: e.fields.map((f) => ({ key: f.key, kind: fieldKind(f.key), expected: f.value, live: "", drifted: true })),
      });
      continue;
    }
    const fields = compareFields(e.fields, lf, fieldKind);
    results.push({
      entityType,
      entityId: e.entityId,
      handle: e.handle,
      status: fields.some((f) => f.drifted) ? "drifted" : "in_sync",
      fields,
    });
  }

  for (const l of live) {
    if (!belongsToSection(l.handle)) continue;
    if (!expectedHandles.has(l.handle)) {
      results.push({ entityType, entityId: l.handle, handle: l.handle, status: "orphan", fields: [] });
    }
  }

  return results;
}

function tally(results: EntityResult[]): EntityCounts {
  const c = emptyCounts();
  for (const r of results) {
    if (r.status === "orphan") c.orphan++;
    else if (r.status === "missing") c.missing++;
    else if (r.status === "drifted") c.drifted++;
    else c.inSync++;
  }
  c.total = c.inSync + c.drifted + c.missing + c.orphan;
  return c;
}

// ==========================================
// MODEL MAPPERS (shared by shop sweep + per-config check)
// ==========================================

export function mapSubscribeModel(
  plan: any,
  planProducts: any[],
  planOptions: any[],
  shopShippingRules: any,
  shopShipping: any,
): SubscribeForMetaobject {
  const ship = resolveEffectivePlanShipping(plan as any, shopShippingRules, shopShipping);
  return {
    id: plan.id,
    subscribe_code: plan.subscribe_code,
    title: plan.title,
    internal_title: plan.internal_title,
    active: plan.active,
    shopify_selling_plan_group_id: plan.shopify_selling_plan_group_id,
    shipping_type: ship.mode,
    shipping_countries: ship.countries as any,
    shipping_static_rates: ship.staticRates as any,
    products: planProducts.map((p) => ({
      productVariantId: p.productVariantId,
      serialNumber: p.serialNumber || 1,
    })),
    options: planOptions.map((opt) => ({
      optionCode: opt.optionCode,
      title: opt.title,
      planFreq: opt.planFreq as any,
      planDuration: opt.planDuration,
      discount: opt.discount as any,
      freebies: opt.freebies as any,
      tag: opt.tag as any,
      plan_type: opt.plan_type,
      subtype: opt.subtype,
      subtype_config: opt.subtype_config as any,
      image: opt.image as any,
    })),
  };
}

export function mapBundleModel(
  bundle: any,
  bProducts: any[],
  bOptions: any[],
  shopShippingRules: any,
  shopShipping: any,
): BundleForMetaobject {
  const ship = resolveEffectivePlanShipping(bundle as any, shopShippingRules, shopShipping);
  return {
    id: bundle.id,
    title: bundle.title,
    internal_title: bundle.internal_title,
    bundle_type: bundle.bundle_type,
    bundle_code: bundle.bundle_code,
    bundle_config: bundle.bundle_config as any,
    active: bundle.active,
    show_on_pdp: bundle.show_on_pdp,
    is_flash_sale_bundle: (bundle as any).is_flash_sale_bundle ?? false,
    shopify_selling_plan_group_id: bundle.shopify_selling_plan_group_id,
    shipping_type: ship.mode,
    shipping_countries: ship.countries as any,
    shipping_static_rates: ship.staticRates as any,
    // Custom-checkout adapter state — loaded from DB so "expected" reflects
    // the full DB truth (resync's mapping drops these; the writer keeps them).
    dummy_product_id: (bundle as any).dummy_product_id ?? null,
    dummy_discount: (bundle as any).dummy_discount ?? null,
    custom_checkout_active: (bundle as any).custom_checkout_active ?? true,
    products: bProducts.map((p) => ({
      productId: p.productId,
      productVariantId: p.productVariantId,
      quantity: p.quantity || 1,
      required: p.required ?? true,
      group: p.group || null,
      display_only: (p as any).display_only === true,
      dummy_variant_id: (p as any).dummy_variant_id ?? null,
    })),
    options: bOptions.map((opt) => ({
      optionCode: opt.optionCode,
      title: opt.title,
      planFreq: opt.planFreq as any,
      planDuration: opt.planDuration,
      discount: opt.discount as any,
      plan_type: opt.plan_type,
      subtype: opt.subtype,
      subtype_config: opt.subtype_config as any,
      mix_match_config: opt.mix_match_config as any,
      tag: opt.tag as any,
      freebies: opt.freebies as any,
      image: opt.image as any,
      dummy_discount: (opt as any).dummy_discount ?? null,
    })) as any,
  };
}

// ==========================================
// CONFIGURATION GROUPING
// ==========================================

export interface ConfigDrift {
  kind: "subscribe" | "bundle";
  id: number; // DB row id (plan id / bundle id) — the per-card key
  code: number | null; // subscribe_code / bundle_code (display)
  title: string;
  status: "in_sync" | "drifted" | "missing";
  parent: EntityResult; // the plan/bundle metaobject result
  options: EntityResult[]; // option metaobject results
  counts: { inSync: number; drifted: number; missing: number; orphan: number };
  checkedAt: string;
}

/** Build an EntityResult by comparing expected fields against a live metaobject (or null). */
function resultFor(
  entityType: EntityType,
  entityId: number | string,
  handle: string,
  expectedFields: { key: string; value: string }[],
  live: { fields: Record<string, string> } | null,
  fieldKind: (key: string) => FieldKind,
): EntityResult {
  if (!live) {
    return {
      entityType,
      entityId,
      handle,
      status: "missing",
      fields: expectedFields.map((f) => ({ key: f.key, kind: fieldKind(f.key), expected: f.value, live: "", drifted: true })),
    };
  }
  const fields = compareFields(expectedFields, live.fields, fieldKind);
  return { entityType, entityId, handle, status: fields.some((f) => f.drifted) ? "drifted" : "in_sync", fields };
}

function rollupConfigStatus(parent: EntityResult, options: EntityResult[]): ConfigDrift["status"] {
  if (parent.status === "missing") return "missing";
  if ([parent, ...options].some((e) => e.status !== "in_sync")) return "drifted";
  return "in_sync";
}

function configCounts(parent: EntityResult, options: EntityResult[]): ConfigDrift["counts"] {
  const c = { inSync: 0, drifted: 0, missing: 0, orphan: 0 };
  for (const e of [parent, ...options]) {
    if (e.status === "orphan") c.orphan++;
    else if (e.status === "missing") c.missing++;
    else if (e.status === "drifted") c.drifted++;
    else c.inSync++;
  }
  return c;
}

// ==========================================
// MAIN ENTRY
// ==========================================

export async function checkMetaobjectSyncReport(
  admin: AdminApiContext["admin"],
  shop: string,
): Promise<MetaobjectSyncReport> {
  const checkedAt = new Date().toISOString();
  const shopPrefix = shop.replace(".myshopify.com", "");

  const empty: Record<EntityType, EntityCounts> = {
    subscribe_plan: emptyCounts(),
    subscribe_plan_option: emptyCounts(),
    bundle: emptyCounts(),
    bundle_plan_option: emptyCounts(),
  };

  try {
    // ---- Load DB at full fidelity (all columns; adapter state included) ----
    const [
      subscribePlans,
      subscribeOptions,
      subscribeProducts,
      bundles,
      bundleOptions,
      bundleProducts,
      shopSettingsRows,
    ] = await Promise.all([
      db.select().from(subscribeTable).where(and(eq(subscribeTable.shop, shop), isNull(subscribeTable.deletedAt))),
      db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.shop, shop)),
      db.select().from(subscribeProductTable).where(eq(subscribeProductTable.shop, shop)),
      db.select().from(bundleTable).where(and(eq(bundleTable.shop, shop), isNull(bundleTable.deletedAt))),
      db.select().from(bundlePlanOptionTable).where(eq(bundlePlanOptionTable.shop, shop)),
      db.select().from(bundleProductTable).where(eq(bundleProductTable.shop, shop)),
      db
        .select({
          shipping_rules: settingsTable.shipping_rules,
          shipping_sync: settingsTable.shipping_sync,
          installId: settingsTable.metaobject_install_id,
        })
        .from(settingsTable)
        .where(eq(settingsTable.shop, shop))
        .limit(1),
    ]);

    const shopShippingRules = (shopSettingsRows[0]?.shipping_rules as any) ?? {};
    const shopShipping = (shopSettingsRows[0]?.shipping_sync as any) ?? null;
    const installId = shopSettingsRows[0]?.installId || "";

    // ---- Live metaobjects (one paginated sweep per type) ----
    const [liveSubscribe, livePlanOptions, liveBundles] = await Promise.all([
      listMetaobjectsWithFields(admin, SUBSCRIBE_METAOBJECT_CONFIG.type),
      listMetaobjectsWithFields(admin, PLAN_OPTION_METAOBJECT_CONFIG.type),
      listMetaobjectsWithFields(admin, BUNDLE_METAOBJECT_CONFIG.type),
    ]);
    const planOptionGid = new Map(livePlanOptions.map((l) => [l.handle, l.id]));

    // ---- Subscribe plan options (expected) ----
    const subOptionExpected: ExpectedEntity[] = [];
    for (const plan of subscribePlans) {
      const opts = subscribeOptions.filter((o) => o.subscribeId === plan.id);
      for (const opt of opts) {
        const handle = planOptionToHandle(shop, plan.id, opt.optionCode, installId);
        subOptionExpected.push({
          entityId: `${plan.id}:${opt.optionCode}`,
          handle,
          fields: buildPlanOptionFields(opt as any),
        });
      }
    }

    // ---- Bundle plan options (expected) ----
    const bundleOptionExpected: ExpectedEntity[] = [];
    for (const bundle of bundles) {
      if (bundle.bundle_code == null) continue;
      const opts = bundleOptions.filter((o) => o.bundleId === bundle.id);
      for (const opt of opts) {
        const handle = bundlePlanOptionHandle(shop, bundle.bundle_code, opt.optionCode, installId);
        bundleOptionExpected.push({
          entityId: `${bundle.bundle_code}:${opt.optionCode}`,
          handle,
          fields: buildPlanOptionFields(opt as any),
        });
      }
    }

    // ---- Subscribe plans (expected) — needs option GIDs + adapter dummy map ----
    const subscribeExpected: ExpectedEntity[] = [];
    for (const plan of subscribePlans) {
      const planProducts = subscribeProducts.filter((p) => p.subscribeId === plan.id);
      const planOptions = subscribeOptions.filter((o) => o.subscribeId === plan.id);
      const model = mapSubscribeModel(plan, planProducts, planOptions, shopShippingRules, shopShipping);

      // optionIds = live GIDs of this plan's option metaobjects (gidSet compare).
      const optionIds = planOptions
        .map((opt) => planOptionGid.get(planOptionToHandle(shop, plan.id, opt.optionCode, installId)))
        .filter((g): g is string => !!g);
      const dummyMap = await buildAdapterDummyVariantsMap(plan.id);

      subscribeExpected.push({
        entityId: plan.id,
        handle: subscribeToHandle(shop, plan.id, installId),
        fields: buildSubscribeFields(model, { optionIds, dummyMap }),
      });
    }

    // ---- Bundles (expected) — full-fidelity adapter state from DB ----
    const bundleExpected: ExpectedEntity[] = [];
    for (const bundle of bundles) {
      if (bundle.bundle_code == null) continue;
      const bProducts = bundleProducts.filter((p) => p.bundleId === bundle.id);
      const bOptions = bundleOptions.filter((o) => o.bundleId === bundle.id);
      const model = mapBundleModel(bundle, bProducts, bOptions, shopShippingRules, shopShipping);

      const optionIds = bOptions
        .map((opt) => planOptionGid.get(bundlePlanOptionHandle(shop, bundle.bundle_code!, opt.optionCode, installId)))
        .filter((g): g is string => !!g);

      bundleExpected.push({
        entityId: bundle.bundle_code,
        handle: bundleToHandle(shop, bundle.bundle_code, installId),
        fields: buildBundleFields(model, { optionIds }),
      });
    }

    // ---- Reconcile each section ----
    const subPrefix = `${shopPrefix}-subscribe-`;
    const bundlePrefix = `${shopPrefix}-bundle-`;

    const subPlanResults = reconcile(
      "subscribe_plan",
      subscribeExpected,
      liveSubscribe,
      (h) => h.startsWith(subPrefix),
      kindOf(SUBSCRIBE_PLAN_KINDS),
    );
    const subOptResults = reconcile(
      "subscribe_plan_option",
      subOptionExpected,
      livePlanOptions,
      (h) => h.startsWith(subPrefix) && h.includes("-opt-"),
      kindOf(PLAN_OPTION_KINDS),
    );
    const bundleResults = reconcile(
      "bundle",
      bundleExpected,
      liveBundles,
      (h) => h.startsWith(bundlePrefix),
      kindOf(BUNDLE_KINDS),
    );
    const bundleOptResults = reconcile(
      "bundle_plan_option",
      bundleOptionExpected,
      livePlanOptions,
      (h) => h.startsWith(bundlePrefix) && h.includes("-opt-"),
      kindOf(PLAN_OPTION_KINDS),
    );

    const entities = [...subPlanResults, ...subOptResults, ...bundleResults, ...bundleOptResults];

    const counts: Record<EntityType, EntityCounts> = {
      subscribe_plan: tally(subPlanResults),
      subscribe_plan_option: tally(subOptResults),
      bundle: tally(bundleResults),
      bundle_plan_option: tally(bundleOptResults),
    };

    // ---- Recurring drift: group drifted field keys by (entityType, key) ----
    const recurringMap = new Map<string, RecurringDrift>();
    for (const e of entities) {
      if (e.status !== "drifted") continue;
      for (const d of e.fields) {
        if (!d.drifted) continue;
        const k = `${e.entityType}::${d.key}`;
        let r = recurringMap.get(k);
        if (!r) {
          r = { entityType: e.entityType, key: d.key, count: 0, sampleHandles: [] };
          recurringMap.set(k, r);
        }
        r.count++;
        if (r.sampleHandles.length < 5) r.sampleHandles.push(e.handle);
      }
    }
    const recurring = [...recurringMap.values()].sort((a, b) => b.count - a.count);

    return { shop, installId, checkedAt, counts, entities, recurring };
  } catch (error: any) {
    return {
      shop,
      installId: "",
      checkedAt,
      counts: empty,
      entities: [],
      recurring: [],
      error: error?.message ?? String(error),
    };
  }
}

// ==========================================
// PER-CONFIG CHECK (one plan / one bundle, on demand)
// ==========================================

export async function checkConfigSync(
  admin: AdminApiContext["admin"],
  shop: string,
  kind: "subscribe" | "bundle",
  id: number,
): Promise<ConfigDrift> {
  const checkedAt = new Date().toISOString();

  const settingsRows = await db
    .select({
      shipping_rules: settingsTable.shipping_rules,
      shipping_sync: settingsTable.shipping_sync,
      installId: settingsTable.metaobject_install_id,
    })
    .from(settingsTable)
    .where(eq(settingsTable.shop, shop))
    .limit(1);
  const shopShippingRules = (settingsRows[0]?.shipping_rules as any) ?? {};
  const shopShipping = (settingsRows[0]?.shipping_sync as any) ?? null;
  const installId = settingsRows[0]?.installId || "";

  if (kind === "subscribe") {
    const [planRows, products, options] = await Promise.all([
      db.select().from(subscribeTable).where(and(eq(subscribeTable.id, id), eq(subscribeTable.shop, shop))).limit(1),
      db.select().from(subscribeProductTable).where(eq(subscribeProductTable.subscribeId, id)),
      db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.subscribeId, id)),
    ]);
    const plan = planRows[0];
    const parentHandle = subscribeToHandle(shop, id, installId);
    if (!plan) {
      const parent: EntityResult = { entityType: "subscribe_plan", entityId: id, handle: parentHandle, status: "missing", fields: [] };
      return { kind, id, code: null, title: `Plan ${id}`, status: "missing", parent, options: [], counts: configCounts(parent, []), checkedAt };
    }

    const dummyMap = await buildAdapterDummyVariantsMap(plan.id);
    const parentLive = await getMetaobjectByHandle(admin, SUBSCRIBE_METAOBJECT_CONFIG.type, parentHandle);
    const optionLives = await Promise.all(
      options.map(async (o) => {
        const handle = planOptionToHandle(shop, plan.id, o.optionCode, installId);
        return { opt: o, handle, live: await getMetaobjectByHandle(admin, PLAN_OPTION_METAOBJECT_CONFIG.type, handle) };
      }),
    );

    const optionIds = optionLives.map((x) => x.live?.id).filter((g): g is string => !!g);
    const model = mapSubscribeModel(plan, products, options, shopShippingRules, shopShipping);
    const parent = resultFor(
      "subscribe_plan",
      plan.id,
      parentHandle,
      buildSubscribeFields(model, { optionIds, dummyMap }),
      parentLive,
      kindOf(SUBSCRIBE_PLAN_KINDS),
    );
    const optionResults = optionLives.map((x) =>
      resultFor("subscribe_plan_option", `${plan.id}:${x.opt.optionCode}`, x.handle, buildPlanOptionFields(x.opt as any), x.live, kindOf(PLAN_OPTION_KINDS)),
    );

    return {
      kind,
      id: plan.id,
      code: plan.subscribe_code,
      title: plan.internal_title || plan.title || `Plan ${plan.id}`,
      status: rollupConfigStatus(parent, optionResults),
      parent,
      options: optionResults,
      counts: configCounts(parent, optionResults),
      checkedAt,
    };
  }

  // kind === "bundle"
  const [bundleRows, products, options] = await Promise.all([
    db.select().from(bundleTable).where(and(eq(bundleTable.id, id), eq(bundleTable.shop, shop))).limit(1),
    db.select().from(bundleProductTable).where(eq(bundleProductTable.bundleId, id)),
    db.select().from(bundlePlanOptionTable).where(eq(bundlePlanOptionTable.bundleId, id)),
  ]);
  const bundle = bundleRows[0];
  if (!bundle || bundle.bundle_code == null) {
    const handle = bundle?.bundle_code != null ? bundleToHandle(shop, bundle.bundle_code, installId) : `${shop.replace(".myshopify.com", "")}-bundle-?`;
    const parent: EntityResult = { entityType: "bundle", entityId: id, handle, status: "missing", fields: [] };
    return { kind, id, code: bundle?.bundle_code ?? null, title: bundle?.title || `Bundle ${id}`, status: "missing", parent, options: [], counts: configCounts(parent, []), checkedAt };
  }

  const code = bundle.bundle_code;
  const parentHandle = bundleToHandle(shop, code, installId);
  const parentLive = await getMetaobjectByHandle(admin, BUNDLE_METAOBJECT_CONFIG.type, parentHandle);
  const optionLives = await Promise.all(
    options.map(async (o) => {
      const handle = bundlePlanOptionHandle(shop, code, o.optionCode, installId);
      return { opt: o, handle, live: await getMetaobjectByHandle(admin, PLAN_OPTION_METAOBJECT_CONFIG.type, handle) };
    }),
  );

  const optionIds = optionLives.map((x) => x.live?.id).filter((g): g is string => !!g);
  const model = mapBundleModel(bundle, products, options, shopShippingRules, shopShipping);
  const parent = resultFor("bundle", code, parentHandle, buildBundleFields(model, { optionIds }), parentLive, kindOf(BUNDLE_KINDS));
  const optionResults = optionLives.map((x) =>
    resultFor("bundle_plan_option", `${code}:${x.opt.optionCode}`, x.handle, buildPlanOptionFields(x.opt as any), x.live, kindOf(PLAN_OPTION_KINDS)),
  );

  return {
    kind,
    id: bundle.id,
    code,
    title: bundle.internal_title || bundle.title || `Bundle ${bundle.id}`,
    status: rollupConfigStatus(parent, optionResults),
    parent,
    options: optionResults,
    counts: configCounts(parent, optionResults),
    checkedAt,
  };
}

// ==========================================
// GROUP A SHOP SWEEP INTO CONFIG CARDS (for "Check all")
// ==========================================

export interface GroupedConfigs {
  subscriptions: ConfigDrift[];
  bundles: ConfigDrift[];
  orphans: EntityResult[];
}

export function groupEntitiesIntoConfigs(
  report: MetaobjectSyncReport,
  shop: string,
  dbConfigs: Array<{ kind: "subscribe" | "bundle"; id: number; code: number | null; title: string }>,
): GroupedConfigs {
  const shopPrefix = shop.replace(".myshopify.com", "");
  const installId = report.installId;
  const byHandle = new Map(report.entities.map((e) => [e.handle, e]));

  const build = (cfg: { kind: "subscribe" | "bundle"; id: number; code: number | null; title: string }): ConfigDrift => {
    const isSub = cfg.kind === "subscribe";
    const parentHandle = isSub
      ? subscribeToHandle(shop, cfg.id, installId)
      : cfg.code != null
        ? bundleToHandle(shop, cfg.code, installId)
        : `${shopPrefix}-bundle-?`;
    const parentType: EntityType = isSub ? "subscribe_plan" : "bundle";
    const optionType: EntityType = isSub ? "subscribe_plan_option" : "bundle_plan_option";
    const optionPrefix = isSub
      ? `${shopPrefix}-subscribe-${cfg.id}-opt-`
      : `${shopPrefix}-bundle-${cfg.code}-opt-`;

    const parent: EntityResult =
      byHandle.get(parentHandle) ?? { entityType: parentType, entityId: isSub ? cfg.id : cfg.code ?? cfg.id, handle: parentHandle, status: "missing", fields: [] };
    const options = report.entities.filter((e) => e.entityType === optionType && e.handle.startsWith(optionPrefix));

    return {
      kind: cfg.kind,
      id: cfg.id,
      code: cfg.code,
      title: cfg.title,
      status: rollupConfigStatus(parent, options),
      parent,
      options,
      counts: configCounts(parent, options),
      checkedAt: report.checkedAt,
    };
  };

  return {
    subscriptions: dbConfigs.filter((c) => c.kind === "subscribe").map(build),
    bundles: dbConfigs.filter((c) => c.kind === "bundle").map(build),
    orphans: report.entities.filter((e) => e.status === "orphan"),
  };
}
