// app/routes/app.timeline-order-v3.$type.$subscriptionId.$index.tsx
// Timeline V3 - Simplified state management with form-based patterns
// Uses 1 useState (edits) + client-side PriceCalculator instead of V2's 33 useState

// Remix
import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher, useNavigate, type ShouldRevalidateFunction } from "@remix-run/react";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";

// Polaris UI
import {
  Page,
  Card,
  BlockStack,
  InlineStack,
  Text,
  Button,
  Badge,
  Divider,
  Box,
  Banner,
  Spinner,
  Layout,
  Thumbnail,
  Select,
  Modal,
  ChoiceList,
  DatePicker,
  TextField,
} from "@shopify/polaris";

// Auth & DB
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { subscriptionDetailsTable, bundleDetailsTable, subscribeTable, bundleTable } from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { getDummyVariantId } from "../models/Subscribe.server";

// Core classes
import {
  PriceCalculator,
  calculateEditPrice,
  type PriceCalculationInput,
  type PriceCalculationResult,
  type ShippingChange,
  type TaxChange,
  type ProductSwap,
  type BundleProductSwap,
  type AdditionalProduct,
  type RemovedProduct,
  type QuantityChange,
  type TimelineEntryData,
  type BreakdownItem,
} from "../utils/price-calculator";

import {
  TimelineEditManager,
  type EditInput,
  type EditResult,
} from "../utils/timeline-edit-manager";

import { calculateEditShipping } from "../services/shipping-estimator.server";
import { getTimelineCTAs, type CTAAction } from "../utils/timeline-cta-manager";
import { sendPaymentReminderEmail, createOrderEditCartLink } from "../utils/order-edit-cart";
import { dispatchNotification } from "../services/notification-dispatcher.server";
import { resolvePlanName } from "../services/notifications/plan-name.server";
import {
  rescheduleDeliveryInTimeline,
  rescheduleTimelineDates,
  getPlanOptionFrequency,
} from "../utils/subscription-resume.server";
import { saveTimelineUpdate } from "../utils/subscription-edit-processor";
import { findPendingUpdate, parsePendingChanges, applyProductChanges, buildProductsForShipping } from "../utils/edit-context";
import { SubscriptionJobManager } from "../utils/subscription-job-manager";
import {
  sendRescheduleSingleEmail,
  sendRescheduleAllEmail,
} from "../services/email-notifications.server";

// ===========================================
// SHOULD REVALIDATE
// ===========================================

export const shouldRevalidate: ShouldRevalidateFunction = ({
  formData,
  actionResult,
  defaultShouldRevalidate,
}) => {
  // Don't revalidate loader for shipping calculation
  // This action doesn't change data, just calculates shipping rates
  if (actionResult?.action === "calculateShipping") {
    return false;
  }
  return defaultShouldRevalidate;
};

// ===========================================
// TYPES
// ===========================================

interface Freebie {
  variantId: string;
  productId: string;
  title: string;
  quantity: number;
  price: number; // Always 0 for freebies
  image?: string;
  isExisting: boolean;
}

interface EditState {
  productSwap: ProductSwap | null;
  bundleSwaps: Record<string, BundleProductSwap>;
  additionalProducts: AdditionalProduct[];
  removedProducts: RemovedProduct[];
  quantityChanges: QuantityChange[];
  shippingChange: ShippingChange | null;
  taxChange: TaxChange | null;
  freebies: Freebie[];
  cancelledPendingChanges: Array<{ type: string; variantId?: string; title?: string }>;
  cartUrl?: string; // Generated payment link
}

const INITIAL_EDIT_STATE: EditState = {
  productSwap: null,
  bundleSwaps: {},
  additionalProducts: [],
  removedProducts: [],
  quantityChanges: [],
  shippingChange: null,
  taxChange: null,
  freebies: [],
  cancelledPendingChanges: [],
};

// ===========================================
// HELPER: Reconstruct edit state from pending update
// ===========================================

function reconstructEditsFromPendingUpdate(timelineEntry: any): EditState | null {
  const { update: pendingUpdate } = findPendingUpdate(timelineEntry.updates || []);
  if (!pendingUpdate?.changes?.length) return null;

  const parsed = parsePendingChanges(pendingUpdate);
  return {
    ...parsed,
    taxChange: parsed.taxChange || null,
    freebies: parsed.freebies || [],
    cancelledPendingChanges: [],
  } as EditState;
}

// ===========================================
// LOADER
// ===========================================

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const { type, subscriptionId, index } = params;

  if (!type || !subscriptionId || index === undefined) {
    throw new Response("Missing required parameters", { status: 400 });
  }

  const timelineIndex = parseInt(index);
  const isBundle = type === "bundle";
  const subscriptionType = isBundle ? "bundle" : "subscription";

  // Fetch Order Edits variant ID for cart-based payment
  const dummyVariantId = await getDummyVariantId(admin);

  // Fetch shop currency
  let shopCurrency = "$";
  try {
    const shopResponse = await admin.graphql(`
      query getShopCurrency {
        shop {
          currencyCode
        }
      }
    `);
    const shopData = await shopResponse.json();
    const currencyCode = shopData?.data?.shop?.currencyCode || "USD";
    const currencySymbols: Record<string, string> = {
      USD: "$", INR: "₹", EUR: "€", GBP: "£", CAD: "CA$", AUD: "A$",
    };
    shopCurrency = currencySymbols[currencyCode] || currencyCode;
  } catch (e) {
    console.error("⚠️ Could not fetch shop currency:", e);
  }

  try {
    let subscription = null;
    let timeline = [];

    if (isBundle) {
      const [bundle] = await db
        .select()
        .from(bundleDetailsTable)
        .where(and(eq(bundleDetailsTable.id, subscriptionId), eq(bundleDetailsTable.shop, shop)))
        .limit(1);

      if (!bundle) {
        throw new Response("Bundle not found", { status: 404 });
      }

      subscription = bundle;
      timeline = JSON.parse(subscription.details || "[]");
    } else {
      const [sub] = await db
        .select()
        .from(subscriptionDetailsTable)
        .where(and(eq(subscriptionDetailsTable.id, subscriptionId), eq(subscriptionDetailsTable.shop, shop)))
        .limit(1);

      if (!sub) {
        throw new Response("Subscription not found", { status: 404 });
      }

      subscription = sub;
      timeline = JSON.parse(subscription.details || "[]");
    }

    const timelineEntry = timeline[timelineIndex];

    if (!timelineEntry) {
      throw new Response("Timeline entry not found", { status: 404 });
    }

    // Fetch product details for display
    let productDetails: any[] = [];
    const products = timelineEntry.products || [];

    for (const product of products) {
      try {
        const variantGid = String(product.variantId).startsWith("gid://")
          ? String(product.variantId)
          : `gid://shopify/ProductVariant/${product.variantId}`;
        const variantResponse = await admin.graphql(`
          query getProductVariant($id: ID!) {
            productVariant(id: $id) {
              id
              title
              price
              product {
                id
                title
                featuredImage { url }
              }
            }
          }
        `, { variables: { id: variantGid } });

        const variantData = await variantResponse.json();
        if (variantData?.data?.productVariant) {
          const variant = variantData.data.productVariant;
          productDetails.push({
            variantId: variant.id,
            productId: variant.product.id,
            title: `${variant.product.title}${variant.title !== "Default Title" ? ` - ${variant.title}` : ""}`,
            // Use ?? instead of || to preserve price: 0 for free products (buy X get Y)
            price: parseFloat(product.price ?? variant.price),
            originalPrice: parseFloat(product.originalPrice ?? variant.price),
            image: variant.product.featuredImage?.url,
            quantity: product.quantity || 1,
          });
        }
      } catch (error) {
        console.error(`Error fetching product ${product.variantId}:`, error);
        productDetails.push({
          variantId: product.variantId,
          productId: product.productId,
          title: product.productTitle || "Product",
          // Use ?? to preserve price: 0 for free products
          price: parseFloat(product.price ?? 0),
          originalPrice: parseFloat(product.originalPrice ?? product.price ?? 0),
          image: null,
          quantity: product.quantity || 1,
        });
      }
    }

    // Fetch freebie product details if freebies exist
    let freebieProductDetails: Record<string, any> = {};
    if (timelineEntry.freebieIds && timelineEntry.freebieIds.length > 0) {
      for (const variantId of timelineEntry.freebieIds) {
        try {
          const freebieGid = String(variantId).startsWith("gid://")
            ? String(variantId)
            : `gid://shopify/ProductVariant/${variantId}`;
          const variantResponse = await admin.graphql(`
            query getProductVariant($id: ID!) {
              productVariant(id: $id) {
                id
                title
                price
                product {
                  id
                  title
                  featuredImage { url }
                }
              }
            }
          `, { variables: { id: freebieGid } });

          const variantData = await variantResponse.json();
          if (variantData?.data?.productVariant) {
            const variant = variantData.data.productVariant;
            freebieProductDetails[variantId] = {
              variantId: variant.id,
              productId: variant.product.id,
              title: `${variant.product.title}${variant.title !== "Default Title" ? ` - ${variant.title}` : ""}`,
              price: 0,
              image: variant.product.featuredImage?.url,
            };
          }
        } catch (error) {
          console.error(`Error fetching freebie variant ${variantId}:`, error);
        }
      }
    }

    // Reconstruct edit state from pending update (if any)
    const initialEdits = reconstructEditsFromPendingUpdate(timelineEntry);

    return json({
      shop,
      subscriptionId,
      subscriptionType,
      timelineIndex,
      timelineEntry,
      subscription,
      timeline,
      productDetails,
      freebieProductDetails,
      shopCurrency,
      dummyVariantId: dummyVariantId || null,
      initialEdits,
      isBundle,
    });
  } catch (error) {
    console.error("❌ Error loading timeline order:", error);
    throw new Response("Error loading timeline order", { status: 500 });
  }
};

// ===========================================
// ACTION HELPERS
// ===========================================

function convertFreebies(freebies: any[], originalFreebieIds: string[]) {
  if (!freebies || freebies.length === 0) return undefined;
  return {
    current: freebies.map((f: any) => ({
      variantId: f.variantId,
      productId: f.productId,
      title: f.title,
      isExisting: f.isExisting || false,
    })),
    original: originalFreebieIds || [],
  };
}

function buildEditInput(edits: EditState, freebiesPayload: any): EditInput {
  // Send ALL edits (pending + new). No isExisting filtering.
  // Server replaces the update snapshot entirely — no merging needed.
  const input: EditInput = {
    productSwap: edits.productSwap || undefined,
    bundleSwaps: edits.bundleSwaps || {},
    additionalProducts: edits.additionalProducts || [],
    removedProducts: edits.removedProducts || [],
    quantityChanges: edits.quantityChanges || [],
    freebies: freebiesPayload || undefined,
  };

  if (edits.shippingChange) {
    input.shippingChange = {
      original: edits.shippingChange.originalCost,
      new: edits.shippingChange.newCost,
      difference: edits.shippingChange.newCost - edits.shippingChange.originalCost,
      service: edits.shippingChange.service || "",
    };
  }

  if (edits.taxChange) {
    input.taxChange = {
      originalAmount: edits.taxChange.originalAmount,
      newAmount: edits.taxChange.newAmount,
    };
  }

  return input;
}

// ===========================================
// ACTION
// ===========================================

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const { type, subscriptionId, index } = params;
  const timelineIndex = parseInt(index || "0");
  const isBundle = type === "bundle";
  const subscriptionType = isBundle ? "bundle" : "subscription";

  try {
    const formData = await request.json();
    const actionType = formData.action;

    console.log(`🔵 [V3 ACTION] ${actionType}`, { subscriptionId, timelineIndex, isBundle });

    // Get Order Edits variant ID
    const dummyVariantId = await getDummyVariantId(admin);
    if (!dummyVariantId) {
      return json({
        success: false,
        action: actionType,
        error: "Order Edits product not configured. Please reinstall the app.",
      }, { status: 400 });
    }

    // Fetch subscription data
    const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;
    const [subscription] = await db
      .select()
      .from(table)
      .where(and(eq(table.id, subscriptionId), eq(table.shop, shop)))
      .limit(1);

    if (!subscription) {
      return json({ success: false, action: actionType, error: "Subscription not found" }, { status: 404 });
    }

    const timeline = JSON.parse(subscription.details || "[]");
    const timelineEntry = timeline[timelineIndex];

    if (!timelineEntry) {
      return json({ success: false, action: actionType, error: "Timeline entry not found" }, { status: 404 });
    }

    // Resolve plan/bundle title for customer-visible Info attribute on checkout (shared by original + modified flows).
    let planTitle: string;
    if (isBundle) {
      const [b] = await db.select({ title: bundleTable.title })
        .from(bundleTable).where(eq(bundleTable.id, (subscription as any).bundleId)).limit(1);
      planTitle = b?.title || 'Bundle';
    } else {
      const [p] = await db.select({ title: subscribeTable.title })
        .from(subscribeTable).where(eq(subscribeTable.id, (subscription as any).planId)).limit(1);
      planTitle = p?.title || 'Subscription';
    }

    // Optimistic concurrency check: detect stale data from concurrent edits
    const expectedLastUpdated = formData.expectedLastUpdated;
    if (expectedLastUpdated && timelineEntry.last_updated && expectedLastUpdated !== timelineEntry.last_updated) {
      return json({
        success: false,
        action: actionType,
        error: "This delivery was modified by another session. Please refresh the page and try again.",
      }, { status: 409 });
    }

    // Extract edits from formData
    const edits: EditState = {
      productSwap: formData.productSwap || null,
      bundleSwaps: formData.bundleSwaps || {},
      additionalProducts: formData.additionalProducts || [],
      removedProducts: formData.removedProducts || [],
      quantityChanges: formData.quantityChanges || [],
      shippingChange: formData.shippingChange || null,
      taxChange: formData.taxChange || null,
      freebies: formData.freebies || [],
    };

    // Client-computed pricing (sent by submit via handleSave)
    console.log(`🔵 [V3 ACTION] formData keys:`, Object.keys(formData));
    console.log(`🔵 [V3 ACTION] clientTotalCharge:`, formData.clientTotalCharge, typeof formData.clientTotalCharge);
    const clientPricingFromForm = {
      clientTotalCharge: formData.clientTotalCharge,
      clientBreakdown: formData.clientBreakdown,
      clientUseConsolidatedPricing: formData.clientUseConsolidatedPricing,
      clientEditChargeOnly: formData.clientEditChargeOnly,
    };

    // Convert freebies to format expected by TimelineEditManager
    const freebiesPayload = edits.freebies && edits.freebies.length > 0 ? {
      current: edits.freebies.map((f: any) => ({
        variantId: f.variantId,
        productId: f.productId,
        title: f.title,
        isExisting: f.isExisting || false,
      })),
      original: timelineEntry.freebieIds || [],
    } : undefined;

    // ========================================
    // ACTION: Generate Edit Link (saves pending update, creates cart URL)
    // ========================================
    if (actionType === "generateEditLink") {
      const manager = new TimelineEditManager({
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType,
        deliveryIndex: timelineIndex,
        timeline,
        subscription,
        shop,
        dummyVariantId,
        admin,
        initiatedBy: "merchant",
        planTitle,
      });

      const editInput = { ...buildEditInput(edits, freebiesPayload), ...clientPricingFromForm };
      console.log(`🔵 [BUILD-EDIT-INPUT] generateEditLink output:`, JSON.stringify(editInput, null, 2));
      console.log(`🔵 [EDIT-V3] generateEditLink input:`, JSON.stringify({
        bundleSwaps: editInput.bundleSwaps ? Object.values(editInput.bundleSwaps).map((s: any) => ({ orig: s.originalVariantId, new: s.newVariantId, origPrice: s.originalPrice, newPrice: s.newPrice, priceDiff: s.priceDifference })) : [],
        productSwap: editInput.productSwap ? { origPrice: editInput.productSwap.originalPrice, newPrice: editInput.productSwap.newPrice } : null,
        additionalProducts: (editInput.additionalProducts || []).length,
        removedProducts: (editInput.removedProducts || []).length,
        shippingChange: editInput.shippingChange || null,
      }));
      const result = await manager.generateEditLink(editInput);

      return json({
        success: result.success,
        action: actionType,
        error: result.error,
        cartUrl: result.cartUrl,
        totalCharge: result.totalCharge,
        cumulativeTotalCharge: result.cumulativeTotalCharge,
        breakdown: result.breakdown,
        updateIndex: result.updateIndex,
        requiresRefund: result.requiresRefund,
        refundAmount: result.refundAmount,
        message: result.message,
      });
    }

    // ========================================
    // ACTION: Process Refund
    // ========================================
    if (actionType === "processRefund") {
      const { refundMethod, refundOrderId } = formData;

      // Validate refund orderId belongs to this delivery
      if (refundOrderId && refundMethod === "direct") {
        const sub = subscription as any;
        const parentOrderGid = sub?.parent_order_id
          ? (String(sub.parent_order_id).startsWith('gid://') ? sub.parent_order_id : `gid://shopify/Order/${sub.parent_order_id}`)
          : null;
        const validOrderIds = [
          timelineEntry.orderNumber,
          ...(timelineEntry.updates || []).map((u: any) => u.order_id).filter(Boolean),
          parentOrderGid,
        ].filter(Boolean);
        if (!validOrderIds.includes(refundOrderId)) {
          return json({
            success: false,
            action: actionType,
            error: "The specified order does not belong to this delivery.",
          }, { status: 400 });
        }
      }

      const manager = new TimelineEditManager({
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType,
        deliveryIndex: timelineIndex,
        timeline,
        subscription,
        shop,
        dummyVariantId,
        admin,
        initiatedBy: "merchant",
        planTitle,
      });

      const editInput = { ...buildEditInput(edits, freebiesPayload), ...clientPricingFromForm };
      console.log(`🔵 [EDIT-V3] processRefund input:`, JSON.stringify({
        bundleSwaps: editInput.bundleSwaps ? Object.values(editInput.bundleSwaps).map((s: any) => ({ orig: s.originalVariantId, new: s.newVariantId, origPrice: s.originalPrice, newPrice: s.newPrice, priceDiff: s.priceDifference })) : [],
        productSwap: editInput.productSwap ? { origPrice: editInput.productSwap.originalPrice, newPrice: editInput.productSwap.newPrice } : null,
        refundMethod,
        refundOrderId,
      }));
      const result = await manager.processRefund(editInput, refundMethod, refundOrderId);

      return json({
        success: result.success,
        action: actionType,
        error: result.error,
        totalCharge: result.totalCharge,
        refundAmount: result.refundAmount,
        refundMethod: result.refundMethod,
        message: result.message,
      });
    }

    // ========================================
    // ACTION: Save Changes (zero charge)
    // ========================================
    if (actionType === "saveChanges") {
      const manager = new TimelineEditManager({
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType,
        deliveryIndex: timelineIndex,
        timeline,
        subscription,
        shop,
        dummyVariantId,
        admin,
        initiatedBy: "merchant",
        planTitle,
      });

      // Check if this is a pending update cancellation (no real changes, just cancelled pending products)
      const cancelledPendingChanges = formData.cancelledPendingChanges || [];
      const editInput = { ...buildEditInput(edits, freebiesPayload), ...clientPricingFromForm };
      const hasRealChanges = !!(
        editInput.productSwap ||
        Object.keys(editInput.bundleSwaps || {}).length > 0 ||
        (editInput.additionalProducts || []).length > 0 ||
        (editInput.removedProducts || []).length > 0 ||
        (editInput.quantityChanges || []).length > 0 ||
        editInput.freebies?.current?.length
      );

      if (cancelledPendingChanges.length > 0 && !hasRealChanges) {
        // Find the pending update to check if partial or full cancellation
        const updates = timelineEntry.updates || [];
        const pendingUpdateIdx = updates.findIndex((u: any) =>
          u.payment_status === "pending" || u.payment_status === "pending_refund"
        );
        const pendingUpd = pendingUpdateIdx >= 0 ? updates[pendingUpdateIdx] : null;

        if (pendingUpd) {
          // Filter out cancelled changes from the pending update
          const remainingChanges = (pendingUpd.changes || []).filter((change: any) => {
            // Filter add_products: remove specific cancelled products
            if (change.type === 'add_products') {
              const cancelledAddIds = new Set(
                cancelledPendingChanges
                  .filter((c: any) => c.type === 'add_products')
                  .map((c: any) => c.variantId)
              );
              const remaining = (change.products || []).filter(
                (p: any) => !cancelledAddIds.has(p.variantId)
              );
              if (remaining.length === 0) return false;
              change.products = remaining;
              return true;
            }
            // Filter swaps: remove if the from_product variantId was cancelled
            if (change.type === 'bundle_product_swap' || change.type === 'product_swap') {
              const fromVariant = change.from_product?.variantId;
              return !cancelledPendingChanges.some((c: any) =>
                c.type === change.type && c.variantId === fromVariant
              );
            }
            return true;
          });

          // Build checkout prefill for link regeneration (reuses TimelineEditManager pattern)
          const sub = subscription as any;
          const checkoutPrefill = {
            email: sub.customerEmail,
            shippingAddress: {
              firstName: sub.customer?.split(' ')[0],
              lastName: sub.customer?.split(' ').slice(1).join(' '),
              address1: sub.shipping_address_line1,
              address2: sub.shipping_address_line2,
              city: sub.shipping_city,
              province: sub.shipping_state,
              country: sub.shipping_country,
              zip: sub.shipping_postal_code,
              phone: sub.shipping_phone,
            },
          };

          if (remainingChanges.length === 0) {
            // Full cancellation — clear pending update and regenerate original PAYG link
            const clearResult = await manager.clearPendingEdit();

            if (clearResult.success && timelineEntry.payment_method === 'pay_as_you_go' && timelineEntry.status !== 1) {
              const shippingCost = timelineEntry.shippingCost || 0;
              const taxAmount = timelineEntry.taxesIncluded ? 0 : (timelineEntry.taxAmount || 0);
              const productTotal = timelineEntry.subtotalAmount || 0;
              const totalWithShippingAndTax = productTotal + shippingCost + taxAmount;
              const deliveriesTotal = timeline.filter((t: any) => t !== null).length;

              const { cartUrl } = createOrderEditCartLink({
                shop,
                dummyVariantId,
                editDetails: {
                  subscriptionId: parseInt(subscriptionId!),
                  subscriptionType,
                  deliveryIndex: timelineIndex,
                  paymentMethod: 'pay_as_you_go',
                  linkType: 'original',
                  totalCharge: totalWithShippingAndTax,
                  useConsolidatedPricing: true,
                  planTitle,
                  deliveryNumber: timelineEntry.deliveryNumber,
                  deliveriesTotal,
                  ...(shippingCost > 0 && {
                    shippingRate: {
                      service: timelineEntry.shippingTitles?.[0] || 'Standard',
                      perDelivery: Math.round(shippingCost * 100),
                    },
                  }),
                },
                checkoutPrefill,
              });

              // Update timeline entry with regenerated original link
              timelineEntry.latest_payment_link = cartUrl;
              timeline[timelineIndex] = timelineEntry;
              await db.update(table)
                .set({ details: JSON.stringify(timeline), updated_at: new Date() })
                .where(eq(table.id, parseInt(subscriptionId!)));
            }

            return json({
              success: clearResult.success,
              action: actionType,
              error: clearResult.error,
              message: "Pending edit cancelled.",
            });
          } else {
            // Partial cancellation — rebuild pending update with remaining changes + regenerate link
            // Use PriceCalculator for consistent breakdown + total_charge (single source of truth)

            // Reconstruct PriceCalculator input from remaining changes
            let calcProductSwap: any = null;
            const calcBundleSwaps: Record<string, any> = {};
            const calcAdditionalProducts: any[] = [];
            const calcRemovedProducts: any[] = [];
            const calcQuantityChanges: any[] = [];

            for (const change of remainingChanges) {
              if (change.type === 'product_swap' && change.to_product) {
                calcProductSwap = {
                  originalVariantId: change.from_product?.variantId || '',
                  originalProductId: change.from_product?.productId || '',
                  originalTitle: change.from_product?.title || '',
                  originalPrice: change.from_product?.price || 0,
                  newVariantId: change.to_product.variantId,
                  newProductId: change.to_product.productId || '',
                  newTitle: change.to_product.title,
                  newPrice: change.to_product.price,
                };
              } else if (change.type === 'bundle_product_swap' && change.to_product) {
                calcBundleSwaps[change.from_product?.variantId || change.index] = {
                  originalVariantId: change.from_product?.variantId || '',
                  originalTitle: change.from_product?.title || '',
                  originalPrice: change.from_product?.price || 0,
                  newVariantId: change.to_product.variantId,
                  newProductId: change.to_product.productId || '',
                  newTitle: change.to_product.title,
                  newPrice: change.to_product.price,
                  priceDifference: change.price_difference || 0,
                };
              } else if (change.type === 'add_products') {
                for (const p of (change.products || [])) {
                  calcAdditionalProducts.push({
                    variantId: p.variantId,
                    productId: p.productId || '',
                    title: p.title,
                    price: p.price,
                    quantity: p.quantity || 1,
                    isExisting: false,
                  });
                }
              } else if (change.type === 'remove_products') {
                for (const p of (change.products || [])) {
                  calcRemovedProducts.push({
                    variantId: p.variantId,
                    title: p.title,
                    price: p.price,
                    quantity: p.quantity || 1,
                  });
                }
              } else if (change.type === 'quantity_change') {
                for (const p of (change.products || [])) {
                  calcQuantityChanges.push({
                    variantId: p.variantId,
                    title: p.title,
                    price: p.price,
                    fromQuantity: p.from_quantity,
                    toQuantity: p.to_quantity,
                  });
                }
              }
            }

            // Reconstruct shipping change from pending update's shipping data
            const calcShippingChange = pendingUpd.shipping?.difference
              ? {
                  originalCost: pendingUpd.shipping.original || timelineEntry.shippingCost || 0,
                  newCost: pendingUpd.shipping.new || timelineEntry.shippingCost || 0,
                  service: pendingUpd.shipping.service,
                }
              : undefined;

            // Reconstruct tax change from pending update's tax data
            const calcTaxChange = pendingUpd.tax ? {
              originalAmount: pendingUpd.tax.original || timelineEntry.taxAmount || 0,
              newAmount: pendingUpd.tax.new || timelineEntry.taxAmount || 0,
            } : undefined;

            const calcResult = calculateEditPrice({
              subscriptionId,
              subscriptionType,
              deliveryIndex: timelineIndex,
              timelineEntry: timelineEntry as any,
              productSwap: calcProductSwap,
              bundleSwaps: calcBundleSwaps,
              additionalProducts: calcAdditionalProducts,
              removedProducts: calcRemovedProducts,
              quantityChanges: calcQuantityChanges,
              shippingChange: calcShippingChange,
              taxChange: calcTaxChange,
            });

            const newTotalCharge = calcResult.totalCharge;
            const newBreakdown = calcResult.breakdown;
            const shippingCost = timelineEntry.shippingCost || 0;

            // Regenerate cart URL with updated total
            let cartUrl: string | undefined;
            if (newTotalCharge > 0) {
              const result = createOrderEditCartLink({
                shop,
                dummyVariantId,
                editDetails: {
                  subscriptionId: parseInt(subscriptionId!),
                  subscriptionType,
                  deliveryIndex: timelineIndex,
                  paymentMethod: timelineEntry.payment_method,
                  linkType: 'modified',
                  updateIndex: pendingUpdateIdx,
                  totalCharge: newTotalCharge,
                  useConsolidatedPricing: calcResult.useConsolidatedPricing,
                  planTitle,
                  deliveryNumber: timelineEntry.deliveryNumber,
                  deliveriesTotal: timeline.filter((t: any) => t !== null).length,
                  selectedProduct: calcProductSwap ? {
                    variantId: calcProductSwap.newVariantId,
                    productId: calcProductSwap.newProductId,
                    title: calcProductSwap.newTitle,
                    price: calcProductSwap.newPrice,
                  } : null,
                  originalProduct: calcProductSwap ? {
                    variantId: calcProductSwap.originalVariantId,
                    productId: calcProductSwap.originalProductId,
                    title: calcProductSwap.originalTitle,
                    price: calcProductSwap.originalPrice,
                  } : null,
                  bundleSwaps: Object.keys(calcBundleSwaps).length ? calcBundleSwaps : null,
                  additionalProducts: calcAdditionalProducts,
                  removedProducts: calcRemovedProducts,
                  quantityChanges: calcQuantityChanges,
                  ...(pendingUpd.shipping && {
                    shippingRate: {
                      service: pendingUpd.shipping.service || 'Standard',
                      perDelivery: Math.round((pendingUpd.shipping.new || shippingCost) * 100),
                    },
                  }),
                },
                checkoutPrefill,
              });
              cartUrl = result.cartUrl;
            }

            const rebuiltSnapshot = {
              ...pendingUpd,
              changes: remainingChanges,
              breakdown: newBreakdown,
              total_charge: newTotalCharge,
              use_consolidated_pricing: calcResult.useConsolidatedPricing,
              last_modified: new Date().toISOString(),
              ...(cartUrl && { cart_url: cartUrl }),
              ...(calcShippingChange && {
                shipping: {
                  original: calcShippingChange.originalCost,
                  new: calcShippingChange.newCost,
                  difference: calcResult.shippingDifference,
                  service: calcShippingChange.service || pendingUpd.shipping?.service || 'Standard',
                },
              }),
            };

            await saveTimelineUpdate({
              timelineEntry,
              timeline,
              timelineIndex,
              table,
              subscriptionId: parseInt(subscriptionId!),
              updateSnapshot: rebuiltSnapshot,
              updateIndex: pendingUpdateIdx,
            });

            return json({
              success: true,
              action: actionType,
              message: "Pending edit partially updated.",
            });
          }
        } else {
          // No pending update found, nothing to cancel
          return json({
            success: true,
            action: actionType,
            message: "No pending edit to cancel.",
          });
        }
      }

      const result = await manager.saveChanges(editInput);

      return json({
        success: result.success,
        action: actionType,
        error: result.error,
        totalCharge: result.totalCharge,
        message: result.message,
      });
    }

    // ========================================
    // ACTION: Push to Shopify (PAYG: send payment email, Prepaid: create order)
    // ========================================
    if (actionType === "pushToShopify") {
      if (timelineEntry.payment_method === "pay_as_you_go" && !timelineEntry.first_payment) {
        // PAYG: Send payment link email
        const paymentLink = timelineEntry.payment_link || timelineEntry.latest_payment_link || timelineEntry.invoice_url;
        if (!paymentLink) {
          return json({ success: false, action: actionType, error: "No payment link available" });
        }

        const sub = subscription as any;
        const paygSubscriptionCode = isBundle ? sub.bundleCode : sub.subscriptionCode;
        // Route through the multichannel dispatcher (email + WhatsApp/SMS when
        // enabled). Email remains authoritative for the UI response.
        // A manual "send payment email" is the FIRST/initial invoice, so send the initial
        // template on both channels. WhatsApp template is keyed off this event; email routes
        // through sendPaygInvoiceEmail and selects initial via reminderNumber === 1.
        const dispatch = await dispatchNotification('payg_invoice_initial', shop, {
          subscriptionId: parseInt(subscriptionId!),
          subscriptionType: isBundle ? 'bundle' : 'subscription',
          customerData: {
            email: sub.customerEmail,
            name: sub.customer,
            // phone is resolved by the dispatcher from the customer record
          },
          paygData: {
            subscriptionCode: paygSubscriptionCode,
            deliveryIndex: timelineIndex,
            deliveryData: timelineEntry,
            reminderNumber: 1, // explicit: email renders payg_invoice_initial
            // Real plan/bundle title for the WhatsApp invoice template's {{3}} (plan_name).
            // Resolver always returns non-empty (Meta rejects empty text params, 131008).
            planName: await resolvePlanName(shop, {
              subscriptionId: parseInt(subscriptionId!),
              isBundle,
              deliveryData: timelineEntry,
              code: paygSubscriptionCode,
            }),
          },
        });
        console.log('[v3 SendPaymentEmail] payg_invoice_initial dispatch result:', JSON.stringify(dispatch.channels));
        const emailResult = dispatch.channels.email ?? { success: false, error: 'Email channel not attempted' };
        const waResult = dispatch.channels.whatsapp;
        // Success if email sent, or if email was skipped (no valid email) and WhatsApp carried it.
        const ok = emailResult.success || (!!emailResult.skipped && !!waResult?.success);

        return json({
          success: ok,
          action: actionType,
          error: ok ? undefined : (emailResult.error || waResult?.error),
          message: ok
            ? (emailResult.success
                ? `Payment link sent to ${sub.customerEmail}`
                : `Payment link sent via WhatsApp`)
            : undefined,
        });
      } else {
        // PREPAID: Create order immediately
        const sub = subscription as any;
        const { createorders } = await import("../utils/scheduler");
        const orderResult = await createorders(
          sub.customerEmail,
          timelineEntry,
          parseInt(subscriptionId!),
          shop,
          isBundle ? 'bundle' : 'subscription',
          timelineIndex
        );

        return json({
          success: orderResult.success,
          action: actionType,
          error: orderResult.error,
          message: orderResult.success ? `Order created! ${orderResult.order?.name}` : undefined,
          orderName: orderResult.order?.name,
        });
      }
    }

    // ========================================
    // ACTION: Resend Checkout Email (for prepaid)
    // ========================================
    if (actionType === "resendCheckoutEmail") {
      const checkoutLink = timelineEntry.latest_payment_link || timelineEntry.invoice_url || timelineEntry.draft_order_invoice_url;
      if (!checkoutLink) {
        return json({ success: false, action: actionType, error: "No checkout link available" });
      }

      const sub = subscription as any;
      const emailResult = await sendPaymentReminderEmail({
        shop,
        customerEmail: sub.customerEmail,
        customerName: sub.customer,
        subscriptionCode: isBundle ? sub.bundleCode : sub.subscriptionCode,
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType: isBundle ? 'bundle' : 'subscription',
        deliveryData: timelineEntry,
        deliveryIndex: timelineIndex,
        emailType: "prepaid_edit",
      });

      return json({
        success: emailResult.success,
        action: actionType,
        error: emailResult.error,
        message: emailResult.success ? `Checkout link sent to ${sub.customerEmail}` : undefined,
      });
    }

    // ========================================
    // ACTION: Reschedule Order
    // ========================================
    if (actionType === "rescheduleOrder") {
      const newDate = formData.newDate;
      const rescheduleMode = formData.rescheduleMode || "current";

      if (!newDate) {
        return json({ success: false, action: actionType, error: "New date is required" });
      }

      const newDateTime = new Date(newDate);
      if (isNaN(newDateTime.getTime()) || newDateTime.getTime() <= Date.now()) {
        return json({ success: false, action: actionType, error: "Please provide a valid future date and time" });
      }

      if (timelineEntry.status === 1) {
        return json({ success: false, action: actionType, error: "Cannot reschedule a completed delivery" });
      }

      try {
        const sub = subscription as any;
        console.log(`🔄 [V3 ACTION] rescheduleOrder - Rescheduling delivery ${timelineIndex} to ${newDateTime.toISOString()} (mode: ${rescheduleMode})`);

        let updatedTimeline: any[];
        let affectedCount: number;

        if (rescheduleMode === "shift_all") {
          // For shift_all: update target delivery, then recalculate all future dates using frequency
          const planOptionCode = sub.plan_option_code;
          const parentId = isBundle ? sub.bundleId : sub.planId;

          console.log(`🔍 [V3 ACTION] Getting frequency - planOptionCode: ${planOptionCode}, parentId: ${parentId}, isBundle: ${isBundle}`);

          // Get frequency from plan option
          const frequency = await getPlanOptionFrequency(
            planOptionCode,
            parentId,
            isBundle
          );

          if (!frequency) {
            return json({ success: false, action: actionType, error: "Could not determine delivery frequency" });
          }

          // Recalculate target + all future deliveries using frequency
          const { updatedTimeline: finalTimeline, rescheduledCount } = rescheduleTimelineDates(
            [...timeline],
            frequency,
            newDateTime,
            { startAtIndex: timelineIndex }
          );

          updatedTimeline = finalTimeline;
          affectedCount = rescheduledCount;

          console.log(`📅 [V3 ACTION] shift_all: Updated ${affectedCount} deliveries using frequency ${frequency.value} ${frequency.unit}`);
        } else {
          // For current: just update single delivery
          const result = rescheduleDeliveryInTimeline(
            timeline,
            timelineIndex,
            newDateTime,
            "current"
          );
          updatedTimeline = result.updatedTimeline;
          affectedCount = result.affectedCount;
        }

        // Save updated timeline
        await db.update(table).set({ details: JSON.stringify(updatedTimeline) }).where(eq(table.id, parseInt(subscriptionId!)));

        // Use job manager to reschedule all jobs
        const subscriptionCode = isBundle ? sub.bundleCode : sub.subscriptionCode;
        const jobManager = new SubscriptionJobManager({
          shop,
          subscriptionId: parseInt(subscriptionId!),
          subscriptionCode: subscriptionCode || `SUB-${subscriptionId}`,
          subscriptionType: isBundle ? 'bundle' : 'subscription',
          customerEmail: sub.customerEmail,
          timeline: updatedTimeline,
        });
        await jobManager.rescheduleAllJobs();

        const message = rescheduleMode === "shift_all"
          ? `Successfully rescheduled ${affectedCount} deliveries. All future deliveries shifted.`
          : `Order rescheduled to ${newDateTime.toLocaleString()}`;

        console.log(`✅ [V3 ACTION] rescheduleOrder complete: ${affectedCount} delivery(s) affected`);

        // Send reschedule confirmation email (non-blocking)
        try {
          const customerData = {
            email: sub.customerEmail || "",
            name: sub.customer || "Customer",
            firstName: sub.customer?.split(" ")[0] || "Customer",
          };
          const previousDate = timelineEntry.datetime;

          if (rescheduleMode === "shift_all") {
            await sendRescheduleAllEmail(
              shop,
              subscriptionId!,
              customerData,
              {
                deliveryNumber: timelineIndex,
                previousDate: previousDate,
                newDate: newDateTime.toISOString(),
                affectedCount: affectedCount,
                planName: sub.planName || "Subscription Plan",
              },
              isBundle ? 'bundle' : 'subscription'
            );
          } else {
            await sendRescheduleSingleEmail(
              shop,
              subscriptionId!,
              timelineIndex,
              customerData,
              {
                previousDate: previousDate,
                newDate: newDateTime.toISOString(),
                planName: sub.planName || "Subscription Plan",
              },
              isBundle ? 'bundle' : 'subscription'
            );
          }
        } catch (emailError) {
          console.error("⚠️ Failed to send reschedule confirmation email:", emailError);
        }

        return json({
          success: true,
          action: actionType,
          message,
          affectedCount,
          updatedDate: newDateTime.toISOString(),
        });
      } catch (error) {
        console.error("❌ [V3 ACTION] Reschedule error:", error);
        return json({ success: false, action: actionType, error: "Failed to reschedule order. Please try again." });
      }
    }

    // ========================================
    // ACTION: Calculate Shipping (fetches available rates)
    // ========================================
    if (actionType === "calculateShipping") {
      const { products } = formData;

      // Get shipping address from subscription
      const shippingAddress = {
        address1: subscription.shipping_address_line1,
        city: subscription.shipping_city,
        province: subscription.shipping_state,
        country: subscription.shipping_country || 'US',
        postalCode: subscription.shipping_postal_code,
      };

      // Get originals from timeline
      const originalShippingCost = timelineEntry.shippingCost || 0;
      const originalShippingService = timelineEntry.shippingTitles?.[0];
      const originalTaxAmount = timelineEntry.taxesIncluded ? 0 : (timelineEntry.taxAmount || 0);

      console.log(`🚢 [V3 ACTION] calculateShipping`, {
        productsCount: products?.length,
        address: shippingAddress.country,
        originalShipping: originalShippingCost,
      });

      const result = await calculateEditShipping(admin, {
        products: products || [],
        shippingAddress,
        originalShippingCost,
        originalShippingService,
        originalTaxAmount,
      });

      return json({
        success: result.success,
        action: actionType,
        availableRates: result.availableRates,
        newShippingCost: result.newShippingCost,
        originalShippingCost: result.originalShippingCost,
        shippingDifference: result.shippingDifference,
        selectedService: result.selectedService,
        newTaxAmount: result.newTaxAmount,
        originalTaxAmount: result.originalTaxAmount,
        taxDifference: result.taxDifference,
        error: result.error,
        _requestId: formData._requestId, // Pass through for stale response detection
      });
    }

    // ========================================
    // ACTION: Get Refundable Orders (for direct refund)
    // ========================================
    if (actionType === "getRefundableOrders") {
      const { getRefundableOrders } = await import("../utils/order-edit-cart");
      const sub = subscription as any;
      const orders = await getRefundableOrders(
        admin,
        sub.parent_order_id,
        timelineEntry
      );
      return json({
        success: true,
        action: actionType,
        orders,
      });
    }

    return json({ success: false, action: actionType, error: "Unknown action" }, { status: 400 });
  } catch (error) {
    console.error("❌ [V3 ACTION] Error:", error);
    return json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    }, { status: 500 });
  }
};

// ===========================================
// COMPONENT
// ===========================================

export default function TimelineOrderV3() {
  const {
    shop,
    subscriptionId,
    subscriptionType,
    timelineIndex,
    timelineEntry,
    subscription,
    productDetails,
    freebieProductDetails,
    shopCurrency,
    isBundle,
    initialEdits,
  } = useLoaderData<typeof loader>();

  const navigate = useNavigate();
  const fetcher = useFetcher();

  // === STATE ===
  // Initialize from pending update if exists, otherwise empty
  const [edits, setEdits] = useState<EditState>(initialEdits || INITIAL_EDIT_STATE);
  const [error, setError] = useState<string | null>(null);
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const lastProcessedFetcherData = useRef<any>(null);

  // Sync edits state when loader revalidation provides new initialEdits
  // Handles the gap after generateEditLink/saveChanges where timelineEntry.updates changes
  useEffect(() => {
    const hasUnsavedNewEdits = !!(
      (edits.productSwap && !(edits.productSwap as any).isExisting) ||
      Object.values(edits.bundleSwaps).some(s => !(s as any).isExisting) ||
      edits.additionalProducts.some(p => !p.isExisting) ||
      edits.removedProducts.some(p => !(p as any).isExisting) ||
      edits.quantityChanges.some(q => !(q as any).isExisting) ||
      (edits.shippingChange && !(edits.shippingChange as any).isExisting) ||
      edits.freebies.some(f => !f.isExisting)
    );

    // Don't overwrite if merchant has NEW unsaved changes
    if (hasUnsavedNewEdits) return;

    if (initialEdits) {
      setEdits(initialEdits);
    } else if (edits.cancelledPendingChanges.length === 0) {
      // No pending update exists anymore (full cancellation or payment completed)
      setEdits(INITIAL_EDIT_STATE);
    }
  }, [initialEdits]);

  // === SHIPPING STATE (user-initiated) ===
  const shippingFetcher = useFetcher();
  const shippingRequestCounter = useRef(0);
  const [availableShippingRates, setAvailableShippingRates] = useState<Array<{
    handle: string;
    title: string;
    price: number;
    currencyCode: string;
  }>>([]);
  const [isLoadingShipping, setIsLoadingShipping] = useState(false);
  const [shippingFetched, setShippingFetched] = useState(false);

  // === TAX STATE (auto-fetched for tax-exclusive stores) ===
  const taxFetcher = useFetcher();
  const taxRequestCounter = useRef(0);
  const [isLoadingTax, setIsLoadingTax] = useState(false);

  // === SINGLE SUBMIT FUNCTION ===
  const submit = useCallback((action: string, extra: Record<string, any> = {}) => {
    console.log(`🟡 [SUBMIT] action=${action} extra:`, JSON.stringify(extra, null, 2));
    fetcher.submit(
      { action, ...edits, ...extra, expectedLastUpdated: timelineEntry.last_updated || null } as any,
      { method: "post", encType: "application/json" }
    );
  }, [fetcher, edits, timelineEntry.last_updated]);

  // Response handler moved below handleReset definition

  // === EDIT HANDLERS (pure state updates) ===
  const handleProductSwap = useCallback((product: ProductSwap) => {
    setEdits(prev => ({ ...prev, productSwap: product }));
  }, []);

  const handleAddProduct = useCallback((product: AdditionalProduct) => {
    setEdits(prev => ({
      ...prev,
      additionalProducts: [...prev.additionalProducts, { ...product, isExisting: false }],
    }));
  }, []);

  const handleRemoveProduct = useCallback((product: RemovedProduct) => {
    setEdits(prev => ({
      ...prev,
      removedProducts: [...prev.removedProducts, { ...product, isExisting: false }],
    }));
  }, []);

  const handleQuantityChange = useCallback((change: QuantityChange) => {
    setEdits(prev => {
      const existing = prev.quantityChanges.findIndex(c => c.variantId === change.variantId);
      if (existing >= 0) {
        const updated = [...prev.quantityChanges];
        updated[existing] = change;
        return { ...prev, quantityChanges: updated };
      }
      return { ...prev, quantityChanges: [...prev.quantityChanges, change] };
    });
  }, []);

  const handleReset = useCallback(() => {
    // Reset to initialEdits (pending changes) or empty state
    setEdits(initialEdits || INITIAL_EDIT_STATE);
    setError(null);
    setAvailableShippingRates([]);
    setIsLoadingShipping(false);
  }, [initialEdits]);

  // === BUILD PRODUCTS FOR SHIPPING ===
  const buildProductsForShippingCb = useCallback(() => {
    return buildProductsForShipping(productDetails, edits, isBundle);
  }, [productDetails, isBundle, edits.bundleSwaps, edits.productSwap, edits.removedProducts, edits.quantityChanges, edits.additionalProducts]);

  // === AUTO-TRIGGER TAX CALCULATION (tax-exclusive stores only) ===
  const productChangesKey = JSON.stringify({
    swap: edits.productSwap?.newVariantId,
    bundles: Object.keys(edits.bundleSwaps),
    adds: edits.additionalProducts.filter(p => !p.isExisting).map(p => p.variantId),
    removes: edits.removedProducts.map(p => p.variantId),
    qtys: edits.quantityChanges.map(q => `${q.variantId}:${q.toQuantity}`),
  });

  useEffect(() => {
    // Reset shipping fetched state when products change
    setShippingFetched(false);

    const hasProductEdits = edits.productSwap ||
      Object.keys(edits.bundleSwaps).length > 0 ||
      edits.additionalProducts.some(p => !p.isExisting) ||
      edits.removedProducts.length > 0 ||
      edits.quantityChanges.length > 0;

    if (!hasProductEdits) {
      setAvailableShippingRates([]);
      setIsLoadingTax(false);
      setEdits(prev => ({ ...prev, taxChange: null, shippingChange: null }));
      return;
    }

    // Only auto-fetch tax for tax-exclusive stores
    if (timelineEntry.taxesIncluded) return;

    const products = buildProductsForShippingCb();
    if (products.length === 0) return;

    setIsLoadingTax(true);
    const requestId = ++taxRequestCounter.current;

    const timer = setTimeout(() => {
      taxFetcher.submit(
        { action: "calculateShipping", products, _requestId: requestId } as any,
        { method: "post", encType: "application/json" }
      );
    }, 500);

    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productChangesKey]);

  // === PROCESS TAX-ONLY RESPONSE (auto-fetched) ===
  useEffect(() => {
    const data = taxFetcher.data as any;
    if (taxFetcher.state === "idle" && data?.action === "calculateShipping") {
      if (data._requestId && data._requestId !== taxRequestCounter.current) {
        return;
      }
      setIsLoadingTax(false);

      if (!data.success) {
        console.error("Tax calc failed:", data.error);
        return;
      }

      // Only update tax, ignore shipping from this response
      setEdits(prev => ({
        ...prev,
        taxChange: data.taxDifference !== 0 ? {
          originalAmount: data.originalTaxAmount || 0,
          newAmount: data.newTaxAmount || 0,
          isExisting: prev.taxChange?.isExisting || false,
        } as any : prev.taxChange,
      }));
    }
  }, [taxFetcher.state, taxFetcher.data]);

  // === MANUAL SHIPPING RECALCULATE HANDLER ===
  const handleRecalculateShipping = useCallback(() => {
    const products = buildProductsForShippingCb();
    if (products.length === 0) return;

    setIsLoadingShipping(true);
    const requestId = ++shippingRequestCounter.current;

    shippingFetcher.submit(
      { action: "calculateShipping", products, _requestId: requestId } as any,
      { method: "post", encType: "application/json" }
    );
  }, [buildProductsForShippingCb, shippingFetcher]);

  // === PROCESS SHIPPING RESPONSE (user-initiated) ===
  useEffect(() => {
    const data = shippingFetcher.data as any;
    if (shippingFetcher.state === "idle" && data?.action === "calculateShipping") {
      if (data._requestId && data._requestId !== shippingRequestCounter.current) {
        return;
      }
      setIsLoadingShipping(false);

      if (!data.success) {
        console.error("Shipping calc failed:", data.error);
        return;
      }

      const rates = data.availableRates || [];
      setAvailableShippingRates(rates);
      setShippingFetched(true);

      // Auto-select matching service or first rate
      const originalService = timelineEntry.shippingTitles?.[0]?.toLowerCase()?.trim();
      let selectedRate = rates[0];

      if (originalService && rates.length > 0) {
        const matched = rates.find((r: any) =>
          r.title.toLowerCase().trim() === originalService ||
          r.title.toLowerCase().includes(originalService)
        );
        if (matched) selectedRate = matched;
      }

      if (selectedRate) {
        const originalCost = data.originalShippingCost || timelineEntry.shippingCost || 0;

        setEdits(prev => ({
          ...prev,
          shippingChange: {
            originalCost,
            newCost: selectedRate.price,
            service: selectedRate.title,
            isExisting: false,
          } as any,
          // Also update tax from shipping response (more accurate with shipping context)
          taxChange: data.taxDifference !== 0 ? {
            originalAmount: data.originalTaxAmount || 0,
            newAmount: data.newTaxAmount || 0,
            isExisting: prev.taxChange?.isExisting || false,
          } as any : prev.taxChange,
        }));
      }
    }
  }, [shippingFetcher.state, shippingFetcher.data, timelineEntry.shippingTitles, timelineEntry.shippingCost]);

  // === SINGLE RESPONSE HANDLER ===
  useEffect(() => {
    if (!fetcher.data || fetcher.data === lastProcessedFetcherData.current) return;
    lastProcessedFetcherData.current = fetcher.data;

    const data = fetcher.data as any;

    // Clear previous error on new response
    setError(null);

    switch (data.action) {
      case "generateEditLink":
        if (data.success) {
          (window as any).shopify?.toast?.show(data.message || "Payment link generated!");
          // Clear edits — let loader revalidation rebuild via parsePendingChanges
          // Only keep cartUrl for optimistic CTA state during revalidation gap
          setEdits({ ...INITIAL_EDIT_STATE, cartUrl: data.cartUrl } as any);
          setAvailableShippingRates([]);
          setIsLoadingShipping(false);
        } else if (!data.success) {
          setError(data.error || "Failed to generate payment link");
        }
        break;

      case "processRefund":
        if (data.success) {
          (window as any).shopify?.toast?.show(data.message || "Refund processed");
          // Force-clear — don't use handleReset() which restores stale initialEdits
          // The pending update is now "refunded", nothing to restore
          setEdits(INITIAL_EDIT_STATE);
          setAvailableShippingRates([]);
          setIsLoadingShipping(false);
          setError(null);
        } else {
          setError(data.error || "Refund processing failed");
        }
        break;

      case "saveChanges":
        if (data.success) {
          (window as any).shopify?.toast?.show(data.message || "Changes saved");
          if (data.message === "Pending edit partially updated.") {
            // Partial cancellation — don't wipe state, let loader revalidation update
            setEdits(prev => ({
              ...prev,
              cancelledPendingChanges: [],
            }));
          } else {
            // Full save — clear all state
            setEdits(INITIAL_EDIT_STATE);
          }
          setAvailableShippingRates([]);
          setIsLoadingShipping(false);
          setError(null);
        } else {
          setError(data.error || "Failed to save changes");
        }
        break;

      case "pushToShopify":
        if (data.success) {
          (window as any).shopify?.toast?.show(data.message || "Action completed");
        } else {
          setError(data.error || "Failed to process action");
        }
        break;

      case "resendCheckoutEmail":
        if (data.success) {
          (window as any).shopify?.toast?.show(data.message || "Email sent");
        } else {
          setError(data.error || "Failed to send email");
        }
        break;

      case "rescheduleOrder":
        if (data.success) {
          (window as any).shopify?.toast?.show(data.message || "Delivery rescheduled");
          // Remix revalidates loader automatically after successful action
          handleReset();
        } else {
          setError(data.error || "Failed to reschedule delivery");
        }
        break;

      default:
        // Handle responses without action (generic errors)
        if (data.error && !data.success) {
          setError(data.error);
        }
        break;
    }
  }, [fetcher.data, handleReset]);

  // === PRODUCT PICKER HANDLERS ===

  // Uniform swap handler - works for both single products and bundles
  // Single product: stores in edits.productSwap
  // Bundle: stores in edits.bundleSwaps[index]
  const handleSwapProduct = useCallback(async (productIndex: number) => {
    try {
      const products = await (window as any).shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: false,
        selectVariants: true,
      });

      if (!products?.length) return;

      const selected = products[0];
      const variant = selected.variants[0];
      const originalProduct = productDetails[productIndex];

      const newPrice = parseFloat(variant.price);
      const originalPrice = originalProduct?.price || 0;

      const swapData = {
        index: productIndex,  // Required by TimelineEditManager
        originalVariantId: originalProduct?.variantId || "",
        originalProductId: originalProduct?.productId || "",
        originalTitle: originalProduct?.title || "",
        originalPrice,
        newVariantId: variant.id,
        newProductId: selected.id,
        newTitle: `${selected.title}${variant.title !== "Default Title" ? ` - ${variant.title}` : ""}`,
        newPrice,
        newImage: selected.images?.[0]?.originalSrc,
        priceDifference: newPrice - originalPrice,  // Required by PriceCalculator
      };

      if (isBundle) {
        // Bundle: store in bundleSwaps[variantId] for stable keying
        const originalVariantId = productDetails[productIndex]?.variantId;
        setEdits(prev => ({
          ...prev,
          bundleSwaps: {
            ...prev.bundleSwaps,
            [originalVariantId]: swapData,
          },
        }));
      } else {
        // Single product: store in productSwap
        setEdits(prev => ({
          ...prev,
          productSwap: swapData,
        }));
      }
    } catch (error) {
      console.error("Error selecting product:", error);
    }
  }, [productDetails, isBundle]);

  // Remove swap by variantId (bundle) or reset productSwap (single)
  // If the swap was from a pending update (isExisting), track it for cancellation
  const handleRemoveSwap = useCallback((variantIdOrIndex: string | number) => {
    if (isBundle) {
      setEdits(prev => {
        const swap = prev.bundleSwaps[variantIdOrIndex];
        const newBundleSwaps = { ...prev.bundleSwaps };
        delete newBundleSwaps[variantIdOrIndex];
        const cancelled = (swap as any)?.isExisting
          ? [...prev.cancelledPendingChanges, { type: 'bundle_product_swap', variantId: String(variantIdOrIndex), title: swap?.originalTitle }]
          : prev.cancelledPendingChanges;
        return { ...prev, bundleSwaps: newBundleSwaps, cancelledPendingChanges: cancelled };
      });
    } else {
      setEdits(prev => {
        const cancelled = (prev.productSwap as any)?.isExisting
          ? [...prev.cancelledPendingChanges, { type: 'product_swap', variantId: prev.productSwap?.originalVariantId, title: prev.productSwap?.originalTitle }]
          : prev.cancelledPendingChanges;
        return { ...prev, productSwap: null, cancelledPendingChanges: cancelled };
      });
    }
  }, [isBundle]);

  const handleAddProductClick = useCallback(async () => {
    try {
      const products = await (window as any).shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: false,
        selectVariants: true,
      });

      if (!products?.length) return;

      const product = products[0];
      const variant = product.variants[0];
      handleAddProduct({
        variantId: variant.id,
        productId: product.id,
        title: `${product.title}${variant.title !== "Default Title" ? ` - ${variant.title}` : ""}`,
        price: parseFloat(variant.price),
        quantity: 1,
        isExisting: false,
      });
    } catch (error) {
      console.error("Error selecting products:", error);
    }
  }, [handleAddProduct]);

  const handleAddFreebie = useCallback(async () => {
    try {
      const products = await (window as any).shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: false,
        selectVariants: true,
      });

      if (!products?.length) return;

      const product = products[0];
      const variant = product.variants[0];
      const newFreebie: Freebie = {
        variantId: variant.id,
        productId: product.id,
        title: `${product.title}${variant.title !== "Default Title" ? ` - ${variant.title}` : ""}`,
        quantity: 1,
        price: 0,
        image: product.images?.[0]?.originalSrc,
        isExisting: false,
      };
      setEdits(prev => ({
        ...prev,
        freebies: [...prev.freebies, newFreebie],
      }));
    } catch (error) {
      console.error("Error selecting freebie:", error);
    }
  }, []);

  // Initialize existing freebies from timeline
  useEffect(() => {
    if (timelineEntry.freebieIds && timelineEntry.freebieIds.length > 0 && freebieProductDetails) {
      const existingFreebies: Freebie[] = timelineEntry.freebieIds.map((variantId: string) => {
        const details = freebieProductDetails[variantId];
        return {
          variantId,
          productId: details?.productId || "",
          title: details?.title || "Freebie",
          quantity: 1,
          price: 0,
          image: details?.image,
          isExisting: true,
        };
      });
      setEdits(prev => ({ ...prev, freebies: existingFreebies }));
    }
  }, [timelineEntry.freebieIds, freebieProductDetails]);

  // === DERIVED VALUES ===
  const isPAYG = timelineEntry.payment_method === "pay_as_you_go";
  const isUnpaidPAYG = isPAYG && !timelineEntry.first_payment;
  const deliveryNumber = timelineEntry.deliveryNumber;
  const isProcessing = fetcher.state !== "idle" || isLoadingShipping || isLoadingTax;

  // Detect pending update from saved timeline entry — uses shared findPendingUpdate
  const pendingUpdate = useMemo(() => {
    const { update } = findPendingUpdate(timelineEntry.updates || []);
    return update;
  }, [timelineEntry.updates]);

  // Only count NEW changes (not existing from pending update)
  const hasNewChanges = !!(
    (edits.productSwap && !(edits.productSwap as any).isExisting) ||
    Object.values(edits.bundleSwaps).some(swap => !(swap as any).isExisting) ||
    edits.additionalProducts.some(p => !p.isExisting) ||
    edits.removedProducts.some(p => !(p as any).isExisting) ||
    edits.quantityChanges.some(q => !(q as any).isExisting) ||
    (edits.shippingChange && !(edits.shippingChange as any).isExisting) ||
    edits.freebies.some(f => !f.isExisting) ||
    edits.cancelledPendingChanges.length > 0
  );

  // Calculate price: use server values for pending updates, client-side for new edits
  const priceResult = useMemo(() => {
    // If only cancelling pending products (no new real edits), totalCharge = 0
    const hasNonCancellationChanges = !!(
      (edits.productSwap && !(edits.productSwap as any).isExisting) ||
      Object.values(edits.bundleSwaps).some(s => !(s as any).isExisting) ||
      edits.additionalProducts.some(p => !p.isExisting) ||
      edits.removedProducts.some(p => !(p as any).isExisting) ||
      edits.quantityChanges.some(q => !(q as any).isExisting) ||
      (edits.shippingChange && !(edits.shippingChange as any).isExisting) ||
      edits.freebies.some(f => !f.isExisting)
    );
    const onlyCancellations = edits.cancelledPendingChanges.length > 0 && !hasNonCancellationChanges;

    if (onlyCancellations) {
      return {
        baseDeliveryAmount: timelineEntry.subtotalAmount || 0,
        shippingCost: timelineEntry.shippingCost || 0,
        taxAmount: timelineEntry.taxesIncluded ? 0 : (timelineEntry.taxAmount || 0),
        shippingDifference: 0,
        taxDifference: 0,
        swapPriceDifference: 0,
        bundleSwapsTotalDifference: 0,
        additionalProductsTotal: 0,
        removedProductsTotal: 0,
        quantityChangesTotal: 0,
        editChargeOnly: 0,
        totalCharge: 0,
        useConsolidatedPricing: false,
        breakdown: [],
        editDetails: {},
      };
    }

    // If there's a pending update and NO new changes, use server-calculated values
    if (pendingUpdate && !hasNewChanges) {
      return {
        baseDeliveryAmount: timelineEntry.subtotalAmount || 0,
        shippingCost: timelineEntry.shippingCost || 0,
        taxAmount: pendingUpdate.breakdown?.find((b: any) => b.label === 'Tax')?.amount
          || timelineEntry.taxAmount || 0,
        shippingDifference: pendingUpdate.shipping?.difference || 0,
        taxDifference: 0,
        swapPriceDifference: 0,
        bundleSwapsTotalDifference: 0,
        additionalProductsTotal: 0,
        removedProductsTotal: 0,
        quantityChangesTotal: 0,
        editChargeOnly: (pendingUpdate.breakdown || []).reduce((sum: number, b: any) => {
          if (b.type === 'add') return sum + b.amount;
          if (b.type === 'subtract') return sum - b.amount;
          return sum;
        }, 0),
        totalCharge: pendingUpdate.total_charge,
        useConsolidatedPricing: pendingUpdate.use_consolidated_pricing || false,
        breakdown: pendingUpdate.breakdown || [],
        editDetails: {},
      };
    }

    // Otherwise, calculate client-side for live preview
    const calculatorInput: PriceCalculationInput = {
      subscriptionId,
      subscriptionType,
      deliveryIndex: timelineIndex,
      timelineEntry: timelineEntry as TimelineEntryData,
      productSwap: edits.productSwap || undefined,
      bundleSwaps: edits.bundleSwaps || {},
      additionalProducts: edits.additionalProducts.map(p => ({
        ...p,
        isExisting: p.isExisting || false,
      })),
      removedProducts: edits.removedProducts,
      quantityChanges: edits.quantityChanges,
      freebies: edits.freebies,
      shippingChange: edits.shippingChange ? {
        originalCost: edits.shippingChange.originalCost,
        newCost: edits.shippingChange.newCost,
        service: edits.shippingChange.service,
      } : undefined,
      taxChange: edits.taxChange ? {
        originalAmount: edits.taxChange.originalAmount,
        newAmount: edits.taxChange.newAmount,
      } : undefined,
    };

    const calculator = new PriceCalculator(calculatorInput);
    return calculator.calculate();
  }, [timelineEntry, edits, pendingUpdate, hasNewChanges, subscriptionId, subscriptionType, timelineIndex]);

  // Handle save action based on price result — no special cases, charge routing handles everything
  const handleSave = useCallback(() => {
    console.log(`🔴 [handleSave] priceResult:`, { totalCharge: priceResult.totalCharge, breakdown: priceResult.breakdown?.length, useConsolidatedPricing: priceResult.useConsolidatedPricing, editChargeOnly: priceResult.editChargeOnly });
    const pricing = {
      clientTotalCharge: priceResult.totalCharge,
      clientBreakdown: priceResult.breakdown,
      clientUseConsolidatedPricing: priceResult.useConsolidatedPricing,
      clientEditChargeOnly: priceResult.editChargeOnly,
    };
    console.log(`🔴 [handleSave] pricing:`, JSON.stringify(pricing));
    if (priceResult.totalCharge > 0) {
      submit("generateEditLink", pricing);
    } else if (priceResult.totalCharge < 0) {
      setRefundModalOpen(true);
    } else {
      submit("saveChanges", pricing);
    }
  }, [priceResult, submit]);

  // Get saved cart URL from timeline entry (masked URL)
  const savedCartUrl = timelineEntry.latest_payment_link || pendingUpdate?.cart_url;

  const hasChanges = hasNewChanges;

  // Revalidation gap: edits cleared but loader hasn't revalidated yet.
  // fetcher.state === 'loading' covers saveChanges/processRefund paths (no cartUrl kept).
  // cartUrl check covers generateEditLink path (cartUrl held in state until pendingUpdate arrives).
  const isRevalidating = (!!edits.cartUrl && !pendingUpdate) || fetcher.state === 'loading';

  // === CTA STATE (from TimelineCTAManager) ===
  // Include edits.cartUrl to optimistically show correct CTAs after generating link (before loader revalidates)
  const hasPendingUpdate = !!(timelineEntry.updates?.some((u: any) => u.payment_status === 'pending')) || !!edits.cartUrl;
  const hasPaymentLink = !!(timelineEntry.invoice_url || timelineEntry.draft_order_invoice_url || timelineEntry.latest_payment_link || edits.cartUrl);

  const ctaState = useMemo(() => getTimelineCTAs(
    {
      status: timelineEntry.status,
      paymentMethod: timelineEntry.payment_method as 'prepaid' | 'pay_as_you_go',
      hasLatestPaymentLink: hasPaymentLink,
      hasPendingUpdate: hasPendingUpdate,
      isBundle,
      firstPayment: !!timelineEntry.first_payment,
    },
    {
      hasChanges: !!hasChanges,
      totalCharge: priceResult.totalCharge,
      hasUnpaidPriorDelivery: false,
      currency: shopCurrency,
    }
  ), [timelineEntry, isBundle, hasChanges, priceResult.totalCharge, shopCurrency, hasPendingUpdate, hasPaymentLink]);

  // === CTA HANDLERS ===
  const handleCTAAction = useCallback((action: CTAAction) => {
    const pricing = {
      clientTotalCharge: priceResult.totalCharge,
      clientBreakdown: priceResult.breakdown,
      clientUseConsolidatedPricing: priceResult.useConsolidatedPricing,
      clientEditChargeOnly: priceResult.editChargeOnly,
    };
    switch (action) {
      case 'generateCheckoutLink':
        submit("generateEditLink", pricing);
        break;
      case 'processRefund':
        setRefundModalOpen(true);
        break;
      case 'saveChanges':
        submit("saveChanges", pricing);
        break;
      case 'discardChanges':
        handleReset();
        break;
      case 'sendPaymentEmail':
      case 'pushToShopify':
        submit("pushToShopify");
        break;
      case 'resendCheckoutEmail':
        submit("resendCheckoutEmail");
        break;
    }
  }, [submit, handleReset, priceResult]);

  const handleRescheduleSubmit = useCallback((newDate: Date, mode: string) => {
    fetcher.submit(
      { action: "rescheduleOrder", newDate: newDate.toISOString(), rescheduleMode: mode },
      { method: "post", encType: "application/json" }
    );
    setRescheduleModalOpen(false);
  }, [fetcher]);

  const handleProcessRefund = useCallback((method: 'credit' | 'direct', orderId?: string, reason?: string) => {
    submit("processRefund", {
      clientTotalCharge: priceResult.totalCharge,
      clientBreakdown: priceResult.breakdown,
      clientUseConsolidatedPricing: priceResult.useConsolidatedPricing,
      clientEditChargeOnly: priceResult.editChargeOnly,
      refundMethod: method,
      refundOrderId: orderId,
      refundReason: reason,
    });
    setRefundModalOpen(false);
  }, [submit]);

  // === RENDER ===
  return (
    <Page
      title={`Delivery #${deliveryNumber}`}
      subtitle={`${subscriptionType === "bundle" ? "Bundle" : "Subscription"} ${
        isBundle ? (subscription as any)?.bundleCode || subscriptionId : (subscription as any)?.subscriptionCode || subscriptionId
      }`}
      backAction={{
        content: "Back",
        onAction: () =>
          navigate(
            isBundle
              ? `/app/bundle-order/${subscriptionId}`
              : `/app/subscribe-order/${subscriptionId}`,
          ),
      }}
      secondaryActions={
        timelineEntry.status !== 1
          ? [{ content: "Reschedule Delivery", onAction: () => setRescheduleModalOpen(true) }]
          : []
      }
    >
      {/* Error Banner - single place for all errors */}
      {error && (
        <Box paddingBlockEnd="400">
          <Banner
            tone="critical"
            onDismiss={() => setError(null)}
          >
            <p>{error}</p>
          </Banner>
        </Box>
      )}

      <Layout>
        {/* Main Content */}
        <Layout.Section>
          {/* Status Banner */}
          {isUnpaidPAYG && (
            <Box paddingBlockEnd="400">
              <Banner tone="warning">
                <p>This delivery has not been paid for yet. Customer will pay the full amount including any edits.</p>
              </Banner>
            </Box>
          )}

          {/* Pending Update Banner */}
          {pendingUpdate && (
            <Box paddingBlockEnd="400">
              <Banner tone="info">
                <p>
                  <strong>Pending edit:</strong> {shopCurrency}{Math.abs(pendingUpdate.total_charge || 0).toFixed(2)}
                  {pendingUpdate.total_charge > 0 ? " charge" : " refund"} awaiting
                  {pendingUpdate.total_charge > 0 ? " customer payment" : " processing"}.
                  {pendingUpdate.changes?.length > 0 && ` (${pendingUpdate.changes.length} change${pendingUpdate.changes.length > 1 ? 's' : ''})`}
                  {pendingUpdate.initiated_by === "customer" && <><br/><strong>Initiated by customer</strong> via portal</>}
                </p>
              </Banner>
            </Box>
          )}

          {/* Products Card */}
          <Card>
            <BlockStack gap="400">
              <Text variant="headingMd" as="h2">Products</Text>

              {isRevalidating && (
                <Box padding="400">
                  <InlineStack align="center" gap="200">
                    <Spinner size="small" />
                    <Text variant="bodySm" tone="subdued">Updating products...</Text>
                  </InlineStack>
                </Box>
              )}

              {/* PRODUCTS - each with inline swap button */}
              {productDetails.map((product, idx) => {
                // Determine swap data for THIS product
                // Bundle: use bundleSwaps[variantId] for each product
                // Single product: productSwap only applies to idx 0
                const swapData = isBundle
                  ? edits.bundleSwaps[product.variantId]
                  : (idx === 0 ? edits.productSwap : undefined);
                const hasSwap = !!swapData;

                return (
                  <BlockStack key={idx} gap="200">
                    {/* Original Product Row */}
                    <Box
                      padding="300"
                      borderRadius="200"
                      background={hasSwap ? "bg-surface-warning" : undefined}
                    >
                      <InlineStack align="space-between" blockAlign="center">
                        <InlineStack gap="300" blockAlign="center">
                          {product.image && (
                            <Thumbnail source={product.image} alt={product.title} size="small" />
                          )}
                          <BlockStack gap="100">
                            <Text variant="bodyMd" fontWeight="semibold">{product.title}</Text>
                            {hasSwap && <Badge tone="warning">Will be replaced</Badge>}
                            <Text variant="bodySm" tone="subdued">Qty: {product.quantity || 1}</Text>
                          </BlockStack>
                        </InlineStack>
                        <InlineStack gap="200" blockAlign="center">
                          <BlockStack gap="050" inlineAlign="end">
                            {/* Show original price strikethrough if discounted */}
                            {product.originalPrice > product.price && (
                              <Text variant="bodySm" tone="subdued" textDecorationLine="line-through">
                                {shopCurrency}{((product.originalPrice || 0) * (product.quantity || 1)).toFixed(2)}
                              </Text>
                            )}
                            <Text variant="bodyMd" fontWeight="medium" tone={product.price === 0 ? "success" : undefined}>
                              {product.price === 0 ? "FREE" : `${shopCurrency}${((product.price || 0) * (product.quantity || 1)).toFixed(2)}`}
                            </Text>
                          </BlockStack>
                          {!hasSwap && (
                            <Button
                              size="slim"
                              disabled={isProcessing || !ctaState.editing.canEditProducts}
                              onClick={() => handleSwapProduct(idx)}
                            >
                              Swap
                            </Button>
                          )}
                        </InlineStack>
                      </InlineStack>
                    </Box>

                    {/* Swapped Product (inline below original) */}
                    {hasSwap && swapData && (
                      <Box padding="300" borderRadius="200" background="bg-surface-info">
                        <InlineStack align="space-between" blockAlign="center">
                          <InlineStack gap="300" blockAlign="center">
                            {(swapData as any).newImage && (
                              <Thumbnail source={(swapData as any).newImage} alt={swapData.newTitle || ''} size="small" />
                            )}
                            <BlockStack gap="100">
                              <Text variant="bodyMd" fontWeight="semibold">{swapData.newTitle || 'New product'}</Text>
                              <Badge tone={(swapData as any).isExisting ? "attention" : "info"}>
                                {(swapData as any).isExisting ? "Pending payment" : "New product"}
                              </Badge>
                              <Text variant="bodySm" tone="subdued">Qty: {product.quantity || 1}</Text>
                            </BlockStack>
                          </InlineStack>
                          <InlineStack gap="200" blockAlign="center">
                            <BlockStack gap="100" inlineAlign="end">
                              <Text variant="bodyMd" fontWeight="medium">
                                {shopCurrency}{((swapData.newPrice || 0) * (product.quantity || 1)).toFixed(2)}
                              </Text>
                              {(swapData.newPrice || 0) !== (product.price || 0) && (
                                <Text
                                  variant="bodySm"
                                  tone={(swapData.newPrice || 0) > (product.price || 0) ? "critical" : "success"}
                                >
                                  {(swapData.newPrice || 0) > (product.price || 0) ? "+" : ""}
                                  {shopCurrency}{(((swapData.newPrice || 0) - (product.price || 0)) * (product.quantity || 1)).toFixed(2)}
                                </Text>
                              )}
                            </BlockStack>
                            {ctaState.editing.canEditProducts && (
                              <Button
                                size="slim"
                                tone="critical"
                                disabled={isProcessing}
                                onClick={() => handleRemoveSwap(product.variantId)}
                              >
                                Remove
                              </Button>
                            )}
                          </InlineStack>
                        </InlineStack>
                      </Box>
                    )}
                  </BlockStack>
                );
              })}

              <Divider />

              {/* ADDITIONAL PRODUCTS - Show both saved (from timeline) and pending (from edits) */}
              {((timelineEntry.additionalProducts && timelineEntry.additionalProducts.length > 0) || edits.additionalProducts.length > 0) && (
                <BlockStack gap="300">
                  <Text variant="headingSm">Additional Products</Text>
                  {/* Saved additional products from timeline entry (after payment completed) */}
                  {timelineEntry.additionalProducts?.map((product: any, idx: number) => {
                    const alreadyRemoved = edits.removedProducts.some(r => r.variantId === product.variantId);
                    if (alreadyRemoved) return null;
                    return (
                      <Box
                        key={`saved-${idx}`}
                        padding="300"
                        borderRadius="200"
                        background="bg-surface-success"
                      >
                        <InlineStack align="space-between" blockAlign="center">
                          <BlockStack gap="100">
                            <Text variant="bodyMd" fontWeight="semibold">{product.title}</Text>
                            <Badge tone="success">Saved</Badge>
                          </BlockStack>
                          <BlockStack gap="100" inlineAlign="end">
                            <Text variant="bodyMd">
                              {shopCurrency}{((product.price || 0) * (product.quantity || 1)).toFixed(2)}
                            </Text>
                            <Button
                              size="slim"
                              variant="plain"
                              tone="critical"
                              disabled={isProcessing}
                              onClick={() => handleRemoveProduct({
                                variantId: product.variantId,
                                title: product.title,
                                price: product.price || 0,
                                quantity: product.quantity || 1,
                              })}
                            >
                              Remove
                            </Button>
                          </BlockStack>
                        </InlineStack>
                      </Box>
                    );
                  })}
                  {/* Pending additional products from edits (not yet paid) */}
                  {edits.additionalProducts.map((product, idx) => (
                    <Box
                      key={`edit-${idx}`}
                      padding="300"
                      borderRadius="200"
                      background={product.isExisting ? "bg-surface-warning" : "bg-surface-warning"}
                    >
                      <InlineStack align="space-between" blockAlign="center">
                        <BlockStack gap="100">
                          <Text variant="bodyMd" fontWeight="semibold">{product.title}</Text>
                          <Badge tone={product.isExisting ? "attention" : "warning"}>
                            {product.isExisting ? "Pending payment" : "New"}
                          </Badge>
                        </BlockStack>
                        <BlockStack gap="100" inlineAlign="end">
                          <Text variant="bodyMd">
                            {shopCurrency}{((product.price || 0) * (product.quantity || 1)).toFixed(2)}
                          </Text>
                          <Button
                            size="slim"
                            variant="plain"
                            tone="critical"
                            disabled={isProcessing}
                            onClick={() => {
                              if (product.isExisting) {
                                // Unpaid pending product — remove and track cancellation
                                setEdits(prev => ({
                                  ...prev,
                                  additionalProducts: prev.additionalProducts.filter((_, i) => i !== idx),
                                  cancelledPendingChanges: [...prev.cancelledPendingChanges, {
                                    type: 'add_products',
                                    variantId: product.variantId,
                                    title: product.title,
                                  }],
                                }));
                              } else {
                                // New unsaved product — just filter out from additionalProducts
                                setEdits(prev => ({
                                  ...prev,
                                  additionalProducts: prev.additionalProducts.filter((_, i) => i !== idx)
                                }));
                              }
                            }}
                          >
                            Remove
                          </Button>
                        </BlockStack>
                      </InlineStack>
                    </Box>
                  ))}
                  <Divider />
                </BlockStack>
              )}

              {/* FREEBIES */}
              {edits.freebies.length > 0 && (
                <BlockStack gap="300">
                  <Text variant="headingSm">Freebies</Text>
                  {edits.freebies.map((freebie, idx) => (
                    <Box
                      key={idx}
                      padding="300"
                      borderRadius="200"
                      background={freebie.isExisting ? "bg-surface-info" : "bg-surface-success"}
                    >
                      <InlineStack align="space-between" blockAlign="center">
                        <InlineStack gap="300" blockAlign="center">
                          {freebie.image && (
                            <Thumbnail source={freebie.image} alt={freebie.title} size="small" />
                          )}
                          <BlockStack gap="100">
                            <Text variant="bodyMd" fontWeight="semibold">{freebie.title}</Text>
                            <Badge tone={freebie.isExisting ? "info" : "success"}>
                              {freebie.isExisting ? "Existing" : "New"} - Free
                            </Badge>
                          </BlockStack>
                        </InlineStack>
                        <BlockStack gap="100" inlineAlign="end">
                          <Text variant="bodyMd" tone="success">FREE</Text>
                          {!freebie.isExisting && (
                            <Button
                              size="slim"
                              variant="plain"
                              tone="critical"
                              disabled={isProcessing}
                              onClick={() => {
                                setEdits(prev => ({
                                  ...prev,
                                  freebies: prev.freebies.filter((_, i) => i !== idx)
                                }));
                              }}
                            >
                              Remove
                            </Button>
                          )}
                        </BlockStack>
                      </InlineStack>
                    </Box>
                  ))}
                  <Divider />
                </BlockStack>
              )}

              {/* Action buttons for editing - Swap is now per-product, so only Add and Freebie here */}
              <InlineStack gap="200">
                <Button disabled={isProcessing || !ctaState.editing.canAddProducts} onClick={handleAddProductClick}>
                  Add Product
                </Button>
                <Button disabled={isProcessing || !ctaState.editing.canAddFreebies} onClick={handleAddFreebie}>
                  Add Freebie
                </Button>
              </InlineStack>
            </BlockStack>
          </Card>
        </Layout.Section>

        {/* Sidebar - Order Summary */}
        <Layout.Section variant="oneThird">
          <Card>
            <BlockStack gap="300">
              <Text variant="headingMd" as="h2">Order Summary</Text>

              {isRevalidating && (
                <Box padding="400">
                  <InlineStack align="center" gap="200">
                    <Spinner size="small" />
                    <Text variant="bodySm" tone="subdued">Updating summary...</Text>
                  </InlineStack>
                </Box>
              )}

              {/* DELIVERY ITEMS - Products in this delivery */}
              <Text variant="bodySm" fontWeight="semibold" tone="subdued">DELIVERY ITEMS</Text>
              {productDetails.map((product, idx) => {
                const swapData = isBundle ? edits.bundleSwaps[product.variantId] : (idx === 0 ? edits.productSwap : undefined);
                const displayTitle = swapData ? swapData.newTitle : product.title;
                const displayPrice = swapData ? swapData.newPrice : product.price;
                const displayQuantity = product.quantity || 1;
                const hasDiscount = !swapData && product.originalPrice > product.price;
                const isFree = displayPrice === 0;

                return (
                  <InlineStack key={idx} align="space-between">
                    <Text variant="bodySm">
                      {displayTitle} {displayQuantity > 1 ? `(×${displayQuantity})` : ''}
                      {swapData && <Text as="span" tone="success"> (swapped)</Text>}
                      {isFree && !swapData && <Text as="span" tone="success"> (free)</Text>}
                    </Text>
                    <InlineStack gap="100">
                      {/* Show strikethrough for swapped products (only if price differs) */}
                      {swapData && product.price !== displayPrice && (
                        <Text variant="bodySm" tone="subdued" textDecorationLine="line-through">
                          {shopCurrency}{((product.price || 0) * displayQuantity).toFixed(2)}
                        </Text>
                      )}
                      {/* Show strikethrough for discounted products (buy X get Y, subscription discount) */}
                      {hasDiscount && (
                        <Text variant="bodySm" tone="subdued" textDecorationLine="line-through">
                          {shopCurrency}{((product.originalPrice || 0) * displayQuantity).toFixed(2)}
                        </Text>
                      )}
                      <Text variant="bodySm" fontWeight="medium" tone={isFree ? "success" : undefined}>
                        {isFree ? "FREE" : `${shopCurrency}${((displayPrice || 0) * displayQuantity).toFixed(2)}`}
                      </Text>
                    </InlineStack>
                  </InlineStack>
                );
              })}

              {/* Additional products: base (timelineEntry) + pending/new (edits), minus removals */}
              {[...(timelineEntry.additionalProducts || []), ...edits.additionalProducts]
                .filter((product: any) => !edits.removedProducts.some(r => r.variantId === product.variantId))
                .map((product: any, idx: number) => (
                <InlineStack key={`add-${idx}`} align="space-between">
                  <Text variant="bodySm">
                    {product.title} {(product.quantity || 1) > 1 ? `(×${product.quantity})` : ''}
                    {product.isExisting ? <Text as="span" tone="success"> (pending)</Text> : null}
                  </Text>
                  <Text variant="bodySm" fontWeight="medium">
                    {shopCurrency}{((product.price || 0) * (product.quantity || 1)).toFixed(2)}
                  </Text>
                </InlineStack>
              ))}

              {/* Freebies in summary */}
              {edits.freebies.length > 0 && edits.freebies.filter(f => !f.isExisting).map((freebie, idx) => (
                <InlineStack key={`free-${idx}`} align="space-between">
                  <Text variant="bodySm">
                    {freebie.title}
                    <Text as="span" tone="success"> (freebie)</Text>
                  </Text>
                  <Text variant="bodySm" fontWeight="medium" tone="success">FREE</Text>
                </InlineStack>
              ))}

              <Divider />

              {/* Subtotal with tax indicator */}
              <InlineStack align="space-between">
                <Text variant="bodyMd">
                  Subtotal
                  {timelineEntry.taxesIncluded && priceResult.taxAmount > 0 && (
                    <Text as="span" tone="subdued"> (incl. tax)</Text>
                  )}
                </Text>
                <Text variant="bodyMd" fontWeight="medium">
                  {shopCurrency}{(timelineEntry.subtotalAmount || 0).toFixed(2)}
                </Text>
              </InlineStack>

              {/* Tax - only show if not included in prices */}
              {!timelineEntry.taxesIncluded && (timelineEntry.taxAmount || 0) > 0 && (
                <InlineStack align="space-between">
                  <Text variant="bodyMd" tone="subdued">Tax</Text>
                  <Text variant="bodyMd">
                    {shopCurrency}{(timelineEntry.taxAmount || 0).toFixed(2)}
                  </Text>
                </InlineStack>
              )}

              {/* Original Shipping - always visible */}
              <InlineStack align="space-between">
                <Text variant="bodyMd" tone="subdued">Shipping</Text>
                <Text variant="bodyMd" fontWeight="medium">
                  {shopCurrency}{(timelineEntry.shippingCost || 0).toFixed(2)}
                </Text>
              </InlineStack>

              {/* New Shipping - user-initiated recalculation */}
              {hasChanges && (
                <InlineStack align="space-between" blockAlign="center">
                  <Text variant="bodyMd" tone="subdued">New Shipping</Text>
                  {isLoadingShipping ? (
                    <Text variant="bodySm" tone="subdued">Calculating...</Text>
                  ) : shippingFetched && availableShippingRates.length > 1 ? (
                    <div style={{ minWidth: '180px' }}>
                      <Select
                        label=""
                        labelHidden
                        options={availableShippingRates.map((rate) => ({
                          label: `${rate.title} - ${shopCurrency}${rate.price.toFixed(2)}`,
                          value: rate.title,
                        }))}
                        value={edits.shippingChange?.service || ''}
                        onChange={(value) => {
                          const rate = availableShippingRates.find(r => r.title === value);
                          if (rate) {
                            setEdits(prev => ({
                              ...prev,
                              shippingChange: {
                                originalCost: prev.shippingChange?.originalCost || timelineEntry.shippingCost || 0,
                                newCost: rate.price,
                                service: rate.title,
                              },
                            }));
                          }
                        }}
                      />
                    </div>
                  ) : shippingFetched && availableShippingRates.length === 1 ? (
                    <Text variant="bodyMd" fontWeight="medium">
                      {shopCurrency}{availableShippingRates[0].price.toFixed(2)}
                    </Text>
                  ) : (
                    <Button size="slim" onClick={handleRecalculateShipping} disabled={isProcessing} loading={isLoadingShipping}>
                      Recalculate Shipping
                    </Button>
                  )}
                </InlineStack>
              )}

              <Divider />

              {/* Preview of changes - filtered to exclude 'base' type */}
              {priceResult.breakdown && priceResult.breakdown.filter(item => item.type !== 'base').length > 0 && (
                <>
                  <Text variant="bodySm" fontWeight="semibold" tone="subdued">CHANGES</Text>
                  {priceResult.breakdown
                    .filter(item => item.type !== 'base')
                    .map((item, idx) => (
                    <InlineStack key={idx} align="space-between">
                      <Text variant="bodySm" tone={item.type === "subtract" ? "critical" : undefined}>
                        {item.label || 'Change'}
                      </Text>
                      <Text
                        variant="bodySm"
                        fontWeight="medium"
                        tone={item.type === "subtract" ? "critical" : item.type === "neutral" ? undefined : "success"}
                      >
                        {item.type === "subtract" ? "-" : item.type === "neutral" ? "" : "+"}{shopCurrency}{Math.abs(item.amount || 0).toFixed(2)}
                      </Text>
                    </InlineStack>
                  ))}
                  <Divider />
                </>
              )}

              {/* Order Total - always visible */}
              {(() => {
                const orderTotal = (timelineEntry.subtotalAmount || 0)
                  + (timelineEntry.shippingCost || 0)
                  + (timelineEntry.taxesIncluded ? 0 : (timelineEntry.taxAmount || 0))
                  + priceResult.editChargeOnly;
                return (
                  <InlineStack align="space-between">
                    <Text variant="headingSm" fontWeight="bold">Order Total</Text>
                    <Text variant="headingSm" fontWeight="bold">
                      {shopCurrency}{Math.abs(orderTotal).toFixed(2)}
                    </Text>
                  </InlineStack>
                );
              })()}

              {/* Pending - what customer owes, shown when there's an amount due or refund */}
              {(hasChanges || priceResult.useConsolidatedPricing || hasPendingUpdate) && priceResult.totalCharge !== 0 && (
                <InlineStack align="space-between">
                  <Text variant="bodyMd" fontWeight="semibold"
                    tone={priceResult.totalCharge < 0 ? "critical" : "caution"}
                  >
                    {priceResult.totalCharge < 0 ? "Refund Due" : "Pending"}
                  </Text>
                  <Text
                    variant="bodyMd"
                    fontWeight="semibold"
                    tone={priceResult.totalCharge < 0 ? "critical" : "caution"}
                  >
                    {priceResult.totalCharge < 0 && "-"}
                    {shopCurrency}{Math.abs(priceResult.totalCharge).toFixed(2)}
                  </Text>
                </InlineStack>
              )}

              {/* Action Buttons - CTA Driven */}
              <BlockStack gap="200">
                {/* Primary CTA */}
                {ctaState.primary && (
                  <BlockStack gap="100">
                    <Button
                      variant="primary"
                      fullWidth
                      disabled={ctaState.primary.disabled || isProcessing}
                      loading={isProcessing}
                      onClick={() => handleCTAAction(ctaState.primary!.action)}
                    >
                      {ctaState.primary.label}
                    </Button>
                    {ctaState.primary.helpText && (
                      <Text variant="bodySm" tone="subdued">{ctaState.primary.helpText}</Text>
                    )}
                  </BlockStack>
                )}

                {/* Secondary CTAs */}
                {ctaState.secondary.length > 0 && (
                  <BlockStack gap="200">
                    {ctaState.secondary.map((cta) => (
                      <Button
                        key={cta.action}
                        fullWidth
                        disabled={cta.disabled || isProcessing}
                        onClick={() => handleCTAAction(cta.action)}
                      >
                        {cta.label}
                      </Button>
                    ))}
                  </BlockStack>
                )}
              </BlockStack>
            </BlockStack>
          </Card>

          {/* Payment Link Card - shows stable redirect URL (masked) */}
          {(savedCartUrl || edits.cartUrl) && (() => {
            // Generate stable redirect URL that always points to latest payment link
            const cleanShop = shop.replace('.myshopify.com', '');
            const stablePaymentUrl = `https://${cleanShop}.myshopify.com/apps/stackback-portal/pay/${subscriptionType}/${subscriptionId}/${timelineIndex}`;

            return (
              <Box paddingBlockStart="400">
                <Card>
                  <BlockStack gap="300">
                    <InlineStack align="space-between">
                      <Text variant="headingMd" as="h2">Payment Link</Text>
                      <Badge tone={pendingUpdate ? "attention" : "success"}>
                        {pendingUpdate
                          ? (pendingUpdate.initiated_by === "customer" ? "Customer Edit" : "Pending Payment")
                          : "Ready"}
                      </Badge>
                    </InlineStack>
                    <Text variant="bodySm" tone="subdued">
                      {pendingUpdate
                        ? `Pending edit: ${shopCurrency}${Math.abs(pendingUpdate.total_charge || 0).toFixed(2)} - awaiting customer payment`
                        : "Send this link to the customer to complete payment"
                      }
                    </Text>
                    <Box padding="300" background="bg-surface-secondary" borderRadius="200">
                      <Text variant="bodySm" breakWord>{stablePaymentUrl}</Text>
                    </Box>
                    <InlineStack gap="200">
                      <Button
                        onClick={() => {
                          navigator.clipboard.writeText(stablePaymentUrl);
                          (window as any).shopify?.toast?.show("Link copied!");
                        }}
                      >
                        Copy Link
                      </Button>
                      <Button
                        onClick={() => window.open(stablePaymentUrl, '_blank')}
                      >
                        Open Link
                      </Button>
                      {pendingUpdate && (
                        <Button
                          onClick={() => submit("resendCheckoutEmail")}
                          loading={isProcessing}
                          disabled={isProcessing}
                        >
                          Send to Customer
                        </Button>
                      )}
                    </InlineStack>
                  </BlockStack>
                </Card>
              </Box>
            );
          })()}

        </Layout.Section>
      </Layout>

      {/* Reschedule Modal */}
      <RescheduleModal
        open={rescheduleModalOpen}
        onClose={() => setRescheduleModalOpen(false)}
        deliveryDate={timelineEntry.datetime}
        deliveryNumber={deliveryNumber}
        onSubmit={handleRescheduleSubmit}
        isLoading={isProcessing && fetcher.formData?.get('action') === 'rescheduleOrder'}
      />

      {/* Refund Modal */}
      <RefundModal
        open={refundModalOpen}
        onClose={() => setRefundModalOpen(false)}
        refundAmount={priceResult.totalCharge}
        shopCurrency={shopCurrency}
        onProcessRefund={handleProcessRefund}
        isLoading={isProcessing}
      />
    </Page>
  );
}

// ===========================================
// RESCHEDULE MODAL COMPONENT
// ===========================================

interface RescheduleModalProps {
  open: boolean;
  onClose: () => void;
  deliveryDate: string;
  deliveryNumber: number;
  onSubmit: (newDate: Date, mode: string) => void;
  isLoading: boolean;
}

function RescheduleModal({ open, onClose, deliveryDate, deliveryNumber, onSubmit, isLoading }: RescheduleModalProps) {
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date(deliveryDate));
  const [{ month, year }, setMonthYear] = useState(() => {
    const d = new Date(deliveryDate);
    return { month: d.getMonth(), year: d.getFullYear() };
  });
  const [selectedTime, setSelectedTime] = useState<string>(() => {
    const d = new Date(deliveryDate);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  });
  const [rescheduleMode, setRescheduleMode] = useState<string[]>(["current"]);
  const [error, setError] = useState<string | null>(null);

  // Reset state when modal opens
  useEffect(() => {
    if (open) {
      const d = new Date(deliveryDate);
      setSelectedDate(d);
      setMonthYear({ month: d.getMonth(), year: d.getFullYear() });
      setSelectedTime(`${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`);
      setRescheduleMode(["current"]);
      setError(null);
    }
  }, [open, deliveryDate]);

  const handleSubmit = () => {
    const [hours, minutes] = selectedTime.split(':').map(Number);
    const finalDate = new Date(selectedDate);
    finalDate.setHours(hours, minutes, 0, 0);

    if (finalDate <= new Date()) {
      setError("Please select a future date and time");
      return;
    }

    onSubmit(finalDate, rescheduleMode[0]);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Reschedule Delivery #${deliveryNumber}`}
      primaryAction={{
        content: "Reschedule",
        onAction: handleSubmit,
        loading: isLoading,
        disabled: isLoading,
      }}
      secondaryActions={[{ content: "Cancel", onAction: onClose }]}
    >
      <Modal.Section>
        <BlockStack gap="400">
          <ChoiceList
            title="Reschedule options"
            choices={[
              { label: "Reschedule only this delivery", value: "current" },
              { label: "Shift all future deliveries", value: "shift_all" },
            ]}
            selected={rescheduleMode}
            onChange={setRescheduleMode}
          />

          <DatePicker
            month={month}
            year={year}
            onChange={({ start }) => setSelectedDate(start)}
            onMonthChange={(newMonth, newYear) => setMonthYear({ month: newMonth, year: newYear })}
            selected={selectedDate}
            disableDatesBefore={new Date()}
          />

          <TextField
            label="Time"
            type="time"
            value={selectedTime}
            onChange={setSelectedTime}
            autoComplete="off"
          />

          {error && (
            <Banner tone="critical">
              <p>{error}</p>
            </Banner>
          )}
        </BlockStack>
      </Modal.Section>
    </Modal>
  );
}

// ===========================================
// REFUND MODAL COMPONENT
// ===========================================

interface RefundableOrder {
  orderId: string;
  orderName: string;
  refundableAmount: number;
  currency: string;
  source: 'parent' | 'update';
  updateIndex?: number;
}

interface RefundModalProps {
  open: boolean;
  onClose: () => void;
  refundAmount: number;
  shopCurrency: string;
  onProcessRefund: (method: 'credit' | 'direct', orderId?: string, reason?: string) => void;
  isLoading: boolean;
}

function RefundModal({
  open,
  onClose,
  refundAmount,
  shopCurrency,
  onProcessRefund,
  isLoading,
}: RefundModalProps) {
  const [showOrderSelection, setShowOrderSelection] = useState(false);
  const [refundableOrders, setRefundableOrders] = useState<RefundableOrder[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [loadingOrders, setLoadingOrders] = useState(false);
  const ordersFetcher = useFetcher();

  // Fetch orders when clicking Direct Refund
  const handleDirectRefundClick = () => {
    setLoadingOrders(true);
    ordersFetcher.submit(
      { action: "getRefundableOrders" } as any,
      { method: "post", encType: "application/json" }
    );
  };

  // Process orders response
  useEffect(() => {
    const data = ordersFetcher.data as any;
    if (data?.action === "getRefundableOrders" && data.success) {
      setRefundableOrders(data.orders || []);
      setShowOrderSelection(true);
      setLoadingOrders(false);
    } else if (data?.action === "getRefundableOrders" && !data.success) {
      setLoadingOrders(false);
    }
  }, [ordersFetcher.data]);

  // Reset on close
  useEffect(() => {
    if (!open) {
      setShowOrderSelection(false);
      setRefundableOrders([]);
      setSelectedOrderId(null);
      setRefundReason("");
      setLoadingOrders(false);
    }
  }, [open]);

  if (!showOrderSelection) {
    // Screen 1: Choose refund method
    return (
      <Modal
        open={open}
        onClose={onClose}
        title="Process Refund"
        primaryAction={{
          content: "Issue Store Credit",
          onAction: () => onProcessRefund('credit', undefined, refundReason),
          loading: isLoading,
          disabled: isLoading,
        }}
        secondaryActions={[
          {
            content: loadingOrders ? "Loading..." : "Direct Refund",
            onAction: handleDirectRefundClick,
            loading: loadingOrders,
            disabled: loadingOrders,
          },
          { content: "Cancel", onAction: onClose },
        ]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            <Banner tone="warning">
              <p>Refund amount: {shopCurrency}{Math.abs(refundAmount).toFixed(2)}</p>
            </Banner>
            <Text as="p" variant="bodyMd">
              Choose how to process this refund:
            </Text>
            <BlockStack gap="200">
              <Text as="p" variant="bodySm" tone="subdued">
                <strong>Store Credit:</strong> Issues credit to the customer's account
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                <strong>Direct Refund:</strong> Refunds to the original payment method (requires selecting an order)
              </Text>
            </BlockStack>
            <TextField
              label="Refund Reason (optional)"
              value={refundReason}
              onChange={setRefundReason}
              multiline={2}
              autoComplete="off"
            />
          </BlockStack>
        </Modal.Section>
      </Modal>
    );
  }

  // Screen 2: Select order for direct refund
  return (
    <Modal
      open={open}
      onClose={() => setShowOrderSelection(false)}
      title="Select Order for Refund"
      primaryAction={{
        content: "Process Refund",
        onAction: () => onProcessRefund('direct', selectedOrderId!, refundReason),
        disabled: !selectedOrderId,
        loading: isLoading,
      }}
      secondaryActions={[
        { content: "Back", onAction: () => setShowOrderSelection(false) },
      ]}
    >
      <Modal.Section>
        <BlockStack gap="300">
          <Text as="p" variant="bodyMd">
            Select an order to refund {shopCurrency}{Math.abs(refundAmount).toFixed(2)} from:
          </Text>
          {refundableOrders.length === 0 ? (
            <Banner tone="warning">
              <p>No refundable orders found for this customer.</p>
            </Banner>
          ) : (
            <ChoiceList
              title=""
              choices={refundableOrders.map(order => ({
                label: `${order.orderName} - Available: ${shopCurrency}${order.refundableAmount?.toFixed(2) || '0.00'}`,
                value: order.orderId,
                helpText: `Source: ${order.source === 'parent' ? 'Original Order' : 'Edit Payment'}`,
              }))}
              selected={selectedOrderId ? [selectedOrderId] : []}
              onChange={(selected) => setSelectedOrderId(selected[0])}
            />
          )}
        </BlockStack>
      </Modal.Section>
    </Modal>
  );
}
