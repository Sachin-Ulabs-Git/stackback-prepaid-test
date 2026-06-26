// app/utils/timeline-creator.ts
// Unified timeline creation - ONE function for all subscription types

// ==========================================
// PRODUCT TYPE (standardized)
// ==========================================

export interface TimelineProduct {
  variantId: string;
  productId: string;
  productTitle: string;
  originalPrice: number;  // Original Shopify price (before discounts)
  price: number;          // Final price (after bundle/plan discounts)
  quantity: number;
  taxable?: boolean;      // Whether this product is taxable (default: true)
  taxLines?: Array<{      // Per-product tax info from original order
    title: string;
    price: number;
    rate: number;
  }>;
}

// ==========================================
// INPUT TYPE
// ==========================================

export interface TimelineInput {
  // What type of subscription
  subscriptionType: 'subscription' | 'bundle';
  paymentMethod: 'prepaid' | 'pay_as_you_go' | 'one_time';

  // Order info
  orderCreatedAt: string;
  orderName: string;
  planReferenceCode: string;

  // Dates for future deliveries (already calculated)
  futureDates: string[];

  // STANDARDIZED: Products array (1 for single product, N for bundles)
  products: TimelineProduct[];

  // Bundle metadata (only for bundles)
  bundleCode?: string;
  bundleType?: string;
  bundleConfig?: any;

  // Freebies
  freebies?: Array<{
    variantId: string;
    nthOrder: number;
  }>;

  // Pricing
  subtotalAmount: number;
  totalAmount: number;

  // Tax & Shipping
  taxAmount: number;
  shippingCost: number;
  taxRate: number;
  taxesIncluded: boolean;
  currency: string;
  taxTitles: string[];
  shippingTitles: string[];

  // Batch mode (optional)
  batchMode?: 'individual' | 'batch';
  batchTime?: string;
  batchTimezone?: string;
}

// ==========================================
// TIMELINE ENTRY TYPE
// ==========================================

export interface TimelineEntry {
  // Core delivery info
  datetime: string;
  deliveryNumber: number;
  status: number;
  orderName: string;
  payment_method: 'prepaid' | 'pay_as_you_go' | 'one_time';

  // STANDARDIZED: Products array (1 for single, N for bundles)
  products: TimelineProduct[];

  // Plan reference
  plan_option_code: string;

  // Pricing
  subtotalAmount: number;
  totalAmount: number;
  taxAmount: number;
  shippingCost: number;
  taxRate: number;
  taxesIncluded: boolean;
  currency: string;
  taxTitles: string[];
  shippingTitles: string[];

  // Bundle metadata (only for bundles)
  bundle_code?: string;
  bundle_type?: string;
  bundle_config?: any;

  // Single product extras
  freebieIds?: string[];
  additionalProducts?: any[];

  // PAYG specific
  first_payment?: boolean;

  // Order info (for completed orders)
  orderInfo?: {
    totalAmount: number;
    lineItemsCount: number;
    hasFreebies: boolean;
    hasAdditionalProducts: boolean;
    mainProductQuantity: number;
  };
}

// ==========================================
// MAIN FUNCTION
// ==========================================

/**
 * Creates timeline array for any subscription type
 * Returns [null, delivery1, delivery2, ...deliveryN]
 */
export function createTimeline(input: TimelineInput): (TimelineEntry | null)[] {
  const {
    subscriptionType,
    paymentMethod,
    orderCreatedAt,
    orderName,
    planReferenceCode,
    futureDates,
    products,
    bundleCode,
    bundleType,
    bundleConfig,
    freebies = [],
    subtotalAmount,
    totalAmount,
    taxAmount,
    shippingCost,
    taxRate,
    taxesIncluded,
    currency,
    taxTitles,
    shippingTitles,
    batchMode = 'individual',
    batchTime,
    batchTimezone,
  } = input;

  const isBundle = subscriptionType === 'bundle';
  const isPAYG = paymentMethod === 'pay_as_you_go';

  // Common fields for all deliveries
  const commonFields = {
    payment_method: paymentMethod,
    products,
    plan_option_code: planReferenceCode,
    taxAmount,
    shippingCost,
    taxRate,
    taxesIncluded,
    currency,
    subtotalAmount,
    totalAmount,
    taxTitles,
    shippingTitles,
    // Bundle metadata (will be undefined for single product)
    ...(isBundle && {
      bundle_code: bundleCode,
      bundle_type: bundleType,
      bundle_config: bundleConfig,
    }),
  };

  // Build first delivery
  // Both payment methods: status 0 (pending). Scheduler runs createorders to produce
  // the real-variant delivery order. For PAYG, the webhook stamps first_payment=true
  // on index 1 so reminder/pause jobs correctly skip it.
  const firstDelivery: TimelineEntry = {
    ...commonFields,
    datetime: orderCreatedAt,
    deliveryNumber: 1,
    status: 0,
    orderName: '',
    // Freebies (applies to both single product and bundles)
    freebieIds: freebies.filter(f => f.nthOrder === 1).map(f => f.variantId),
    // Single product extras
    ...(!isBundle && {
      additionalProducts: [],
    }),
    // PAYG specific
    ...(isPAYG && { first_payment: false }),
    // Order info - only for PAYG (prepaid will get this when job creates order)
    ...(isPAYG && {
      orderInfo: {
        totalAmount,
        lineItemsCount: products.length + freebies.filter(f => f.nthOrder === 1).length,
        hasFreebies: freebies.some(f => f.nthOrder === 1),
        hasAdditionalProducts: false,
        mainProductQuantity: products.reduce((sum, p) => sum + p.quantity, 0),
      },
    }),
  };

  // Build future deliveries
  const futureDeliveries: TimelineEntry[] = futureDates.map((date, index) => {
    const deliveryNumber = index + 2;
    const datetime = applyBatchMode(date, batchMode, batchTime, batchTimezone);

    return {
      ...commonFields,
      datetime,
      deliveryNumber,
      status: 0, // pending
      orderName: '',
      // Freebies (applies to both single product and bundles)
      freebieIds: freebies.filter(f => f.nthOrder === deliveryNumber).map(f => f.variantId),
      // Single product extras
      ...(!isBundle && {
        additionalProducts: [],
      }),
      // PAYG specific
      ...(isPAYG && { first_payment: false }),
    };
  });

  // Return 1-indexed timeline: [null, delivery1, delivery2, ...]
  return [null, firstDelivery, ...futureDeliveries];
}

// ==========================================
// HELPER
// ==========================================

function applyBatchMode(date: string, mode: string, batchTime?: string, batchTimezone?: string): string {
  if (mode !== 'batch' || !batchTime) {
    return date;
  }

  const originalDate = new Date(date);
  const [hours, minutes, seconds] = batchTime.split(':').map(Number);
  const timezone = batchTimezone || 'UTC';

  // Get the date components (year, month, day) in the target timezone
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const parts = formatter.formatToParts(originalDate);
  const year = parseInt(parts.find(p => p.type === 'year')?.value || '0');
  const month = parseInt(parts.find(p => p.type === 'month')?.value || '0') - 1; // 0-indexed
  const day = parseInt(parts.find(p => p.type === 'day')?.value || '0');

  // Create a date string in the target timezone and convert to UTC
  // Format: "YYYY-MM-DDTHH:mm:ss" in the target timezone
  const localDateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds || 0).padStart(2, '0')}`;

  // Get the timezone offset at this specific date/time
  const tempDate = new Date(localDateStr + 'Z'); // Treat as UTC temporarily
  const offsetFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    timeZoneName: 'shortOffset',
  });
  const offsetParts = offsetFormatter.formatToParts(tempDate);
  const offsetStr = offsetParts.find(p => p.type === 'timeZoneName')?.value || 'GMT';

  // Parse offset like "GMT+5:30" or "GMT-8"
  let offsetMinutes = 0;
  const offsetMatch = offsetStr.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (offsetMatch) {
    const sign = offsetMatch[1] === '+' ? 1 : -1;
    const offsetHours = parseInt(offsetMatch[2]);
    const offsetMins = parseInt(offsetMatch[3] || '0');
    offsetMinutes = sign * (offsetHours * 60 + offsetMins);
  }

  // Create the final UTC date by subtracting the offset
  const batchDate = new Date(localDateStr + 'Z');
  batchDate.setMinutes(batchDate.getMinutes() - offsetMinutes);

  return batchDate.toISOString();
}
