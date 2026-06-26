/**
 * Metafield Compact Format (v2)
 *
 * Reduces plans_config metafield size by ~73% via:
 * - Short keys (purchase_options → po, Bundles → B, etc.)
 * - Stripped GID prefixes in bundle_config arrays (free_products, buy_products)
 * - Removed null values from bundle_config
 * - Removed products array (now sent via _selected_products cart property)
 * - Removed redundant bundle_code (already the object key)
 *
 * Version marker: po.v = 2 signals compact format.
 */

// ==========================================
// DEFLATE: verbose → compact (write-side)
// ==========================================

function deflateOption(opt: any): any {
  const compact: any = { oc: opt.optionCode };
  if (opt.plan_type) compact.pt = true; // omit if false
  if (opt.planFreq) compact.pf = { u: opt.planFreq.unit, v: opt.planFreq.value };
  if (opt.planDuration != null) compact.pd = opt.planDuration;
  if (opt.discount) compact.d = { t: opt.discount.type, v: opt.discount.value };
  return compact;
}

function deflateBundleConfig(config: any): any {
  if (!config) return {};
  const compact: any = {};
  if (config.pricing_type) compact.pt = config.pricing_type;
  // Variable-size fields (sp, pct, ti, fp, bp) stripped — pricing computed by widget
  if (config.min_products != null) compact.mn = config.min_products;
  if (config.max_products != null) compact.mx = config.max_products;
  return compact;
}

function deflateBundleEntry(entry: any): any {
  const compact: any = {};
  if (entry.title) compact.t = entry.title;
  compact.bt = entry.bundle_type;
  compact.bc = deflateBundleConfig(entry.bundle_config);
  if (entry.payment_options?.length) {
    compact.o = entry.payment_options.map(deflateOption);
  }
  // NO products array — sent via _selected_products cart property
  return compact;
}

function deflateSubscriptionEntry(entry: any): any {
  const compact: any = {};
  if (entry.title) compact.t = entry.title;
  if (entry.options?.length) {
    compact.o = entry.options.map(deflateOption);
  }
  return compact;
}

/**
 * Deflate a full metafield object from verbose to compact format.
 * Input: { purchase_options: { Bundles: {...}, Subscriptions: {...} } }
 * Output: { po: { v: 2, B: {...}, S: {...} } }
 */
export function deflateMetafield(verbose: any): any {
  if (!verbose?.purchase_options) return verbose;

  const po: any = { v: 2 };

  if (verbose.purchase_options.Bundles) {
    po.B = {};
    for (const [code, entry] of Object.entries(verbose.purchase_options.Bundles)) {
      po.B[code] = deflateBundleEntry(entry);
    }
  }

  if (verbose.purchase_options.Subscriptions) {
    po.S = {};
    for (const [code, entry] of Object.entries(verbose.purchase_options.Subscriptions)) {
      po.S[code] = deflateSubscriptionEntry(entry);
    }
  }

  return { po };
}

// ==========================================
// INFLATE: compact → verbose (read-side)
// ==========================================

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
    // products array is intentionally empty — comes from _selected_products cart property
    products: [],
  };
}

function inflateSubscriptionEntry(compact: any): any {
  return {
    title: compact.t || "",
    options: compact.o ? compact.o.map(inflateOption) : [],
  };
}

/**
 * Inflate a compact metafield object back to verbose format.
 * Input: { po: { v: 2, B: {...}, S: {...} } }
 * Output: { purchase_options: { Bundles: {...}, Subscriptions: {...} } }
 */
export function inflateMetafield(compact: any): any {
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

// ==========================================
// NORMALIZE: detect format + inflate if needed
// ==========================================

export function isCompactFormat(data: any): boolean {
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
