/**
 * Bundle Pricing — ALL implementations collected from across the codebase.
 *
 * This file is NOT imported anywhere yet. It exists to consolidate and compare
 * all bundle pricing logic before unification.
 *
 * Sources:
 * 1. app/portal/utils/widget-utils.ts (client, React portal + theme block widget)
 * 2. app/utils/subscription-processor.ts (server, webhook order processing)
 * 3. extensions/subscribe-transform/src/run.ts (Shopify Functions, cart transform)
 * 4. extensions/stackback-widgets/assets/sb-shared-utils.js (JS duplicates of #1 — not copied here)
 */

// ============================================================
// FROM: app/portal/utils/widget-utils.ts (line 327)
// USED BY: PurchaseOptionsWidget, BundleConfigurator, BundleProducts
// PURPOSE: Compute MRP subtotal before any discounts
// ============================================================
export function calculateBundleSubtotal_widget(products: any[], selectedProducts: any, bundleType: string): number {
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

  return products.reduce((sum: number, product: any) => {
    return sum + (parseFloat(product.variantPrice) || 0) * (product.quantity || 1);
  }, 0);
}

// ============================================================
// FROM: app/portal/utils/widget-utils.ts (line 193)
// USED BY: PurchaseOptionsWidget, BundleConfigurator, BundleProducts, calculatePaymentSummary
// PURPOSE: Apply bundle discount to subtotal, return total + labels (DISPLAY)
// NOTE: Does NOT distribute per-product — see computeBundleFinalPrices for that
// ============================================================
export function applyBundlePricing_widget(subtotal: number, bundleConfig: any, selectedProducts?: any): {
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

// ============================================================
// FROM: app/portal/utils/widget-utils.ts (line 266)
// USED BY: handleWidgetCartAdd (cart.ts) — cart submission ONLY
// PURPOSE: Distribute bundle discount across individual products proportionally
// OUTPUT: { variantId: [qty, perUnitPrice] } — goes into _selected_products cart property
// NOTE: Applies bundle discount but NOT plan discount
// ============================================================
export function computeBundleFinalPrices_widget(selectedProducts: any, bundleConfig: any, bundleType: string): Record<string, [number, number]> {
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

// ============================================================
// FROM: app/portal/utils/widget-utils.ts (line 360)
// USED BY: calculatePaymentSummary
// PURPOSE: Apply subscription plan discount on top of bundle price
// ============================================================
export function applyPlanDiscount_widget(price: number, discount: any): {
  price: number; discountAmount: number; discountLabel: string;
} {
  if (!discount || !discount.value || discount.value <= 0) {
    return { price, discountAmount: 0, discountLabel: "" };
  }

  let discountAmount = 0;
  let discountLabel = "";

  if (discount.type === "percentage") {
    discountAmount = price * (discount.value / 100);
    discountLabel = discount.value + "% OFF";
  } else if (discount.type === "fixed" || discount.type === "amount") {
    discountAmount = Math.min(discount.value, price);
    discountLabel = "Fixed Discount";
  }

  return { price: price - discountAmount, discountAmount, discountLabel };
}

// ============================================================
// FROM: app/portal/utils/widget-utils.ts (line 381)
// USED BY: calculatePaymentSummary
// ============================================================
export function calculateShippingTotal_widget(shippingRate: any, paymentMethod: string, deliveries: number): number {
  if (!shippingRate) return 0;
  if (paymentMethod === "pay_as_you_go") return 0;

  if (shippingRate.per_delivery_price && deliveries) {
    const perDeliveryCents = parseInt(shippingRate.per_delivery_price) || 0;
    return (perDeliveryCents * deliveries) / 100;
  }

  const totalPriceCents = parseInt(shippingRate.total_price) || 0;
  return totalPriceCents / 100;
}

// ============================================================
// FROM: app/portal/utils/widget-utils.ts (line 394)
// USED BY: calculatePaymentSummary
// ============================================================
export function calculateTaxTotal_widget(estimatedTax: any, taxesIncluded: boolean, deliveries: number, paymentMethod: string): number {
  if (taxesIncluded) return 0;
  if (!estimatedTax || !estimatedTax.amount || estimatedTax.amount <= 0) return 0;
  const multiplier = paymentMethod === "prepaid" ? deliveries : 1;
  return estimatedTax.amount * multiplier;
}

// ============================================================
// FROM: app/portal/utils/widget-utils.ts (line 401)
// USED BY: PurchaseOptionsWidget sticky bar, BundleConfigurator sticky bar
// PURPOSE: Full payment breakdown (bundle discount + plan discount + shipping + tax)
// NOTE: Calls applyBundlePricing + applyPlanDiscount internally
// ============================================================
export function calculatePaymentSummary_widget(options: {
  type: string;
  basePrice?: number;
  quantity?: number;
  bundleSubtotal?: number;
  bundleConfig?: any;
  selectedProducts?: any;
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
    const bundleSubtotal = options.bundleSubtotal || 0;
    originalPerDelivery = bundleSubtotal;
    const bundleResult = applyBundlePricing_widget(bundleSubtotal, options.bundleConfig, options.selectedProducts);
    perDeliveryPrice = bundleResult.price;
    bundleDiscountAmount = bundleResult.discountAmount;
    bundleDiscountLabel = bundleResult.discountLabel;
    freeProductsValue = bundleResult.freeProductsValue;
  }

  let planDiscountAmount = 0;
  let planDiscountLabel = "";
  if (options.planDiscount) {
    const planResult = applyPlanDiscount_widget(perDeliveryPrice, options.planDiscount);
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
  const shippingTotal = calculateShippingTotal_widget(options.shippingRate, paymentMethod, deliveries);
  const taxTotal = calculateTaxTotal_widget(options.estimatedTax, options.taxesIncluded || false, deliveries, paymentMethod);
  const total = subtotal + shippingTotal + taxTotal;

  return {
    subtotal, originalPrice, discountAmount: totalDiscountAmount,
    shippingTotal, taxTotal, total, perDeliveryPrice, deliveries, paymentMethod,
    discountLabel, freeProductsValue,
    bundleDiscountAmount: isPrepaid ? bundleDiscountAmount * deliveries : bundleDiscountAmount,
    bundleDiscountLabel,
    planDiscountAmount: isPrepaid ? planDiscountAmount * deliveries : planDiscountAmount,
    planDiscountLabel,
    showShipping: !!options.shippingRate && isPrepaid,
    showTax: !options.taxesIncluded && taxTotal > 0,
  };
}

// ============================================================
// FROM: app/utils/subscription-processor.ts (line 484)
// USED BY: webhook order processing (fetchBundleData → timeline creation)
// PURPOSE: Same as applyBundlePricing_widget but MUTATES products[].finalPrice
// DIFFERENCE: Takes products array, mutates in place. Widget version takes subtotal, returns total.
// ============================================================
export function applyBundlePricing_webhook(products: any[], bundle: any) {
  const bundleConfig = bundle.bundle_config;
  const pricingType = bundleConfig?.pricing_type || 'sum_of_products';

  let totalShopifyPrice = 0;
  products.forEach(p => {
    totalShopifyPrice += parseFloat(p.variantPrice || 0) * (p.quantity || 1);
  });

  if (bundle.bundle_type === 'fixed' && pricingType === 'buy_x_get_y' && bundleConfig.free_products) {
    products.forEach(p => {
      const isFree = bundleConfig.free_products.includes(p.productVariantId);
      p.finalPrice = isFree ? 0 : parseFloat(p.variantPrice || 0);
    });
  } else if (pricingType === 'static' && bundleConfig.static_price) {
    const staticPrice = parseFloat(bundleConfig.static_price);
    products.forEach(p => {
      const productPrice = parseFloat(p.variantPrice || 0);
      p.finalPrice = totalShopifyPrice > 0
        ? Math.round(((productPrice / totalShopifyPrice) * staticPrice) * 100) / 100
        : Math.round((staticPrice / products.length) * 100) / 100;
    });
  } else if (pricingType === 'percentage_off' && bundleConfig.percentage_off) {
    const discount = parseFloat(bundleConfig.percentage_off);
    products.forEach(p => {
      p.finalPrice = Math.round((parseFloat(p.variantPrice || 0) * (1 - discount / 100)) * 100) / 100;
    });
  } else if (pricingType === 'tiered' && bundleConfig.tiers) {
    const totalQty = products.reduce((sum: number, p: any) => sum + (p.quantity || 1), 0);
    const sortedTiers = [...bundleConfig.tiers].sort((a: any, b: any) => b.min_quantity - a.min_quantity);
    let applicableTier: any = null;
    for (const tier of sortedTiers) {
      if (totalQty >= tier.min_quantity) {
        applicableTier = tier;
        break;
      }
    }

    if (applicableTier) {
      const val = parseFloat(applicableTier.discount_value || 0);
      let totalFinal = totalShopifyPrice;
      if (applicableTier.discount_type === 'percentage') {
        totalFinal = totalShopifyPrice * (1 - val / 100);
      } else if (applicableTier.discount_type === 'amount') {
        totalFinal = Math.max(0, totalShopifyPrice - val);
      }
      const multiplier = totalShopifyPrice > 0 ? totalFinal / totalShopifyPrice : 1;
      products.forEach(p => {
        p.finalPrice = Math.round(parseFloat(p.variantPrice || 0) * multiplier * 100) / 100;
      });
    } else {
      products.forEach(p => {
        p.finalPrice = parseFloat(p.variantPrice || 0);
      });
    }
  } else {
    // sum_of_products or unknown — no discount
    products.forEach(p => {
      p.finalPrice = parseFloat(p.variantPrice || 0);
    });
  }
}

// ============================================================
// FROM: app/utils/subscription-processor.ts (line 546)
// USED BY: webhook order processing (after applyBundlePricing_webhook)
// PURPOSE: Apply plan option discount on top of bundle-discounted prices
// DIFFERENCE: Widget version (applyPlanDiscount) returns { price, discountAmount }.
//             This version MUTATES products[].finalPrice and distributes fixed discount proportionally.
// ============================================================
export function applyPlanOptionDiscount_webhook(products: any[], discount: any) {
  if (discount.type === 'percentage') {
    products.forEach(p => {
      p.finalPrice = Math.round((p.finalPrice * (1 - discount.value / 100)) * 100) / 100;
    });
  } else if (discount.type === 'amount') {
    const totalBeforeDiscount = products.reduce((sum: number, p: any) => sum + (p.finalPrice * (p.quantity || 1)), 0);
    products.forEach(p => {
      const proportionalDiscount = (p.finalPrice / totalBeforeDiscount) * discount.value;
      p.finalPrice = Math.round(Math.max(0, p.finalPrice - proportionalDiscount) * 100) / 100;
    });
  }
}

// ============================================================
// FROM: extensions/subscribe-transform/src/run.ts (line 134)
// USED BY: cart transform (buildBundleContext) — plan discount only
// PURPOSE: Simplified discount application (returns number, not object)
// NOTE: Only handles percentage + amount. No labels.
// ============================================================
export function applyDiscount_transform(price: number, discount: any): number {
  if (!discount || discount.type === 'none' || !discount.value || discount.value <= 0) return price;
  if (discount.type === 'percentage') return price * (1 - discount.value / 100);
  if (discount.type === 'amount') return Math.max(0, price - discount.value);
  return price;
}

// ============================================================
// FROM: extensions/subscribe-transform/src/run.ts (line 626)
// USED BY: cart transform (buildBundleContext)
// PURPOSE: Extract variant prices from products array into a lookup map
// ============================================================
export function getVariantPrices_transform(products: any[]): Record<string, number> {
  const prices: Record<string, number> = {};
  products.forEach(p => { prices[p.productVariantId] = parseFloat(p.variantPrice) || 0; });
  return prices;
}

// ============================================================
// JS DUPLICATES (not copied — exact mirrors of widget versions)
//
// extensions/stackback-widgets/assets/sb-shared-utils.js:
//   applyBundlePricing (line 761) — JS duplicate of applyBundlePricing_widget
//   computeBundleFinalPrices (line 855) — JS duplicate of computeBundleFinalPrices_widget
//   calculateBundleSubtotal (line 928) — JS duplicate of calculateBundleSubtotal_widget
//   applyPlanDiscount (line 964) — JS duplicate of applyPlanDiscount_widget
//   calculateShippingTotal (line 993) — JS duplicate of calculateShippingTotal_widget
//   calculateTaxTotal (line 1018) — JS duplicate of calculateTaxTotal_widget
//   calculatePaymentSummary (line 1051) — JS duplicate of calculatePaymentSummary_widget
// ============================================================
