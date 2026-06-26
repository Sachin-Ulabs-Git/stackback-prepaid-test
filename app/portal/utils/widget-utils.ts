/**
 * Widget Utility Functions
 * Ported from extensions/stackback-widgets/assets/sb-shared-utils.js
 * Exact same logic — no improvements or rewrites.
 */

// ========== WIDGET SCOPE / RENDER FILTER ==========

export interface WidgetScope {
  subscriptions: boolean;
  bundle_types: "all" | string[]; // bundle_type values: "fixed" | "mix_and_match"
  onetime?: boolean;
}

export interface ActivatedEntities {
  subscribeCodes: number[];
  bundleCodes: number[];
}

/**
 * Prune a product's purchaseOptions to a widget's category scope + activated entities before render.
 *  - Drops subscriptions unless the category scopes them; if `activated.subscribeCodes` is non-empty,
 *    keeps only those subscribe_codes.
 *  - Keeps only bundles whose bundle_type is in scope; if `activated.bundleCodes` is non-empty, keeps
 *    only those bundle_codes.
 *  - Empty activated arrays ⇒ no code filter (Master shows all in-scope options).
 * The widget auto-hides empty tabs, so it renders only what's in scope + activated.
 */
export function prunePurchaseOptionsToScope(
  purchaseOptions: Record<string, any>,
  scope: WidgetScope | null | undefined,
  activated?: ActivatedEntities | null,
): Record<string, any> {
  if (!scope) return purchaseOptions || {};
  const subsAllowed = scope.subscriptions !== false;
  const bundleTypes = scope.bundle_types ?? "all";
  const allBundles = bundleTypes === "all";
  const allowedTypes = Array.isArray(bundleTypes) ? new Set(bundleTypes) : null;

  const subCodes = activated?.subscribeCodes && activated.subscribeCodes.length > 0
    ? new Set(activated.subscribeCodes.map(Number)) : null;
  const bunCodes = activated?.bundleCodes && activated.bundleCodes.length > 0
    ? new Set(activated.bundleCodes.map(Number)) : null;

  const out: Record<string, any> = {};
  for (const [variantId, entry] of Object.entries(purchaseOptions || {})) {
    if (!entry || typeof entry !== "object") { out[variantId] = entry; continue; }
    const e: any = entry;
    let subscriptions = subsAllowed ? e.subscriptions || [] : [];
    if (subCodes) subscriptions = subscriptions.filter((s: any) => subCodes.has(Number(s?.subscribe_code)));
    let bundles = allBundles ? e.bundles || [] : allowedTypes ? (e.bundles || []).filter((b: any) => allowedTypes.has(b?.bundle_type)) : [];
    if (bunCodes) bundles = bundles.filter((b: any) => bunCodes.has(Number(b?.bundle_code)));
    out[variantId] = { ...e, subscriptions, bundles };
  }
  return out;
}

// ========== FORMATTING ==========

export function formatWithDelimiters(number: number, precision = 2, thousands = ",", decimal = "."): string {
  if (isNaN(number) || number == null) return "0";
  const fixed = (number / 100.0).toFixed(precision);
  const parts = fixed.split(".");
  const dollars = parts[0].replace(/(\d)(?=(\d\d\d)+(?!\d))/g, "$1" + thousands);
  const cents = parts[1] ? decimal + parts[1] : "";
  return dollars + cents;
}

export function widgetFormatPrice(cents: number, moneyFormat: string, shopCurrency = "USD"): string {
  let value = "";
  try {
    if (moneyFormat.includes("no_decimals_with_comma_separator")) {
      value = formatWithDelimiters(cents, 0, ".", ",");
    } else if (moneyFormat.includes("with_comma_separator")) {
      value = formatWithDelimiters(cents, 2, ".", ",");
    } else if (moneyFormat.includes("no_decimals")) {
      value = formatWithDelimiters(cents, 0);
    } else {
      value = formatWithDelimiters(cents, 2);
    }
    return moneyFormat.replace(/\{\{\s*(\w+)\s*\}\}/, value);
  } catch {
    const fallback = (cents / 100).toFixed(2);
    return shopCurrency + " " + fallback;
  }
}

/** Convenience: format dollars (not cents) using shop money format */
export function formatAmount(dollars: number, moneyFormat: string, shopCurrency = "USD"): string {
  return widgetFormatPrice(Math.round(dollars * 100), moneyFormat, shopCurrency);
}

/**
 * Card-only: format via widgetFormatPrice, then truncate the trailing decimal
 * fraction (e.g. `.99` / `,99`). Leaves symbol, thousand separators, and
 * no-decimal formats untouched. Truncates, does not round — `$19.99` → `$19`.
 */
export function widgetFormatPriceNoDecimals(cents: number, moneyFormat: string, shopCurrency = "USD"): string {
  return widgetFormatPrice(cents, moneyFormat, shopCurrency).replace(/[.,]\d{2}(?=\D*$)/, "");
}

export function formatFrequency(planFreq: any): string {
  if (!planFreq) return "One-time";
  const value = planFreq.value;
  const unit = planFreq.unit;
  const unitLabel = value === 1 && unit.endsWith("s") ? unit.slice(0, -1) : value > 1 && !unit.endsWith("s") ? unit + "s" : unit;
  return "Every " + value + " " + unitLabel;
}

export function formatDiscount(discount: any, formatPriceFn?: (cents: number) => string): string {
  if (!discount) return "";
  if (discount.type === "percentage") {
    return discount.value + "% OFF";
  } else if ((discount.type === "fixed_amount" || discount.type === "amount") && formatPriceFn) {
    return formatPriceFn(discount.value * 100) + " OFF";
  }
  return "";
}

export function getOrdinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function getPlaceholderImage(): string {
  return 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"%3E%3Crect width="80" height="80" fill="%23f0f0f0"/%3E%3Ctext x="50%25" y="50%25" text-anchor="middle" dy=".3em" fill="%23999" font-family="Arial" font-size="12"%3ENo Image%3C/text%3E%3C/svg%3E';
}

// ========== COOKIES ==========

export function getCookie(name: string): string | null {
  const value = "; " + document.cookie;
  const parts = value.split("; " + name + "=");
  if (parts.length === 2) return decodeURIComponent(parts.pop()!.split(";").shift()!);
  return null;
}

export function setCookie(name: string, value: string, days = 30): void {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = name + "=" + encodeURIComponent(value) + "; expires=" + expires + "; path=/; SameSite=Lax";
}

// ========== PAYMENT ==========

export function getPaymentMethodFromConfig(plan: any, userSelection?: string): string {
  if (!plan) return "prepaid";
  const config = plan.subtype_config || {};
  if (config.prepaid && config.pay_as_you_go) {
    return userSelection || "prepaid";
  } else if (config.prepaid) {
    return "prepaid";
  } else if (config.pay_as_you_go) {
    return "pay_as_you_go";
  }
  return plan.subtype || "prepaid";
}

// ========== SHIPPING PROPERTIES ==========

export function getShippingProperties(selectedRate: any, shippingAddress: any, estimatedTax?: any, taxesIncluded?: boolean): Record<string, string> {
  if (!selectedRate) return {};

  const props: Record<string, string> = {
    _sb_shipping_service: selectedRate.service_name,
    _sb_shipping_price: selectedRate.total_price,
    _sb_shipping_per_delivery: selectedRate.per_delivery_price,
    _sb_shipping_rate_type: selectedRate.rate_type,
    _sb_shipping_country: shippingAddress?.country || "",
    _sb_shipping_province: shippingAddress?.province || "",
    _sb_shipping_postal: shippingAddress?.postalCode || "",
  };

  // Always pass the /tax-estimate amount through. On tax-inclusive shops it's
  // the extracted tax already inside the variant price; on exclusive shops it's
  // the additive tax. The cart transform reads `_sb_ship.tincl` to decide
  // whether to bake it into the dummy line price (exclusive) or leave it out
  // (inclusive — already in `_original_price`).
  if (estimatedTax && estimatedTax.amount > 0) {
    props._sb_tax_per_delivery = String(Math.round(estimatedTax.amount * 100));
  }
  if (taxesIncluded) {
    props._sb_tincl = "1";
  }

  return props;
}

// ========== CART PROPERTIES ==========

export function buildBundleCartProperties(options: {
  bundleCode: any;
  selectedProducts?: any;
  fixedProducts?: any;
  optionCode?: any;
  paymentMethod?: string;
  customDeliveries?: number | null;
  planDuration?: number | null;
  // Whether the currently-selected bundle plan accepts a customer-chosen
  // delivery count. Defense layer: cd from customDeliveries is only written
  // when this is true — prevents stale state (e.g. carried over from a
  // subscribe customer-choice plan selected earlier) from leaking into the
  // cart attribute for a fixed bundle plan.
  isCustomerChoice?: boolean;
  shippingProps?: any;
}): Record<string, string> {
  const sbObj: any = { po: "bundle", mc: options.bundleCode, pbv: 1 };
  const props: Record<string, string> = {};

  if (options.selectedProducts) {
    props._selected_products = JSON.stringify(options.selectedProducts);
  } else if (options.fixedProducts) {
    props._selected_products = JSON.stringify(options.fixedProducts);
  }

  if (options.optionCode) {
    sbObj.pt = "subscription";
    sbObj.oc = String(options.optionCode);
    sbObj.pay = options.paymentMethod || "prepaid";
    // Persist the resolved delivery count so the storefront cart UI can split
    // upfront totals into per-delivery × N. customDeliveries (flex plans) wins
    // when isCustomerChoice; fall back to planDuration (fixed plans) so cd is
    // set in both cases.
    const resolvedDeliveries = (options.isCustomerChoice && options.customDeliveries)
      ? options.customDeliveries
      : options.planDuration;
    if (resolvedDeliveries) {
      sbObj.cd = String(resolvedDeliveries);
    }

    if (options.shippingProps) {
      const sbShipObj: any = {};
      if (options.shippingProps._sb_shipping_service) sbShipObj.svc = options.shippingProps._sb_shipping_service;
      if (options.shippingProps._sb_shipping_per_delivery) sbShipObj.ppd = options.shippingProps._sb_shipping_per_delivery;
      if (options.shippingProps._sb_tax_per_delivery) sbShipObj.tpd = options.shippingProps._sb_tax_per_delivery;
      if (options.shippingProps._sb_tincl) sbShipObj.tincl = "1";
      if (Object.keys(sbShipObj).length > 0) props._sb_ship = JSON.stringify(sbShipObj);
    }
  } else {
    sbObj.pt = "one_time";
  }

  props._sb = JSON.stringify(sbObj);
  return props;
}

export function buildSubscriptionCartProperties(options: {
  subscribeCode: any;
  optionCode: any;
  paymentMethod: string;
  variantId: string;
  variantPrice: number | string;
  productTitle?: string;
  variantTitle?: string;
  quantity?: number;
  customDeliveries?: number | null;
  planDuration?: number | null;
  shippingProps?: any;
}): Record<string, string> {
  const sbObj: any = {
    po: "single",
    pt: "subscription",
    mc: options.subscribeCode,
    oc: options.optionCode,
    pay: options.paymentMethod,
  };
  // Persist the resolved delivery count so the storefront cart UI can split
  // upfront totals into per-delivery × N. customDeliveries (flex plans) wins;
  // fall back to planDuration (fixed plans) so cd is set in both cases.
  const resolvedDeliveries = options.customDeliveries || options.planDuration;
  if (resolvedDeliveries) sbObj.cd = String(resolvedDeliveries);

  const variantGid = String(options.variantId).startsWith("gid://")
    ? String(options.variantId)
    : `gid://shopify/ProductVariant/${options.variantId}`;

  const props: Record<string, string> = {
    _sb: JSON.stringify(sbObj),
    _selected_products: JSON.stringify({
      [variantGid]: [
        options.quantity || 1,
        options.variantPrice,
        options.productTitle || "",
        options.variantTitle || "",
      ],
    }),
  };
  if (options.shippingProps) {
    const sbShipObj: any = {};
    if (options.shippingProps._sb_shipping_service) sbShipObj.svc = options.shippingProps._sb_shipping_service;
    if (options.shippingProps._sb_shipping_per_delivery) sbShipObj.ppd = options.shippingProps._sb_shipping_per_delivery;
    if (options.shippingProps._sb_tax_per_delivery) sbShipObj.tpd = options.shippingProps._sb_tax_per_delivery;
    if (options.shippingProps._sb_tincl) sbShipObj.tincl = "1";
    if (Object.keys(sbShipObj).length > 0) props._sb_ship = JSON.stringify(sbShipObj);
  }
  return props;
}

// ========== PRICING ==========

export function applyBundlePricing(subtotal: number, bundleConfig: any, selectedProducts?: any): {
  price: number; freeProductsValue: number; discountAmount: number; discountLabel: string;
} {
  if (!bundleConfig) {
    return { price: subtotal, freeProductsValue: 0, discountAmount: 0, discountLabel: "" };
  }

  const pricingType = bundleConfig.pricing_type || "static";
  let freeProductsValue = 0;
  let discountAmount = 0;
  let discountLabel = "";
  let price = subtotal;

  if (pricingType === "static" && bundleConfig.static_price) {
    price = bundleConfig.static_price;
    discountAmount = subtotal - price;
    discountLabel = "Bundle Price";

  } else if (pricingType === "buy_x_get_y") {
    const freeProductIds = bundleConfig.free_products || [];
    price = 0;
    freeProductsValue = 0;
    if (selectedProducts) {
      Object.keys(selectedProducts).forEach(variantId => {
        const product = selectedProducts[variantId];
        const isFree = freeProductIds.includes(variantId);
        if (isFree) {
          freeProductsValue += (product.variantPrice || product.price || 0) * (product.quantity || 1);
        } else {
          price += (product.variantPrice || product.price || 0) * (product.quantity || 1);
        }
      });
    }
    discountAmount = freeProductsValue;
    discountLabel = "Free Products";

  } else if (pricingType === "percentage_off" && bundleConfig.percentage_off) {
    const percentOff = bundleConfig.percentage_off;
    price = subtotal * (1 - percentOff / 100);
    discountAmount = subtotal - price;
    discountLabel = percentOff + "% OFF";

  } else if (pricingType === "tiered" && bundleConfig.tiers) {
    let totalQty = 0;
    if (selectedProducts) {
      Object.keys(selectedProducts).forEach(variantId => {
        totalQty += selectedProducts[variantId].quantity || 1;
      });
    }
    let applicableTier: any = null;
    const sortedTiers = (bundleConfig.tiers || []).slice().sort((a: any, b: any) => b.min_quantity - a.min_quantity);
    for (let i = 0; i < sortedTiers.length; i++) {
      if (totalQty >= sortedTiers[i].min_quantity) {
        applicableTier = sortedTiers[i];
        break;
      }
    }
    if (applicableTier) {
      if (applicableTier.discount_type === "percentage") {
        price = subtotal * (1 - applicableTier.discount_value / 100);
        discountAmount = subtotal - price;
        discountLabel = applicableTier.discount_value + "% OFF";
      } else if (applicableTier.discount_type === "fixed") {
        price = Math.max(0, subtotal - applicableTier.discount_value);
        discountAmount = subtotal - price;
        discountLabel = "Tiered Discount";
      }
    }
  }

  return { price, freeProductsValue, discountAmount, discountLabel };
}

export function computeBundleFinalPrices(selectedProducts: any, bundleConfig: any, bundleType: string): Record<string, [number, number]> {
  const result: Record<string, [number, number]> = {};
  if (!selectedProducts) return result;

  const pricingType = (bundleConfig && bundleConfig.pricing_type) || "sum_of_products";
  const entries = Object.keys(selectedProducts).map(vId => {
    const p = selectedProducts[vId];
    const price = parseFloat(p.variantPrice || p.price || 0);
    const qty = p.quantity || 1;
    return { vId, price, qty };
  });

  if (pricingType === "buy_x_get_y") {
    const freeIds = (bundleConfig && bundleConfig.free_products) || [];
    entries.forEach(e => { result[e.vId] = [e.qty, freeIds.includes(e.vId) ? 0 : e.price]; });
  } else if (pricingType === "sum_of_products") {
    entries.forEach(e => { result[e.vId] = [e.qty, e.price]; });
  } else {
    let totalOriginal = 0;
    entries.forEach(e => { totalOriginal += e.price * e.qty; });

    let totalFinal = totalOriginal;
    if (pricingType === "static" && bundleConfig?.static_price) {
      totalFinal = parseFloat(bundleConfig.static_price);
    } else if (pricingType === "percentage_off" && bundleConfig?.percentage_off) {
      totalFinal = totalOriginal * (1 - parseFloat(bundleConfig.percentage_off) / 100);
    } else if (pricingType === "tiered" && bundleConfig?.tiers) {
      let totalQty = 0;
      entries.forEach(e => { totalQty += e.qty; });
      const sortedTiers = bundleConfig.tiers.slice().sort((a: any, b: any) => b.min_quantity - a.min_quantity);
      for (let i = 0; i < sortedTiers.length; i++) {
        if (totalQty >= sortedTiers[i].min_quantity) {
          const val = parseFloat(sortedTiers[i].discount_value || 0);
          if (sortedTiers[i].discount_type === "percentage") {
            totalFinal = totalOriginal * (1 - val / 100);
          } else if (sortedTiers[i].discount_type === "amount") {
            totalFinal = Math.max(0, totalOriginal - val);
          }
          break;
        }
      }
    }

    const multiplier = totalOriginal > 0 ? totalFinal / totalOriginal : 1;
    let running = 0;
    const lastIdx = entries.length - 1;
    entries.forEach((e, idx) => {
      let perUnit = Math.round(e.price * multiplier * 100) / 100;
      if (idx === lastIdx) {
        const allocated = running + perUnit * e.qty;
        const diff = Math.round((totalFinal - allocated) * 100) / 100;
        perUnit = Math.round((perUnit + diff / e.qty) * 100) / 100;
      }
      running += perUnit * e.qty;
      result[e.vId] = [e.qty, perUnit];
    });
  }

  return result;
}

export function calculateBundleSubtotal(products: any[], selectedProducts: any, bundleType: string): number {
  if (!products || products.length === 0) return 0;

  if (bundleType === "mix_and_match") {
    let total = 0;
    if (selectedProducts) {
      Object.keys(selectedProducts).forEach(variantId => {
        const qty = selectedProducts[variantId] || 0;
        if (qty > 0) {
          let price = 0;
          for (let i = 0; i < products.length; i++) {
            if (products[i].productVariantId === variantId) {
              price = parseFloat(products[i].variantPrice) || 0;
              break;
            }
            if (products[i].siblings) {
              const sib = products[i].siblings.find((s: any) => s.id === variantId);
              if (sib) { price = parseFloat(sib.price) || 0; break; }
            }
          }
          total += price * qty;
        }
      });
    }
    return total;
  }

  // Fixed bundle — sum all products
  return products.reduce((sum: number, product: any) => {
    return sum + (parseFloat(product.variantPrice) || 0) * (product.quantity || 1);
  }, 0);
}

// applyPlanDiscount — imported from shared utility
import { applyPlanDiscount } from "../../utils/plan-discount";

export function calculateShippingTotal(shippingRate: any, paymentMethod: string, deliveries: number): number {
  if (!shippingRate) return 0;

  // PAYG: one delivery's worth — shipping is charged per cycle, not accumulated.
  if (paymentMethod === "pay_as_you_go") {
    if (shippingRate.per_delivery_price) {
      return (parseInt(shippingRate.per_delivery_price) || 0) / 100;
    }
    return (parseInt(shippingRate.total_price) || 0) / 100;
  }

  // Prepaid: accumulate per-delivery × deliveries into one up-front charge.
  if (shippingRate.per_delivery_price && deliveries) {
    const perDeliveryCents = parseInt(shippingRate.per_delivery_price) || 0;
    return (perDeliveryCents * deliveries) / 100;
  }

  const totalPriceCents = parseInt(shippingRate.total_price) || 0;
  return totalPriceCents / 100;
}

export function calculateTaxTotal(estimatedTax: any, taxesIncluded: boolean, deliveries: number, paymentMethod: string): number {
  if (taxesIncluded) return 0;
  if (!estimatedTax || !estimatedTax.amount || estimatedTax.amount <= 0) return 0;
  const multiplier = paymentMethod === "prepaid" ? deliveries : 1;
  return estimatedTax.amount * multiplier;
}

export function calculatePaymentSummary(options: {
  type: string;
  basePrice?: number;
  quantity?: number;
  bundleSubtotal?: number;
  bundleConfig?: any;
  selectedProducts?: any;
  bundleCalcResult?: any; // Pre-computed BundlePricingResult — avoids re-computing bundle pricing
  planDiscount?: any;
  paymentMethod: string;
  deliveries: number;
  shippingRate?: any;
  estimatedTax?: any;
  taxesIncluded?: boolean;
}): any {
  const type = options.type || "subscription";
  const paymentMethod = options.paymentMethod || "prepaid";
  const deliveries = options.deliveries || 1;
  const isPrepaid = paymentMethod === "prepaid";

  let perDeliveryPrice = 0;
  let originalPerDelivery = 0;
  let bundleDiscountAmount = 0;
  let bundleDiscountLabel = "";
  let freeProductsValue = 0;

  if (type === "subscription") {
    const basePrice = options.basePrice || 0;
    const quantity = options.quantity || 1;
    perDeliveryPrice = basePrice * quantity;
    originalPerDelivery = perDeliveryPrice;
  } else if (type === "bundle") {
    if (options.bundleCalcResult) {
      // Use pre-computed result from BundlePricingCalculator
      const r = options.bundleCalcResult;
      originalPerDelivery = r.subtotal;
      perDeliveryPrice = r.discountedTotal;
      bundleDiscountAmount = r.discountAmount;
      bundleDiscountLabel = r.discountLabel;
      freeProductsValue = r.freeProductsValue;
    } else {
      // Fallback: compute inline (legacy callers)
      const bundleSubtotal = options.bundleSubtotal || 0;
      originalPerDelivery = bundleSubtotal;
      const bundleResult = applyBundlePricing(bundleSubtotal, options.bundleConfig, options.selectedProducts);
      perDeliveryPrice = bundleResult.price;
      bundleDiscountAmount = bundleResult.discountAmount;
      bundleDiscountLabel = bundleResult.discountLabel;
      freeProductsValue = bundleResult.freeProductsValue;
    }
  }

  let planDiscountAmount = 0;
  let planDiscountLabel = "";
  if (options.planDiscount) {
    const planResult = applyPlanDiscount(perDeliveryPrice, options.planDiscount);
    planDiscountAmount = planResult.discountAmount;
    planDiscountLabel = planResult.discountLabel;
    perDeliveryPrice = planResult.price;
  }

  const subtotal = isPrepaid ? perDeliveryPrice * deliveries : perDeliveryPrice;
  const originalPrice = isPrepaid ? originalPerDelivery * deliveries : originalPerDelivery;

  let totalDiscountAmount: number;
  if (isPrepaid) {
    totalDiscountAmount = (bundleDiscountAmount + planDiscountAmount) * deliveries;
  } else {
    totalDiscountAmount = bundleDiscountAmount + planDiscountAmount;
  }

  const discountLabel = planDiscountLabel || bundleDiscountLabel;
  const shippingTotal = calculateShippingTotal(options.shippingRate, paymentMethod, deliveries);
  const taxTotal = calculateTaxTotal(options.estimatedTax, options.taxesIncluded || false, deliveries, paymentMethod);
  const total = subtotal + shippingTotal + taxTotal;

  let perDeliveryText = "";
  if (isPrepaid && deliveries > 1) {
    perDeliveryText = perDeliveryPrice + " per delivery × " + deliveries + " deliveries";
  } else if (paymentMethod === "pay_as_you_go") {
    perDeliveryText = perDeliveryPrice + "/delivery (Pay as you go)";
  }

  return {
    subtotal, originalPrice, discountAmount: totalDiscountAmount,
    shippingTotal, taxTotal, total, perDeliveryPrice, deliveries, paymentMethod,
    discountLabel, perDeliveryText, freeProductsValue,
    bundleDiscountAmount: isPrepaid ? bundleDiscountAmount * deliveries : bundleDiscountAmount,
    bundleDiscountLabel,
    planDiscountAmount: isPrepaid ? planDiscountAmount * deliveries : planDiscountAmount,
    planDiscountLabel,
    showShipping: !!options.shippingRate,
    showTax: !options.taxesIncluded && taxTotal > 0,
  };
}

// ========== DISCOUNT CALCULATION ==========

export function calculateDiscount(options: {
  type: string;
  variantId?: string;
  quantity?: number;
  planDiscount?: any;
  bundleConfig?: any;
  selectedProducts?: any;
}): any {
  const type = options.type || "subscription";

  if (type === "subscription") {
    const qty = options.quantity || 1;
    const vid = options.variantId ? String(options.variantId) : "";
    let discount = { valueType: "FIXED_AMOUNT", value: 0, description: "" };

    if (options.planDiscount && options.planDiscount.value > 0) {
      if (options.planDiscount.type === "percentage") {
        discount = {
          valueType: "PERCENTAGE",
          value: options.planDiscount.value,
          description: options.planDiscount.value + "% subscription discount",
        };
      } else if (options.planDiscount.type === "amount" || options.planDiscount.type === "fixed") {
        discount = {
          valueType: "FIXED_AMOUNT",
          value: options.planDiscount.value,
          description: "Subscription discount",
        };
      }
    }

    return {
      type: "per_product",
      products: [{ variantId: vid, quantity: qty, discount }],
      totalDiscount: 0,
    };
  }

  if (type === "bundle") {
    let subtotal = 0;
    const products: any[] = [];
    if (options.selectedProducts) {
      Object.keys(options.selectedProducts).forEach(variantId => {
        const product = options.selectedProducts[variantId];
        const productPrice = product.variantPrice || product.price || 0;
        const quantity = product.quantity || 1;
        const lineTotal = productPrice * quantity;
        subtotal += lineTotal;
        products.push({ variantId, quantity, lineTotal });
      });
    }

    if (subtotal <= 0) return null;

    const bundleResult = applyBundlePricing(subtotal, options.bundleConfig, options.selectedProducts);
    const pricingType = options.bundleConfig?.pricing_type || "sum_of_products";
    const freeProductIds = options.bundleConfig?.free_products || [];

    // Two-step per-product discount (mirrors subscription-processor.ts applyBundlePricing → applyPlanOptionDiscount)
    const perProductDiscounts = products.map(p => {
      const unitPrice = p.lineTotal / p.quantity;

      // Step 1: Bundle discount per unit
      let bundleDiscountPerUnit = 0;

      if (pricingType === "buy_x_get_y") {
        bundleDiscountPerUnit = freeProductIds.includes(p.variantId) ? unitPrice : 0;
      } else if (pricingType === "static" && options.bundleConfig?.static_price) {
        const staticPrice = parseFloat(options.bundleConfig.static_price);
        const allocatedPrice = subtotal > 0 ? (unitPrice / subtotal) * staticPrice : staticPrice / products.length;
        bundleDiscountPerUnit = unitPrice - allocatedPrice;
      } else if (pricingType === "percentage_off" && options.bundleConfig?.percentage_off) {
        bundleDiscountPerUnit = unitPrice * (options.bundleConfig.percentage_off / 100);
      } else if (pricingType === "tiered" && bundleResult.discountAmount > 0) {
        const multiplier = subtotal > 0 ? bundleResult.discountAmount / subtotal : 0;
        bundleDiscountPerUnit = unitPrice * multiplier;
      }
      // sum_of_products: no bundle discount

      // Step 2: Plan discount on post-bundle price
      const postBundleUnitPrice = unitPrice - bundleDiscountPerUnit;
      let planDiscountPerUnit = 0;

      if (options.planDiscount && options.planDiscount.value > 0) {
        if (options.planDiscount.type === "percentage") {
          planDiscountPerUnit = postBundleUnitPrice * (options.planDiscount.value / 100);
        } else if (options.planDiscount.type === "amount" || options.planDiscount.type === "fixed") {
          const postBundleSubtotal = subtotal - bundleResult.discountAmount;
          if (postBundleSubtotal > 0) {
            planDiscountPerUnit = (postBundleUnitPrice / postBundleSubtotal) * options.planDiscount.value;
          }
        }
      }

      return {
        variantId: p.variantId,
        quantity: p.quantity,
        discount: {
          valueType: "FIXED_AMOUNT",
          value: parseFloat((bundleDiscountPerUnit + planDiscountPerUnit).toFixed(2)),
          description: "Bundle discount",
        },
      };
    });

    const totalDiscount = perProductDiscounts.reduce((sum, p) => sum + p.discount.value * p.quantity, 0);
    if (totalDiscount <= 0) return null;

    return { type: "per_product", products: perProductDiscounts, totalDiscount };
  }

  return null;
}

// ========== SHIPPING API ==========

// Tax-only estimate via server-side draftOrderCalculate. Used by Static +
// Free shipping branches on tax-excluded shops, where no tax signal is
// computed client-side but products (and sometimes shipping) are taxable.
// Posts the same body shape as the cart/checkout flow; returns only tax.
export async function fetchTaxEstimate(options: {
  type: string;
  subscribeCode?: any;
  variantId?: any;
  bundleCode?: any;
  bundleConfig?: any;
  selectedProducts?: any;
  planDiscount?: any;
  quantity?: number;
  optionCode?: number;
  duration?: number;
  paymentMethod?: string;
  country: string;
  province?: string;
  postalCode?: string;
  presentmentCurrency?: string;
  shopCurrency?: string;
}): Promise<{ success: boolean; estimatedTax: any; error?: string }> {
  const type = options.type || "subscription";

  const discount = calculateDiscount({
    type,
    variantId: options.variantId,
    quantity: options.quantity,
    planDiscount: options.planDiscount,
    bundleConfig: options.bundleConfig,
    selectedProducts: options.selectedProducts,
  });

  const requestData: any = {
    type,
    country: options.country,
    province: options.province || "",
    postalCode: options.postalCode || "",
    optionCode: options.optionCode || 0,
    duration: options.duration,
    paymentMethod: options.paymentMethod,
    appliedDiscount: discount,
    presentmentCurrency: options.presentmentCurrency || options.shopCurrency || "USD",
    shopCurrency: options.shopCurrency || "USD",
  };

  if (type === "subscription") {
    requestData.subscribeCode = options.subscribeCode;
    requestData.variantId = options.variantId;
  } else if (type === "bundle") {
    requestData.bundleCode = options.bundleCode;
  }

  try {
    const response = await fetch("/apps/stackback-portal/tax-estimate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestData),
    });

    const contentType = response.headers.get("content-type");
    if (!contentType || !contentType.includes("application/json")) {
      return { success: false, estimatedTax: null, error: "Server returned an invalid response" };
    }

    const data = await response.json();
    return {
      success: data.success,
      estimatedTax: data.estimatedTax ?? null,
      error: data.error || data.message,
    };
  } catch (err) {
    console.error("[widget-utils] Tax estimate error:", err);
    return { success: false, estimatedTax: null, error: "Unable to calculate tax. Please try again." };
  }
}
