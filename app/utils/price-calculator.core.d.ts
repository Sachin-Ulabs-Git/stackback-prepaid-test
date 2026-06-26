// app/utils/price-calculator.core.d.ts
// Type declarations for price-calculator.core.js

export interface TimelineEntryData {
  deliveryNumber: number;
  status: number;
  payment_method: 'prepaid' | 'pay_as_you_go';
  products?: Array<{
    variantId: string;
    productId: string;
    productTitle: string;
    originalPrice: number;
    price: number;
    quantity: number;
  }>;
  subtotalAmount?: number;
  totalAmount?: number;
  shippingCost?: number;
  taxAmount?: number;
  taxesIncluded?: boolean;
  bundle_code?: string;
  bundle_type?: string;
  bundle_config?: any;
  first_payment?: boolean;
  additionalProducts?: Array<{
    variantId: string;
    productId: string;
    title: string;
    price: number;
    quantity: number;
  }>;
}

export interface ProductSwap {
  originalVariantId: string;
  originalProductId: string;
  originalTitle: string;
  originalPrice: number;
  newVariantId: string;
  newProductId: string;
  newTitle: string;
  newPrice: number;
  isExisting?: boolean;
}

export interface BundleProductSwap {
  index?: number;
  originalVariantId: string;
  originalTitle: string;
  originalPrice: number;
  newVariantId: string;
  newProductId: string;
  newTitle: string;
  newPrice: number;
  priceDifference: number;
  isExisting?: boolean;
}

export interface AdditionalProduct {
  variantId: string;
  productId: string;
  title: string;
  price: number;
  quantity: number;
  isExisting?: boolean;
}

export interface RemovedProduct {
  variantId: string;
  title: string;
  price: number;
  quantity: number;
  isExisting?: boolean;
}

export interface QuantityChange {
  variantId: string;
  title: string;
  price: number;
  fromQuantity: number;
  toQuantity: number;
  isExisting?: boolean;
}

export interface ShippingChange {
  originalCost: number;
  newCost: number;
  service?: string;
  isExisting?: boolean;
}

export interface TaxChange {
  originalAmount: number;
  newAmount: number;
}

export interface PriceCalculationInput {
  subscriptionId: string | number;
  subscriptionType: 'subscription' | 'bundle';
  deliveryIndex: number;
  timelineEntry: TimelineEntryData;
  productSwap?: ProductSwap | null;
  bundleSwaps?: Record<string, BundleProductSwap>;
  additionalProducts?: AdditionalProduct[];
  removedProducts?: RemovedProduct[];
  quantityChanges?: QuantityChange[];
  freebies?: Array<{ variantId: string; title: string; price: number; quantity: number; isExisting?: boolean }>;
  // Raw data for internal calculation
  shippingChange?: ShippingChange;
  taxChange?: TaxChange;
}

export interface BreakdownItem {
  label: string;
  amount: number;
  type: 'add' | 'subtract' | 'base';
}

export interface EditDetails {
  subscriptionId: string | number;
  subscriptionType: 'subscription' | 'bundle';
  deliveryIndex: number;
  paymentMethod: 'prepaid' | 'pay_as_you_go';
  totalCharge: number;
  useConsolidatedPricing: boolean;
  selectedProduct?: {
    variantId: string;
    productId: string;
    title: string;
    price: number;
  } | null;
  originalProduct?: {
    variantId: string;
    productId: string;
    title: string;
    price: number;
  } | null;
  bundleSwaps?: Record<string, {
    originalVariantId: string;
    originalTitle: string;
    originalPrice: number;
    newVariantId: string;
    newProductId: string;
    newTitle: string;
    newPrice: number;
    priceDifference: number;
  }> | null;
  additionalProducts?: AdditionalProduct[];
  removedProducts?: RemovedProduct[];
  quantityChanges?: QuantityChange[];
}

export interface PriceCalculationResult {
  baseDeliveryAmount: number;
  shippingCost: number;
  taxAmount: number;
  shippingDifference: number;
  taxDifference: number;
  swapPriceDifference: number;
  bundleSwapsTotalDifference: number;
  additionalProductsTotal: number;
  removedProductsTotal: number;
  quantityChangesTotal: number;
  freebiesTotal: number;
  editChargeOnly: number;
  totalCharge: number;
  useConsolidatedPricing: boolean;
  breakdown: BreakdownItem[];
  editDetails: EditDetails;
}

export class PriceCalculator {
  constructor(input: PriceCalculationInput);

  shouldUseConsolidatedPricing(): boolean;
  getBaseDeliveryAmount(): number;
  getShippingCost(): number;
  getTaxAmount(): number;
  calculateShippingDifference(): number;
  calculateTaxDifference(): number;
  calculateSwapDifference(): number;
  calculateBundleSwapsDifference(): number;
  calculateAdditionalProductsTotal(): number;
  calculateRemovedProductsTotal(): number;
  calculateQuantityChangesTotal(): number;
  calculateFreebiesTotal(): number;
  calculate(): PriceCalculationResult;
  hasChanges(): boolean;
  requiresPayment(): boolean;
  mightRequireRefund(): boolean;
}

export function calculateEditPrice(input: PriceCalculationInput): PriceCalculationResult;
