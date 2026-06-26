// app/utils/price-calculator.core.js
// Core price calculation logic - shared between server (TypeScript) and client (portal drawer)
// This is the single source of truth for price calculations

/**
 * PriceCalculator - calculates pricing for subscription edits
 * Used by both timeline-v2 route and portal drawer script
 */
export class PriceCalculator {
  constructor(input) {
    this.input = input;
  }

  /**
   * Determine if consolidated pricing should be used
   * Consolidated = customer hasn't paid for base delivery yet (PAYG only)
   */
  shouldUseConsolidatedPricing() {
    const { timelineEntry } = this.input;

    // Only PAYG can have consolidated pricing
    if (timelineEntry.payment_method !== 'pay_as_you_go') {
      return false;
    }

    // Check if first payment has been made
    const hasFirstPayment = timelineEntry.first_payment === true;

    // Consolidated = NOT paid yet
    return !hasFirstPayment;
  }

  /**
   * Get base delivery amount (from subtotalAmount - works for both single and bundle)
   */
  getBaseDeliveryAmount() {
    const { timelineEntry } = this.input;

    // Use subtotalAmount primarily (standardized for both single and bundle)
    // Fall back to sum of products if subtotalAmount not available
    if (timelineEntry.subtotalAmount) {
      return parseFloat(String(timelineEntry.subtotalAmount));
    }

    if (timelineEntry.totalAmount) {
      return parseFloat(String(timelineEntry.totalAmount));
    }

    // Calculate from products array as fallback
    if (timelineEntry.products && timelineEntry.products.length > 0) {
      return timelineEntry.products.reduce((sum, p) => sum + (p.price * (p.quantity || 1)), 0);
    }

    return 0;
  }

  /**
   * Get shipping cost
   */
  getShippingCost() {
    return parseFloat(String(this.input.timelineEntry.shippingCost || 0));
  }

  /**
   * Get tax amount (only for stores with taxes excluded)
   */
  getTaxAmount() {
    const { timelineEntry } = this.input;
    // Only include tax if taxes are NOT included in prices
    if (timelineEntry.taxesIncluded) return 0;
    return parseFloat(String(timelineEntry.taxAmount || 0));
  }

  /**
   * Calculate single product swap price difference
   */
  calculateSwapDifference() {
    const { productSwap } = this.input;

    if (!productSwap) return 0;

    return productSwap.newPrice - productSwap.originalPrice;
  }

  /**
   * Calculate bundle swaps total price difference
   */
  calculateBundleSwapsDifference() {
    const { bundleSwaps, timelineEntry } = this.input;

    if (!bundleSwaps || Object.keys(bundleSwaps).length === 0) return 0;

    const products = timelineEntry.products || [];
    return Object.values(bundleSwaps).reduce((total, swap) => {
      const originalProduct = products.find(p => p.variantId === swap.originalVariantId);
      const quantity = originalProduct?.quantity || 1;
      return total + (swap.priceDifference * quantity);
    }, 0);
  }

  /**
   * Calculate additional products total (new products only)
   */
  calculateAdditionalProductsTotal() {
    const { additionalProducts } = this.input;

    if (!additionalProducts || additionalProducts.length === 0) return 0;

    return additionalProducts
      .reduce((total, product) => {
        return total + (product.price * (product.quantity || 1));
      }, 0);
  }

  /**
   * Calculate removed products total
   */
  calculateRemovedProductsTotal() {
    const { removedProducts } = this.input;

    if (!removedProducts || removedProducts.length === 0) return 0;

    return removedProducts.reduce((total, product) => {
      return total + (product.price * (product.quantity || 1));
    }, 0);
  }

  /**
   * Calculate quantity changes total
   */
  calculateQuantityChangesTotal() {
    const { quantityChanges } = this.input;

    if (!quantityChanges || quantityChanges.length === 0) return 0;

    return quantityChanges.reduce((total, change) => {
      const quantityDiff = change.toQuantity - change.fromQuantity;
      return total + (change.price * quantityDiff);
    }, 0);
  }

  /**
   * Calculate freebies total (always 0 since freebies have price: 0)
   */
  calculateFreebiesTotal() {
    const { freebies } = this.input;
    if (!freebies || freebies.length === 0) return 0;
    return freebies
      .reduce((total, f) => total + ((f.price || 0) * (f.quantity || 1)), 0);
  }

  /**
   * Calculate shipping difference (same pattern as other differences)
   * Requires shippingChange: { originalCost, newCost } input
   */
  calculateShippingDifference() {
    const { shippingChange } = this.input;

    if (!shippingChange) return 0;

    const original = parseFloat(String(shippingChange.originalCost || 0));
    const newCost = parseFloat(String(shippingChange.newCost ?? original));
    const diff = newCost - original;
    return diff;
  }

  /**
   * Calculate tax difference (same pattern as other differences)
   * Requires taxChange: { originalAmount, newAmount } input
   * Only applies if taxes are NOT included in prices
   */
  calculateTaxDifference() {
    const { taxChange, timelineEntry } = this.input;

    // No tax difference if taxes included in prices
    if (timelineEntry?.taxesIncluded) return 0;

    if (!taxChange) return 0;

    const original = parseFloat(String(taxChange.originalAmount || 0));
    const newAmount = parseFloat(String(taxChange.newAmount || original));
    const diff = newAmount - original;
    return diff;
  }

  /**
   * Main calculation method - returns pricing results
   */
  calculate() {
    const { timelineEntry } = this.input;

    // Log inputs
    if (this.input.bundleSwaps && Object.keys(this.input.bundleSwaps).length > 0) {
    }
    if (this.input.productSwap) {
    }
    if (this.input.shippingChange) {
    }
    if (this.input.taxChange) {
    }

    const useConsolidatedPricing = this.shouldUseConsolidatedPricing();

    // Calculate all components
    const baseDeliveryAmount = this.getBaseDeliveryAmount();
    const shippingCost = this.getShippingCost();
    const taxAmount = this.getTaxAmount();
    const shippingDifference = this.calculateShippingDifference();
    const taxDifference = this.calculateTaxDifference();
    const swapPriceDifference = this.calculateSwapDifference();
    const bundleSwapsTotalDifference = this.calculateBundleSwapsDifference();
    const additionalProductsTotal = this.calculateAdditionalProductsTotal();
    const removedProductsTotal = this.calculateRemovedProductsTotal();
    const quantityChangesTotal = this.calculateQuantityChangesTotal();
    const freebiesTotal = this.calculateFreebiesTotal();


    // Calculate edit-only charge (changes only, not base)
    // Includes shipping difference and tax difference from recalculated values
    const editChargeOnly =
      swapPriceDifference +
      bundleSwapsTotalDifference +
      additionalProductsTotal +
      quantityChangesTotal -
      removedProductsTotal +
      shippingDifference +
      taxDifference;

    // Calculate total charge based on pricing mode
    let totalCharge;

    if (useConsolidatedPricing) {
      // PAYG not paid yet: Include base + shipping + tax + edits
      totalCharge = baseDeliveryAmount + shippingCost + taxAmount + editChargeOnly;
    } else {
      // Prepaid OR PAYG already paid: Only charge for edits
      totalCharge = editChargeOnly;
    }


    // Round to 2 decimal places
    totalCharge = Math.round(totalCharge * 100) / 100;

    // Build breakdown for display
    const breakdown = [];

    if (useConsolidatedPricing) {
      breakdown.push({ label: 'Base Delivery', amount: baseDeliveryAmount, type: 'base' });
      if (shippingCost > 0) {
        breakdown.push({ label: 'Shipping', amount: shippingCost, type: 'base' });
      }
      if (taxAmount > 0) {
        breakdown.push({ label: 'Tax', amount: taxAmount, type: 'base' });
      }
    }

    if (this.input.productSwap) {
      breakdown.push({
        label: swapPriceDifference > 0 ? 'Product Upgrade'
             : swapPriceDifference < 0 ? 'Product Downgrade'
             : 'Product Swap',
        amount: Math.abs(swapPriceDifference),
        type: swapPriceDifference > 0 ? 'add' : swapPriceDifference < 0 ? 'subtract' : 'neutral'
      });
    }

    // Add individual bundle swaps to breakdown (quantity-aware)
    if (this.input.bundleSwaps && Object.keys(this.input.bundleSwaps).length > 0) {
      const breakdownProducts = this.input.timelineEntry.products || [];
      Object.values(this.input.bundleSwaps).forEach(swap => {
        const bp = breakdownProducts.find(p => p.variantId === swap.originalVariantId);
        const qty = bp?.quantity || 1;
        const totalDiff = swap.priceDifference * qty;
        breakdown.push({
          label: totalDiff > 0
            ? `${swap.newTitle} (upgrade${qty > 1 ? ` x${qty}` : ''})`
            : totalDiff < 0
            ? `${swap.newTitle} (downgrade${qty > 1 ? ` x${qty}` : ''})`
            : `${swap.newTitle} (swap${qty > 1 ? ` x${qty}` : ''})`,
          amount: Math.abs(totalDiff),
          type: totalDiff > 0 ? 'add' : totalDiff < 0 ? 'subtract' : 'neutral'
        });
      });
    }

    if (additionalProductsTotal > 0) {
      breakdown.push({ label: 'Additional Products', amount: additionalProductsTotal, type: 'add' });
    }

    if (quantityChangesTotal !== 0) {
      breakdown.push({
        label: quantityChangesTotal > 0 ? 'Quantity Increase' : 'Quantity Decrease',
        amount: Math.abs(quantityChangesTotal),
        type: quantityChangesTotal > 0 ? 'add' : 'subtract'
      });
    }

    if (removedProductsTotal > 0) {
      breakdown.push({ label: 'Removed Products', amount: removedProductsTotal, type: 'subtract' });
    }

    // Freebies — always $0 but shown in breakdown
    if (this.input.freebies && this.input.freebies.length > 0) {
      this.input.freebies.forEach(f => {
        breakdown.push({ label: `${f.title || 'Freebie'} (free)`, amount: 0, type: 'neutral' });
      });
    }

    if (shippingDifference !== 0) {
      breakdown.push({
        label: shippingDifference > 0 ? 'Shipping Increase' : 'Shipping Decrease',
        amount: Math.abs(shippingDifference),
        type: shippingDifference > 0 ? 'add' : 'subtract'
      });
    }

    if (taxDifference !== 0) {
      breakdown.push({
        label: taxDifference > 0 ? 'Tax Increase' : 'Tax Decrease',
        amount: Math.abs(taxDifference),
        type: taxDifference > 0 ? 'add' : 'subtract'
      });
    }

    // Build edit details for cart permalink
    const editDetails = {
      subscriptionId: this.input.subscriptionId,
      subscriptionType: this.input.subscriptionType,
      deliveryIndex: this.input.deliveryIndex,
      paymentMethod: this.input.timelineEntry.payment_method,
      totalCharge,
      useConsolidatedPricing,
    };

    // Add product swap (single product subscriptions)
    if (this.input.productSwap) {
      editDetails.selectedProduct = {
        variantId: this.input.productSwap.newVariantId,
        productId: this.input.productSwap.newProductId,
        title: this.input.productSwap.newTitle,
        price: this.input.productSwap.newPrice,
      };
      editDetails.originalProduct = {
        variantId: this.input.productSwap.originalVariantId,
        productId: this.input.productSwap.originalProductId,
        title: this.input.productSwap.originalTitle,
        price: this.input.productSwap.originalPrice,
      };
    }

    // Add bundle swaps
    if (this.input.bundleSwaps && Object.keys(this.input.bundleSwaps).length > 0) {
      editDetails.bundleSwaps = {};
      Object.entries(this.input.bundleSwaps).forEach(([index, swap]) => {
        editDetails.bundleSwaps[index] = {
          originalVariantId: swap.originalVariantId,
          originalTitle: swap.originalTitle,
          originalPrice: swap.originalPrice,
          newVariantId: swap.newVariantId,
          newProductId: swap.newProductId,
          newTitle: swap.newTitle,
          newPrice: swap.newPrice,
          priceDifference: swap.priceDifference,
        };
      });
    }

    // Add additional products (new only)
    const newAdditionalProducts = (this.input.additionalProducts || []).filter(p => !p.isExisting);
    if (newAdditionalProducts.length > 0) {
      editDetails.additionalProducts = newAdditionalProducts;
    }

    // Add removed products
    if (this.input.removedProducts && this.input.removedProducts.length > 0) {
      editDetails.removedProducts = this.input.removedProducts;
    }

    // Add quantity changes
    if (this.input.quantityChanges && this.input.quantityChanges.length > 0) {
      editDetails.quantityChanges = this.input.quantityChanges;
    }

    return {
      baseDeliveryAmount,
      shippingCost,
      taxAmount,
      shippingDifference,
      taxDifference,
      swapPriceDifference,
      bundleSwapsTotalDifference,
      additionalProductsTotal,
      removedProductsTotal,
      quantityChangesTotal,
      freebiesTotal,
      editChargeOnly,
      totalCharge,
      useConsolidatedPricing,
      breakdown,
      editDetails,
    };
  }

  /**
   * Quick check if there are any changes
   */
  hasChanges() {
    const { productSwap, bundleSwaps, additionalProducts, removedProducts, quantityChanges, shippingChange, freebies } = this.input;

    // Check if shipping changed
    const hasShippingChange = shippingChange &&
      shippingChange.newCost !== undefined &&
      shippingChange.newCost !== shippingChange.originalCost;

    return !!(
      productSwap ||
      (bundleSwaps && Object.keys(bundleSwaps).length > 0) ||
      (additionalProducts && additionalProducts.length > 0) ||
      (removedProducts && removedProducts.length > 0) ||
      (quantityChanges && quantityChanges.length > 0) ||
      (freebies && freebies.length > 0) ||
      hasShippingChange
    );
  }

  /**
   * Check if payment is required (positive total charge)
   */
  requiresPayment() {
    const result = this.calculate();
    return result.totalCharge > 0;
  }

  /**
   * Check if refund might be needed (negative edit charge, only for already-paid)
   */
  mightRequireRefund() {
    const useConsolidatedPricing = this.shouldUseConsolidatedPricing();

    // No refunds for consolidated (customer hasn't paid yet)
    if (useConsolidatedPricing) return false;

    const result = this.calculate();
    return result.totalCharge < 0;
  }
}

/**
 * Quick calculation without creating class instance
 */
export function calculateEditPrice(input) {
  const calculator = new PriceCalculator(input);
  return calculator.calculate();
}
