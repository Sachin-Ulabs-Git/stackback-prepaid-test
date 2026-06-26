/**
 * EditContext — single source of truth for pending edit state.
 *
 * Replaces: preparePendingUpdateContext(), workingEntry, 3+ findPendingUpdate impls,
 * reconstructEditsFromPendingUpdate(), and the cumulativeTotalCharge bug.
 *
 * Usage:
 *   Server (TimelineEditManager):
 *     const ctx = createEditContext(timelineEntry, isBundle);
 *     // ctx.currentProducts, ctx.baselineShipping, ctx.mergeChanges(), etc.
 *
 *   V3 client:
 *     import { findPendingUpdate, parsePendingChanges, applyProductChanges } from '~/utils/edit-context';
 *
 *   Portal (inline):
 *     Same findPendingUpdate + parsePendingChanges logic inlined in template
 */

// ==========================================
// SHARED UTILITIES (server + client)
// ==========================================

/**
 * Find the pending (unpaid) update in a timeline entry's updates array.
 * Searches from the end since pending is always the latest.
 * ONE implementation — replaces 3+ separate find variants.
 */
export function findPendingUpdate(updates: any[]): { update: any | null; index: number } {
  if (!updates || updates.length === 0) {
    return { update: null, index: 0 };
  }
  for (let i = updates.length - 1; i >= 0; i--) {
    const status = updates[i]?.payment_status;
    if (status === "pending" || status === "pending_refund") {
      return { update: updates[i], index: i };
    }
  }
  return { update: null, index: updates.length };
}

/**
 * Apply product-level changes to a products array.
 * Pure function — returns a new array, never mutates input.
 * Replaces the deep-copy + applyChangesToTimeline + recalculateTotals pattern
 * for the narrow purpose of getting the current effective product list.
 */
export function applyProductChanges(
  products: any[],
  changes: any[],
  isBundle: boolean
): any[] {
  // Shallow copy each product
  let result = products.map((p: any) => ({ ...p }));

  for (const change of changes) {
    switch (change.type) {
      case "product_swap": {
        if (!isBundle && change.to_product && result.length > 0) {
          result[0] = {
            ...result[0],
            variantId: change.to_product.variantId,
            productId: change.to_product.productId,
            productTitle: change.to_product.title,
            price: change.to_product.price,
            originalPrice: change.to_product.price,
          };
        }
        break;
      }

      case "bundle_product_swap": {
        if (isBundle && change.to_product) {
          const fromVariantId = change.from_product?.variantId;
          const productIndex = fromVariantId
            ? result.findIndex((p: any) => p.variantId === fromVariantId)
            : change.index;

          if (productIndex >= 0 && result[productIndex]) {
            result[productIndex] = {
              ...result[productIndex],
              variantId: change.to_product.variantId,
              productId: change.to_product.productId,
              productTitle: change.to_product.title,
              price: change.to_product.price,
              originalPrice: change.to_product.price,
            };
          }
        }
        break;
      }

      case "add_products": {
        // These go into additionalProducts conceptually but for the product list
        // we append them directly (used for shipping calc product list)
        for (const product of change.products || []) {
          result.push({
            variantId: product.variantId,
            productId: product.productId,
            productTitle: product.title,
            price: product.price,
            originalPrice: product.price,
            quantity: product.quantity || 1,
          });
        }
        break;
      }

      case "remove_products": {
        for (const product of change.products || []) {
          const removeIndex = result.findIndex((p: any) => p.variantId === product.variantId);
          if (removeIndex !== -1) {
            result.splice(removeIndex, 1);
          }
        }
        break;
      }

      case "quantity_change": {
        for (const qtyChange of change.products || []) {
          const product = result.find((p: any) => p.variantId === qtyChange.variantId);
          if (product) {
            product.quantity = qtyChange.to_quantity;
          }
        }
        break;
      }
    }
  }

  return result;
}

/**
 * Parse a pending update's changes into the edit state shape used by V3 and portal.
 * All fields marked isExisting: true (already saved, not new edits).
 *
 * Replaces: reconstructEditsFromPendingUpdate() [V3] and restorePendingUpdates() [portal]
 */
export function parsePendingChanges(pendingUpdate: any): {
  productSwap: any | null;
  bundleSwaps: Record<string, any>;
  additionalProducts: any[];
  removedProducts: any[];
  quantityChanges: any[];
  shippingChange: any | null;
  taxChange: any | null;
  freebies: any[];
} {
  const result: {
    productSwap: any | null;
    bundleSwaps: Record<string, any>;
    additionalProducts: any[];
    removedProducts: any[];
    quantityChanges: any[];
    shippingChange: any | null;
    taxChange: any | null;
    freebies: any[];
  } = {
    productSwap: null,
    bundleSwaps: {},
    additionalProducts: [],
    removedProducts: [],
    quantityChanges: [],
    shippingChange: null,
    taxChange: null,
    freebies: [],
  };

  if (!pendingUpdate?.changes?.length) return result;

  for (const change of pendingUpdate.changes) {
    switch (change.type) {
      case "product_swap":
        if (change.to_product) {
          result.productSwap = {
            originalVariantId: change.from_product?.variantId || "",
            originalProductId: change.from_product?.productId || "",
            originalTitle: change.from_product?.title || "",
            originalPrice: change.from_product?.price || 0,
            newVariantId: change.to_product.variantId,
            newProductId: change.to_product.productId,
            newTitle: change.to_product.title,
            newPrice: change.to_product.price,
            priceDifference: change.price_difference || 0,
            isExisting: true,
          };
        }
        break;

      case "bundle_product_swap":
        if (change.to_product && change.from_product?.variantId) {
          result.bundleSwaps[change.from_product.variantId] = {
            index: change.index,
            originalVariantId: change.from_product?.variantId || "",
            originalTitle: change.from_product?.title || "",
            originalPrice: change.from_product?.price || 0,
            newVariantId: change.to_product.variantId,
            newProductId: change.to_product.productId,
            newTitle: change.to_product.title,
            newPrice: change.to_product.price,
            priceDifference: change.price_difference || 0,
            isExisting: true,
          };
        }
        break;

      case "add_products":
        if (change.products) {
          for (const p of change.products) {
            result.additionalProducts.push({
              variantId: p.variantId,
              productId: p.productId,
              title: p.title,
              price: p.price,
              quantity: p.quantity || 1,
              isExisting: true,
            });
          }
        }
        break;

      case "remove_products":
        if (change.products) {
          result.removedProducts.push(
            ...change.products.map((p: any) => ({
              variantId: p.variantId,
              title: p.title,
              price: p.price,
              quantity: p.quantity || 1,
              isExisting: true,
            }))
          );
        }
        break;

      case "quantity_change":
        if (change.products) {
          for (const p of change.products) {
            result.quantityChanges.push({
              variantId: p.variantId,
              title: p.title,
              price: p.price,
              fromQuantity: p.from_quantity,
              toQuantity: p.to_quantity,
              isExisting: true,
            });
          }
        }
        break;

      case "shipping_change":
        result.shippingChange = {
          originalCost: change.original_cost,
          newCost: change.new_cost,
          service: change.service,
          isExisting: true,
        };
        break;

      case "add_freebies":
        for (const f of (change.freebies || [])) {
          result.freebies.push({
            variantId: f.variantId,
            productId: f.productId,
            title: f.title,
            quantity: 1,
            price: 0,
            isExisting: true,
          });
        }
        break;
    }
  }

  // Also restore shipping from pendingUpdate.shipping if present (takes precedence)
  if (pendingUpdate.shipping) {
    result.shippingChange = {
      originalCost: pendingUpdate.shipping.original,
      newCost: pendingUpdate.shipping.new,
      service: pendingUpdate.shipping.service,
      isExisting: true,
    };
  }

  // Also restore tax from pendingUpdate.tax if present (takes precedence)
  if (pendingUpdate.tax) {
    result.taxChange = {
      originalAmount: pendingUpdate.tax.original,
      newAmount: pendingUpdate.tax.new,
      isExisting: true,
    };
  }

  return result;
}

// ==========================================
// EDIT CONTEXT (server-side)
// ==========================================

export interface EditContext {
  // Source data (never mutated)
  timelineEntry: any;
  pendingUpdate: any | null;
  isBundle: boolean;

  // Derived (computed once on creation)
  isUpdateOpen: boolean;
  updateIndex: number;
  currentProducts: any[];
  baselineShipping: number;
  baselineShippingService: string;
  baselineTax: number;
  taxesIncluded: boolean;

  // Methods
  mergeChanges(newChanges: any[]): any[];
  computeCumulativeCharge(totalCharge: number, editChargeOnly: number): number;
  buildProductsList(newChanges: any[]): any[];
}

/**
 * Create an EditContext — single source of truth for a timeline entry's pending edit state.
 * Call once at the start of any edit operation. All functions read from this instead of
 * independently computing their own state.
 *
 * Replaces: preparePendingUpdateContext(), workingEntry, hasPendingUpdate(), getPendingUpdate()
 */
export function createEditContext(timelineEntry: any, isBundle: boolean): EditContext {
  const updates = timelineEntry.updates || [];
  const { update: pendingUpdate, index: pendingIndex } = findPendingUpdate(updates);
  const isUpdateOpen = pendingUpdate !== null;
  const updateIndex = isUpdateOpen ? pendingIndex : updates.length;

  // Derive current products (pending changes applied) — no deep copy, pure function
  const currentProducts = isUpdateOpen
    ? applyProductChanges(timelineEntry.products || [], pendingUpdate.changes || [], isBundle)
    : [...(timelineEntry.products || [])];

  // Derive baseline values from pending update or original entry
  const baselineShipping = pendingUpdate?.shipping?.new ?? timelineEntry.shippingCost ?? 0;
  const baselineShippingService = pendingUpdate?.shipping?.service ?? timelineEntry.shippingTitles?.[0] ?? "";
  const baselineTax = pendingUpdate?.tax?.new ?? timelineEntry.taxAmount ?? 0;
  const taxesIncluded = timelineEntry.taxesIncluded ?? false;

  return {
    timelineEntry,
    pendingUpdate,
    isBundle,
    isUpdateOpen,
    updateIndex,
    currentProducts,
    baselineShipping,
    baselineShippingService,
    baselineTax,
    taxesIncluded,

    mergeChanges(newChanges: any[]): any[] {
      return isUpdateOpen
        ? [...(pendingUpdate.changes || []), ...newChanges]
        : newChanges;
    },

    computeCumulativeCharge(totalCharge: number, editChargeOnly: number): number {
      // FIX: use editChargeOnly for delta when updating an existing pending edit.
      // Previously used totalCharge which for PAYG includes base+shipping+tax,
      // causing double-count when pendingUpdate.total_charge already has them.
      return isUpdateOpen
        ? (pendingUpdate.total_charge || 0) + editChargeOnly
        : totalCharge;
    },

    buildProductsList(newChanges: any[]): any[] {
      return applyProductChanges(currentProducts, newChanges, isBundle);
    },
  };
}

// ==========================================
// SHARED: Build products list for shipping/tax calculation
// ==========================================

/**
 * Build the products list for shipping/tax calculation.
 * Applies swaps, removes, and qty changes to the timeline products,
 * then appends additional products. Returns { variantId, quantity, price, originalPrice }
 * so calculateEditShipping can derive per-product discounts.
 *
 * Used by V3 client and Portal client. Replaces 2 separate implementations.
 */
export function buildProductsForShipping(
  products: any[],
  edits: {
    productSwap?: any | null;
    bundleSwaps?: Record<string, any>;
    additionalProducts?: any[];
    removedProducts?: any[];
    quantityChanges?: any[] | Record<string, number>;
  },
  isBundle: boolean
): Array<{ variantId: string; quantity: number; price: number; originalPrice: number }> {
  const result: Array<{ variantId: string; quantity: number; price: number; originalPrice: number }> = [];

  for (let idx = 0; idx < products.length; idx++) {
    const product = products[idx];

    // Check if removed
    const isRemoved = (edits.removedProducts || []).some((r: any) => r.variantId === product.variantId);
    if (isRemoved) continue;

    // Check if swapped
    const swap = isBundle
      ? edits.bundleSwaps?.[product.variantId]
      : (idx === 0 ? edits.productSwap : undefined);

    // Check quantity change — quantityChanges can be an array (v3/admin) or Record<string, number> (portal)
    let quantity = product.quantity || 1;
    const qtyChanges = edits.quantityChanges;
    if (Array.isArray(qtyChanges)) {
      const qtyChange = qtyChanges.find((q: any) => q.variantId === product.variantId);
      if (qtyChange) quantity = qtyChange.toQuantity;
    } else if (qtyChanges && typeof qtyChanges === 'object') {
      const mapped = qtyChanges[product.variantId];
      if (mapped !== undefined) quantity = mapped;
    }

    if (swap) {
      result.push({
        variantId: swap.newVariantId,
        quantity,
        price: swap.newPrice,
        originalPrice: swap.newPrice,
      });
    } else {
      result.push({
        variantId: product.variantId,
        quantity,
        price: product.price,
        originalPrice: product.originalPrice || product.price,
      });
    }
  }

  // Append additional products
  for (const p of (edits.additionalProducts || [])) {
    result.push({
      variantId: p.variantId,
      quantity: p.quantity || 1,
      price: p.price || p.newPrice || 0,
      originalPrice: p.price || p.newPrice || 0,
    });
  }

  return result;
}
