

// app/utils/subscription-processor.ts
// Unified subscription processing for webhook

import { db } from "../db.server";
import {
  subscribeTable,
  subscribeProductTable,
  subscribePlanOptionTable,
  bundleTable,
  bundleProductTable,
  bundlePlanOptionTable,
} from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { createTimeline, type TimelineInput } from "./timeline-creator";
import { computeTimelineTax } from "../services/shipping-estimator.server";
import { calculateSubscriptionDates } from "../models/Subscribe.server";
import { BundlePricingCalculator } from "./bundle-pricing-calculator";
import { applyPlanDiscount } from "./plan-discount";

// ==========================================
// TYPES
// ==========================================

export interface DetectedItem {
  type: 'single_product' | 'bundle' | 'bundle_one_time';
  paymentMethod: 'prepaid' | 'pay_as_you_go' | 'one_time';
  lineItem: any;
  properties: any[];

  // Single product metadata
  optionCode?: number;
  variantId?: string;

  // Bundle metadata
  bundleCode?: number;
  planOptionCode?: number;
  duration?: number;
  selectedProducts?: Record<string, number>;  // Object format: { "variantId": quantity }
}

export interface SubscriptionData {
  // Single product
  planOption?: any;
  subscriptionPlan?: any;
  productInfo?: any;
  freebies?: any[];

  // Bundle
  bundle?: any;
  bundleProducts?: any[];
  productsToInclude?: any[];
}

export interface PricingData {
  price: number;
  quantity: number;
  subtotalAmount: number;
  totalAmount: number;
  taxAmount: number;
  shippingCost: number;
  taxRate: number;
  taxesIncluded: boolean;
  currency: string;
  taxTitles: string[];
  shippingTitles: string[];
  duration: number;
  futureDates: string[];
}

// ==========================================
// DETECTION
// ==========================================

/**
 * Detect all subscription items from order line items
 * Returns unified array of detected items with metadata
 */
export function detectSubscriptionItems(
  lineItems: any[],
  settings: any
): DetectedItem[] {
  const items: DetectedItem[] = [];

  for (const lineItem of lineItems) {
    const props = lineItem.properties || [];
    const itemProductId = `gid://shopify/Product/${lineItem.product_id}`;
    const itemVariantId = `gid://shopify/ProductVariant/${lineItem.variant_id}`;
    const isDummy = itemProductId === settings.dummy_product_id &&
                    itemVariantId === settings.dummy_variant_id;

    // Skip delivery orders (existing subscription fulfillments)
    const typeVal = props.find(p => p.name === 'type')?.value;
    if (typeVal === 'subscription_delivery' || typeVal === 'bundle_delivery') {
      continue;
    }

    // Skip subscription edits (handled separately)
    if (props.some(p => p.name === '_subscription_edit' && p.value === 'true')) {
      continue;
    }

    // Cart transform outputs underscore-prefixed attributes
    const paymentMethod = props.find(p => p.name === '_payment_method')?.value;
    const planOptionCode = props.find(p => p.name === '_plan_option_code')?.value;
    const bundleCode = props.find(p => p.name === '_bundle_code')?.value;

    // Single product (prepaid or PAYG): _plan_option_code + !bundle + _original_variant_id
    if (
      planOptionCode &&
      !bundleCode &&
      (paymentMethod === 'prepaid' || paymentMethod === 'pay_as_you_go')
    ) {
      const variantId = props.find(p => p.name === '_original_variant_id')?.value;
      if (!variantId) {
        console.error(`❌ Single subscription line missing _original_variant_id; skipping`);
        continue;
      }
      const optionCodeStr = planOptionCode.split('-')[0];
      items.push({
        type: 'single_product',
        paymentMethod: paymentMethod as 'prepaid' | 'pay_as_you_go',
        lineItem,
        properties: props,
        optionCode: parseInt(optionCodeStr, 10),
        variantId,
      });
      continue;
    }

    // Custom-checkout bundles use the bundle's OWN dummy product (not the shop-level
    // Payment-For dummy), so isDummy is false for them. Detect them by their line
    // markers instead — mirroring how single-product detection is attribute-based.
    const isCustomCheckoutBundle =
      props.find(p => p.name === '_sb_custom_checkout')?.value === 'true' &&
      props.find(p => p.name === '_sb_bundle')?.value === 'true';

    // Bundle Prepaid: shop-level Cart-Transform dummy (isDummy) OR a custom-checkout
    // bundle's own dummy line (markers) + _bundle_code + _payment_method=prepaid
    if ((isDummy || isCustomCheckoutBundle) && bundleCode && paymentMethod === 'prepaid') {
      let selectedProducts: Record<string, number> = {};
      try {
        const selectedProductsRaw = props.find(p => p.name === '_selected_products')?.value;
        const parsed = JSON.parse(selectedProductsRaw || '{}');
        for (const [variantId, val] of Object.entries(parsed)) {
          selectedProducts[variantId] = Array.isArray(val) ? (val as number[])[0] : val as number;
        }
      } catch (e) {}

      items.push({
        type: 'bundle',
        paymentMethod: 'prepaid',
        lineItem,
        properties: props,
        bundleCode: parseInt(bundleCode, 10),
        planOptionCode: parseInt(props.find(p => p.name === '_bundle_plan_option')?.value || '0', 10) || undefined,
        duration: parseInt(props.find(p => p.name === '_bundle_duration')?.value || '1', 10),
        selectedProducts,
      });
      continue;
    }

    // Bundle PAYG: _payment_method=pay_as_you_go + _bundle_code
    if (paymentMethod === 'pay_as_you_go' && bundleCode) {
      let selectedProducts: Record<string, number> = {};
      try {
        const selectedProductsRaw = props.find(p => p.name === '_selected_products')?.value;
        const parsed = JSON.parse(selectedProductsRaw || '{}');
        for (const [variantId, val] of Object.entries(parsed)) {
          selectedProducts[variantId] = Array.isArray(val) ? (val as number[])[0] : val as number;
        }
      } catch (e) {}

      items.push({
        type: 'bundle',
        paymentMethod: 'pay_as_you_go',
        lineItem,
        properties: props,
        bundleCode: parseInt(bundleCode, 10),
        planOptionCode: parseInt(props.find(p => p.name === '_bundle_plan_option')?.value || '0', 10) || undefined,
        duration: parseInt(props.find(p => p.name === '_bundle_duration')?.value || '1', 10),
        selectedProducts,
      });
      continue;
    }

    // ONE-TIME BUNDLE: has _bundle_code + _purchase_type='one_time'
    // (not a dummy product, not a subscription bundle)
    const purchaseTypeAttr = props.find(p => p.name === '_purchase_type')?.value;
    if (bundleCode && !paymentMethod && !isDummy && purchaseTypeAttr === 'one_time') {
      let selectedProducts: Record<string, number> = {};
      try {
        const selectedProductsRaw = props.find(p => p.name === '_selected_products')?.value;
        const parsed = JSON.parse(selectedProductsRaw || '{}');
        for (const [variantId, val] of Object.entries(parsed)) {
          selectedProducts[variantId] = Array.isArray(val) ? (val as number[])[0] : val as number;
        }
      } catch (e) {}

      items.push({
        type: 'bundle_one_time',
        paymentMethod: 'one_time',
        lineItem,
        properties: props,
        bundleCode: parseInt(bundleCode, 10),
        planOptionCode: undefined,  // No plan for one-time
        duration: 1,
        selectedProducts,
      });
      continue;
    }
  }

  return items;
}

/**
 * Group one-time bundle items by bundleCode
 * (Assumes one purchase per bundle type per order)
 */
export function groupOneTimeBundleItems(items: DetectedItem[]): Map<number, DetectedItem[]> {
  const groups = new Map<number, DetectedItem[]>();

  for (const item of items) {
    if (item.type === 'bundle_one_time' && item.bundleCode) {
      const existing = groups.get(item.bundleCode) || [];
      existing.push(item);
      groups.set(item.bundleCode, existing);
    }
  }

  return groups;
}

// ==========================================
// DATA FETCHING
// ==========================================

/**
 * Fetch all required data for a subscription item
 */
export async function fetchSubscriptionData(
  item: DetectedItem,
  shop: string,
  admin?: any
): Promise<SubscriptionData | null> {
  if (item.type === 'single_product') {
    return fetchSingleProductData(item, shop, admin);
  }

  if (item.type === 'bundle') {
    return fetchBundleData(item, shop, admin);
  }

  return null;
}

async function fetchSingleProductData(
  item: DetectedItem,
  shop: string,
  admin?: any
): Promise<SubscriptionData | null> {
  // Fetch plan option
  const [planOption] = await db
    .select()
    .from(subscribePlanOptionTable)
    .where(and(
      eq(subscribePlanOptionTable.optionCode, item.optionCode!),
      eq(subscribePlanOptionTable.shop, shop)
    ))
    .limit(1);

  if (!planOption) {
    console.error(`❌ No plan option found for code: ${item.optionCode}`);
    return null;
  }

  // Fetch subscription plan
  const [subscriptionPlan] = await db
    .select()
    .from(subscribeTable)
    .where(and(
      eq(subscribeTable.id, planOption.subscribeId),
      eq(subscribeTable.shop, shop)
    ))
    .limit(1);

  if (!subscriptionPlan) {
    console.error(`❌ No subscription plan found for subscribeId: ${planOption.subscribeId}`);
    return null;
  }

  // Fetch product info
  const [productInfo] = await db
    .select()
    .from(subscribeProductTable)
    .where(and(
      eq(subscribeProductTable.subscribeId, planOption.subscribeId),
      eq(subscribeProductTable.productVariantId, item.variantId!),
      eq(subscribeProductTable.shop, shop)
    ))
    .limit(1);

  if (!productInfo) {
    console.error(`❌ No product info found for subscribeId: ${planOption.subscribeId}, productVariantId: ${item.variantId}`);
    return null;
  }

  // Fetch product title, price, and taxable from Shopify (needed for prepaid where line item is dummy product)
  let productTitle = "Product";
  let originalPrice = 0;
  let taxable = true; // Default to true
  if (admin && productInfo.productVariantId) {
    try {
      const response = await admin.graphql(`
        query getVariantDetails($id: ID!) {
          productVariant(id: $id) {
            id
            displayName
            price
            taxable
            product {
              title
            }
          }
        }
      `, {
        variables: { id: productInfo.productVariantId }
      });
      const result = await response.json();
      productTitle = result.data?.productVariant?.product?.title ||
                     result.data?.productVariant?.displayName ||
                     "Product";
      originalPrice = parseFloat(result.data?.productVariant?.price || 0);
      taxable = result.data?.productVariant?.taxable ?? true;
    } catch (e) {
      console.error(`⚠️ Could not fetch product details:`, e);
    }
  }

  return {
    planOption,
    subscriptionPlan,
    productInfo: {
      ...productInfo,
      productTitle,   // Add fetched title to productInfo
      originalPrice,  // Add original Shopify price
      taxable,        // Add taxable status from Shopify
    },
    freebies: planOption.freebies || [],
  };
}

async function fetchBundleData(
  item: DetectedItem,
  shop: string,
  admin?: any
): Promise<SubscriptionData | null> {
  // Fetch bundle
  const [bundle] = await db
    .select()
    .from(bundleTable)
    .where(and(
      eq(bundleTable.bundle_code, item.bundleCode!),
      eq(bundleTable.shop, shop)
    ))
    .limit(1);

  if (!bundle) {
    console.error(`❌ No bundle found for code: ${item.bundleCode}`);
    return null;
  }

  // Fetch all bundle products
  const bundleProducts = await db
    .select()
    .from(bundleProductTable)
    .where(and(
      eq(bundleProductTable.bundleId, bundle.id),
      eq(bundleProductTable.shop, shop)
    ));

  // Filter by selected products for mix-and-match (object format: { variantId: quantity })
  let productsToInclude = bundleProducts;
  if (bundle.bundle_type === 'mix_and_match' && item.selectedProducts && Object.keys(item.selectedProducts).length > 0) {
    productsToInclude = bundleProducts
      .filter(p => item.selectedProducts![p.productVariantId] > 0)
      .map(p => ({ ...p, quantity: item.selectedProducts![p.productVariantId] }));
  }

  // Fetch Shopify prices and titles if admin is provided
  if (admin && productsToInclude.length > 0) {
    const variantIds = productsToInclude.map(p => p.productVariantId);

    try {
      const variantQuery = `
        query getVariants($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on ProductVariant {
              id
              price
              displayName
              product {
                title
              }
            }
          }
        }
      `;

      const variantResponse = await admin.graphql(variantQuery, {
        variables: { ids: variantIds }
      });
      const variantData = await variantResponse.json();

      productsToInclude.forEach(product => {
        const shopifyVariant = variantData.data.nodes.find(
          v => v && v.id === product.productVariantId
        );
        product.variantPrice = shopifyVariant?.price || "0";
        product.productTitle = shopifyVariant?.product?.title ||
                               shopifyVariant?.displayName ||
                               "Product";
      });
    } catch (error) {
      console.error(`❌ Error fetching Shopify variant details:`, error);
      productsToInclude.forEach(product => {
        product.variantPrice = "0";
        product.productTitle = "Product";
      });
    }
  }

  // Apply bundle config pricing (shared calculator)
  const bundleCalcMap: Record<string, { variantPrice: number; quantity: number; productTitle: string; variantTitle: string }> = {};
  productsToInclude.forEach(p => {
    bundleCalcMap[p.productVariantId] = {
      variantPrice: parseFloat(p.variantPrice || 0),
      quantity: p.quantity || 1,
      productTitle: p.productTitle || "",
      variantTitle: "",
    };
  });
  const calcResult = new BundlePricingCalculator({
    products: [],
    selectedProducts: {},
    bundleType: bundle.bundle_type as "fixed" | "mix_and_match",
    bundleConfig: bundle.bundle_config,
    prebuiltMap: bundleCalcMap,
  }).calculate();
  productsToInclude.forEach(p => {
    const pp = calcResult.perProductPrices[p.productVariantId];
    p.finalPrice = pp ? pp[1] : parseFloat(p.variantPrice || 0);
  });

  // Fetch plan option if available
  let planOption = null;
  if (item.planOptionCode) {
    [planOption] = await db
      .select()
      .from(bundlePlanOptionTable)
      .where(and(
        eq(bundlePlanOptionTable.optionCode, item.planOptionCode),
        eq(bundlePlanOptionTable.bundleId, bundle.id),
        eq(bundlePlanOptionTable.shop, shop)
      ))
      .limit(1);

    // Apply plan option discount (shared utility)
    if (planOption?.discount && planOption.discount.type !== 'none' && planOption.discount.value > 0) {
      const total = productsToInclude.reduce((sum: number, p: any) => sum + p.finalPrice * (p.quantity || 1), 0);
      const planResult = applyPlanDiscount(total, planOption.discount);
      const multiplier = total > 0 ? planResult.price / total : 1;
      productsToInclude.forEach((p: any) => {
        p.finalPrice = Math.round(p.finalPrice * multiplier * 100) / 100;
      });
    }
  }

  return {
    bundle,
    bundleProducts,
    productsToInclude,
    planOption,
    freebies: planOption?.freebies || [],
  };
}

// applyBundlePricing — REMOVED, replaced by BundlePricingCalculator
// applyPlanOptionDiscount — REMOVED, replaced by applyPlanDiscount from plan-discount.ts

// ==========================================
// PRICING CALCULATION
// ==========================================

/**
 * Calculate pricing for a subscription item
 */
export function calculatePricing(
  item: DetectedItem,
  data: SubscriptionData,
  payload: any,
  allLineItems: any[]
): PricingData {
  // Get duration
  let duration: number;
  if (item.type === 'single_product') {
    const planOption = data.planOption;
    if (planOption.plan_type === true) {
      // Customer choice plan - both prepaid and PAYG use _custom_deliveries
      const customDeliveries = item.properties.find(p => p.name === '_custom_deliveries')?.value;
      duration = customDeliveries ? parseInt(customDeliveries) : 3;
    } else {
      duration = planOption.planDuration;
    }
  } else {
    duration = item.duration || 1;
  }

  // Calculate future dates
  const planOption = data.planOption;
  const frequency = planOption?.planFreq?.value;
  const frequencyUnit = planOption?.planFreq?.unit;
  const futureDates = calculateSubscriptionDates(frequency, frequencyUnit, duration - 1);

  // Get base pricing
  let price: number;
  let quantity: number;
  let subtotalAmount: number;

  // Custom-checkout (full-price model) applies the subscription discount via a Shopify
  // CODE → recorded in the order's discount_allocations. Bundles already bake that discount
  // into each product's finalPrice, so the allocation must NOT be re-subtracted for them.
  const isCustomCheckout = item.properties.find(p => p.name === '_sb_custom_checkout')?.value === 'true';

  if (item.type === 'single_product') {
    // Both prepaid and PAYG have _original_price from cart transform (shop currency)
    const originalPriceAttr = item.properties.find(p => p.name === '_original_price')?.value;
    // Fallback to shop_money.amount (shop currency) instead of lineItem.price (presentment)
    const shopPrice = item.lineItem.price_set?.shop_money?.amount || item.lineItem.price;
    price = originalPriceAttr ? parseFloat(originalPriceAttr) : parseFloat(shopPrice);

    // Read quantity from _sb_qty (single source of truth, set by cart transform from _sb.qty)
    const sbQty = item.properties.find(p => p.name === '_sb_qty')?.value;
    quantity = sbQty ? parseInt(sbQty) : 1;

    // Re-applying the plan discount on custom checkout would DOUBLE-discount (it's already in
    // the order's discount_allocations); native/baked lines re-apply from _original_price.
    const discount = data.planOption?.discount;
    if (!isCustomCheckout && discount && discount.type !== 'none' && discount.value > 0) {
      if (discount.type === 'percentage') {
        price = price * (1 - discount.value / 100);
      } else if (discount.type === 'amount') {
        price = Math.max(0, price - discount.value);
      }
    }

    subtotalAmount = price * quantity;
  } else {
    // Bundle: sum of final prices × quantity
    subtotalAmount = data.productsToInclude!.reduce((sum, p) =>
      sum + (parseFloat(p.finalPrice || 0) * (p.quantity || 1)), 0);
    price = subtotalAmount;
    quantity = 1;
  }

  // Apply Shopify-level discount allocations on the cart line (e.g. a
  // checkout discount code like "GETPROTEIN10"). The line's `price` stays
  // at the contract figure; Shopify records the reduction in
  // `discount_allocations[]`. Without this step every timeline entry
  // carries the pre-discount price and renewal orders inflate revenue
  // (and mis-baseline edits / refunds). For prepaid the allocation lives
  // on the dummy "Payment For" line (item.lineItem) with quantity =
  // duration; for PAYG it lives on the real product line with quantity =
  // unit count. Either way distributing across line.quantity gives the
  // per-unit reduction.
  const lineDiscountTotal = (item.lineItem.discount_allocations || []).reduce(
    (sum: number, alloc: any) => sum + parseFloat(alloc.amount || '0'), 0
  );
  // Custom-checkout BUNDLES already bake the subscription discount into each product's
  // finalPrice, while the order's discount_allocations carry that SAME discount — so
  // subtracting it here double-counts and zeroes the subtotal. Single-product custom
  // checkout starts from the full _original_price and still needs this subtraction.
  const skipAllocation = isCustomCheckout && item.type !== 'single_product';
  if (lineDiscountTotal > 0 && !skipAllocation) {
    const lineItemQuantity = Number(item.lineItem.quantity) || quantity || 1;
    const discountPerUnit = lineDiscountTotal / lineItemQuantity;
    price = Math.max(0, price - discountPerUnit);
    subtotalAmount = price * quantity;
  }

  // Determine the source line item for tax extraction
  // For prepaid: item.lineItem is dummy, find actual product by _sb_subscription + variant_id
  // For PAYG: item.lineItem IS the actual product
  let sourceLineItem = item.lineItem;

  if (item.type === 'single_product' && item.paymentMethod === 'prepaid') {
    const sourceVariantId = data.productInfo.productVariantId;
    const originalLineItem = allLineItems.find(li => {
      const itemVariantId = `gid://shopify/ProductVariant/${li.variant_id}`;
      const isSubscription = li.properties?.some((p: any) => p.name === '_sb_subscription' && p.value === 'true');
      return itemVariantId === sourceVariantId && isSubscription;
    });
    if (originalLineItem) {
      sourceLineItem = originalLineItem;
    }
  }

  // Extract tax from line item(s) - per variant, not order total
  let lineItemTaxLines: Array<{ title?: string; price?: string; rate?: number }> = [];
  let totalTaxAmount = 0;

  // Both single and bundle are now a single cart line; tax_lines on that line already
  // carry the aggregate tax for the delivery (dummy line price includes shipping + tax).
  lineItemTaxLines = sourceLineItem.tax_lines || [];
  totalTaxAmount = lineItemTaxLines.reduce(
    (sum, t) => sum + parseFloat(t.price || '0'), 0
  );

  // Extract shipping from order level (use shop currency for order creation compatibility)
  const totalShippingCost = parseFloat(
    payload?.total_shipping_price_set?.shop_money?.amount ||
    payload?.shipping_lines?.[0]?.price || 0
  );
  const taxesIncluded = payload?.taxes_included || false;
  // Use shop currency - timeline stores shop currency for scheduler/order creation
  const currency = item.lineItem.price_set?.shop_money?.currency_code || "USD";

  // Tax titles from line item tax_lines (deduplicated)
  const taxTitles = [...new Set(lineItemTaxLines.map(t => t.title || "Tax"))];

  // Shipping titles: cart transform writes _sb_shipping_service on the dummy
  // line for both prepaid and PAYG post-standardisation. Prefer that; fall
  // back to order-level shipping_lines for any legacy / pre-standardisation
  // line that doesn't carry the attribute.
  const shippingServiceProp = item.properties.find(p => p.name === '_sb_shipping_service')?.value;
  let shippingTitles: string[];
  if (shippingServiceProp) {
    shippingTitles = [shippingServiceProp];
  } else {
    const shippingLines = payload?.shipping_lines || [];
    shippingTitles = shippingLines.map((s: any) => s.title || "Shipping");
  }

  // Per-delivery tax: prefer the cart-transform-supplied attribute (always
  // emitted on tax-exclusive subscription lines for both prepaid and PAYG);
  // fall back to extracting from order tax_lines on tax-inclusive shops or
  // any legacy line that doesn't carry the attribute.
  const taxFromProps = item.properties.find(p => p.name === '_sb_tax_per_delivery')?.value;
  let taxRate = 0;
  let perDeliveryTax = 0;

  if (taxFromProps) {
    perDeliveryTax = parseFloat(taxFromProps) / 100;
    // Canonical tax rate is tax/net regardless of shop mode. On tax-inclusive
    // shops `subtotalAmount` is gross, so we back out the net before dividing.
    // Shopify uses this rate to compute per-line tax in both directions:
    // exclusive (line × rate) and inclusive (line × rate / (1 + rate)).
    const netSubtotal = taxesIncluded ? subtotalAmount - perDeliveryTax : subtotalAmount;
    taxRate = netSubtotal > 0 ? perDeliveryTax / netSubtotal : 0;
  } else if (totalTaxAmount > 0) {
    const lineItemRate = lineItemTaxLines[0]?.rate;
    if (lineItemRate !== undefined) {
      taxRate = lineItemRate;
      perDeliveryTax = taxesIncluded
        ? (subtotalAmount * taxRate) / (1 + taxRate)
        : subtotalAmount * taxRate;
    } else if (taxesIncluded) {
      const priceBeforeTax = subtotalAmount - (totalTaxAmount / duration);
      taxRate = priceBeforeTax > 0 ? ((totalTaxAmount / duration) / priceBeforeTax) : 0;
      perDeliveryTax = (subtotalAmount * taxRate) / (1 + taxRate);
    } else {
      taxRate = subtotalAmount > 0 ? (totalTaxAmount / subtotalAmount) : 0;
      perDeliveryTax = subtotalAmount * taxRate;
    }
  }

  // Per-delivery shipping: prefer the cart-transform-supplied attribute
  // (always present post-standardisation for both prepaid and PAYG). Fall
  // back to order-level total shipping for any legacy line missing it.
  const shippingFromProps = item.properties.find(p => p.name === '_sb_shipping_per_delivery')?.value;
  const perDeliveryShipping = shippingFromProps
    ? parseFloat(shippingFromProps) / 100
    : totalShippingCost;

  const totalAmount = taxesIncluded
    ? subtotalAmount + perDeliveryShipping
    : subtotalAmount + perDeliveryTax + perDeliveryShipping;

  return {
    price,
    quantity,
    subtotalAmount,
    totalAmount,
    taxAmount: perDeliveryTax,
    shippingCost: perDeliveryShipping,
    taxRate,
    taxesIncluded,
    currency,
    taxTitles,
    shippingTitles,
    duration,
    futureDates,
  };
}

// ==========================================
// TIMELINE BUILDING
// ==========================================

/**
 * Build TimelineInput from detected item and fetched data
 * Uses standardized `products` array for both single product and bundles
 */
export function buildTimelineInput(
  item: DetectedItem,
  data: SubscriptionData,
  pricing: PricingData,
  payload: any,
  settings: any,
  allLineItems: any[]  // Added for per-variant tax extraction
): TimelineInput {
  // Build products array - standardized for both single product and bundles
  let products: Array<{
    variantId: string;
    productId: string;
    productTitle: string;
    originalPrice: number;
    price: number;
    quantity: number;
    taxable: boolean;
    taxLines: Array<{ title: string; price: number; rate: number }>;
  }>;

  // Find source line item for tax info
  // For prepaid: item.lineItem is dummy, need to find actual product
  // For PAYG: item.lineItem IS the actual product
  let sourceLineItem = item.lineItem;
  if (item.type === 'single_product' && item.paymentMethod === 'prepaid') {
    const sourceVariantId = data.productInfo?.productVariantId;
    const originalLineItem = allLineItems.find(li => {
      const itemVariantId = `gid://shopify/ProductVariant/${li.variant_id}`;
      const isSubscription = li.properties?.some((p: any) => p.name === '_sb_subscription' && p.value === 'true');
      return itemVariantId === sourceVariantId && isSubscription;
    });
    if (originalLineItem) sourceLineItem = originalLineItem;
  }

  // Both single and bundle: products[].price is the widget-supplied value as-is.
  // Net on tax-exclusive shops, gross on tax-inclusive shops. The scheduler
  // pairs this with `taxesIncluded` on the orderCreate input so Shopify
  // interprets the prices in the right mode. Per-product `taxLines` is unused
  // downstream (scheduler reads entry-level tax) — kept as [] for shape.
  if (item.type === 'single_product') {
    const productTitle = data.productInfo?.productTitle || item.lineItem.title || "Product";
    const originalPrice = data.productInfo?.originalPrice || pricing.price;

    const productTaxable = item.paymentMethod === 'prepaid'
      ? (data.productInfo?.taxable ?? true)
      : (sourceLineItem.taxable ?? true);

    products = [{
      variantId: data.productInfo.productVariantId,
      productId: data.productInfo.productId,
      productTitle,
      originalPrice,
      price: pricing.price,
      quantity: pricing.quantity,
      taxable: productTaxable,
      taxLines: [],
    }];
  } else {
    products = data.productsToInclude!.map(p => ({
      variantId: p.productVariantId,
      productId: p.productId,
      productTitle: p.productTitle || "Product",
      originalPrice: parseFloat(p.variantPrice || p.finalPrice || 0),
      price: parseFloat(p.finalPrice || 0),
      quantity: p.quantity || 1,
      taxable: true,
      taxLines: [],
    }));
  }

  const baseInput: TimelineInput = {
    subscriptionType: item.type === 'single_product' ? 'subscription' : 'bundle',
    paymentMethod: item.paymentMethod,
    orderCreatedAt: payload.created_at,
    orderName: payload.name,
    planReferenceCode: item.optionCode?.toString() || item.planOptionCode?.toString() || '',
    futureDates: pricing.futureDates,
    products, // STANDARDIZED: array with 1 item for single, N items for bundles
    subtotalAmount: pricing.subtotalAmount,
    totalAmount: pricing.totalAmount,
    taxAmount: pricing.taxAmount,
    shippingCost: pricing.shippingCost,
    taxRate: pricing.taxRate,
    taxesIncluded: pricing.taxesIncluded,
    currency: pricing.currency,
    taxTitles: pricing.taxTitles,
    shippingTitles: pricing.shippingTitles,
    batchMode: (settings.order_placement_mode || 'individual') as 'individual' | 'batch',
    batchTime: settings.order_placement_time,
    batchTimezone: settings.order_placement_timezone,
  };

  if (item.type === 'single_product') {
    return {
      ...baseInput,
      freebies: data.freebies?.map(f => ({
        variantId: f.variantId,
        nthOrder: f.nthOrder,
      })) || [],
    };
  }

  // Bundle - add bundle metadata
  return {
    ...baseInput,
    bundleCode: item.bundleCode?.toString(),
    bundleType: data.bundle.bundle_type,
    bundleConfig: data.bundle.bundle_config,
    freebies: data.freebies?.map(f => ({
      variantId: f.variantId,
      nthOrder: f.nthOrder,
    })) || [],
  };
}

// Extract the customer's real shipping (or billing) address from the order payload, for
// server-side tax computation. Returns null when the order carries no address.
function extractAddressForTax(payload: any) {
  const raw = payload?.shipping_address || payload?.billing_address;
  if (!raw) return null;
  return {
    country: raw.country_code || raw.country || null,
    province: raw.province_code || raw.province || null,
    postalCode: raw.zip || null,
    city: raw.city || null,
    address1: raw.address1 || null,
  };
}

// ==========================================
// MAIN PROCESSING FUNCTION
// ==========================================

/**
 * Process a single subscription item completely
 * Returns timeline and metadata needed for saving
 */
export async function processSubscriptionItem(
  item: DetectedItem,
  shop: string,
  payload: any,
  allLineItems: any[],
  settings: any,
  admin?: any
): Promise<{
  timeline: any[];
  data: SubscriptionData;
  pricing: PricingData;
} | null> {
  // 1. Fetch data
  const data = await fetchSubscriptionData(item, shop, admin);
  if (!data) {
    return null;
  }

  // 2. Calculate pricing
  const pricing = calculatePricing(item, data, payload, allLineItems);

  // 3. Build timeline input
  const timelineInput = buildTimelineInput(item, data, pricing, payload, settings, allLineItems);

  // 3b. Tax-inclusive shops: the widget doesn't pre-estimate tax (nothing additive to
  // collect), so compute the real per-delivery tax from the actual variants + the
  // customer's address instead of the unreliable dummy-line fallback. Exclusive shops
  // keep the widget's _sb_tax_per_delivery (baked into the dummy price).
  if (timelineInput.taxesIncluded && admin) {
    const serverTax = await computeTimelineTax(admin, timelineInput.products, extractAddressForTax(payload));
    if (serverTax) {
      timelineInput.taxAmount = serverTax.amount;
      timelineInput.taxRate = serverTax.rate;
      if (serverTax.taxLines.length > 0) {
        timelineInput.taxTitles = [...new Set(serverTax.taxLines.map((l) => l.title))];
      }
    }
  }

  // 4. Create timeline (ONE CALL!)
  const timeline = createTimeline(timelineInput);

  return { timeline, data, pricing };
}
