// app/utils/timeline-edit-manager.ts
// Unified manager for timeline edit operations (generateEditLink, processRefund, saveChanges)
// Reduces complexity in timeline-order-v2 route by encapsulating all edit logic

import { db } from "../db.server";
import { subscriptionDetailsTable, bundleDetailsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";

import { PriceCalculator, type PriceCalculationInput, type TimelineEntryData, type PriceCalculationResult } from "./price-calculator";
import {
  buildChangesArray,
  applyChangesToTimeline,
  saveTimelineUpdate,
  type ChangeInput,
} from "./subscription-edit-processor";
import { createEditContext, findPendingUpdate, type EditContext } from "./edit-context";
import {
  createOrderEditCartLink,
  buildEditDisplayProperties,
  issueStoreCredit,
  processDirectRefund,
  type OrderEditDetails,
} from "./order-edit-cart";

// ==========================================
// TYPES
// ==========================================

export interface EditInput {
  productSwap?: {
    originalVariantId: string;
    originalProductId: string;
    originalTitle: string;
    originalPrice: number;
    newVariantId: string;
    newProductId: string;
    newTitle: string;
    newPrice: number;
    newImage?: string;
  } | null;
  bundleSwaps?: Record<string, {
    index?: number;
    originalVariantId: string;
    originalTitle: string;
    originalPrice: number;
    newVariantId: string;
    newProductId: string;
    newTitle: string;
    newPrice: number;
    priceDifference: number;
  }>;
  additionalProducts?: Array<{
    variantId: string;
    productId: string;
    title: string;
    price: number;
    quantity: number;
    isExisting?: boolean;
    image?: string;
  }>;
  removedProducts?: Array<{
    variantId: string;
    title: string;
    price: number;
    quantity: number;
  }>;
  quantityChanges?: Array<{
    variantId: string;
    title: string;
    price: number;
    fromQuantity: number;
    toQuantity: number;
  }>;
  freebies?: {
    current: Array<{
      variantId: string;
      productId: string;
      title: string;
      isExisting?: boolean;
    }>;
    original: string[];
  };
  shippingChange?: {
    original: number;
    new: number;
    difference: number;
    service: string;
  } | null;
  taxChange?: {
    originalAmount: number;
    newAmount: number;
  } | null;
  // Client-computed pricing — server trusts these instead of re-running PriceCalculator
  clientTotalCharge?: number;
  clientBreakdown?: Array<{ label: string; amount: number; type: string }>;
  clientUseConsolidatedPricing?: boolean;
  clientEditChargeOnly?: number;
}

export interface EditResult {
  success: boolean;
  error?: string;
  totalCharge: number;
  cumulativeTotalCharge?: number;
  breakdown?: Array<{ label: string; amount: number; type: string }>;
  updateIndex?: number;
  cartUrl?: string | null;
  requiresPayment?: boolean;
  requiresRefund?: boolean;
  refundAmount?: number;
  refundMethod?: 'credit' | 'direct';
  message?: string;
  // Customer-visible cart-line properties (Info / Swap / Added / Removed /
  // Quantity) for the portal cart-add path. The link path bakes the same
  // properties into the cart permalink itself.
  displayProperties?: Record<string, string>;
}

export interface TimelineEditManagerConfig {
  subscriptionId: number;
  subscriptionType: 'subscription' | 'bundle';
  deliveryIndex: number;
  timeline: any[];
  subscription: any;
  shop: string;
  dummyVariantId: string;
  admin?: any; // GraphQL admin client for shipping calculations
  initiatedBy?: 'merchant' | 'customer'; // Who initiated the edit (default: 'merchant')
  planTitle?: string; // Plan/bundle title for customer-visible Info attribute on modified-flow checkout
}

// ==========================================
// TIMELINE EDIT MANAGER CLASS
// ==========================================

export class TimelineEditManager {
  private subscriptionId: number;
  private subscriptionType: 'subscription' | 'bundle';
  private deliveryIndex: number;
  private timeline: any[];
  private timelineEntry: any;
  private subscription: any;
  private shop: string;
  private dummyVariantId: string;
  private admin?: any;
  private isBundle: boolean;
  private table: any;
  private initiatedBy: 'merchant' | 'customer';
  private planTitle?: string;

  constructor(config: TimelineEditManagerConfig) {
    this.subscriptionId = config.subscriptionId;
    this.subscriptionType = config.subscriptionType;
    this.deliveryIndex = config.deliveryIndex;
    this.timeline = config.timeline;
    this.timelineEntry = config.timeline[config.deliveryIndex];
    this.subscription = config.subscription;
    this.shop = config.shop;
    this.dummyVariantId = config.dummyVariantId;
    this.admin = config.admin;
    this.isBundle = config.subscriptionType === 'bundle';
    this.table = this.isBundle ? bundleDetailsTable : subscriptionDetailsTable;
    this.initiatedBy = config.initiatedBy || 'merchant';
    this.planTitle = config.planTitle;
  }

  // ==========================================
  // CORE OPERATIONS
  // ==========================================

  /**
   * Generate checkout link for edits (positive charge)
   * Client sends full state + pricing. Server builds changes, generates link, saves snapshot.
   * No server-side PriceCalculator — client already computed totalCharge and breakdown.
   */
  async generateEditLink(input: EditInput): Promise<EditResult> {
    console.log(`📝 [EditManager] generateEditLink for ${this.subscriptionType} ${this.subscriptionId}, delivery ${this.deliveryIndex}`);

    const totalCharge = input.clientTotalCharge ?? 0;
    const breakdown = input.clientBreakdown || [];
    const useConsolidatedPricing = input.clientUseConsolidatedPricing || false;

    // Find update index (replace existing pending or append new)
    const editCtx = createEditContext(this.timelineEntry, this.isBundle);

    // Build full changes array from ALL edits (no isExisting filtering — client sends everything)
    const changes = buildChangesArray(this.toChangeInput(input));

    if (changes.length === 0) {
      return { success: false, error: "No changes to apply", totalCharge: 0 };
    }

    // Determine payment status
    const { paymentStatus, paymentMethod } = this.determinePaymentStatus(totalCharge);

    // Build edit details for cart link
    const editDetails: any = {
      subscriptionId: this.subscriptionId,
      subscriptionType: this.subscriptionType,
      deliveryIndex: this.deliveryIndex,
      paymentMethod: this.timelineEntry.payment_method,
      totalCharge,
      useConsolidatedPricing,
      updateIndex: editCtx.updateIndex,
      linkType: "modified",
      planTitle: this.planTitle,
      deliveryNumber: this.timelineEntry.deliveryNumber,
      deliveriesTotal: this.timeline.filter((t: any) => t !== null).length,
      selectedProduct: input.productSwap ? {
        variantId: input.productSwap.newVariantId,
        productId: input.productSwap.newProductId,
        title: input.productSwap.newTitle,
        price: input.productSwap.newPrice,
      } : null,
      originalProduct: input.productSwap ? {
        variantId: input.productSwap.originalVariantId,
        productId: input.productSwap.originalProductId,
        title: input.productSwap.originalTitle,
        price: input.productSwap.originalPrice,
      } : null,
      bundleSwaps: input.bundleSwaps || null,
      additionalProducts: input.additionalProducts,
      removedProducts: input.removedProducts,
      quantityChanges: input.quantityChanges,
    };

    // Add shipping rate for tracking
    if (input.shippingChange) {
      editDetails.shippingRate = {
        service: input.shippingChange.service,
        perDelivery: Math.round((input.shippingChange.new || 0) * 100),
      };
    }

    // Generate cart link
    let cartUrl: string | null = null;
    if (totalCharge > 0) {
      const cartResult = createOrderEditCartLink({
        shop: this.shop,
        dummyVariantId: this.dummyVariantId,
        editDetails: editDetails as OrderEditDetails,
        checkoutPrefill: this.buildCheckoutPrefill(),
      });
      cartUrl = cartResult.cartUrl;
    }

    // Build update snapshot — full replace (not merged with previous)
    const now = new Date().toISOString();
    const updateSnapshot: any = {
      timestamp: editCtx.isUpdateOpen ? editCtx.pendingUpdate.timestamp : now,
      update_index: editCtx.updateIndex,
      last_modified: now,
      initiated_by: this.initiatedBy,
      changes,
      breakdown,
      total_charge: totalCharge,
      use_consolidated_pricing: useConsolidatedPricing,
      payment_status: paymentStatus,
      payment_method: paymentMethod,
    };

    if (input.shippingChange) {
      updateSnapshot.shipping = {
        original: input.shippingChange.original,
        new: input.shippingChange.new,
        difference: input.shippingChange.difference,
        service: input.shippingChange.service,
      };
    }

    if (input.taxChange) {
      updateSnapshot.tax = {
        original: input.taxChange.originalAmount,
        new: input.taxChange.newAmount,
        difference: input.taxChange.newAmount - input.taxChange.originalAmount,
      };
    }

    if (cartUrl) {
      updateSnapshot.cart_url = cartUrl;
      updateSnapshot.cart_url_created_at = now;
    }

    if (totalCharge < 0) {
      updateSnapshot.refund_amount = Math.abs(totalCharge);
    }

    // Save — replaces existing pending update or appends new
    await saveTimelineUpdate({
      timelineEntry: this.timelineEntry,
      timeline: this.timeline,
      timelineIndex: this.deliveryIndex,
      table: this.table,
      subscriptionId: this.subscriptionId,
      updateSnapshot,
      updateIndex: editCtx.isUpdateOpen ? editCtx.updateIndex : undefined,
    });

    console.log(`✅ [EditManager] Update saved:`, { updateIndex: editCtx.updateIndex, totalCharge, paymentStatus });

    return {
      success: true,
      cartUrl,
      totalCharge,
      breakdown,
      updateIndex: editCtx.updateIndex,
      requiresRefund: totalCharge < 0,
      refundAmount: totalCharge < 0 ? Math.abs(totalCharge) : undefined,
      message: totalCharge > 0
        ? `Checkout link generated. Customer owes: ${this.getCurrencySymbol()}${totalCharge.toFixed(2)}`
        : totalCharge < 0
        ? `Changes saved. Customer is owed: ${this.getCurrencySymbol()}${Math.abs(totalCharge).toFixed(2)}`
        : `Changes saved. No payment adjustment needed.`,
    };
  }

  /**
   * Process refund for edits (negative charge)
   * Client sends full state + pricing. Server processes refund, applies changes, saves.
   */
  async processRefund(
    input: EditInput,
    refundMethod: 'credit' | 'direct',
    refundOrderId?: string
  ): Promise<EditResult> {
    console.log(`💰 [EditManager] processRefund for ${this.subscriptionType} ${this.subscriptionId}, method: ${refundMethod}`);

    if (refundMethod !== "credit" && refundMethod !== "direct") {
      return { success: false, error: "Invalid refund method", totalCharge: 0 };
    }
    if (refundMethod === "direct" && !refundOrderId) {
      return { success: false, error: "Order ID required for direct refund", totalCharge: 0 };
    }

    const totalCharge = input.clientTotalCharge ?? 0;
    const breakdown = input.clientBreakdown || [];

    if (totalCharge >= 0) {
      return { success: false, error: "No refund needed for this edit", totalCharge: 0 };
    }

    const editCtx = createEditContext(this.timelineEntry, this.isBundle);
    const changes = buildChangesArray(this.toChangeInput(input));
    const refundAmount = Math.abs(totalCharge);
    const currency = this.timelineEntry.currency || "USD";

    console.log(`💰 [EditManager] Processing refund:`, { refundMethod, refundOrderId, refundAmount, currency });

    // Process the refund
    let refundResult: { success: boolean; error?: string };
    if (refundMethod === "credit") {
      const customerId = this.subscription.shopify_customer_id;
      if (!customerId) {
        return { success: false, error: "No customer ID found for store credit", totalCharge: 0 };
      }
      refundResult = await issueStoreCredit(this.admin, customerId, refundAmount, currency);
    } else {
      refundResult = await processDirectRefund(
        this.admin,
        refundOrderId!,
        refundAmount,
        `Subscription edit refund - Delivery ${this.timelineEntry.deliveryNumber}`,
        false
      );
    }

    if (!refundResult.success) {
      return { success: false, error: refundResult.error || "Refund processing failed", totalCharge: 0 };
    }

    // Apply changes to timeline
    applyChangesToTimeline(this.timelineEntry, changes, this.isBundle);

    // Build snapshot — full replace
    const now = new Date().toISOString();
    const updateSnapshot: any = {
      timestamp: editCtx.isUpdateOpen ? editCtx.pendingUpdate.timestamp : now,
      update_index: editCtx.updateIndex,
      last_modified: now,
      initiated_by: this.initiatedBy,
      changes,
      breakdown,
      total_charge: totalCharge,
      refund_amount: refundAmount,
      payment_status: "refunded",
      payment_method: "refund",
      refund_method: refundMethod,
      refund_processed_at: now,
    };

    if (input.shippingChange) {
      updateSnapshot.shipping = {
        original: input.shippingChange.original,
        new: input.shippingChange.new,
        difference: input.shippingChange.difference,
        service: input.shippingChange.service,
      };
    }

    if (input.taxChange) {
      updateSnapshot.tax = {
        original: input.taxChange.originalAmount,
        new: input.taxChange.newAmount,
        difference: input.taxChange.newAmount - input.taxChange.originalAmount,
      };
    }

    await saveTimelineUpdate({
      timelineEntry: this.timelineEntry,
      timeline: this.timeline,
      timelineIndex: this.deliveryIndex,
      table: this.table,
      subscriptionId: this.subscriptionId,
      updateSnapshot,
      updateIndex: editCtx.isUpdateOpen ? editCtx.updateIndex : undefined,
    });

    console.log(`✅ [EditManager] Refund processed:`, { updateIndex: editCtx.updateIndex, refundMethod, refundAmount });

    return {
      success: true,
      totalCharge,
      refundAmount,
      refundMethod,
      message: `Refund of ${this.getCurrencySymbol()}${refundAmount.toFixed(2)} processed via ${refundMethod === "credit" ? "store credit" : "direct refund"}.`,
    };
  }

  /**
   * Save changes with no payment (zero charge)
   * Client sends full state + pricing. Server builds changes, applies, saves.
   */
  async saveChanges(input: EditInput): Promise<EditResult> {
    console.log(`💾 [EditManager] saveChanges for ${this.subscriptionType} ${this.subscriptionId}`);

    const totalCharge = input.clientTotalCharge ?? 0;
    const breakdown = input.clientBreakdown || [];

    const changes = buildChangesArray(this.toChangeInput(input));
    const editCtx = createEditContext(this.timelineEntry, this.isBundle);

    if (changes.length === 0 && !editCtx.isUpdateOpen) {
      return { success: false, error: "No changes to save", totalCharge: 0 };
    }

    // Apply changes immediately (zero charge = completed)
    applyChangesToTimeline(this.timelineEntry, changes, this.isBundle);

    const now = new Date().toISOString();
    const updateSnapshot: any = {
      timestamp: editCtx.isUpdateOpen ? editCtx.pendingUpdate.timestamp : now,
      update_index: editCtx.updateIndex,
      last_modified: now,
      initiated_by: this.initiatedBy,
      changes,
      breakdown,
      total_charge: totalCharge,
      payment_status: "completed",
      payment_method: "none",
      payment_completed_at: now,
    };

    await saveTimelineUpdate({
      timelineEntry: this.timelineEntry,
      timeline: this.timeline,
      timelineIndex: this.deliveryIndex,
      table: this.table,
      subscriptionId: this.subscriptionId,
      updateSnapshot,
      updateIndex: editCtx.isUpdateOpen ? editCtx.updateIndex : undefined,
    });

    console.log(`✅ [EditManager] Changes saved (no payment):`, { updateIndex: editCtx.updateIndex, totalCharge });

    return {
      success: true,
      totalCharge,
      message: "Changes saved successfully.",
    };
  }

  /**
   * Save edit as pending (for portal flow - no cart URL generation)
   * Client sends full state + pricing. Server builds changes, saves snapshot.
   */
  async savePendingEdit(input: EditInput): Promise<EditResult> {
    console.log(`📝 [EditManager] savePendingEdit for ${this.subscriptionType} ${this.subscriptionId}, delivery ${this.deliveryIndex}`);

    const totalCharge = input.clientTotalCharge ?? 0;
    const breakdown = input.clientBreakdown || [];
    const useConsolidatedPricing = input.clientUseConsolidatedPricing || false;

    const changes = buildChangesArray(this.toChangeInput(input));
    const editCtx = createEditContext(this.timelineEntry, this.isBundle);

    if (changes.length === 0 && !editCtx.isUpdateOpen) {
      return { success: false, error: "No changes to save", totalCharge: 0 };
    }

    const { paymentStatus, paymentMethod } = this.determinePaymentStatus(totalCharge);

    const now = new Date().toISOString();
    const updateSnapshot: any = {
      timestamp: editCtx.isUpdateOpen ? editCtx.pendingUpdate?.timestamp : now,
      update_id: editCtx.isUpdateOpen ? editCtx.pendingUpdate?.update_id : crypto.randomUUID(),
      last_modified: now,
      initiated_by: this.initiatedBy,
      changes,
      breakdown,
      total_charge: totalCharge,
      use_consolidated_pricing: useConsolidatedPricing,
      payment_status: paymentStatus,
      payment_method: paymentMethod,
    };

    if (input.shippingChange) {
      updateSnapshot.shipping = {
        original: input.shippingChange.original,
        new: input.shippingChange.new,
        difference: input.shippingChange.difference,
        service: input.shippingChange.service,
      };
    }

    if (input.taxChange) {
      updateSnapshot.tax = {
        original: input.taxChange.originalAmount,
        new: input.taxChange.newAmount,
        difference: input.taxChange.newAmount - input.taxChange.originalAmount,
      };
    }

    await saveTimelineUpdate({
      timelineEntry: this.timelineEntry,
      timeline: this.timeline,
      timelineIndex: this.deliveryIndex,
      table: this.table,
      subscriptionId: this.subscriptionId,
      updateSnapshot,
      updateIndex: editCtx.isUpdateOpen ? editCtx.updateIndex : undefined,
    });

    console.log(`✅ [EditManager] Pending edit saved:`, { updateIndex: editCtx.updateIndex, totalCharge, paymentStatus });

    const displayProperties = buildEditDisplayProperties({
      subscriptionId: this.subscriptionId,
      subscriptionType: this.subscriptionType,
      deliveryIndex: this.deliveryIndex,
      paymentMethod: this.timelineEntry.payment_method,
      totalCharge,
      useConsolidatedPricing,
      updateIndex: editCtx.updateIndex,
      linkType: 'modified',
      planTitle: this.planTitle,
      deliveryNumber: this.timelineEntry.deliveryNumber,
      deliveriesTotal: this.timeline.filter((t: any) => t !== null).length,
      selectedProduct: input.productSwap ? {
        variantId: input.productSwap.newVariantId,
        productId: input.productSwap.newProductId,
        title: input.productSwap.newTitle,
        price: input.productSwap.newPrice,
      } : null,
      originalProduct: input.productSwap ? {
        variantId: input.productSwap.originalVariantId,
        productId: input.productSwap.originalProductId,
        title: input.productSwap.originalTitle,
        price: input.productSwap.originalPrice,
      } : null,
      bundleSwaps: input.bundleSwaps as any || null,
      additionalProducts: input.additionalProducts,
      removedProducts: input.removedProducts,
      quantityChanges: input.quantityChanges,
    } as OrderEditDetails);

    return {
      success: true,
      totalCharge,
      breakdown,
      updateIndex: editCtx.updateIndex,
      requiresPayment: paymentStatus === 'pending',
      requiresRefund: paymentStatus === 'pending_refund',
      refundAmount: paymentStatus === 'pending_refund' ? Math.abs(totalCharge) : undefined,
      message: this.getResultMessage(paymentStatus, totalCharge),
      displayProperties,
    };
  }

  private getCurrencySymbol(): string {
    const code = this.timelineEntry?.currency || "USD";
    const symbols: Record<string, string> = { USD: "$", INR: "₹", EUR: "€", GBP: "£", CAD: "CA$", AUD: "A$" };
    return symbols[code] || code;
  }

  /**
   * Get user-friendly result message based on payment status
   */
  private getResultMessage(status: string, charge: number): string {
    switch (status) {
      case 'completed':
        return 'Changes saved successfully';
      case 'pending':
        return 'Changes saved. Please complete checkout to apply.';
      case 'pending_refund':
        return `Changes saved. Refund of ${this.getCurrencySymbol()}${Math.abs(charge).toFixed(2)} will be processed.`;
      default:
        return 'Changes saved';
    }
  }

  // ==========================================
  // QUERY METHODS
  // ==========================================

  /**
   * Check if there's a pending update
   */
  hasPendingUpdate(): boolean {
    const { update } = findPendingUpdate(this.timelineEntry.updates || []);
    return update !== null;
  }

  getPendingUpdate(): any | null {
    const { update } = findPendingUpdate(this.timelineEntry.updates || []);
    return update;
  }

  getEditContext(): EditContext {
    return createEditContext(this.timelineEntry, this.isBundle);
  }

  /**
   * Clear/cancel a pending update (when user removes edit from cart)
   * Called via portal API when user removes order edit item from cart
   */
  async clearPendingEdit(updateIndex?: number): Promise<{ success: boolean; error?: string }> {
    console.log(`🗑️ [EditManager] clearPendingEdit for ${this.subscriptionType} ${this.subscriptionId}, delivery ${this.deliveryIndex}`);

    const updates = this.timelineEntry.updates || [];

    if (updates.length === 0) {
      return { success: true }; // Nothing to clear
    }

    // Determine which update to clear - use provided index or find latest pending
    let targetIndex: number | undefined = updateIndex;
    if (targetIndex === undefined) {
      // Find the latest pending update
      for (let i = updates.length - 1; i >= 0; i--) {
        if (updates[i].payment_status === 'pending' || updates[i].payment_status === 'pending_refund') {
          targetIndex = i;
          break;
        }
      }
    }

    if (targetIndex === undefined) {
      return { success: true }; // No pending updates to clear
    }

    const targetUpdate = updates[targetIndex];
    if (!targetUpdate) {
      return { success: false, error: 'Update not found at specified index' };
    }

    // Only clear if it's actually pending
    if (targetUpdate.payment_status !== 'pending' && targetUpdate.payment_status !== 'pending_refund') {
      return { success: false, error: 'Update is not pending - cannot clear completed updates' };
    }

    // Remove the pending update from the array
    updates.splice(targetIndex, 1);
    this.timelineEntry.updates = updates;
    this.timeline[this.deliveryIndex] = this.timelineEntry;

    // Save to database using same pattern as other methods
    await db
      .update(this.table)
      .set({ details: JSON.stringify(this.timeline) })
      .where(eq(this.table.id, this.subscriptionId));

    console.log(`✅ [EditManager] Pending edit cleared at index ${targetIndex}`);

    return { success: true };
  }

  // ==========================================
  // HELPER METHODS
  // ==========================================

  /**
   * Convert EditInput to ChangeInput format
   */
  private toChangeInput(input: EditInput): ChangeInput {
    return {
      productSwap: input.productSwap || undefined,
      bundleSwaps: input.bundleSwaps as any,
      additionalProducts: input.additionalProducts,
      removedProducts: input.removedProducts,
      quantityChanges: input.quantityChanges,
      freebies: input.freebies,
      shippingChange: input.shippingChange || undefined,
    };
  }

  /**
   * Calculate shipping difference for the edit
   */
  private async calculateShipping(
    input: EditInput,
    editCtx: EditContext,
    changesForProducts: any[]
  ): Promise<{
    shippingDifference: number;
    taxDifference: number;
    shippingInfo: { original: number; new: number; difference: number; service: string } | null;
  }> {
    let shippingDifference = 0;
    let taxDifference = 0;
    let shippingInfo: { original: number; new: number; difference: number; service: string } | null = null;

    if (input.shippingChange) {
      // Use client-provided shipping
      shippingDifference = input.shippingChange.difference;
      shippingInfo = {
        original: input.shippingChange.original,
        new: input.shippingChange.new,
        difference: input.shippingChange.difference,
        service: input.shippingChange.service,
      };
      console.log(`🚢 [EditManager] Using client-provided shipping:`, shippingInfo);
    }
    // No fallback — shipping must be calculated client-side and passed via shippingChange

    return { shippingDifference, taxDifference, shippingInfo };
  }

  /**
   * Build checkout prefill data from subscription
   */
  private buildCheckoutPrefill() {
    return {
      email: this.subscription.customerEmail,
      shippingAddress: {
        firstName: this.subscription.customer?.split(' ')[0],
        lastName: this.subscription.customer?.split(' ').slice(1).join(' '),
        address1: this.subscription.shipping_address_line1,
        address2: this.subscription.shipping_address_line2,
        city: this.subscription.shipping_city,
        province: this.subscription.shipping_state,
        country: this.subscription.shipping_country,
        zip: this.subscription.shipping_postal_code,
        phone: this.subscription.shipping_phone,
      },
    };
  }

  /**
   * Determine payment status and method based on total charge
   */
  private determinePaymentStatus(totalCharge: number): { paymentStatus: string; paymentMethod: string } {
    if (totalCharge > 0) {
      return { paymentStatus: "pending", paymentMethod: "cart_checkout" };
    } else if (totalCharge < 0) {
      return { paymentStatus: "pending_refund", paymentMethod: "refund" };
    } else {
      return { paymentStatus: "completed", paymentMethod: "none" };
    }
  }
}
