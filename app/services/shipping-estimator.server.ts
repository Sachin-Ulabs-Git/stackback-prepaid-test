/**
 * Shipping Estimator Service
 *
 * Unified shipping rate calculation for subscriptions and bundles.
 * Uses Shopify draftOrderCalculate — no dependency on saved shipping_rates in DB.
 * Free/flat rate handling is done client-side before this service is called.
 */

import { db } from "../db.server";
import {
  bundleTable,
  bundleProductTable,
} from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";

// ==========================================
// HELPER FUNCTIONS
// ==========================================

/**
 * Decode Shopify shipping rate handle to extract presentment currency price
 * The handle is a JWT-like string containing price_presentment and currency_presentment
 */
function decodeShippingHandle(handle: string): {
  title?: string;
  code?: string;
  source?: string;
  price?: string;
  currency?: string;
  price_presentment?: string;
  currency_presentment?: string;
} | null {
  try {
    // JWT-like string: header.payload.signature
    const parts = handle.split(".");
    if (parts.length < 2) {
      return null;
    }

    const payload = parts[1];

    // Base64url → Base64
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);

    const json = Buffer.from(padded, "base64").toString("utf8");
    return JSON.parse(json);
  } catch (error) {
    return null;
  }
}

// ==========================================
// INTERFACES
// ==========================================

export interface ShippingEstimatorConfig {
  type: "subscription" | "bundle";
  subscribeCode?: number;
  bundleCode?: number;
  variantId?: string | number;
  optionCode?: number;
  duration: number;
  shop: string;
  // Presentment currency for multi-currency support (Shopify handles conversion)
  presentmentCurrencyCode?: string;
  // Customer info (when logged in) - helps carrier-calculated rates
  customerGid?: string;
  customerFirstName?: string;
  customerEmail?: string;
  // Discount to apply to line items in draftOrderCalculate
  appliedDiscount?: {
    // For subscriptions: single discount applied to all line items
    valueType?: "PERCENTAGE" | "FIXED_AMOUNT";
    value?: number;
    description?: string;
    // For bundles: per-product discounts
    type?: "per_product";
    products?: Array<{
      variantId: string;
      quantity: number;
      discount: {
        valueType: "PERCENTAGE" | "FIXED_AMOUNT";
        value: number;
        description?: string;
      };
    }>;
    totalDiscount?: number;
  };
}

export interface ShippingDestination {
  country: string;
  province?: string;
  postalCode?: string;
  city?: string;
  address1?: string;
}

export interface ShippingRateResult {
  service_name: string;
  service_code: string;
  total_price: string; // in cents
  per_delivery_price: string; // in cents
  currency: string;
  rate_type: "live";
  duration: number;
  base_price?: number;
}

export interface ShippingCalculationResult {
  rates: ShippingRateResult[];
  estimatedTax?: {
    amount: number; // in dollars
    currencyCode: string;
  };
}

// ==========================================
// SHIPPING ESTIMATOR CLASS
// ==========================================

interface LineItem {
  variantId: string;
  quantity: number;
}

export class ShippingEstimator {
  private config: ShippingEstimatorConfig;
  private lineItems: LineItem[] = [];
  private initialized: boolean = false;

  constructor(config: ShippingEstimatorConfig) {
    this.config = config;
  }

  /**
   * Initialize the estimator — build lineItems from request data.
   * Only hits DB for fixed bundles (need variant IDs not in request).
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    if (this.config.type === "subscription") {
      this.initSubscriptionLineItems();
    } else if (this.config.type === "bundle") {
      await this.initBundleLineItems();
    }

    this.initialized = true;
  }

  /**
   * Build line items for subscription — entirely from request data, no DB.
   */
  private initSubscriptionLineItems(): void {
    if (!this.config.variantId) {
      return;
    }
    let gid = String(this.config.variantId);
    if (!gid.startsWith("gid://")) {
      gid = `gid://shopify/ProductVariant/${gid}`;
    }
    const qty = (this.config.appliedDiscount?.type === 'per_product' && this.config.appliedDiscount.products?.[0]?.quantity) || 1;
    this.lineItems = [{ variantId: gid, quantity: qty }];
  }

  /**
   * Build line items for bundle.
   * Mix-and-match: from request (appliedDiscount.products).
   * Fixed: from DB (bundle_product table — variant IDs not in request).
   */
  private async initBundleLineItems(): Promise<void> {
    // Mix-and-match: customer's selection is in the request
    if (this.config.appliedDiscount?.type === 'per_product' && this.config.appliedDiscount.products?.length) {
      this.lineItems = this.config.appliedDiscount.products.map(p => {
        let gid = p.variantId;
        if (!gid.startsWith("gid://")) {
          gid = `gid://shopify/ProductVariant/${gid}`;
        }
        return { variantId: gid, quantity: p.quantity || 1 };
      });
      return;
    }

    // Fixed bundle: need variant IDs from DB
    if (!this.config.bundleCode) return;

    const [bundle] = await db
      .select({ id: bundleTable.id })
      .from(bundleTable)
      .where(
        and(
          eq(bundleTable.bundle_code, this.config.bundleCode),
          eq(bundleTable.shop, this.config.shop)
        )
      )
      .limit(1);

    if (!bundle) {
      return;
    }

    const bundleProducts = await db
      .select({ productVariantId: bundleProductTable.productVariantId })
      .from(bundleProductTable)
      .where(
        and(
          eq(bundleProductTable.bundleId, bundle.id),
          eq(bundleProductTable.shop, this.config.shop)
        )
      );

    this.lineItems = bundleProducts
      .filter(p => p.productVariantId)
      .map(p => ({ variantId: p.productVariantId!, quantity: 1 }));
  }

  /**
   * Main method: Calculate shipping rates
   */
  async calculateRates(
    destination: ShippingDestination,
    admin: any,
    timeout: number = 3000
  ): Promise<ShippingRateResult[]> {
    const result = await this.calculateRatesWithTax(destination, admin, timeout);
    return result.rates;
  }

  /**
   * Calculate shipping rates with estimated tax via Shopify draftOrderCalculate.
   * No DB dependency — uses only request data (variant GIDs + address + discount).
   */
  async calculateRatesWithTax(
    destination: ShippingDestination,
    admin: any,
    timeout: number = 3000
  ): Promise<ShippingCalculationResult> {
    if (!this.initialized) {
      await this.initialize();
    }

    const liveResult = await this.fetchLiveRates(destination, admin, timeout);

    if (liveResult && liveResult.rates.length > 0) {
      return liveResult;
    }

    return { rates: [] };
  }

  /**
   * Primary: Fetch live rates from Shopify via draftOrderCalculate
   * Returns both shipping rates and estimated tax
   */
  private async fetchLiveRates(
    destination: ShippingDestination,
    admin: any,
    timeout: number
  ): Promise<{ rates: ShippingRateResult[]; estimatedTax?: { amount: number; currencyCode: string } } | null> {
    if (this.lineItems.length === 0) {
      return null;
    }

    if (!admin) {
      return null;
    }

    // Build line items with appliedDiscount for accurate tax calculation
    let formattedLineItems: any[];

    if (this.config.appliedDiscount?.type === 'per_product' && this.config.appliedDiscount.products) {
      // Bundle: Use per-product discounts
      const productDiscountMap = new Map<string, any>();
      for (const p of this.config.appliedDiscount.products) {
        const normalizedId = p.variantId.replace("gid://shopify/ProductVariant/", "");
        productDiscountMap.set(normalizedId, p.discount);
      }

      formattedLineItems = this.lineItems.map(item => {
        let gid = item.variantId;
        if (!gid.startsWith("gid://")) {
          gid = `gid://shopify/ProductVariant/${gid}`;
        }
        const normalizedId = item.variantId.replace("gid://shopify/ProductVariant/", "");
        const lineItem: any = { variantId: gid, quantity: item.quantity };

        const discount = productDiscountMap.get(normalizedId);
        if (discount) {
          lineItem.appliedDiscount = {
            valueType: discount.valueType,
            value: discount.value,
            description: discount.description || "Bundle discount"
          };
        }
        return lineItem;
      });
    } else if (this.config.appliedDiscount?.valueType && this.config.appliedDiscount?.value) {
      // Subscription: Apply same discount to all line items
      formattedLineItems = this.lineItems.map(item => {
        let gid = item.variantId;
        if (!gid.startsWith("gid://")) {
          gid = `gid://shopify/ProductVariant/${gid}`;
        }
        return {
          variantId: gid,
          quantity: item.quantity,
          appliedDiscount: {
            valueType: this.config.appliedDiscount!.valueType,
            value: this.config.appliedDiscount!.value,
            description: this.config.appliedDiscount!.description || "Subscription discount"
          }
        };
      });
    } else {
      // No discount - just format line items
      formattedLineItems = this.lineItems.map(item => {
        let gid = item.variantId;
        if (!gid.startsWith("gid://")) {
          gid = `gid://shopify/ProductVariant/${gid}`;
        }
        return { variantId: gid, quantity: item.quantity };
      });
    }

    const draftOrderInput: any = {
      lineItems: formattedLineItems,
      shippingAddress: {
        address1: destination.address1 || "123 Main Street",
        city: destination.city || "City",
        provinceCode: destination.province || "",
        countryCode: destination.country,
        zip: destination.postalCode || "10001",
      },
      billingAddress: {
        address1: destination.address1 || "123 Main Street",
        city: destination.city || "City",
        provinceCode: destination.province || "",
        countryCode: destination.country,
        zip: destination.postalCode || "10001",
      },
    };

    // Add customer info if available (helps carrier-calculated rates)
    if (this.config.customerGid) {
      draftOrderInput.customerId = this.config.customerGid;
      if (this.config.customerEmail) {
        draftOrderInput.email = this.config.customerEmail;
      }
      if (this.config.customerFirstName) {
        draftOrderInput.shippingAddress.firstName = this.config.customerFirstName;
        draftOrderInput.billingAddress.firstName = this.config.customerFirstName;
      }
    }

    // Add presentment currency if specified (for multi-currency support)
    if (this.config.presentmentCurrencyCode) {
      draftOrderInput.presentmentCurrencyCode = this.config.presentmentCurrencyCode;
    }

    try {
      // Race between fetch and timeout
      const result = await Promise.race([
        this.callDraftOrderCalculate(admin, draftOrderInput),
        this.createTimeout(timeout),
      ]);

      if (!result || !result.shippingRates || result.shippingRates.length === 0) {
        return null;
      }

      // Extract tax info
      const estimatedTax = result.totalTax ? {
        amount: parseFloat(result.totalTax.amount),
        currencyCode: result.totalTax.currencyCode,
      } : undefined;

      // Multiply rates by duration, using presentment currency from handle when available
      const rates = result.shippingRates.map((rate: any) => {
        // Try to extract presentment price from handle (JWT-like encoded payload)
        const decoded = rate.handle ? decodeShippingHandle(rate.handle) : null;

        // Use presentment price if available, otherwise fallback to shop currency price
        let basePrice: number;
        let currency: string;

        if (decoded?.price_presentment && decoded?.currency_presentment) {
          // Use presentment currency price (customer's currency)
          basePrice = parseFloat(decoded.price_presentment);
          currency = decoded.currency_presentment;
        } else {
          // Fallback to shop currency price
          basePrice = parseFloat(rate.price.amount);
          currency = rate.price.currencyCode;
        }

        const basePriceCents = Math.round(basePrice * 100);
        const totalPriceCents = basePriceCents * this.config.duration;

        return {
          service_name: rate.title,
          service_code: rate.handle || "live-rate",
          total_price: totalPriceCents.toString(),
          per_delivery_price: basePriceCents.toString(),
          currency: currency,
          rate_type: "live" as const,
          duration: this.config.duration,
          base_price: basePrice,
        };
      });

      return { rates, estimatedTax };
    } catch (error) {
      return null;
    }
  }

  /**
   * Call Shopify draftOrderCalculate GraphQL mutation
   * Returns shipping rates and tax info
   */
  private async callDraftOrderCalculate(admin: any, input: any): Promise<{
    shippingRates: any[];
    totalTax?: { amount: string; currencyCode: string };
  }> {
    const response = await admin.graphql(
      `
      mutation CalculateDraftOrder($input: DraftOrderInput!) {
        draftOrderCalculate(input: $input) {
          calculatedDraftOrder {
            availableShippingRates {
              handle
              title
              price {
                amount
                currencyCode
              }
            }
            totalPriceSet {
              presentmentMoney {
                amount
                currencyCode
              }
            }
            totalDiscountsSet {
              presentmentMoney {
                amount
                currencyCode
              }
            }
            totalTaxSet {
              shopMoney {
                amount
                currencyCode
              }
            }
            lineItems {
              title
              quantity
              appliedDiscount {
                value
                valueType
                description
              }
              discountedTotalSet {
                presentmentMoney {
                  amount
                  currencyCode
                }
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
      { variables: { input } }
    );

    const data = await response.json();

    const userErrors = data?.data?.draftOrderCalculate?.userErrors || [];
    if (userErrors.length > 0) {
      return { shippingRates: [] };
    }

    const calculatedOrder = data?.data?.draftOrderCalculate?.calculatedDraftOrder;
    return {
      shippingRates: calculatedOrder?.availableShippingRates || [],
      totalTax: calculatedOrder?.totalTaxSet?.shopMoney,
    };
  }

  /**
   * Create a timeout promise
   */
  private createTimeout(ms: number): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => reject(new Error("timeout")), ms);
    });
  }

  /**
   * Get the loaded config (for debugging)
   */
  getConfig(): { lineItems: LineItem[] } {
    return { lineItems: this.lineItems };
  }
}

// ==========================================
// EDIT SHIPPING CALCULATION
// Standalone function for order edit shipping/tax calculation
// Applies discounts for accurate tax calculation
// ==========================================

export interface EditShippingAddress {
  address1?: string | null;
  city?: string | null;
  province?: string | null;
  country: string;
  postalCode?: string | null;
}

export interface EditProductLineItem {
  variantId: string;
  quantity: number;
  price?: number;         // Current (discounted) price
  originalPrice?: number; // Original price before discount
}

export interface EditShippingRate {
  handle: string;
  title: string;
  price: number; // in dollars
  currencyCode: string;
}

export interface EditShippingResult {
  success: boolean;
  newShippingCost: number;
  originalShippingCost: number;
  shippingDifference: number;
  selectedService: string;
  availableRates: EditShippingRate[];
  newTaxAmount: number;
  originalTaxAmount: number;
  taxDifference: number;
  error?: string;
}

export interface EditShippingConfig {
  products: EditProductLineItem[];
  shippingAddress: EditShippingAddress;
  originalShippingCost: number;
  originalShippingService?: string;
  originalTaxAmount?: number;
  // Optional: explicit discount (uniform for all products)
  appliedDiscount?: {
    valueType: 'PERCENTAGE' | 'FIXED_AMOUNT';
    value: number;
    description?: string;
  };
  // Optional: per-product discounts (for bundles)
  perProductDiscounts?: Array<{
    variantId: string;
    valueType: 'PERCENTAGE' | 'FIXED_AMOUNT';
    value: number;
  }>;
  // Customer info (when available) - helps carrier-calculated rates
  customerGid?: string;
  customerFirstName?: string;
  customerEmail?: string;
}

/**
 * Calculate shipping and tax for edited products using draftOrderCalculate
 * Applies discounts to line items for accurate tax calculation
 * Compares to original shipping/tax and returns the differences
 */
export async function calculateEditShipping(
  admin: any,
  config: EditShippingConfig
): Promise<EditShippingResult> {
  const {
    products,
    shippingAddress,
    originalShippingCost,
    originalShippingService,
    originalTaxAmount = 0,
    appliedDiscount,
    perProductDiscounts,
    customerGid,
    customerFirstName,
    customerEmail,
  } = config;

  // Default result (no change)
  const defaultResult: EditShippingResult = {
    success: true,
    newShippingCost: originalShippingCost,
    originalShippingCost,
    shippingDifference: 0,
    selectedService: originalShippingService || '',
    availableRates: [],
    newTaxAmount: originalTaxAmount,
    originalTaxAmount,
    taxDifference: 0,
  };

  // Validate inputs
  if (!admin) {
    return { ...defaultResult, success: false, error: 'No admin context' };
  }

  if (!products || products.length === 0) {
    return defaultResult;
  }

  if (!shippingAddress?.country) {
    return { ...defaultResult, success: false, error: 'No shipping address' };
  }

  try {
    // Build per-product discount map for faster lookup
    const perProductDiscountMap = new Map<string, { valueType: string; value: number }>();
    if (perProductDiscounts) {
      for (const pd of perProductDiscounts) {
        const normalizedId = pd.variantId.replace('gid://shopify/ProductVariant/', '');
        perProductDiscountMap.set(normalizedId, { valueType: pd.valueType, value: pd.value });
      }
    }

    // Format line items with GID and apply discounts
    const lineItems = products.map(p => {
      // Handle variantId that might be an object or non-string
      let variantId = p.variantId;
      if (typeof variantId === 'object' && variantId !== null) {
        variantId = variantId.variantId || variantId.id || String(variantId);
      }
      variantId = String(variantId || '');

      if (!variantId.startsWith('gid://')) {
        variantId = `gid://shopify/ProductVariant/${variantId}`;
      }

      const lineItem: any = { variantId, quantity: p.quantity };

      // Priority 1: Per-product discount (for bundles)
      const normalizedId = variantId.replace('gid://shopify/ProductVariant/', '');
      const perProductDiscount = perProductDiscountMap.get(normalizedId);
      if (perProductDiscount) {
        lineItem.appliedDiscount = {
          valueType: perProductDiscount.valueType,
          value: perProductDiscount.value,
          description: 'Bundle discount',
        };
      }
      // Priority 2: Derive discount from price difference
      else if (p.originalPrice && p.originalPrice > (p.price || 0)) {
        const discountPercent = Math.round(((p.originalPrice - p.price) / p.originalPrice) * 10000) / 100;
        lineItem.appliedDiscount = {
          valueType: 'PERCENTAGE',
          value: discountPercent,
          description: 'Subscription discount',
        };
      }
      // Priority 3: Explicit uniform discount
      else if (appliedDiscount) {
        lineItem.appliedDiscount = {
          valueType: appliedDiscount.valueType,
          value: appliedDiscount.value,
          description: appliedDiscount.description || 'Subscription discount',
        };
      }

      return lineItem;
    });

    // Build draft order input
    const draftOrderInput: any = {
      lineItems,
      shippingAddress: {
        address1: shippingAddress.address1 || '123 Main Street',
        city: shippingAddress.city || 'City',
        provinceCode: shippingAddress.province || '',
        countryCode: shippingAddress.country,
        zip: shippingAddress.postalCode || '10001',
        ...(customerFirstName ? { firstName: customerFirstName } : {}),
      },
    };

    // Add customer info when available (helps carrier-calculated rates)
    if (customerGid) {
      draftOrderInput.customerId = customerGid;
      if (customerEmail) draftOrderInput.email = customerEmail;
    }

    // Call draftOrderCalculate
    const response = await admin.graphql(
      `
      mutation CalculateDraftOrder($input: DraftOrderInput!) {
        draftOrderCalculate(input: $input) {
          calculatedDraftOrder {
            availableShippingRates {
              handle
              title
              price {
                amount
                currencyCode
              }
            }
            totalTaxSet {
              shopMoney {
                amount
                currencyCode
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }
      `,
      { variables: { input: draftOrderInput } }
    );

    const data = await response.json();

    // Check for errors
    const userErrors = data.data?.draftOrderCalculate?.userErrors || [];
    if (userErrors.length > 0) {
      return {
        ...defaultResult,
        success: false,
        error: userErrors.map((e: any) => e.message).join(', '),
      };
    }

    // Extract rates
    const rawRates = data.data?.draftOrderCalculate?.calculatedDraftOrder?.availableShippingRates || [];

    if (rawRates.length === 0) {
      return defaultResult;
    }

    const availableRates: EditShippingRate[] = rawRates.map((rate: any) => ({
      handle: rate.handle || '',
      title: rate.title,
      price: parseFloat(rate.price.amount),
      currencyCode: rate.price.currencyCode,
    }));

    // Find matching service or use cheapest
    const selectedRate = findMatchingShippingRate(availableRates, originalShippingService);
    const newShippingCost = selectedRate.price;
    const shippingDifference = Math.round((newShippingCost - originalShippingCost) * 100) / 100;

    // Extract tax from response
    const calculatedOrder = data.data?.draftOrderCalculate?.calculatedDraftOrder;
    const rawTaxAmount = calculatedOrder?.totalTaxSet?.shopMoney?.amount;
    const newTaxAmount = rawTaxAmount
      ? parseFloat(rawTaxAmount)
      : originalTaxAmount;
    const taxDifference = Math.round((newTaxAmount - originalTaxAmount) * 100) / 100;

    return {
      success: true,
      newShippingCost,
      originalShippingCost,
      shippingDifference,
      selectedService: selectedRate.title,
      availableRates,
      newTaxAmount,
      originalTaxAmount,
      taxDifference,
    };
  } catch (error) {
    return {
      ...defaultResult,
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Find matching shipping rate by service name, or return cheapest
 */
function findMatchingShippingRate(rates: EditShippingRate[], originalService?: string): EditShippingRate {
  if (originalService) {
    const normalized = originalService.toLowerCase().trim();

    // Try exact match
    const exact = rates.find(r => r.title.toLowerCase().trim() === normalized);
    if (exact) return exact;

    // Try partial match
    const partial = rates.find(
      r => r.title.toLowerCase().includes(normalized) ||
           normalized.includes(r.title.toLowerCase())
    );
    if (partial) return partial;
  }

  // Fall back to cheapest
  return rates.reduce((cheapest, rate) =>
    rate.price < cheapest.price ? rate : cheapest
  , rates[0]);
}

// ==========================================
// TIMELINE TAX (server-side, at order-processing time)
// ==========================================

export interface TimelineTaxProduct {
  variantId: string;
  quantity: number;
  price: number;          // discounted per-unit, shop currency
  originalPrice?: number; // catalog per-unit, pre-discount
}

export interface TimelineTaxResult {
  amount: number;   // total tax for the delivery, shop currency
  rate: number;     // combined rate as a fraction (e.g. 0.12), summed across taxLines
  taxLines: Array<{ title: string; rate: number; amount: number }>;
}

/**
 * Compute the real per-delivery tax for a timeline entry via Shopify draftOrderCalculate
 * on the REAL variants + the customer's real address. Used at order-processing time for
 * shops where the widget doesn't pre-estimate tax (tax-inclusive) — replacing the
 * unreliable dummy-line `tax_lines` fallback. Reads the exact `taxLines[].rate` rather
 * than back-calculating tax/net. Per-product discount is derived from originalPrice vs
 * price, so every bundle pricing type + discounting is covered without re-deriving it.
 * Returns null when it can't compute (no admin / no products / no jurisdiction); the
 * caller then keeps the existing value.
 */
export async function computeTimelineTax(
  admin: any,
  products: TimelineTaxProduct[],
  address: { country?: string | null; province?: string | null; postalCode?: string | null; city?: string | null; address1?: string | null } | null | undefined,
): Promise<TimelineTaxResult | null> {
  if (!admin || !products || products.length === 0) return null;
  if (!address?.country) return null; // need a jurisdiction; don't fake one for a real tax number

  const lineItems = products
    .filter((p) => p.variantId)
    .map((p) => {
      let variantId = String(p.variantId);
      if (!variantId.startsWith("gid://")) variantId = `gid://shopify/ProductVariant/${variantId}`;
      const li: any = { variantId, quantity: p.quantity || 1 };
      if (p.originalPrice && p.originalPrice > (p.price || 0)) {
        const discountPercent = Math.round(((p.originalPrice - p.price) / p.originalPrice) * 10000) / 100;
        li.appliedDiscount = { valueType: "PERCENTAGE", value: discountPercent, description: "Subscription discount" };
      }
      return li;
    });

  if (lineItems.length === 0) return null;

  const input: any = {
    lineItems,
    shippingAddress: {
      address1: address.address1 || "Address",
      city: address.city || "City",
      provinceCode: address.province || "",
      countryCode: address.country,
      zip: address.postalCode || "",
    },
  };

  try {
    const response = await admin.graphql(
      `#graphql
      mutation CalculateDraftOrderTax($input: DraftOrderInput!) {
        draftOrderCalculate(input: $input) {
          calculatedDraftOrder {
            totalTaxSet { shopMoney { amount currencyCode } }
            taxLines {
              title
              rate
              ratePercentage
              priceSet { shopMoney { amount currencyCode } }
            }
          }
          userErrors { field message }
        }
      }`,
      { variables: { input } },
    );
    const data = await response.json();
    if ((data?.data?.draftOrderCalculate?.userErrors || []).length > 0) return null;
    const calc = data?.data?.draftOrderCalculate?.calculatedDraftOrder;
    if (!calc) return null;

    const taxLines = (calc.taxLines || []).map((l: any) => ({
      title: l.title || "Tax",
      rate: typeof l.rate === "number" ? l.rate : parseFloat(l.rate ?? "0") || 0,
      amount: parseFloat(l.priceSet?.shopMoney?.amount ?? "0") || 0,
    }));
    const amount = calc.totalTaxSet?.shopMoney?.amount != null
      ? parseFloat(calc.totalTaxSet.shopMoney.amount)
      : taxLines.reduce((s: number, l: any) => s + l.amount, 0);
    const rate = taxLines.reduce((s: number, l: any) => s + l.rate, 0);
    return { amount, rate, taxLines };
  } catch {
    return null;
  }
}
