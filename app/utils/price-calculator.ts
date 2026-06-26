// app/utils/price-calculator.ts
// Price calculation for subscription edits - outputs data for cart permalink generation
//
// This file re-exports from price-calculator.core.js with proper TypeScript types.
// The core logic lives in price-calculator.core.js for sharing with portal-drawer-script.
// See price-calculator.backup.ts for the original implementation.

import type { OrderEditDetails } from './order-edit-cart';

// Import the class and function from core.js
import {
  PriceCalculator as PriceCalculatorCore,
  calculateEditPrice as calculateEditPriceCore
} from './price-calculator.core';

// Re-export types from the declaration file
export type {
  TimelineEntryData,
  ProductSwap,
  BundleProductSwap,
  AdditionalProduct,
  RemovedProduct,
  QuantityChange,
  ShippingChange,
  TaxChange,
  PriceCalculationInput,
  BreakdownItem,
} from './price-calculator.core';

// ==========================================
// TYPES - Extended for full TypeScript support
// ==========================================

// Re-define PriceCalculationResult to use proper OrderEditDetails type
export interface PriceCalculationResult {
  // Pricing breakdown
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

  // Final amounts
  editChargeOnly: number;
  totalCharge: number;
  useConsolidatedPricing: boolean;

  // For display
  breakdown: {
    label: string;
    amount: number;
    type: 'add' | 'subtract' | 'base';
  }[];

  // Ready for cart permalink
  editDetails: OrderEditDetails;
}

// ==========================================
// RE-EXPORTS
// ==========================================

// Re-export the class (type is inferred from the .d.ts file)
export const PriceCalculator = PriceCalculatorCore;

// Re-export the helper function
export function calculateEditPrice(input: Parameters<typeof calculateEditPriceCore>[0]): PriceCalculationResult {
  return calculateEditPriceCore(input) as PriceCalculationResult;
}
