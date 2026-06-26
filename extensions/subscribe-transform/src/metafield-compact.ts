/**
 * Metafield Compact Format (v2) — Inflate-only for cart transform
 *
 * This is a standalone copy of the inflate logic from app/utils/metafield-compact.ts.
 * The cart transform extension has its own build and cannot import from app/.
 */

function inflateOption(compact: any): any {
  const opt: any = { optionCode: compact.oc };
  opt.plan_type = compact.pt ?? false;
  if (compact.pf) opt.planFreq = { unit: compact.pf.u, value: compact.pf.v };
  else opt.planFreq = null;
  opt.planDuration = compact.pd ?? null;
  if (compact.d) opt.discount = { type: compact.d.t, value: compact.d.v };
  else opt.discount = null;
  return opt;
}

function inflateBundleConfig(compact: any): any {
  if (!compact) return {
    pricing_type: null, min_products: null, max_products: null,
  };
  return {
    pricing_type: compact.pt || null,
    // Variable-size fields (sp, pct, ti, fp, bp) stripped — pricing computed by widget
    min_products: compact.mn ?? null,
    max_products: compact.mx ?? null,
  };
}

function inflateBundleEntry(code: string, compact: any): any {
  return {
    bundle_code: isNaN(Number(code)) ? code : Number(code),
    title: compact.t || "",
    bundle_type: compact.bt,
    bundle_config: inflateBundleConfig(compact.bc),
    payment_options: compact.o ? compact.o.map(inflateOption) : [],
    products: [],
  };
}

function inflateSubscriptionEntry(compact: any): any {
  return {
    title: compact.t || "",
    options: compact.o ? compact.o.map(inflateOption) : [],
  };
}

function inflateMetafield(compact: any): any {
  if (!compact?.po) return compact;

  const purchaseOptions: any = {};

  if (compact.po.B) {
    purchaseOptions.Bundles = {};
    for (const [code, entry] of Object.entries(compact.po.B)) {
      purchaseOptions.Bundles[code] = inflateBundleEntry(code, entry);
    }
  }

  if (compact.po.S) {
    purchaseOptions.Subscriptions = {};
    for (const [code, entry] of Object.entries(compact.po.S)) {
      purchaseOptions.Subscriptions[code] = inflateSubscriptionEntry(entry);
    }
  }

  return { purchase_options: purchaseOptions };
}

function isCompactFormat(data: any): boolean {
  return data?.po?.v === 2;
}

/**
 * Normalize metafield data to verbose format.
 * Handles both old (verbose) and new (compact v2) formats.
 */
export function normalizeMetafield(data: any): any {
  if (!data) return data;
  if (isCompactFormat(data)) return inflateMetafield(data);
  return data;
}
