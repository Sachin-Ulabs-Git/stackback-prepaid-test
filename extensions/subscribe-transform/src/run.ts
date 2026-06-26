// Cart transform — unified line context for single + bundle + one-time bundle
import { normalizeMetafield } from './metafield-compact';

// ==========================================
// TYPES
// ==========================================

interface PlanFrequency {
  unit: 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';
  value: number;
}

interface DiscountConfig {
  type: 'none' | 'percentage' | 'amount';
  value?: number;
}

interface SubscriptionOption {
  optionCode: string;
  planFreq?: PlanFrequency;
  planDuration?: number;
  plan_type?: boolean;
  discount?: DiscountConfig;
}

interface LineProduct {
  variantId: string;
  productTitle: string;
  variantTitle: string;
  quantity: number;
  originalPrice: number;     // pre-discount, shop currency
  finalPrice: number;        // post-discount, shop currency
  presentmentPrice: number;  // post-discount, presentment currency (for display)
}

interface LineContext {
  lineId: string;
  type: 'single' | 'bundle' | 'bundle_one_time';
  paymentType: 'prepaid' | 'pay_as_you_go' | 'one_time';
  title: string;
  optionCode: string | null;
  option: SubscriptionOption | null;
  duration: number;
  currency: string;
  products: LineProduct[];
  totalFinalPrice: number;          // shop currency
  presentmentFinalPrice: number;    // presentment currency
  shippingPerDelivery: number;      // presentment
  taxPerDelivery: number;           // presentment
  shopShippingPerDelivery: number;
  shopTaxPerDelivery: number;
  shippingService: string | null;
  taxesIncluded: boolean;             // tax already inside presentmentFinalPrice; don't add to dummy price
  // bundle-only:
  bundleCode?: string;
  bundleType?: 'fixed' | 'mix_and_match';
  bundleConfig?: any;
  selectedProductsRaw?: string;
}

// ==========================================
// INPUT ATTRIBUTE PARSING
// ==========================================

// _sb JSON keys: po=purchase_option, pt=purchase_type, pay=payment_type, mc=main_code, oc=option_code, cd=custom_deliveries
interface SbInput { po?: string; pt?: string; pay?: string; mc?: string; oc?: string; cd?: string | number; pbv?: number; }

// _sb_ship JSON keys: svc=shipping_service, ppd=shipping_per_delivery (cents),
//                     tpd=tax_per_delivery (cents), tincl="1" when taxes are
//                     already included in the variant price (don't bake in).
interface SbShipInput { svc?: string; ppd?: number | string; tpd?: number | string; tincl?: string; }

// _sb_edit JSON keys: sid=subscription_id, st=subscription_type, di=delivery_index, ui=update_index, lt=link_type, tc=total_charge
interface SbEditInput { sid?: string; st?: string; di?: string; ui?: string; lt?: string; tc?: string; }

function parseSb(line: any): SbInput | null {
  const raw = line.sb?.value;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function parseSbShip(line: any): SbShipInput | null {
  const raw = line.sbShip?.value;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function parseSbEdit(line: any): SbEditInput | null {
  const raw = line.sbEdit?.value;
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

// ==========================================
// GENERIC HELPERS
// ==========================================

function parsePlansConfig(raw: string | null): any {
  if (!raw) return null;
  try { return normalizeMetafield(JSON.parse(raw)); } catch { return null; }
}

function findOptionByCode(options: any[], code: string): any {
  if (!options || !Array.isArray(options)) return null;
  const baseCode = String(code).split("-")[0];
  return options.find(opt => String(opt.optionCode) === baseCode) || null;
}

function applyDiscount(price: number, discount: any): number {
  if (!discount || discount.type === 'none' || !discount.value || discount.value <= 0) return price;
  if (discount.type === 'percentage') return price * (1 - discount.value / 100);
  if (discount.type === 'amount') return Math.max(0, price - discount.value);
  return price;
}

function getDuration(selectedOption: any, customDeliveriesValue: string | null): number {
  if (customDeliveriesValue) return parseInt(customDeliveriesValue);
  return selectedOption?.planDuration || 1;
}

// ==========================================
// SHARED INPUT PARSERS
// ==========================================

interface ShipTax {
  shipping: number;
  tax: number;
  shopShipping: number;
  shopTax: number;
  service: string | null;
  taxesIncluded: boolean;
}

function extractShipTax(sbShip: SbShipInput | null, rate: number): ShipTax {
  const shipping = sbShip?.ppd ? parseFloat(String(sbShip.ppd)) / 100 : 0;
  const tax      = sbShip?.tpd ? parseFloat(String(sbShip.tpd)) / 100 : 0;
  return {
    shipping,
    tax,
    shopShipping: shipping / rate,
    shopTax: tax / rate,
    service: sbShip?.svc || null,
    taxesIncluded: sbShip?.tincl === "1",
  };
}

interface ParsedProduct {
  variantId: string;
  quantity: number;
  basePrice: number;
  productTitle: string;
  variantTitle: string;
}

function parseSelectedProducts(raw: string | null): ParsedProduct[] | null {
  if (!raw) return null;
  let parsed: Record<string, number | [number, number, string?, string?]>;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const entries = Object.entries(parsed).filter(([_, val]) => {
    const qty = Array.isArray(val) ? val[0] : val;
    return qty > 0;
  });
  if (entries.length === 0) return null;
  return entries.map(([variantId, val]) => {
    const arr = Array.isArray(val) ? val : [val as number, 0];
    return {
      variantId,
      quantity: arr[0] as number,
      basePrice: Number(arr[1]) || 0,
      productTitle: (arr[2] as string) || "",
      variantTitle: (arr[3] as string) || "",
    };
  });
}

// ==========================================
// SHARED OUTPUT BUILDERS
// ==========================================

function buildSubscriptionInfo(planFreq: any, duration: number): string {
  if (!planFreq) return '';
  const unit = planFreq.unit || 'month';
  const value = planFreq.value || 1;
  const unitPlural = value > 1 && !unit.endsWith('s') ? unit + 's' : unit;
  return `Every ${value} ${unitPlural} for ${duration} deliveries`;
}

function toVariantGid(id: string): string {
  if (!id) return id;
  if (id.startsWith("gid://")) return id;
  return `gid://shopify/ProductVariant/${id}`;
}

function buildExpandedItem(merchandiseId: string, quantity: number, price: number, attributes?: any[]): any {
  const item: any = {
    merchandiseId: toVariantGid(merchandiseId),
    quantity,
    price: { adjustment: { fixedPricePerUnit: { amount: price.toFixed(2) } } },
  };
  if (attributes) item.attributes = attributes;
  return item;
}

function buildShippingAttrs(opts: {
  shipping: number;
  shopShipping: number;
  tax: number;
  shopTax: number;
  service: string | null;
  currency: string;
}): any[] {
  return [
    ...(opts.shipping > 0 ? [
      { key: "_sb_shipping_per_delivery", value: String(Math.round(opts.shopShipping * 100)) },
      { key: "Includes Shipping per delivery", value: `${opts.currency} ${opts.shipping.toFixed(2)}` }
    ] : []),
    ...(opts.service ? [{ key: "_sb_shipping_service", value: opts.service }] : []),
    ...(opts.tax > 0 ? [
      { key: "_sb_tax_per_delivery", value: String(Math.round(opts.shopTax * 100)) },
      { key: "Includes Tax", value: `${opts.currency} ${opts.tax.toFixed(2)}` }
    ] : []),
  ];
}

function buildProductBreakdownAttrs(
  products: Array<{ productTitle: string; variantTitle: string; quantity: number; presentmentPrice: number }>,
  currency: string,
): any[] {
  return products
    .filter(p => p.productTitle && p.productTitle !== "Product")
    .map(p => {
      const displayTitle = p.variantTitle && p.variantTitle !== "Default Title"
        ? `${p.productTitle} - ${p.variantTitle}` : p.productTitle;
      return {
        key: `  ${displayTitle}`,
        value: `× ${p.quantity} = ${currency} ${(p.presentmentPrice * p.quantity).toFixed(2)}`,
      };
    });
}

// ==========================================
// PLAN LOOKUP (single)
// ==========================================

function findSubscriptionOption(
  subscriptions: Record<string, any>,
  optionCode: string
): { option: SubscriptionOption | null; title: string } {
  for (const subCode of Object.keys(subscriptions)) {
    const sub = subscriptions[subCode];
    const found = findOptionByCode(sub.options, optionCode);
    if (found) {
      return {
        option: found as SubscriptionOption,
        title: sub.title || `Plan ${subCode}`,
      };
    }
  }
  return { option: null, title: 'Subscription' };
}

// ==========================================
// LINE CONTEXT BUILDER (unified)
// ==========================================

function buildLineContext(
  line: any,
  plansConfig: any,
  sb: SbInput,
  sbShip: SbShipInput | null,
  rate: number
): LineContext | null {
  const purchaseOption = sb.po;
  const purchaseType = sb.pt;
  const paymentType = (sb.pay || 'prepaid') as 'prepaid' | 'pay_as_you_go';
  const optionCode = sb.oc || null;
  const mainCode = sb.mc;
  const currency = line.cost.amountPerQuantity.currencyCode;
  const selectedProductsRaw = line.selectedProducts?.value || null;
  const ship = extractShipTax(sbShip, rate);

  const parsed = parseSelectedProducts(selectedProductsRaw);
  if (!parsed || !parsed.length) return null;

  // ===== SINGLE PRODUCT =====
  if (purchaseOption === 'single') {
    if (!optionCode) return null;
    const subscriptions = plansConfig?.purchase_options?.Subscriptions || {};
    const { option, title } = findSubscriptionOption(subscriptions, optionCode);
    if (!option) return null;

    if (parsed.length > 1) {
      console.warn(`⚠️ Single-product line has ${parsed.length} entries in _selected_products; using first`);
    }
    const p = parsed[0];

    // basePrice is treated as presentment currency input (matches pre-refactor single behavior).
    const basePricePresent = p.basePrice;
    const discountedPresent = applyDiscount(basePricePresent, option.discount || null);
    const originalPriceShop = basePricePresent / rate;
    const finalPriceShop    = discountedPresent / rate;
    const presentmentPrice  = discountedPresent;

    const duration = getDuration(option, sb.cd != null ? String(sb.cd) : null);

    const product: LineProduct = {
      variantId: p.variantId,
      productTitle: p.productTitle,
      variantTitle: p.variantTitle,
      quantity: p.quantity,
      originalPrice: originalPriceShop,
      finalPrice: finalPriceShop,
      presentmentPrice,
    };

    return {
      lineId: line.id,
      type: 'single',
      paymentType,
      title,
      optionCode,
      option,
      duration,
      currency,
      products: [product],
      totalFinalPrice: finalPriceShop * p.quantity,
      presentmentFinalPrice: presentmentPrice * p.quantity,
      shippingPerDelivery: ship.shipping,
      taxPerDelivery: ship.tax,
      shopShippingPerDelivery: ship.shopShipping,
      shopTaxPerDelivery: ship.shopTax,
      shippingService: ship.service,
      taxesIncluded: ship.taxesIncluded,
    };
  }

  // ===== BUNDLE (subscription or one-time) =====
  if (purchaseOption === 'bundle' && mainCode) {
    const bundleData = plansConfig?.purchase_options?.Bundles?.[mainCode];
    if (!bundleData) return null;

    const bundleType = bundleData.bundle_type as 'fixed' | 'mix_and_match';

    // basePrice from widget is treated as shop currency for bundles (matches pre-refactor bundle behavior).
    let totalFinalPrice = parsed.reduce((sum, p) => sum + p.basePrice * p.quantity, 0);
    const totalOriginalPrice = totalFinalPrice;

    let option: SubscriptionOption | null = null;
    let duration = 1;

    if (purchaseType === 'subscription' && optionCode) {
      option = findOptionByCode(bundleData.payment_options, optionCode);
      if (option?.discount) {
        totalFinalPrice = applyDiscount(totalFinalPrice, option.discount);
      }
      duration = option ? getDuration(option, sb.cd != null ? String(sb.cd) : null) : 1;
    }

    const subDiscountMultiplier = totalOriginalPrice > 0 ? totalFinalPrice / totalOriginalPrice : 1;
    const products: LineProduct[] = parsed.map(p => {
      const finalPrice = Math.round(p.basePrice * subDiscountMultiplier * 100) / 100;
      return {
        variantId: p.variantId,
        productTitle: p.productTitle || 'Product',
        variantTitle: p.variantTitle,
        quantity: p.quantity,
        originalPrice: p.basePrice,
        finalPrice,
        presentmentPrice: finalPrice * rate,
      };
    });

    const isOneTime = purchaseType === 'one_time';

    return {
      lineId: line.id,
      type: isOneTime ? 'bundle_one_time' : 'bundle',
      paymentType: isOneTime ? 'one_time' : paymentType,
      title: bundleData.title || 'Bundle',
      optionCode,
      option,
      duration,
      currency,
      products,
      totalFinalPrice,
      presentmentFinalPrice: totalFinalPrice * rate,
      shippingPerDelivery: ship.shipping,
      taxPerDelivery: ship.tax,
      shopShippingPerDelivery: ship.shopShipping,
      shopTaxPerDelivery: ship.shopTax,
      shippingService: ship.service,
      taxesIncluded: ship.taxesIncluded,
      bundleCode: mainCode,
      bundleType,
      bundleConfig: bundleData.bundle_config,
      selectedProductsRaw: selectedProductsRaw || undefined,
    };
  }

  return null;
}

// ==========================================
// ATTRIBUTE BUILDERS
// ==========================================

function buildLineDummyAttributes(ctx: LineContext): any[] {
  const subscriptionInfo = buildSubscriptionInfo(ctx.option?.planFreq, ctx.duration);
  const totalQty = ctx.products.reduce((sum, p) => sum + p.quantity, 0);
  const attrs: any[] = [
    { key: "_sb_subscription", value: "true" },
    { key: "_payment_method", value: ctx.paymentType },
  ];

  if (ctx.type === 'single') {
    const p = ctx.products[0];
    attrs.push({ key: "_plan_option_code", value: String(ctx.optionCode) });
    attrs.push({ key: "_original_price", value: String(p.originalPrice) });
    if (p.quantity > 1) attrs.push({ key: "_sb_qty", value: String(p.quantity) });
    if (ctx.option?.plan_type === true) {
      attrs.push({ key: "_custom_deliveries", value: ctx.duration.toString() });
    }
  } else {
    attrs.push({ key: "_bundle_code", value: String(ctx.bundleCode) });
    attrs.push({ key: "_bundle_plan_option", value: String(ctx.optionCode || "") });
    attrs.push({ key: "_bundle_duration", value: String(ctx.duration) });
    if (ctx.bundleType === 'mix_and_match' && ctx.selectedProductsRaw) {
      attrs.push({ key: "_selected_products", value: ctx.selectedProductsRaw });
    }
  }

  if (subscriptionInfo) attrs.push({ key: "Info", value: subscriptionInfo });

  if (ctx.type === 'single') {
    attrs.push({ key: "_original_variant_id", value: ctx.products[0].variantId });
  }
  attrs.push({ key: "_sb_plan_title", value: ctx.title });

  const hasDisplayable = ctx.products.some(p => p.productTitle && p.productTitle !== 'Product');
  if (hasDisplayable) {
    attrs.push({ key: "Contains", value: `${totalQty} ${totalQty === 1 ? 'product' : 'products'}` });
    attrs.push(...buildProductBreakdownAttrs(
      ctx.products.map(p => ({
        productTitle: p.productTitle,
        variantTitle: p.variantTitle,
        quantity: p.quantity,
        presentmentPrice: p.presentmentPrice,
      })),
      ctx.currency,
    ));
  }

  attrs.push(...buildShippingAttrs({
    shipping: ctx.shippingPerDelivery,
    shopShipping: ctx.shopShippingPerDelivery,
    tax: ctx.taxPerDelivery,
    shopTax: ctx.shopTaxPerDelivery,
    service: ctx.shippingService,
    currency: ctx.currency,
  }));

  return attrs;
}

function buildOneTimeBundleAttributes(ctx: LineContext): any[] {
  return [
    { key: "_bundle_code", value: String(ctx.bundleCode) },
    { key: "_purchase_type", value: "one_time" },
    ...(ctx.bundleType === 'mix_and_match' && ctx.selectedProductsRaw
      ? [{ key: "_selected_products", value: ctx.selectedProductsRaw }]
      : []),
  ];
}

// ==========================================
// EXPANDERS
// ==========================================

function expandAsDummy(ctx: LineContext, dummyProductId: string): any[] {
  const attrs = buildLineDummyAttributes(ctx);
  const quantity = ctx.paymentType === 'prepaid' ? ctx.duration : 1;
  // On tax-inclusive shops the variant price already contains tax, so we don't
  // re-add taxPerDelivery to the dummy line price (which would double-charge).
  // The tax amount still flows through to the webhook via _sb_tax_per_delivery
  // so the timeline gets the correct breakdown.
  const pricePerDelivery = ctx.taxesIncluded
    ? ctx.presentmentFinalPrice + ctx.shippingPerDelivery
    : ctx.presentmentFinalPrice + ctx.shippingPerDelivery + ctx.taxPerDelivery;

  const payLabel = ctx.paymentType === 'prepaid' ? 'Prepaid' : 'PAYG';
  const typeLabel = ctx.type === 'single' ? 'single' : 'Bundle';
  const taxNote = ctx.taxPerDelivery > 0
    ? (ctx.taxesIncluded ? `, tax-incl: ${ctx.taxPerDelivery.toFixed(2)}` : `, tax: ${ctx.taxPerDelivery.toFixed(2)}`)
    : '';
  console.log(`✅ ${payLabel} ${typeLabel}: qty=${quantity}, price/delivery: ${ctx.currency} ${pricePerDelivery.toFixed(2)} (items: ${ctx.presentmentFinalPrice.toFixed(2)}${ctx.shippingPerDelivery > 0 ? `, shipping: ${ctx.shippingPerDelivery.toFixed(2)}` : ''}${taxNote})`);

  return [buildExpandedItem(dummyProductId, quantity, pricePerDelivery, attrs)];
}

function expandOneTimeBundle(ctx: LineContext): any[] {
  const attrs = buildOneTimeBundleAttributes(ctx);
  const expandedItems = ctx.products.map(p =>
    buildExpandedItem(p.variantId, p.quantity, p.presentmentPrice, attrs)
  );
  console.log(`🛒 One-Time Bundle: ${ctx.products.length} products, total ${ctx.currency} ${ctx.presentmentFinalPrice.toFixed(2)}`);
  return expandedItems;
}

// ==========================================
// ORDER EDIT
// ==========================================

function buildOrderEditExpandOperation(item: {
  lineId: string;
  totalCharge: number;
  line: any;
  sbEdit: SbEditInput;
  sbShip: SbShipInput | null;
}) {
  const { line, totalCharge, lineId, sbEdit, sbShip } = item;
  const linkType = sbEdit.lt;
  const isOriginalPayment = linkType === "original";

  const editAttributes = [
    { key: "_sb_order_edit", value: "true" },
    { key: "_subscription_id", value: sbEdit.sid || "" },
    { key: "_subscription_type", value: sbEdit.st || "" },
    { key: "_delivery_index", value: sbEdit.di || "" },
    { key: "_update_index", value: sbEdit.ui || "" },
    { key: "_link_type", value: linkType || "" },
    { key: "_total_charge", value: totalCharge.toString() },
    ...(isOriginalPayment ? [{ key: "Info", value: `Order #${sbEdit.di}` }] : []),
    ...(sbShip?.svc ? [{ key: "_sb_shipping_service", value: sbShip.svc }] : []),
    ...(sbShip?.ppd ? [{ key: "_sb_shipping_per_delivery", value: String(sbShip.ppd) }] : []),
  ];

  return {
    lineExpand: {
      cartLineId: lineId,
      title: isOriginalPayment ? "Subscription Payment" : "Subscription Edit",
      expandedCartItems: [{
        merchandiseId: line.merchandise.id,
        quantity: 1,
        price: { adjustment: { fixedPricePerUnit: { amount: totalCharge.toFixed(2) } } },
        attributes: editAttributes,
      }],
    },
  };
}

// ==========================================
// MAIN
// ==========================================

export function run(input) {
  const operations = [];
  const ADD_ON_PRODUCT_ID = input.shop?.futureDeliveriesProduct?.value;
  const presentmentCurrencyRate = parseFloat(input.presentmentCurrencyRate || "1");
  console.log(`💱 presentmentCurrencyRate: ${presentmentCurrencyRate}`);
  console.log("ADD_ON_PRODUCT_ID:", ADD_ON_PRODUCT_ID);

  // Order edits first — one-shot path, mutually exclusive with subscription processing on the same line
  const processedOrderEditLines = new Set<string>();
  for (const line of input.cart.lines) {
    const sbEdit = parseSbEdit(line);
    if (!sbEdit) continue;
    const sbShip = parseSbShip(line);
    const totalCharge = parseFloat(sbEdit.tc || '0');
    console.log(`📝 Processing order edit for ${sbEdit.sid}-${sbEdit.di}, charge: $${totalCharge.toFixed(2)}`);
    operations.push(buildOrderEditExpandOperation({ lineId: line.id, totalCharge, line, sbEdit, sbShip }));
    processedOrderEditLines.add(line.id);
  }

  // Subscription + bundle processing
  input.cart.lines.forEach((line, index) => {
    if (processedOrderEditLines.has(line.id)) return;
    const sb = parseSb(line);
    if (!sb) return;

    const sbShip = parseSbShip(line);
    const plansConfig = parsePlansConfig(line.merchandise?.plansConfig?.value);
    const ctx = buildLineContext(line, plansConfig, sb, sbShip, presentmentCurrencyRate);
    if (!ctx) return;

    console.log(`📦 Line ${index + 1}: ${ctx.type} ${ctx.paymentType} "${ctx.title}"`);

    // Single-product subscription must have a valid plan frequency + duration
    if (ctx.type === 'single' && (!ctx.option?.planFreq?.value || ctx.duration <= 0)) {
      console.error(`❌ Line ${index + 1}: Invalid frequency/duration for ${ctx.paymentType}`);
      return;
    }

    const expandedCartItems = ctx.type === 'bundle_one_time'
      ? expandOneTimeBundle(ctx)
      : expandAsDummy(ctx, ADD_ON_PRODUCT_ID);

    operations.push({
      lineExpand: {
        cartLineId: ctx.lineId,
        title: ctx.title,
        expandedCartItems,
      },
    });
  });

  return { operations };
}
