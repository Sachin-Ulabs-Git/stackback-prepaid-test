// app/utils/subscription-edit-processor.ts
// Common function to process and apply subscription edits
// Used by: webhook (after checkout), timeline route (direct DB updates)

import { db } from "../db.server";
import { subscriptionDetailsTable, bundleDetailsTable, settingsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { scheduleSingleDeliveryJob, destroyJob, jobPrefix } from "../services/queue/shop-queue-manager";
import { dispatchNotification } from "../services/notification-dispatcher.server";
import { resolvePlanName } from "../services/notifications/plan-name.server";

// ==========================================
// TYPES
// ==========================================

export interface EditCompletionData {
  subscriptionId: number;
  subscriptionType: "subscription" | "bundle";
  deliveryIndex: number;
  updateIndex: number;
  totalCharge?: number;
  // Order info (for webhook completion)
  orderId?: string;
  orderName?: string;
  // Shop info (for scheduling delivery jobs)
  shop?: string;
}

export interface RefundProcessData {
  subscriptionId: number;
  subscriptionType: "subscription" | "bundle";
  deliveryIndex: number;
  updateIndex: number;
  refundAmount: number;
  refundMethod: "direct" | "credit";
  refundReason?: string;
}

export interface EditCompletionResult {
  success: boolean;
  message: string;
  timelineEntry?: any;
}

// ==========================================
// MAIN FUNCTION
// ==========================================

/**
 * Complete a pending edit by applying changes to the timeline entry
 *
 * @param editData - The edit identification data
 * @param source - Where this is being called from ("webhook" | "direct")
 * @returns Result with success status and message
 */
export async function completeSubscriptionEdit(
  editData: EditCompletionData,
  source: "webhook" | "direct" = "webhook"
): Promise<EditCompletionResult> {
  const { subscriptionId, subscriptionType, deliveryIndex, updateIndex, orderId, orderName } = editData;

  console.log(`🔄 [${source.toUpperCase()}] Processing edit for ${subscriptionType} ${subscriptionId}, delivery ${deliveryIndex}, update ${updateIndex}`);

  const table = subscriptionType === "bundle" ? bundleDetailsTable : subscriptionDetailsTable;
  const isBundle = subscriptionType === "bundle";

  try {
    // 1. Fetch subscription
    const [subscription] = await db
      .select()
      .from(table)
      .where(eq(table.id, subscriptionId))
      .limit(1);

    if (!subscription) {
      return { success: false, message: `Subscription ${subscriptionId} not found` };
    }

    const timeline = JSON.parse(subscription.details || "[]");
    const timelineEntry = timeline[deliveryIndex];

    if (!timelineEntry) {
      return { success: false, message: `Timeline entry ${deliveryIndex} not found` };
    }

    // 2. Find the pending update
    const updates = timelineEntry.updates || [];
    const pendingUpdate = updates[updateIndex];

    if (!pendingUpdate) {
      return { success: false, message: `Update ${updateIndex} not found in timeline entry ${deliveryIndex}` };
    }

    if (pendingUpdate.payment_status === "completed") {
      return { success: false, message: `Update ${updateIndex} is already completed` };
    }

    // 3. Apply changes from the update to the timeline entry
    const changes = pendingUpdate.changes || [];
    const now = new Date().toISOString();

    for (const change of changes) {
      applyChange(timelineEntry, change, isBundle);
    }

    // 4. Mark the update as completed
    pendingUpdate.payment_status = "completed";
    pendingUpdate.payment_completed_at = now;
    pendingUpdate.last_modified = now;

    if (orderId) {
      pendingUpdate.order_id = orderId;
    }
    if (orderName) {
      pendingUpdate.order_name = orderName;
    }

    // 5. Update timeline entry metadata
    timelineEntry.last_updated = now;

    // 5a. Clear latest_payment_link to prevent reuse after payment completion
    if (timelineEntry.latest_payment_link) {
      timelineEntry.latest_payment_link = "";
    }

    // 6. Handle PAYG consolidated pricing (first payment marks delivery as paid)
    if (pendingUpdate.use_consolidated_pricing && timelineEntry.payment_method === "pay_as_you_go") {
      timelineEntry.first_payment = true;
      timelineEntry.payment_completed_at = now;
      console.log(`  ✅ Marked PAYG delivery as paid (consolidated pricing)`);

      // Get subscription code for job IDs
      const subscriptionCode = isBundle
        ? (subscription as any).bundleCode
        : (subscription as any).subscriptionCode;

      // 6a. Destroy all pending PAYG reminder/email jobs (same as completePaygPayment)
      if (editData.shop) {
        console.log(`  🗑️ Destroying pending jobs for delivery #${deliveryIndex}`);
        const maxReminders = 10;

        for (let reminderNum = 1; reminderNum <= maxReminders; reminderNum++) {
          const reminderJobId = `${editData.shop}-payg-reminder-${reminderNum}-${jobPrefix(isBundle ? 'bundle' : 'subscription')}-${subscriptionCode}-${deliveryIndex}`;
          try {
            const result = await destroyJob(reminderJobId);
            if (result.success) {
              console.log(`     ✅ Destroyed reminder ${reminderNum}: ${reminderJobId}`);
            }
          } catch (e) {
            // Job doesn't exist - fine
          }
        }

        // Destroy pause check job
        const pauseCheckJobId = `${editData.shop}-payg-pause-check-${jobPrefix(isBundle ? 'bundle' : 'subscription')}-${subscriptionCode}-${deliveryIndex}`;
        try {
          const result = await destroyJob(pauseCheckJobId);
          if (result.success) {
            console.log(`     ✅ Destroyed pause check: ${pauseCheckJobId}`);
          }
        } catch (e) {
          // Job doesn't exist - fine
        }

        // Destroy email job if exists
        if (timelineEntry.emailJobId) {
          try {
            const result = await destroyJob(timelineEntry.emailJobId);
            if (result.success) {
              console.log(`     ✅ Destroyed email job: ${timelineEntry.emailJobId}`);
            }
          } catch (e) {
            // Job doesn't exist - fine
          }
        }

        // 6b. Schedule delivery job (same as completePaygPayment)
        try {
          const [settings] = await db
            .select()
            .from(settingsTable)
            .where(eq(settingsTable.shop, editData.shop))
            .limit(1);

          const timingConfigs = settings?.timing_configs as any;
          const timeToDelivery = timingConfigs?.time_to_delivery || { measure: 7, unit: 'days' };

          const deliveryDate = new Date(timelineEntry.datetime);
          const jobExecutionTime = new Date(deliveryDate);

          switch (timeToDelivery.unit) {
            case 'mins':
            case 'minutes':
              jobExecutionTime.setMinutes(jobExecutionTime.getMinutes() - timeToDelivery.measure);
              break;
            case 'hours':
              jobExecutionTime.setHours(jobExecutionTime.getHours() - timeToDelivery.measure);
              break;
            case 'days':
              jobExecutionTime.setDate(jobExecutionTime.getDate() - timeToDelivery.measure);
              break;
            case 'weeks':
              jobExecutionTime.setDate(jobExecutionTime.getDate() - (timeToDelivery.measure * 7));
              break;
            case 'months':
              jobExecutionTime.setMonth(jobExecutionTime.getMonth() - timeToDelivery.measure);
              break;
            default:
              jobExecutionTime.setDate(jobExecutionTime.getDate() - 7);
          }

          const nowMs = Date.now();
          const delay = jobExecutionTime.getTime() - nowMs;
          const finalDelay = delay > 0 ? delay : 60000; // Minimum 1 minute

          const scheduledJob = await scheduleSingleDeliveryJob(editData.shop, {
            subscriptionId,
            subscriptionCode,
            customerEmail: (subscription as any).customerEmail,
            orderIndex: deliveryIndex,
            deliveryDate: timelineEntry.datetime,
            purchase_option: subscriptionType,
          }, finalDelay);

          console.log(`  ✅ Delivery job scheduled: ${scheduledJob.jobId}`);
          timelineEntry.jobId = scheduledJob.jobId;

        } catch (schedulingError) {
          console.error(`  ❌ Error scheduling delivery job:`, schedulingError);
          // Edit is still recorded even if scheduling fails
        }

        // 6c. Auto-resume if subscription was paused (same as completePaygPayment)
        const isPaused = isBundle
          ? (subscription as any).status === 'paused'
          : (subscription as any).planStatus === 'paused';

        if (isPaused) {
          console.log(`  🔄 Auto-resuming paused subscription`);
          try {
            const updateData = isBundle ? { status: 'active' } : { planStatus: 'active' };
            await db.update(table).set(updateData).where(eq(table.id, subscriptionId));
            console.log(`  ✅ Subscription resumed`);
          } catch (e) {
            console.error(`  ❌ Failed to resume subscription:`, e);
          }
        }

        // Send PAYG payment success email (consolidated pricing = first payment via edit)
        try {
          await dispatchNotification('payg_payment_success', editData.shop, {
            subscriptionId,
            customerData: {
              email: (subscription as any).customerEmail || "",
              name: (subscription as any).customer || "Customer",
              firstName: ((subscription as any).customer || "Customer").split(" ")[0],
            },
            paymentData: {
              deliveryNumber: timelineEntry.deliveryNumber || deliveryIndex,
              deliveryDate: timelineEntry.datetime,
              amountPaid: pendingUpdate.total_charge || 0,
              currency: timelineEntry.currency || "USD",
              shopifyOrderId: editData.orderId || "",
              orderName: editData.orderName || "",
              // Real plan/bundle title for the WhatsApp payg_payment_success template's {{3}}
              // (plan_name). Resolver always returns non-empty (Meta rejects empty params, 131008).
              planName: await resolvePlanName(editData.shop, {
                subscriptionId,
                isBundle,
                deliveryData: timelineEntry,
                code: (subscription as any).subscriptionCode ?? (subscription as any).bundleCode,
              }),
              subtotalAmount: timelineEntry.subtotalAmount,
              shippingCost: timelineEntry.shippingCost,
              taxAmount: timelineEntry.taxAmount,
              taxesIncluded: timelineEntry.taxesIncluded,
            },
            subscriptionType,
          });
        } catch (_) {}
      } else {
        console.warn(`  ⚠️ No shop provided, cannot destroy jobs or schedule delivery`);
      }
    }

    // 7. Recalculate totals
    recalculateTotals(timelineEntry, isBundle);

    // 8. Save to database
    timeline[deliveryIndex] = timelineEntry;

    await db.update(table)
      .set({ details: JSON.stringify(timeline), updatedAt: new Date() })
      .where(eq(table.id, subscriptionId));

    console.log(`✅ [${source.toUpperCase()}] Edit completed for ${subscriptionType} ${subscriptionId}, delivery ${deliveryIndex}`);

    // Send edit summary email (non-blocking)
    if (editData.shop) {
      try {
        // Both tables use customerEmail and customer columns
        const customerEmail = (subscription as any).customerEmail;
        const customerName = (subscription as any).customer;
        const planName = isBundle
          ? (subscription as any).bundleName
          : (subscription as any).plan_name;

        await dispatchNotification('edit_delivery_summary', editData.shop, {
          subscriptionId: subscriptionId.toString(),
          deliveryIndex,
          customerData: {
            email: customerEmail || "",
            name: customerName || "Customer",
            firstName: customerName?.split(" ")[0] || "Customer",
          },
          editData: {
            changes: pendingUpdate.changes || [],
            netDelta: pendingUpdate.total_charge || 0,
            invoiceUrl: pendingUpdate.invoice_url || pendingUpdate.cart_url || null,
            planName: planName || "Subscription Plan",
            currency: timelineEntry.currency || "USD",
            deliveryDate: timelineEntry.datetime,
          },
          subscriptionType: isBundle ? 'bundle' : 'subscription',
        });
      } catch (emailError) {
        console.error("⚠️ Failed to send edit summary email:", emailError);
      }
    }

    return {
      success: true,
      message: `Edit completed successfully`,
      timelineEntry,
    };

  } catch (error) {
    console.error(`❌ [${source.toUpperCase()}] Error processing edit:`, error);
    return { success: false, message: error.message || "Unknown error" };
  }
}

// ==========================================
// EXPORTED HELPER FUNCTIONS
// ==========================================

export interface ChangeInput {
  productSwap?: {
    originalVariantId: string;
    originalProductId: string;
    originalTitle: string;
    originalPrice: number;
    newVariantId: string;
    newProductId: string;
    newTitle: string;
    newPrice: number;
  } | null;
  bundleSwaps?: Record<string, {
    index: number;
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
  };
  taxChange?: {
    originalAmount: number;
    newAmount: number;
  };
}

/**
 * Build changes array from edit inputs
 */
export function buildChangesArray(input: ChangeInput): any[] {
  const changes: any[] = [];
  const { productSwap, bundleSwaps, additionalProducts, removedProducts, quantityChanges, freebies, shippingChange, taxChange } = input;

  // Product swap (single product subscriptions)
  if (productSwap) {
    changes.push({
      type: "product_swap",
      from_product: {
        variantId: productSwap.originalVariantId,
        productId: productSwap.originalProductId,
        title: productSwap.originalTitle,
        price: productSwap.originalPrice,
      },
      to_product: {
        variantId: productSwap.newVariantId,
        productId: productSwap.newProductId,
        title: productSwap.newTitle,
        price: productSwap.newPrice,
        image: productSwap.newImage || null,
      },
      price_difference: productSwap.newPrice - productSwap.originalPrice,
    });
  }

  // Bundle swaps (keyed by originalVariantId)
  if (bundleSwaps && Object.keys(bundleSwaps).length > 0) {
    Object.entries(bundleSwaps).forEach(([_key, swap]) => {
      changes.push({
        type: "bundle_product_swap",
        from_product: {
          variantId: swap.originalVariantId,
          title: swap.originalTitle,
          price: swap.originalPrice,
        },
        to_product: {
          variantId: swap.newVariantId,
          productId: swap.newProductId,
          title: swap.newTitle,
          price: swap.newPrice,
        },
        price_difference: swap.priceDifference,
      });
    });
  }

  // Additional products (all — client sends full state)
  const allAdditionalProducts = additionalProducts || [];
  if (allAdditionalProducts.length > 0) {
    changes.push({
      type: "add_products",
      products: allAdditionalProducts.map(p => ({
        variantId: p.variantId,
        productId: p.productId,
        title: p.title,
        price: p.price,
        quantity: p.quantity || 1,
        image: p.image || null,
      })),
    });
  }

  // Removed products
  if (removedProducts && removedProducts.length > 0) {
    changes.push({
      type: "remove_products",
      products: removedProducts.map(p => ({
        variantId: p.variantId,
        title: p.title,
        price: p.price,
        quantity: p.quantity || 1,
      })),
    });
  }

  // Quantity changes
  if (quantityChanges && quantityChanges.length > 0) {
    changes.push({
      type: "quantity_change",
      products: quantityChanges.map(p => ({
        variantId: p.variantId,
        title: p.title,
        price: p.price,
        from_quantity: p.fromQuantity,
        to_quantity: p.toQuantity,
        quantity_difference: p.toQuantity - p.fromQuantity,
        price_difference: p.price * (p.toQuantity - p.fromQuantity),
      })),
    });
  }

  // Freebies (add/remove) - zero cost changes
  if (freebies) {
    const currentIds = freebies.current.map(f => f.variantId);
    const originalIds = freebies.original || [];

    // New freebies (in current but not in original)
    const addedFreebies = freebies.current.filter(f => !originalIds.includes(f.variantId));
    if (addedFreebies.length > 0) {
      changes.push({
        type: "add_freebies",
        freebies: addedFreebies.map(f => ({
          variantId: f.variantId,
          productId: f.productId,
          title: f.title,
        })),
      });
    }

    // Removed freebies (in original but not in current)
    const removedFreebieIds = originalIds.filter(id => !currentIds.includes(id));
    if (removedFreebieIds.length > 0) {
      changes.push({
        type: "remove_freebies",
        freebieIds: removedFreebieIds,
      });
    }
  }

  // Shipping change
  if (shippingChange && shippingChange.new !== shippingChange.original) {
    changes.push({
      type: "shipping_change",
      original_cost: shippingChange.original,
      new_cost: shippingChange.new,
      difference: shippingChange.difference,
      service: shippingChange.service,
    });
  }

  // Tax change
  if (taxChange && taxChange.newAmount !== taxChange.originalAmount) {
    changes.push({
      type: "tax_change",
      original_amount: taxChange.originalAmount,
      new_amount: taxChange.newAmount,
      difference: taxChange.newAmount - taxChange.originalAmount,
    });
  }

  return changes;
}

/**
 * Apply all changes to a timeline entry
 */
export function applyChangesToTimeline(timelineEntry: any, changes: any[], isBundle: boolean): void {
  for (const change of changes) {
    applyChange(timelineEntry, change, isBundle);
  }
  recalculateTotals(timelineEntry, isBundle);
}

// ==========================================
// PENDING UPDATE HELPERS
// ==========================================

// NOTE: PendingUpdateContext and preparePendingUpdateContext have been replaced by
// EditContext in app/utils/edit-context.ts — see createEditContext()

// ==========================================
// INTERNAL HELPER FUNCTIONS
// ==========================================

/**
 * Apply a single change to the timeline entry
 */
function applyChange(timelineEntry: any, change: any, isBundle: boolean) {
  switch (change.type) {
    case "product_swap": {
      // Single product subscription - swap main product
      if (!isBundle && change.to_product) {
        timelineEntry.variantId = change.to_product.variantId;
        timelineEntry.productId = change.to_product.productId;
        timelineEntry.productTitle = change.to_product.title;
        timelineEntry.price = change.to_product.price;

        // Also update in products array if it exists
        if (timelineEntry.products && timelineEntry.products.length > 0) {
          timelineEntry.products[0] = {
            ...timelineEntry.products[0],
            variantId: change.to_product.variantId,
            productId: change.to_product.productId,
            productTitle: change.to_product.title,
            price: change.to_product.price,
            originalPrice: change.to_product.price,
          };
        }

        console.log(`  ✅ Swapped product to: ${change.to_product.title}`);
      }
      break;
    }

    case "bundle_product_swap": {
      // Bundle subscription - swap product by variantId match
      if (isBundle && change.to_product) {
        const products = timelineEntry.products || [];
        const fromVariantId = change.from_product?.variantId;
        const productIndex = fromVariantId
          ? products.findIndex((p: any) => p.variantId === fromVariantId)
          : change.index; // Fallback to legacy index for old pending updates

        if (productIndex >= 0 && products[productIndex]) {
          products[productIndex] = {
            ...products[productIndex],
            variantId: change.to_product.variantId,
            productId: change.to_product.productId,
            productTitle: change.to_product.title,
            price: change.to_product.price,
            originalPrice: change.to_product.price,
          };
          timelineEntry.products = products;
          console.log(`  ✅ Swapped bundle product ${productIndex} to: ${change.to_product.title}`);
        }
      }
      break;
    }

    case "add_products": {
      // Add new products to additionalProducts
      if (!timelineEntry.additionalProducts) {
        timelineEntry.additionalProducts = [];
      }

      for (const product of (change.products || [])) {
        timelineEntry.additionalProducts.push({
          variantId: product.variantId,
          productId: product.productId,
          title: product.title,
          price: product.price,
          quantity: product.quantity || 1,
          image: null,
        });
        console.log(`  ✅ Added product: ${product.title} (qty: ${product.quantity || 1})`);
      }
      break;
    }

    case "remove_products": {
      // Remove products from additionalProducts
      if (timelineEntry.additionalProducts) {
        for (const product of (change.products || [])) {
          const removeIndex = timelineEntry.additionalProducts.findIndex(
            (p: any) => p.variantId === product.variantId
          );
          if (removeIndex !== -1) {
            timelineEntry.additionalProducts.splice(removeIndex, 1);
            console.log(`  ✅ Removed product: ${product.title}`);
          }
        }
      }
      break;
    }

    case "quantity_change": {
      // Update quantity of existing products
      if (timelineEntry.additionalProducts) {
        for (const qtyChange of (change.products || [])) {
          const product = timelineEntry.additionalProducts.find(
            (p: any) => p.variantId === qtyChange.variantId
          );
          if (product) {
            product.quantity = qtyChange.to_quantity;
            console.log(`  ✅ Updated quantity for ${qtyChange.title}: ${qtyChange.from_quantity} → ${qtyChange.to_quantity}`);
          }
        }
      }
      break;
    }

    case "add_freebies": {
      // Add freebies to freebieIds array
      if (!timelineEntry.freebieIds) {
        timelineEntry.freebieIds = [];
      }
      for (const freebie of (change.freebies || [])) {
        if (!timelineEntry.freebieIds.includes(freebie.variantId)) {
          timelineEntry.freebieIds.push(freebie.variantId);
          console.log(`  ✅ Added freebie: ${freebie.title}`);
        }
      }
      break;
    }

    case "remove_freebies": {
      // Remove freebies from freebieIds array
      if (timelineEntry.freebieIds) {
        for (const freebieId of (change.freebieIds || [])) {
          const idx = timelineEntry.freebieIds.indexOf(freebieId);
          if (idx !== -1) {
            timelineEntry.freebieIds.splice(idx, 1);
            console.log(`  ✅ Removed freebie: ${freebieId}`);
          }
        }
      }
      break;
    }

    case "shipping_change": {
      const newCost = change.new_cost;
      const service = change.service;

      timelineEntry.shippingCost = newCost;

      // Update shippingTitles if service provided
      if (service && timelineEntry.shippingTitles) {
        timelineEntry.shippingTitles[0] = service;
      } else if (service) {
        timelineEntry.shippingTitles = [service];
      }

      console.log(`  ✅ Updated shipping: $${change.original_cost?.toFixed(2)} → $${newCost?.toFixed(2)} (${service || 'same service'})`);
      break;
    }

    case "tax_change": {
      const newAmount = change.new_amount;
      timelineEntry.taxAmount = newAmount;
      console.log(`  ✅ Updated tax: $${change.original_amount?.toFixed(2)} → $${newAmount?.toFixed(2)}`);
      break;
    }

    default:
      console.log(`  ⚠️ Unknown change type: ${change.type}`);
  }
}

/**
 * Recalculate subtotal and total for the timeline entry
 */
function recalculateTotals(timelineEntry: any, isBundle: boolean) {
  const productsKey = "products";
  const additionalProducts = timelineEntry.additionalProducts || [];

  let newSubtotal = 0;

  // Sum main products
  if (productsKey && timelineEntry[productsKey]) {
    newSubtotal = timelineEntry[productsKey].reduce(
      (sum: number, p: any) => sum + ((p.price || 0) * (p.quantity || 1)),
      0
    );
  } else if (!isBundle && timelineEntry.price) {
    // Single product subscription without products array
    newSubtotal = timelineEntry.price * (timelineEntry.quantity || 1);
  }

  // Sum additional products
  newSubtotal += additionalProducts.reduce(
    (sum: number, p: any) => sum + ((p.price || 0) * (p.quantity || 1)),
    0
  );

  // Recalculate tax: prefer per-product taxLines, fall back to global taxRate
  if (!timelineEntry.taxesIncluded) {
    const allProducts = [...(timelineEntry.products || []), ...additionalProducts];
    const hasProductTaxLines = allProducts.some((p: any) => p.taxLines && p.taxLines.length > 0);

    if (hasProductTaxLines) {
      // Sum tax from per-product taxLines (handles mixed rates and taxable/non-taxable)
      let totalTax = 0;
      for (const p of allProducts) {
        if (p.taxable !== false && p.taxLines && p.taxLines.length > 0) {
          const productSubtotal = (p.price || 0) * (p.quantity || 1);
          for (const taxLine of p.taxLines) {
            totalTax += Math.round(productSubtotal * (taxLine.rate || 0) * 100) / 100;
          }
        }
      }
      timelineEntry.taxAmount = Math.round(totalTax * 100) / 100;
    } else if (timelineEntry.taxRate > 0) {
      // Fall back to global taxRate
      timelineEntry.taxAmount = Math.round(newSubtotal * timelineEntry.taxRate * 100) / 100;
    }
  } else if (timelineEntry.taxRate > 0) {
    // Tax-inclusive: subtotal is gross, recompute the extracted tax portion
    // so merchant-facing tax records (Shopify orderCreate taxLines on future
    // scheduled deliveries) stay accurate. Customer charge is unchanged —
    // they still pay the gross subtotal + shipping.
    const rate = timelineEntry.taxRate;
    timelineEntry.taxAmount = Math.round((newSubtotal * rate / (1 + rate)) * 100) / 100;
  }

  timelineEntry.subtotalAmount = newSubtotal;
  // Inclusive: subtotal already contains tax → total = subtotal + shipping.
  // Exclusive: total = subtotal + shipping + tax. Mirrors the order-create
  // math at subscription-processor.ts:657-659 so the timeline stays
  // self-consistent across orderCreate and edits.
  timelineEntry.totalAmount = timelineEntry.taxesIncluded
    ? newSubtotal + (timelineEntry.shippingCost || 0)
    : newSubtotal + (timelineEntry.shippingCost || 0) + (timelineEntry.taxAmount || 0);

  console.log(`  📊 Recalculated totals: subtotal=$${newSubtotal.toFixed(2)}, tax=$${(timelineEntry.taxAmount || 0).toFixed(2)}, total=$${timelineEntry.totalAmount.toFixed(2)}`);
}

// ==========================================
// HELPER: Save Update to Timeline
// ==========================================
// Standardized function to save update snapshots to timeline
// Automatically updates latest_payment_link when cart_url is provided
export async function saveTimelineUpdate(params: {
  timelineEntry: any;
  timeline: any[];
  timelineIndex: number;
  table: any;
  subscriptionId: string | number;
  updateSnapshot: any;
  updateIndex?: number; // If provided, replaces existing update at this index
}): Promise<void> {
  const { timelineEntry, timeline, timelineIndex, table, subscriptionId, updateSnapshot, updateIndex } = params;
  const now = new Date().toISOString();

  // If cart_url provided, also update latest_payment_link
  if (updateSnapshot.cart_url) {
    timelineEntry.latest_payment_link = updateSnapshot.cart_url;
  }

  // Initialize updates array if needed
  if (!timelineEntry.updates) {
    timelineEntry.updates = [];
  }

  // Add or replace update
  if (updateIndex !== undefined && updateIndex >= 0) {
    timelineEntry.updates[updateIndex] = updateSnapshot;
  } else {
    timelineEntry.updates.push(updateSnapshot);
  }

  timelineEntry.last_updated = now;
  timeline[timelineIndex] = timelineEntry;

  // Save to database
  // Parse subscriptionId as integer to match the database column type
  const idAsNumber = typeof subscriptionId === 'string' ? parseInt(subscriptionId, 10) : subscriptionId;

  await db.update(table)
    .set({ details: JSON.stringify(timeline), updated_at: new Date() })
    .where(eq(table.id, idAsNumber));

  console.log(`💾 [saveTimelineUpdate] Saved update to subscription ${idAsNumber}, timelineIndex ${timelineIndex}`);
}

// ==========================================
// HELPER: Build Edited Products List
// ==========================================
// Returns the final list of products after applying all changes
// Used for shipping calculation

export interface ProductForShipping {
  variantId: string;
  quantity: number;
  price?: number;
  originalPrice?: number;
}

/**
 * Build the final products list after applying changes to a timeline entry
 * Used for shipping calculation in order edits
 */
export function buildEditedProductsList(
  timelineEntry: any,
  changes: any[],
  isBundle: boolean
): ProductForShipping[] {
  // Create a working copy of the timeline entry to apply changes
  const workingEntry = JSON.parse(JSON.stringify(timelineEntry));

  // Apply all changes to get the final state
  for (const change of changes) {
    applyChange(workingEntry, change, isBundle);
  }

  // Build the products list from the working entry
  const products: ProductForShipping[] = [];

  // Get main products
  if (isBundle) {
    // Bundle: use products array
    const bundleProducts = workingEntry.products || [];
    for (const p of bundleProducts) {
      if (p.variantId) {
        products.push({
          variantId: p.variantId,
          quantity: p.quantity || 1,
          price: p.price,
          originalPrice: p.originalPrice,
        });
      }
    }
  } else {
    // Single product: use products array or direct fields
    if (workingEntry.products && workingEntry.products.length > 0) {
      for (const p of workingEntry.products) {
        if (p.variantId) {
          products.push({
            variantId: p.variantId,
            quantity: p.quantity || 1,
            price: p.price,
            originalPrice: p.originalPrice,
          });
        }
      }
    } else if (workingEntry.variantId) {
      products.push({
        variantId: workingEntry.variantId,
        quantity: workingEntry.quantity || 1,
        price: workingEntry.price,
        originalPrice: workingEntry.originalPrice,
      });
    }
  }

  // Add additional products (no discount — use price as originalPrice)
  const additionalProducts = workingEntry.additionalProducts || [];
  for (const p of additionalProducts) {
    if (p.variantId) {
      products.push({
        variantId: p.variantId,
        quantity: p.quantity || 1,
        price: p.price,
        originalPrice: p.price,
      });
    }
  }

  console.log(`[EditProducts] Built ${products.length} products for shipping/tax calc:`);
  products.forEach((p, i) => {
    const discountPct = p.originalPrice && p.originalPrice > p.price
      ? Math.round(((p.originalPrice - p.price) / p.originalPrice) * 10000) / 100
      : 0;
    console.log(`[EditProducts]   [${i}] variant=${p.variantId}, price=${p.price}, originalPrice=${p.originalPrice}, qty=${p.quantity}, discount=${discountPct}%`);
  });

  return products;
}
