// app/routes/app.bundle-order.$id.tsx - Bundle Order Management
import { useState, useCallback, useMemo, useEffect } from "react";
import { json } from "@remix-run/node";
import { useLoaderData, useFetcher, useNavigate } from "@remix-run/react";
import {
  Page,
  Card,
  DataTable,
  Text,
  InlineStack,
  BlockStack,
  Badge,
  InlineGrid,
  Box,
  Thumbnail,
  Button,
  Modal,
  TextField,
  Banner,
  DatePicker,
  Layout,
  Pagination,
  Divider,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { bundleDetailsTable, bundleTable, bundleProductTable, bundlePlanOptionTable } from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
// Note: bundlePlanOptionTable is used in the loader to fetch planOption
import { clearBundleJobs } from "../services/queue/job-cleanup";
import { applyBundlePricing } from "../portal/utils/widget-utils";
import { recalculateFutureDates } from "../models/Subscribe.server";
import { dispatchNotification } from "../services/notification-dispatcher.server";

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

class OrderUtils {
  static getOrderDisplayNumber(index, startFrom = 1) {
    return index + startFrom;
  }

  static createSafeDate(dateInput, fallbackDate = null) {
    try {
      const date = new Date(dateInput);
      if (isNaN(date.getTime())) {
        return fallbackDate ? new Date(fallbackDate) : new Date();
      }
      return new Date(date.getTime());
    } catch (error) {
      console.error("Date creation error:", error);
      return fallbackDate ? new Date(fallbackDate) : new Date();
    }
  }

  static validateTime(timeString) {
    if (!timeString || !timeString.includes(':')) return false;
    const [hours, minutes] = timeString.split(':');
    const hourNum = parseInt(hours);
    const minuteNum = parseInt(minutes);
    return !isNaN(hourNum) && !isNaN(minuteNum) &&
           hourNum >= 0 && hourNum <= 23 &&
           minuteNum >= 0 && minuteNum <= 59;
  }

  static combineDateAndTime(date, timeString) {
    if (!OrderUtils.validateTime(timeString)) {
      throw new Error("Invalid time format");
    }
    const [hours, minutes] = timeString.split(':');
    const combinedDate = new Date(date.getTime());
    combinedDate.setHours(parseInt(hours), parseInt(minutes), 0, 0);
    return combinedDate;
  }

  static getOrderStatus(order, bundleDetails = null) {
    if (!order) return { badge: "Unknown", tone: "subdued" };

    if (bundleDetails?.status === 'cancelled') {
      return { badge: "Cancelled", tone: "critical" };
    }

    switch (order.status) {
      case 0:
        if (bundleDetails?.status === 'paused') {
          return { badge: "Paused", tone: "subdued" };
        }
        return { badge: "Scheduled", tone: "info" };
      case 1: return { badge: "Completed", tone: "success" };
      case 2: return { badge: "Cancelled", tone: "critical" };
      default: return { badge: "Unknown", tone: "subdued" };
    }
  }
}

// ==========================================
// LOADER - Fetch Bundle Details
// ==========================================

export async function loader({ request, params }) {
  console.log("🔹 LOADER: Fetching Bundle Details for ID", params.id);

  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const bundleOrderId = parseInt(params.id, 10);

  // Get shop currency
  const shopQuery = `#graphql
    query {
      shop {
        currencyCode
      }
    }
  `;

  const shopResponse = await admin.graphql(shopQuery);
  const shopData = await shopResponse.json();
  const shopCurrency = shopData.data?.shop?.currencyCode || 'USD';

  if (isNaN(bundleOrderId)) {
    throw new Response("Invalid bundle order ID", { status: 400 });
  }

  // Get bundle details with shop filter
  const [bundleDetails] = await db
    .select()
    .from(bundleDetailsTable)
    .where(and(
      eq(bundleDetailsTable.id, bundleOrderId),
      eq(bundleDetailsTable.shop, shop)
    ));

  if (!bundleDetails) {
    throw new Response("Bundle order not found", { status: 404 });
  }

  // Get bundle configuration
  const [bundle] = await db
    .select()
    .from(bundleTable)
    .where(eq(bundleTable.id, bundleDetails.bundleId));

  console.log("🔍 Loader: Bundle data fetched:", {
    bundleId: bundle?.id,
    bundleTitle: bundle?.title,
    bundleType: bundle?.bundle_type
  });

  // Get all bundle products
  const bundleProducts = await db
    .select()
    .from(bundleProductTable)
    .where(eq(bundleProductTable.bundleId, bundleDetails.bundleId));

  // Fetch product images in a single batched GraphQL query
  let productsWithImages = bundleProducts.map(p => ({
    ...p,
    productImage: p.productImage || "",
    quantity: p.quantity || 1,
  }));

  const uniqueProductIds = [...new Set(bundleProducts.map(p => p.productId).filter(Boolean))];
  if (uniqueProductIds.length > 0) {
    try {
      const productQueries = uniqueProductIds.map((id, i) =>
        `product${i}: product(id: "${id}") { id title featuredImage { url altText } }`
      ).join("\n");
      const response = await admin.graphql(`#graphql
        query GetBundleProducts {
          ${productQueries}
        }
      `);
      const data = await response.json();

      // Build lookup map
      const imageMap: Record<string, string> = {};
      for (let i = 0; i < uniqueProductIds.length; i++) {
        const productData = data.data?.[`product${i}`];
        if (productData?.featuredImage?.url) {
          imageMap[uniqueProductIds[i]] = productData.featuredImage.url;
        }
      }

      // Apply images to products
      productsWithImages = bundleProducts.map(p => ({
        ...p,
        productImage: imageMap[p.productId] || p.productImage || "",
        quantity: p.quantity || 1,
      }));
    } catch (error) {
      console.error("Error fetching product images:", error);
    }
  }

  // Get plan option if available
  let planOption = null;
  if (bundleDetails.plan_option_code) {
    [planOption] = await db
      .select()
      .from(bundlePlanOptionTable)
      .where(and(
        eq(bundlePlanOptionTable.optionCode, bundleDetails.plan_option_code),
        eq(bundlePlanOptionTable.bundleId, bundleDetails.bundleId)
      ));
  }

  // Parse timeline details
  let timelineDetails = [];
  const hasTimeline = bundleDetails.details !== null;

  if (hasTimeline) {
    try {
      timelineDetails = JSON.parse(bundleDetails.details || "[]");
      console.log(`📋 Parsed ${timelineDetails.length} delivery timeline entries`);
    } catch (error) {
      console.error("Failed to parse timeline details:", error);
    }
  }

  // Is this a recurring subscription? (has a plan option = has recurring deliveries)
  const isSubscription = hasTimeline && bundleDetails.plan_option_code !== null;

  // ==========================================
  // PAYMENT SUMMARY CALCULATION (from timeline data)
  // ==========================================

  // Determine if bundle is prepaid or pay-as-you-go from timeline details
  const firstOrder = timelineDetails.find((entry) => entry);
  const isPrepaid = firstOrder?.payment_method === "prepaid";

  // For prepaid bundles, check whether the parent order can still be refunded
  // directly (merchant may have cancelled/refunded it on Shopify side).
  let parentOrderRefundable = 0;
  if (isPrepaid && bundleDetails.parent_order_id) {
    try {
      const { getOrderRefundableAmount } = await import("../utils/order-edit-cart");
      const refundable = await getOrderRefundableAmount(admin, String(bundleDetails.parent_order_id));
      parentOrderRefundable = refundable?.refundableAmount ?? 0;
    } catch (e) {
      console.warn("⚠️ Could not check parent order refundable amount:", e);
    }
  }

  // Calculate order counts from timeline
  const completedOrders = timelineDetails.filter(
    (entry) => entry && entry.status === 1,
  ).length;
  const totalOrders = timelineDetails.filter((entry) => entry).length;
  const pendingOrders = totalOrders - completedOrders;

  // Calculate subscription value from timeline (using ORIGINAL prices for subtotal)
  const subscriptionSubtotal = timelineDetails
    .filter((entry) => entry && entry.products)
    .reduce((sum, entry) => {
      const entryTotal = entry.products.reduce((pSum, product) => {
        const originalPrice = parseFloat(product.originalPrice) || parseFloat(product.price) || 0;
        const quantity = parseInt(product.quantity) || 1;
        return pSum + originalPrice * quantity;
      }, 0);
      return sum + entryTotal;
    }, 0);

  // Split discount into bundle-level (buy_x_get_y, static, percentage_off, tiered) vs plan option discount
  let totalBundleDiscount = 0;
  let totalPlanDiscount = 0;
  let bundleDiscountLabel = "";
  timelineDetails
    .filter((entry) => entry && entry.products)
    .forEach((entry) => {
      // Build per-entry subtotal and selectedProducts map from original prices
      let entrySubtotal = 0;
      const selectedProductsMap: Record<string, { variantPrice: number; quantity: number }> = {};
      entry.products.forEach((product: any) => {
        const originalPrice = parseFloat(product.originalPrice) || parseFloat(product.price) || 0;
        const quantity = parseInt(product.quantity) || 1;
        entrySubtotal += originalPrice * quantity;
        selectedProductsMap[product.variantId] = { variantPrice: originalPrice, quantity };
      });

      // Use existing util to compute bundle discount for this entry
      const bundleResult = applyBundlePricing(entrySubtotal, entry.bundle_config, selectedProductsMap);
      totalBundleDiscount += bundleResult.discountAmount;
      if (!bundleDiscountLabel && bundleResult.discountLabel) {
        bundleDiscountLabel = bundleResult.discountLabel;
      }

      // Total entry discount = sum((originalPrice - price) * qty); plan discount is the remainder
      const totalEntryDiscount = entry.products.reduce((sum: number, product: any) => {
        const originalPrice = parseFloat(product.originalPrice) || 0;
        const price = parseFloat(product.price) || 0;
        const quantity = parseInt(product.quantity) || 1;
        return sum + (originalPrice - price) * quantity;
      }, 0);
      totalPlanDiscount += Math.max(0, totalEntryDiscount - bundleResult.discountAmount);
    });
  const totalDiscount = totalBundleDiscount + totalPlanDiscount;

  // Skip tax-inclusive entries — their taxAmount is already baked into
  // each product's originalPrice/price, so subtracting discount from
  // subtotal already gives the gross customer-paid total. Adding tax
  // again would double-count.
  const subscriptionTaxes = timelineDetails
    .filter((entry) => entry && !entry.taxesIncluded)
    .reduce((sum, entry) => sum + (parseFloat(entry.taxAmount) || 0), 0);

  const subscriptionShipping = timelineDetails
    .filter((entry) => entry)
    .reduce((sum, entry) => sum + (parseFloat(entry.shippingCost) || 0), 0);

  // Total = Subtotal - Discount + Taxes + Shipping
  const subscriptionTotal = subscriptionSubtotal - totalDiscount + subscriptionTaxes + subscriptionShipping;

  // Calculate Total Paid
  // Prepaid: Value of deliveries completed so far (refundable on cancel = total − this)
  // PAYG: Sum of completed deliveries' actual order values
  const completedDeliveryValue = timelineDetails
    .filter((entry) => entry && entry.status === 1)
    .reduce((sum, entry) => sum + (parseFloat(entry.totalAmount) || 0), 0);

  const totalPaid = isPrepaid
    ? completedDeliveryValue
    : timelineDetails
        .filter((entry) => entry && entry.status === 1 && entry.orderInfo?.totalAmount)
        .reduce((sum, entry) => sum + parseFloat(entry.orderInfo.totalAmount), 0);

  // Plan discount percentage (against post-bundle subtotal)
  const postBundleSubtotal = subscriptionSubtotal - totalBundleDiscount;
  const planDiscountPercentage = postBundleSubtotal > 0
    ? Math.round((totalPlanDiscount / postBundleSubtotal) * 100)
    : 0;

  const paymentSummary = {
    subtotal: subscriptionSubtotal,
    bundleDiscount: totalBundleDiscount,
    bundleDiscountLabel,
    planDiscount: totalPlanDiscount,
    planDiscountPercentage,
    taxes: subscriptionTaxes,
    shipping: subscriptionShipping,
    total: subscriptionTotal,
    paid: totalPaid,
    pending: isPrepaid
      ? Math.max(0, subscriptionTotal - completedDeliveryValue)
      : subscriptionTotal - totalPaid,
    currencyCode: firstOrder?.currency || shopCurrency,
    subscriptionType: !isSubscription ? "One-Time" : (isPrepaid ? "Prepaid" : "Pay As You Go"),
    completedOrders,
    pendingOrders,
    totalOrders,
    parentOrderRefundable,
  };

  console.log("💰 Payment summary calculated from timeline:", paymentSummary);

  return json({
    bundleDetails,
    bundle,
    bundleProducts: productsWithImages,
    planOption,
    timelineDetails,
    isSubscription,
    shopCurrency,
    paymentSummary,
    shop,
  });
}

// ==========================================
// ACTION HANDLER
// ==========================================

export async function action({ request, params }) {
  console.log("🔥 ACTION CALLED with method:", request.method);

  try {
    const { admin, session } = await authenticate.admin(request);

    if (!session?.shop || !session?.accessToken) {
      return json({
        success: false,
        error: "Session expired. Please refresh the page and try again.",
        requiresAuth: true,
      }, { status: 401 });
    }

    const formData = await request.formData();
    const actionType = formData.get("action");
    const bundleOrderId = parseInt(params.id, 10);

    console.log("🔥 ACTION TYPE:", actionType);

    switch (actionType) {
      case "pauseBundleSubscription":
        return await handlePauseBundleSubscription(bundleOrderId, session.shop);

      case "resumeBundleSubscription":
        return await handleResumeBundleSubscription(bundleOrderId, session.shop, formData);

      case "cancelBundleSubscription": {
        const shopCurrency = formData.get("shopCurrency") as string || "USD";
        return await handleCancelBundleSubscription(bundleOrderId, session.shop, admin, shopCurrency, formData);
      }

      default:
        return json({ success: false, error: "Unknown action" }, { status: 400 });
    }

  } catch (error) {
    console.error("❌ Error in action handler:", error);
    return json({
      success: false,
      error: error.message || "An unexpected error occurred"
    }, { status: 500 });
  }
}

// ==========================================
// ACTION HANDLERS
// ==========================================

async function handlePauseBundleSubscription(bundleOrderId, shop) {
  console.log(`⏸️ Pausing bundle subscription ${bundleOrderId}`);

  // Get bundle details
  const [bundleDetails] = await db
    .select()
    .from(bundleDetailsTable)
    .where(and(
      eq(bundleDetailsTable.id, bundleOrderId),
      eq(bundleDetailsTable.shop, shop)
    ));

  if (!bundleDetails) {
    return json(
      { success: false, error: "Bundle subscription not found" },
      { status: 404 }
    );
  }

  if (bundleDetails.status === 'paused') {
    return json(
      { success: false, error: "Bundle subscription is already paused" },
      { status: 400 }
    );
  }

  // Update status to paused
  await db
    .update(bundleDetailsTable)
    .set({ status: 'paused' })
    .where(and(
      eq(bundleDetailsTable.id, bundleOrderId),
      eq(bundleDetailsTable.shop, shop)
    ));

  const warnings: string[] = [];

  // Clear all scheduled jobs for this paused bundle
  console.log(
    "🧹 Clearing scheduled delivery jobs for paused bundle...",
  );
  try {
    await clearBundleJobs(
      shop,
      bundleDetails.bundleCode || `BUNDLE-${bundleOrderId}`,
      bundleDetails.details || "[]",
      "subscription_paused",
    );
    console.log("✅ Successfully cleared scheduled delivery jobs");
  } catch (jobError) {
    console.error("⚠️ Failed to clear scheduled jobs:", jobError);
    warnings.push("Scheduled jobs could not be cleared. Some deliveries may still be queued.");
  }

  console.log("✅ Bundle subscription paused successfully");

  // Send pause confirmation email
  try {
    const timeline = JSON.parse(bundleDetails.details || "[]");
    const paymentMethod = timeline[1]?.payment_method || "prepaid";
    await dispatchNotification('pause_confirm', shop, {
      subscriptionId: bundleOrderId,
      customerData: {
        email: bundleDetails.customerEmail || "",
        name: bundleDetails.customer || "Customer",
        firstName: bundleDetails.customer?.split(' ')[0] || "Customer",
      },
      pauseData: {
        planName: bundleDetails.bundleCode || "Bundle Subscription",
        paymentMode: paymentMethod,
        actor: 'merchant',
      },
      subscriptionType: 'bundle',
    });
  } catch (emailError) {
    console.error(`⚠️ Failed to send pause email (non-blocking):`, emailError);
    warnings.push("Pause confirmation email could not be sent to the customer.");
  }

  return json({ success: true, message: "Bundle subscription paused successfully!", warnings });
}

async function handleResumeBundleSubscription(bundleOrderId, shop, formData) {
  const resumeDateStr = formData?.get("resumeDate");
  console.log(`▶️ Resuming bundle subscription ${bundleOrderId} with start date: ${resumeDateStr}`);

  // Get bundle details
  const [bundleDetails] = await db
    .select()
    .from(bundleDetailsTable)
    .where(and(
      eq(bundleDetailsTable.id, bundleOrderId),
      eq(bundleDetailsTable.shop, shop)
    ));

  if (!bundleDetails) {
    return json(
      { success: false, error: "Bundle subscription not found" },
      { status: 404 }
    );
  }

  if (bundleDetails.status !== 'paused') {
    return json(
      { success: false, error: "Bundle subscription is not paused" },
      { status: 400 }
    );
  }

  // Parse timeline details
  let timelineDetails = JSON.parse(bundleDetails.details || "[]");
  const bundleCode = bundleDetails.bundleCode || `BUNDLE-${bundleDetails.id}`;

  // Get frequency from form data (passed from component which has it from loader)
  const frequencyValue = formData?.get("frequencyValue");
  const frequencyUnit = formData?.get("frequencyUnit");

  let frequency = { value: 1, unit: "month" }; // Default frequency
  if (frequencyValue && frequencyUnit) {
    frequency = {
      value: parseInt(frequencyValue as string, 10),
      unit: frequencyUnit as string
    };
    console.log(`📅 Using frequency from form data: every ${frequency.value} ${frequency.unit}`);
  } else {
    console.log(`⚠️ No frequency in form data, using default: every ${frequency.value} ${frequency.unit}`);
  }

  // Recalculate pending delivery dates from the resume date
  if (resumeDateStr) {
    const resumeDate = new Date(resumeDateStr);
    console.log(`📅 Recalculating delivery dates starting from ${resumeDate.toISOString()}`);

    // Count pending deliveries and get new dates using shared utility
    const pendingDeliveries = timelineDetails.filter((d: any) => d && d.status === 0);
    const originalNextDate = pendingDeliveries[0]?.datetime || "";
    const pendingCount = pendingDeliveries.length;
    const newDates = recalculateFutureDates(
      frequency.value,
      frequency.unit,
      pendingCount,
      resumeDate
    );

    // Update all pending deliveries with new dates
    let pendingIndex = 0;
    timelineDetails = timelineDetails.map((delivery: any) => {
      if (!delivery) return delivery; // Skip null entries (usually index 0)

      // Only update pending deliveries (status 0)
      if (delivery.status === 0) {
        const newDate = newDates[pendingIndex];
        console.log(`  📦 Delivery #${delivery.deliveryNumber}: ${delivery.datetime} -> ${newDate}`);
        pendingIndex++;

        return {
          ...delivery,
          datetime: newDate,
        };
      }

      return delivery;
    });

    console.log(`✅ Updated ${pendingIndex} pending delivery dates`);

    // Save updated timeline to database
    await db
      .update(bundleDetailsTable)
      .set({
        status: 'active',
        details: JSON.stringify(timelineDetails)
      })
      .where(eq(bundleDetailsTable.id, bundleOrderId));
  } else {
    // No resume date provided - just update status (fallback)
    await db
      .update(bundleDetailsTable)
      .set({ status: 'active' })
      .where(eq(bundleDetailsTable.id, bundleOrderId));
  }

  // Recreate pending Redis jobs using queue manager
  console.log("🔄 Recreating Redis jobs for pending orders with new dates");

  // Dynamic import to avoid Vite bundling server-only code
  const { scheduleDeliveryJobs, schedulePayAsYouGoEmailJobs } =
    await import("../services/queue/shop-queue-manager");

  try {
    // 1. Reschedule delivery jobs
    const deliveryJobs = await scheduleDeliveryJobs(shop, {
      subscriptionId: bundleDetails.id,
      subscriptionCode: bundleCode,
      customerEmail: bundleDetails.customerEmail,
      timelineDetails: timelineDetails,
      purchase_option: "bundle",
    });

    console.log(`✅ Rescheduled ${deliveryJobs.length} delivery jobs`);

    // 2. Check if any orders are pay-as-you-go and reschedule email jobs
    const hasPayAsYouGo = timelineDetails.some(
      (order: any) => order && order.payment_method === "pay_as_you_go",
    );

    if (hasPayAsYouGo) {
      console.log("📧 Rescheduling pay-as-you-go email jobs");

      const emailJobs = await schedulePayAsYouGoEmailJobs(
        shop,
        {
          subscriptionId: bundleDetails.id,
          subscriptionCode: bundleCode,
          customerEmail: bundleDetails.customerEmail,
          timelineDetails: timelineDetails,
          purchase_option: "bundle",
        },
      );

      console.log(
        `✅ Rescheduled ${emailJobs.length} pay-as-you-go email jobs`,
      );
    }
  } catch (jobError) {
    console.error("⚠️ Error rescheduling jobs:", jobError);
    // Continue - bundle is still resumed
  }

  console.log("✅ Bundle subscription resumed successfully");

  // Send reschedule all confirmation email (non-blocking)
  try {
    const pendingCount = timelineDetails.filter((d: any) => d && d.status === 0).length;
    await dispatchNotification('reschedule_all_confirm', shop, {
      subscriptionId: bundleOrderId,
      customerData: {
        email: bundleDetails.customerEmail || "",
        name: bundleDetails.customer || "Customer",
        firstName: bundleDetails.customer?.split(" ")[0] || "Customer",
      },
      rescheduleData: {
        deliveryNumber: 0, // Not applicable for resume
        previousDate: originalNextDate,
        newDate: resumeDateStr || "",
        affectedCount: pendingCount,
        planName: bundleDetails.bundleCode || "Bundle Subscription",
      },
      subscriptionType: 'bundle',
    });
  } catch (emailError) {
    console.error("⚠️ Failed to send reschedule confirmation email:", emailError);
  }

  return json({ success: true, message: "Bundle subscription resumed successfully with new delivery schedule!" });
}

async function handleCancelBundleSubscription(bundleOrderId, shop, admin, shopCurrency, formData = null) {
  const refundAmount = formData ? parseFloat(formData.get("refundAmount") || "0") : 0;
  const refundMethod = formData ? formData.get("refundMethod") : null; // "direct" or "credit" or null
  const cancelReason = formData ? (formData.get("cancelReason") || "Customer request") : "Customer request";
  const subscriptionType = formData ? formData.get("subscriptionType") : null; // "prepaid" or "pay_as_you_go"

  console.log(`🚫 Cancelling bundle subscription ${bundleOrderId}`);
  console.log(`💰 Refund amount: ${refundAmount}, Method: ${refundMethod}, Type: ${subscriptionType}`);

  try {
    // Get bundle details
    const [bundleDetails] = await db
      .select()
      .from(bundleDetailsTable)
      .where(and(
        eq(bundleDetailsTable.id, bundleOrderId),
        eq(bundleDetailsTable.shop, shop)
      ));

    if (!bundleDetails) {
      throw new Error("Bundle subscription not found");
    }

    // Parse timeline details
    const timelineDetails = JSON.parse(bundleDetails.details || "[]");
    const bundleCode = bundleDetails.bundleCode || `BUNDLE-${bundleOrderId}`;

    // STEP 1: Process refund (only for prepaid with amount > 0)
    let refundSkipped = false;
    if (subscriptionType === "prepaid" && refundAmount > 0 && refundMethod) {
      // DYNAMIC IMPORT - like subscribe-order does
      const { issueStoreCredit, processDirectRefund } = await import(
        "../models/Subscribe.server"
      );

      if (!bundleDetails.parent_order_id) {
        throw new Error("Parent order ID not found - cannot process refund");
      }

      let refundResult;
      if (refundMethod === "direct") {
        refundResult = await processDirectRefund(
          admin,
          bundleDetails.parent_order_id,
          refundAmount,
          `Bundle subscription cancellation: ${cancelReason}`,
          true,
        );
      } else if (refundMethod === "credit") {
        refundResult = await issueStoreCredit(
          admin,
          bundleDetails.shopify_customer_id,
          refundAmount,
          shopCurrency || "USD",
        );
      }

      if (!refundResult.success) {
        const irrefundable = /Transaction cannot be refunded|No successful payment transaction/i.test(
          refundResult.error || "",
        );
        if (refundMethod === "direct" && irrefundable) {
          console.warn(
            `⚠️ Direct refund skipped — parent order not refundable: ${refundResult.error}`,
          );
          refundSkipped = true;
        } else {
          throw new Error(refundResult.error || "Failed to process refund");
        }
      } else {
        console.log(`✅ Refund processed successfully via ${refundMethod}`);
      }
    } else if (subscriptionType === "pay_as_you_go") {
      console.log(
        "📧 Pay-as-you-go bundle - no refund needed, will only destroy jobs",
      );
    } else {
      console.log(
        "⚠️ No refund to process (amount: $0 or no refund method)",
      );
    }

    // STEP 2: Update bundle status to cancelled
    if (bundleDetails.details) {
      const currentDetails = JSON.parse(bundleDetails.details || "[]");

      // Mark all pending deliveries as cancelled
      const updatedDetails = currentDetails.map(delivery => {
        // Handle null entries (timeline[0] is often null for 1-indexed arrays)
        if (!delivery) return delivery;

        if (delivery.status === 0) {
          return { ...delivery, status: 2 };
        }
        return delivery;
      });

      await db
        .update(bundleDetailsTable)
        .set({
          status: 'cancelled',
          details: JSON.stringify(updatedDetails)
        })
        .where(eq(bundleDetailsTable.id, bundleOrderId));
    } else {
      await db
        .update(bundleDetailsTable)
        .set({ status: 'cancelled' })
        .where(eq(bundleDetailsTable.id, bundleOrderId));
    }

    console.log("✅ Bundle status updated to cancelled");

    // STEP 3: Clear all scheduled jobs for this cancelled bundle
    console.log(
      "🧹 Clearing scheduled delivery jobs for cancelled bundle...",
    );
    try {
      await clearBundleJobs(
        shop,
        bundleCode,
        JSON.stringify(timelineDetails),
        "subscription_cancelled",
      );
      console.log("✅ Successfully cleared scheduled delivery jobs");
    } catch (jobError) {
      console.error("⚠️ Failed to clear scheduled jobs:", jobError);
      // Don't fail the entire cancellation if job cleanup fails
    }

    const refundActuallyHappened =
      subscriptionType === "prepaid" && refundAmount > 0 && !!refundMethod && !refundSkipped;

    // Send cancellation email based on subscription type
    try {
      if (refundActuallyHappened) {
        // Prepaid cancellation with refund actually issued (direct or credit)
        const undeliveredCount = timelineDetails.filter((d: any) => d && d.status === 0).length;
        await dispatchNotification('cancel_prepaid_approved', shop, {
          subscriptionId: bundleOrderId,
          customerData: {
            email: bundleDetails.customerEmail,
            name: bundleDetails.customer,
            firstName: bundleDetails.customer?.split(' ')[0],
          },
          cancelData: {
            refundAmount,
            refundMethod: refundMethod === "credit" ? "store_credit" : "original",
            undeliveredCount,
            currency: shopCurrency || "USD",
          },
          subscriptionType: 'bundle',
        });
      } else {
        // PAYG, refund-skipped, or merchant chose plain Cancel on prepaid
        await dispatchNotification('cancel_payg_confirm', shop, {
          subscriptionId: bundleOrderId,
          customerData: {
            email: bundleDetails.customerEmail || "",
            name: bundleDetails.customer || "Customer",
            firstName: bundleDetails.customer?.split(' ')[0] || "Customer",
          },
          cancelData: {
            planName: bundleDetails.bundleCode || "Bundle Subscription",
            actor: 'merchant',
          },
          subscriptionType: 'bundle',
        });
      }
    } catch (emailError) {
      console.error(`⚠️ Failed to send cancel email (non-blocking):`, emailError);
    }

    const refundCurrency = shopCurrency || "USD";
    const message = refundActuallyHappened
      ? refundMethod === "direct"
        ? `Bundle subscription cancelled and refund of ${refundCurrency} ${refundAmount} processed successfully!`
        : `Bundle subscription cancelled and store credit of ${refundCurrency} ${refundAmount} issued successfully!`
      : refundSkipped
        ? "Bundle subscription cancelled. Direct refund could not be processed because the parent order is no longer refundable."
        : "Bundle subscription cancelled successfully!";

    return json({ success: true, message, refundAmount });
  } catch (error) {
    console.error("❌ Bundle cancellation failed:", error);
    return json({ success: false, error: error.message }, { status: 500 });
  }
}

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function BundleOrderDetails() {
  const {
    bundleDetails,
    bundle,
    bundleProducts,
    planOption,
    timelineDetails,
    isSubscription,
    shopCurrency,
    paymentSummary,
    shop
  } = useLoaderData();

  const fetcher = useFetcher();
  const navigate = useNavigate();

  // Check if subscription is completed (all deliveries fulfilled)
  const isSubscriptionCompleted = isSubscription &&
    paymentSummary.pendingOrders === 0 &&
    paymentSummary.completedOrders > 0 &&
    bundleDetails.status !== "cancelled";

  // State for modals
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showPauseModal, setShowPauseModal] = useState(false);
  const [isProcessingCancel, setIsProcessingCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [dismissedBanner, setDismissedBanner] = useState(false);

  // Reset dismissed banner on new submission
  useEffect(() => {
    if (fetcher.state === "submitting") {
      setDismissedBanner(false);
    }
  }, [fetcher.state]);

  // State for resume modal
  const [showResumeModal, setShowResumeModal] = useState(false);

  // Resume date picker state
  const [resumeDate, setResumeDate] = useState<Date>(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(10, 0, 0, 0);
    return tomorrow;
  });
  const [resumeMonth, setResumeMonth] = useState(new Date().getMonth());
  const [resumeYear, setResumeYear] = useState(new Date().getFullYear());
  const [resumeTime, setResumeTime] = useState("10:00");

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const ordersPerPage = 10;

  // Handle subscription actions
  const handlePauseSubscription = useCallback(() => {
    setShowPauseModal(true);
  }, []);

  const confirmPauseSubscription = useCallback(() => {
    const formData = new FormData();
    formData.append("action", "pauseBundleSubscription");
    fetcher.submit(formData, { method: "post" });
    setShowPauseModal(false);
  }, [fetcher]);

  const handleResumeSubscription = useCallback(() => {
    setShowResumeModal(true);
  }, []);

  // Handle resume date change
  const handleResumeDateChange = useCallback((date: { start: Date; end: Date }) => {
    // Preserve the current time when date changes
    const [hours, minutes] = resumeTime.split(":").map(Number);
    const newDate = new Date(date.start);
    newDate.setHours(hours, minutes, 0, 0);
    setResumeDate(newDate);
  }, [resumeTime]);

  const handleResumeTimeChange = useCallback((value: string) => {
    setResumeTime(value);
    // Update resumeDate with new time
    const [hours, minutes] = value.split(":").map(Number);
    setResumeDate(prev => {
      const newDate = new Date(prev);
      newDate.setHours(hours, minutes, 0, 0);
      return newDate;
    });
  }, []);

  const handleResumeMonthChange = useCallback((month: number, year: number) => {
    setResumeMonth(month);
    setResumeYear(year);
  }, []);

  // Confirm resume subscription
  const confirmResumeSubscription = useCallback(() => {
    const formData = new FormData();
    formData.append("action", "resumeBundleSubscription");
    formData.append("resumeDate", resumeDate.toISOString());
    // Pass frequency from already-loaded plan option
    if (planOption?.planFreq) {
      formData.append("frequencyValue", planOption.planFreq.value.toString());
      formData.append("frequencyUnit", planOption.planFreq.unit);
    }
    fetcher.submit(formData, { method: "post" });
    setShowResumeModal(false);
  }, [fetcher, resumeDate, planOption]);

  const handleCancelSubscription = useCallback(() => {
    setShowCancelModal(true);
  }, []);

  const handleCancelBundleSubscription = useCallback(async (
    refundMethod?: "direct" | "credit",
  ) => {
    try {
      setIsProcessingCancel(true);

      // Use paymentSummary data to determine refund amount
      const refundAmount = paymentSummary?.pending || 0;
      const subscriptionType =
        paymentSummary?.subscriptionType === "Prepaid"
          ? "prepaid"
          : "pay_as_you_go";

      console.log(
        `🔄 Cancelling ${subscriptionType} bundle subscription, refund amount: ${paymentSummary?.currencyCode || ""} ${refundAmount}, method: ${refundMethod || "none"}`,
      );

      // Build form data
      const formData = new FormData();
      formData.append("action", "cancelBundleSubscription");
      formData.append("bundleOrderId", bundleDetails.id.toString());
      formData.append("refundAmount", refundAmount.toString());
      formData.append("subscriptionType", subscriptionType);
      formData.append("shopCurrency", paymentSummary?.currencyCode || "USD");
      formData.append(
        "cancelReason",
        cancelReason || "Bundle subscription cancelled by customer",
      );

      // Only add refund method for prepaid with amount > 0
      if (subscriptionType === "prepaid" && refundAmount > 0 && refundMethod) {
        formData.append("refundMethod", refundMethod);
      }

      fetcher.submit(formData, { method: "post" });
    } catch (error) {
      console.error("Error cancelling bundle subscription:", error);
      alert(`Failed to cancel bundle subscription: ${error.message}`);
    } finally {
      setIsProcessingCancel(false);
      setShowCancelModal(false);
    }
  }, [bundleDetails, paymentSummary, cancelReason, fetcher]);

  // Determine products to display (for mix-and-match, only show selected products)
  const displayProducts = useMemo(() => {
    if (bundle.bundle_type === "mix_and_match" && bundleDetails.selected_products) {
      // selected_products is object format: { "variantId": quantity }
      const selectedMap = bundleDetails.selected_products as Record<string, number>;
      return bundleProducts
        .filter(p => selectedMap[p.productVariantId] > 0)
        .map(p => ({ ...p, quantity: selectedMap[p.productVariantId] || p.quantity || 1 }));
    }
    return bundleProducts;
  }, [bundle.bundle_type, bundleDetails.selected_products, bundleProducts]);

  // Pagination calculations
  const validOrders = timelineDetails.filter(order => order !== null);
  const totalOrders = validOrders.length;
  const totalPages = Math.ceil(totalOrders / ordersPerPage);
  const startIndex = (currentPage - 1) * ordersPerPage;
  const endIndex = startIndex + ordersPerPage;
  const paginatedOrders = validOrders.slice(startIndex, endIndex);

  const handlePageChange = useCallback((newPage: number) => {
    setCurrentPage(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Prepare DataTable rows
  const tableRows = useMemo(() => {
    return paginatedOrders.map((order, idx) => {
      const actualIndex = startIndex + idx + 1;
      const displayNumber = order.deliveryNumber || actualIndex;
      const statusInfo = OrderUtils.getOrderStatus(order, bundleDetails);

      const shopifyOrderId = order.orderNumber || order.shopify_order_id;

      const handleOrderClick = () => {
        const orderUrl = `https://${shop}/admin/orders/${shopifyOrderId.split("/").pop()}`;
        try {
          if (window.parent && window.parent !== window) {
            window.parent.location.href = orderUrl;
          } else {
            window.location.href = orderUrl;
          }
        } catch (error) {
          console.error("Order redirect failed:", error);
          window.open(orderUrl, "_blank");
        }
      };

      let orderDisplay;
      if (order.status === 1 && order.orderName && shopifyOrderId) {
        orderDisplay = (
          <button
            key={`order-${actualIndex}`}
            onClick={handleOrderClick}
            style={{
              background: "none",
              border: "none",
              color: "#1976d2",
              textDecoration: "underline",
              cursor: "pointer",
              padding: 0,
              font: "inherit",
            }}
          >
            {order.orderName}
          </button>
        );
      } else {
        orderDisplay = `#${displayNumber}`;
      }

      return [
        orderDisplay,
        `${shopCurrency} ${order.totalAmount?.toFixed(2) || '0.00'}`,
        `${order.products?.length || 0} items`,
        new Date(order.datetime).toLocaleString(),
        <Badge key={`status-${actualIndex}`} tone={statusInfo.tone}>{statusInfo.badge}</Badge>,
        <Button key={`actions-${actualIndex}`} size="slim" onClick={() => navigate(`/app/timeline-order-v3/bundle/${bundleDetails.id}/${actualIndex}`)}>
          View
        </Button>
      ];
    });
  }, [paginatedOrders, startIndex, shopCurrency, bundleDetails]);

  // Status badge
  const getStatusBadge = () => {
    if (!isSubscription) {
      return <Badge tone="info">One-Time Purchase</Badge>;
    }
    switch (bundleDetails.status) {
      case 'active':
        return <Badge tone="success">Active</Badge>;
      case 'paused':
        return <Badge tone="warning">Paused</Badge>;
      case 'cancelled':
        return <Badge tone="critical">Cancelled</Badge>;
      case 'completed':
        return <Badge tone="info">Completed</Badge>;
      default:
        return <Badge>{bundleDetails.status}</Badge>;
    }
  };

  return (
    <Page
      title={`Bundle ${bundleDetails.bundleCode || `#${bundleDetails.id}`}`}
      subtitle={!isSubscription ? "View one-time bundle order" : "Manage bundle details and delivery timeline"}
      backAction={{
        content: "← Purchase Contracts",
        url: "/app/purchase-contracts",
      }}
      primaryAction={
        isSubscription
          ? {
              content: "Cancel Subscription",
              destructive: true,
              disabled: bundleDetails.status === "cancelled" || isSubscriptionCompleted || fetcher.state !== "idle",
              onAction: () => setShowCancelModal(true),
            }
          : undefined
      }
      secondaryActions={
        isSubscription
          ? [
              {
                content:
                  bundleDetails.status === "paused"
                    ? "Resume Subscription"
                    : "Pause Subscription",
                disabled: bundleDetails.status === "cancelled" || isSubscriptionCompleted || fetcher.state !== "idle",
                loading: fetcher.state !== "idle",
                onAction: () => {
                  if (bundleDetails.status === "paused") {
                    handleResumeSubscription();
                  } else {
                    handlePauseSubscription();
                  }
                },
              },
            ]
          : []
      }
    >
      <BlockStack gap="400">
        {/* Success/Error/Warning Banners */}
        {!dismissedBanner && fetcher.data?.success && (
          <Banner
            title="Success"
            tone="success"
            onDismiss={() => setDismissedBanner(true)}
          >
            {fetcher.data.message}
          </Banner>
        )}
        {!dismissedBanner && fetcher.data?.error && (
          <Banner
            title="Error"
            tone="critical"
            onDismiss={() => setDismissedBanner(true)}
          >
            {fetcher.data.error}
          </Banner>
        )}
        {fetcher.data?.warnings?.length > 0 && (
          <Banner title="Warnings" tone="warning">
            <ul>
              {fetcher.data.warnings.map((w: string, i: number) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </Banner>
        )}

        {/* Paused Subscription Banner */}
        {isSubscription && bundleDetails.status === "paused" && (
          <Banner title="Subscription Paused" tone="warning">
            This subscription is paused. All pending deliveries have been stopped. Click "Resume Subscription" to restart deliveries.
          </Banner>
        )}

        {/* Cancelled Subscription Banner */}
        {isSubscription && bundleDetails.status === "cancelled" && (
          <Banner title="Subscription Cancelled" tone="critical">
            This subscription has been cancelled. No future deliveries will be processed and all scheduled jobs have been removed.
          </Banner>
        )}

        {/* Completed Subscription Banner */}
        {isSubscriptionCompleted && (
          <Banner title="Subscription Completed" tone="success">
            This subscription has been completed. All {paymentSummary.completedOrders} deliveries
            have been fulfilled successfully.
          </Banner>
        )}

        {/* Cancellation Request Banner */}
        {isSubscription &&
          bundleDetails.cancellation_requested_at &&
          bundleDetails.status !== "cancelled" && (
            <Banner title="Cancellation Request Pending" tone="attention">
              <BlockStack gap="200">
                <Text>
                  Customer requested cancellation on{" "}
                  {new Date(
                    bundleDetails.cancellation_requested_at,
                  ).toLocaleDateString()}
                  .
                </Text>
                {bundleDetails.cancellation_reason && (
                  <Text>
                    <strong>Reason:</strong> {bundleDetails.cancellation_reason}
                  </Text>
                )}
                <Text variant="bodySm" tone="subdued">
                  Review and process this request using the Cancel button below.
                </Text>
              </BlockStack>
            </Banner>
          )}

        {/* Two-Column Layout */}
        <Layout>
          {/* PRIMARY COLUMN - Main Content */}
          <Layout.Section>
            <BlockStack gap="400">
              {/* Bundle Details */}
              <Card>
                <BlockStack gap="400">
                  <Text variant="headingMd" as="h2">
                    Bundle Details
                  </Text>

                  <InlineGrid columns={2} gap="400">
                    {bundleDetails.bundleCode && (
                      <div>
                        <Text variant="bodySm" color="subdued">
                          Bundle Code
                        </Text>
                        <Text variant="bodyMd" fontWeight="medium">
                          {bundleDetails.bundleCode}
                        </Text>
                      </div>
                    )}

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Bundle Name
                      </Text>
                      <Text variant="bodyMd" fontWeight="medium">
                        {bundle.title}
                      </Text>
                    </div>

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Bundle Type
                      </Text>
                      <Text variant="bodyMd">
                        {bundle.bundle_type === 'fixed' ? 'Fixed Bundle' : 'Build Your Box'}
                      </Text>
                    </div>

                    {planOption && (
                      <>
                        <div>
                          <Text variant="bodySm" color="subdued">
                            Plan Option
                          </Text>
                          <Text variant="bodyMd">{planOption.title}</Text>
                        </div>
                        <div>
                          <Text variant="bodySm" color="subdued">
                            Frequency
                          </Text>
                          <Text variant="bodyMd">
                            Every {planOption.planFreq?.value} {planOption.planFreq?.unit}
                          </Text>
                        </div>
                      </>
                    )}

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Status
                      </Text>
                      {getStatusBadge()}
                    </div>
                  </InlineGrid>

                  {/* Bundle Products (Nested Card) */}
                  <Card>
                    <BlockStack gap="300">
                      <Text variant="headingSm" fontWeight="semibold">
                        Bundle Products ({displayProducts.length} items)
                      </Text>
                      <InlineStack gap="300" wrap={true} blockAlign="start">
                        {displayProducts.map((product, index) => (
                          <Box
                            key={index}
                            padding="300"
                            background="bg-surface-secondary"
                            borderRadius="200"
                            minWidth="180px"
                          >
                            <BlockStack gap="200" align="center">
                              <Thumbnail
                                source={product.productImage || ""}
                                alt={product.productTitle || "Product"}
                                size="large"
                              />
                              <BlockStack gap="100">
                                <Text variant="bodyMd" fontWeight="semibold" alignment="center">
                                  {product.productTitle}
                                </Text>
                                <Text variant="bodySm" color="subdued" alignment="center">
                                  Qty: {product.quantity || 1}
                                </Text>
                              </BlockStack>
                            </BlockStack>
                          </Box>
                        ))}
                      </InlineStack>
                    </BlockStack>
                  </Card>
                </BlockStack>
              </Card>

              {/* Delivery Timeline */}
              {isSubscription && totalOrders > 0 ? (
                <Card>
                  <BlockStack gap="400">
                    <InlineStack align="space-between">
                      <Text variant="headingMd" as="h2">
                        Delivery Timeline
                      </Text>
                      <Badge tone="info">{totalOrders} total deliveries</Badge>
                    </InlineStack>

                    <DataTable
                      columnContentTypes={[
                        "text",
                        "text",
                        "text",
                        "text",
                        "text",
                        "text",
                      ]}
                      headings={[
                        "Delivery #",
                        "Price",
                        "Products",
                        "Delivery Date & Time",
                        "Status",
                        "Actions",
                      ]}
                      rows={tableRows}
                      footerContent={
                        totalPages > 1
                          ? `Page ${currentPage} of ${totalPages} • ${totalOrders} total deliveries`
                          : `${totalOrders} total deliver${totalOrders !== 1 ? "ies" : "y"}`
                      }
                    />

                    {/* Pagination */}
                    {totalPages > 1 && (
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "center",
                          paddingTop: "16px",
                        }}
                      >
                        <Pagination
                          hasPrevious={currentPage > 1}
                          onPrevious={() => handlePageChange(currentPage - 1)}
                          hasNext={currentPage < totalPages}
                          onNext={() => handlePageChange(currentPage + 1)}
                          label={`Page ${currentPage} of ${totalPages}`}
                        />
                      </div>
                    )}
                  </BlockStack>
                </Card>
              ) : !isSubscription && totalOrders > 0 ? (
                <Card>
                  <BlockStack gap="400">
                    <Text variant="headingMd" as="h2">
                      Order Details
                    </Text>
                    <DataTable
                      columnContentTypes={[
                        "text",
                        "text",
                        "text",
                        "text",
                        "text",
                        "text",
                      ]}
                      headings={[
                        "Order #",
                        "Price",
                        "Products",
                        "Order Date",
                        "Status",
                        "Actions",
                      ]}
                      rows={tableRows}
                      footerContent="One-time purchase"
                    />
                  </BlockStack>
                </Card>
              ) : !isSubscription ? (
                <Card>
                  <Box padding="400">
                    <InlineStack gap="200" align="center">
                      <Text variant="bodyMd">
                        This is a one-time bundle purchase. No recurring deliveries scheduled.
                      </Text>
                    </InlineStack>
                  </Box>
                </Card>
              ) : null}
            </BlockStack>
          </Layout.Section>

          {/* SECONDARY COLUMN - Supporting Information */}
          <Layout.Section variant="oneThird">
            <div style={{ position: "sticky", top: "16px" }}>
              <BlockStack gap="400">
                {/* Customer Information */}
                <Card>
                  <BlockStack gap="300">
                    <Text variant="headingMd">Customer</Text>

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Name
                      </Text>
                      <Text variant="bodyMd" fontWeight="semibold">
                        {bundleDetails.customer}
                      </Text>
                    </div>

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Email
                      </Text>
                      <Text variant="bodyMd">{bundleDetails.customerEmail}</Text>
                    </div>

                    {bundleDetails.shopify_customer_id && (
                      <Button
                        url={`shopify:admin/customers/${bundleDetails.shopify_customer_id}`}
                        fullWidth
                      >
                        View Customer
                      </Button>
                    )}
                  </BlockStack>
                </Card>

                {/* Shipping Address */}
                {bundleDetails.shipping_address_line1 && (
                  <Card>
                    <BlockStack gap="300">
                      <Text variant="headingMd">Shipping Address</Text>
                      <div>
                        <Text variant="bodyMd">{bundleDetails.shipping_address_line1}</Text>
                        {bundleDetails.shipping_address_line2 && (
                          <Text variant="bodyMd">{bundleDetails.shipping_address_line2}</Text>
                        )}
                        <Text variant="bodyMd">
                          {bundleDetails.shipping_city}, {bundleDetails.shipping_state}{" "}
                          {bundleDetails.shipping_postal_code}
                        </Text>
                        <Text variant="bodyMd">{bundleDetails.shipping_country}</Text>
                        {bundleDetails.shipping_phone && (
                          <Text variant="bodyMd">Phone: {bundleDetails.shipping_phone}</Text>
                        )}
                      </div>
                    </BlockStack>
                  </Card>
                )}

                {/* Payment Summary Card */}
                {isSubscription && paymentSummary && (
                  <Card>
                    <BlockStack gap="400">
                      <Text variant="headingMd">Payment Summary</Text>

                      {/* Subscription Type Info */}
                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodySm" tone="subdued">
                          Subscription Type
                        </Text>
                        <Badge tone={paymentSummary.subscriptionType === "Prepaid" ? "info" : "attention"}>
                          {paymentSummary.subscriptionType}
                        </Badge>
                      </InlineStack>

                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodySm" tone="subdued">
                          Order Progress
                        </Text>
                        <Text variant="bodyMd">
                          {paymentSummary.completedOrders} / {paymentSummary.totalOrders}
                          {paymentSummary.pendingOrders > 0 && (
                            <Text as="span" tone="subdued">
                              {" "}({paymentSummary.pendingOrders} pending)
                            </Text>
                          )}
                        </Text>
                      </InlineStack>

                      <Divider />

                      {/* Total Subscription Value Section */}
                      <Text variant="headingSm" fontWeight="semibold">
                        Total Subscription Value
                      </Text>

                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodySm">Subtotal</Text>
                        <Text variant="bodyMd">
                          {shopCurrency}{" "}
                          {paymentSummary.subtotal?.toFixed(2)}
                        </Text>
                      </InlineStack>

                      {paymentSummary.bundleDiscount > 0 && (
                        <InlineStack gap="200" align="space-between">
                          <Text variant="bodySm" tone="success">
                            {paymentSummary.bundleDiscountLabel || "Bundle Discount"}
                          </Text>
                          <Text variant="bodyMd" tone="success">
                            -{shopCurrency}{" "}
                            {paymentSummary.bundleDiscount?.toFixed(2)}
                          </Text>
                        </InlineStack>
                      )}

                      {paymentSummary.planDiscount > 0 && (
                        <InlineStack gap="200" align="space-between">
                          <Text variant="bodySm" tone="success">
                            Discount ({paymentSummary.planDiscountPercentage}%)
                          </Text>
                          <Text variant="bodyMd" tone="success">
                            -{shopCurrency}{" "}
                            {paymentSummary.planDiscount?.toFixed(2)}
                          </Text>
                        </InlineStack>
                      )}

                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodySm">Taxes</Text>
                        <Text variant="bodyMd">
                          {shopCurrency}{" "}
                          {paymentSummary.taxes?.toFixed(2)}
                        </Text>
                      </InlineStack>

                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodySm">Shipping</Text>
                        <Text variant="bodyMd">
                          {shopCurrency}{" "}
                          {paymentSummary.shipping?.toFixed(2)}
                        </Text>
                      </InlineStack>

                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodyMd" fontWeight="bold">
                          Total
                        </Text>
                        <Text variant="bodyMd" fontWeight="bold">
                          {shopCurrency}{" "}
                          {paymentSummary.total?.toFixed(2)}
                        </Text>
                      </InlineStack>

                      <Divider />

                      {/* Total Paid Value Section */}
                      <Text variant="headingSm" fontWeight="semibold">
                        Total Paid Value
                      </Text>

                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodySm">Paid</Text>
                        <Text variant="bodyMd" tone="success">
                          {shopCurrency}{" "}
                          {paymentSummary.paid?.toFixed(2)}
                        </Text>
                      </InlineStack>

                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodySm">Remaining</Text>
                        <Text
                          variant="bodyMd"
                          tone={paymentSummary.pending > 0 ? "critical" : "subdued"}
                        >
                          {shopCurrency}{" "}
                          {paymentSummary.pending?.toFixed(2)}
                        </Text>
                      </InlineStack>
                    </BlockStack>
                  </Card>
                )}

                {/* One-Time Bundle Order Total */}
                {!isSubscription && timelineDetails[1] && (
                  <Card>
                    <BlockStack gap="300">
                      <Text variant="headingMd">Order Total</Text>
                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodySm" tone="subdued">Subtotal</Text>
                        <Text variant="bodyMd">
                          {shopCurrency} {(timelineDetails[1].subtotalAmount || 0).toFixed(2)}
                        </Text>
                      </InlineStack>
                      {(timelineDetails[1].taxAmount || 0) > 0 && (
                        <InlineStack gap="200" align="space-between">
                          <Text variant="bodySm" tone="subdued">Tax</Text>
                          <Text variant="bodyMd">
                            {shopCurrency} {(timelineDetails[1].taxAmount || 0).toFixed(2)}
                          </Text>
                        </InlineStack>
                      )}
                      {(timelineDetails[1].shippingCost || 0) > 0 && (
                        <InlineStack gap="200" align="space-between">
                          <Text variant="bodySm" tone="subdued">Shipping</Text>
                          <Text variant="bodyMd">
                            {shopCurrency} {(timelineDetails[1].shippingCost || 0).toFixed(2)}
                          </Text>
                        </InlineStack>
                      )}
                      <Divider />
                      <InlineStack gap="200" align="space-between">
                        <Text variant="bodyMd" fontWeight="bold">Total</Text>
                        <Text variant="bodyMd" fontWeight="bold">
                          {shopCurrency} {(timelineDetails[1].totalAmount || 0).toFixed(2)}
                        </Text>
                      </InlineStack>
                    </BlockStack>
                  </Card>
                )}
              </BlockStack>
            </div>
          </Layout.Section>
        </Layout>
      </BlockStack>

      {/* Pause Bundle Subscription Modal */}
      <Modal
        open={showPauseModal}
        onClose={() => setShowPauseModal(false)}
        title="Pause Bundle Subscription"
        primaryAction={{
          content: "Pause Subscription",
          onAction: confirmPauseSubscription,
          loading: fetcher.state !== "idle",
        }}
        secondaryActions={[
          {
            content: "Cancel",
            onAction: () => setShowPauseModal(false),
          },
        ]}
      >
        <Modal.Section>
          <Text variant="bodyMd">
            Are you sure you want to pause this bundle subscription? All scheduled deliveries will be put on hold until you resume.
          </Text>
        </Modal.Section>
      </Modal>

      {/* Resume Bundle Subscription Modal */}
      <Modal
        open={showResumeModal}
        onClose={() => setShowResumeModal(false)}
        title="Resume Bundle Subscription"
        primaryAction={{
          content: "Resume Subscription",
          onAction: confirmResumeSubscription,
        }}
        secondaryActions={[
          {
            content: "Cancel",
            onAction: () => setShowResumeModal(false),
          },
        ]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            <Text variant="bodyMd">
              This will resume the bundle subscription and reschedule all pending
              deliveries starting from the selected date.
            </Text>
            <Box>
              <Text variant="bodyMd" fontWeight="semibold">
                Select New Start Date & Time
              </Text>
              <Text variant="bodySm" color="subdued">
                All pending deliveries will be rescheduled from this date
                {planOption?.planFreq && (
                  <> (every {planOption.planFreq.value} {planOption.planFreq.unit})</>
                )}
              </Text>
              <Box paddingBlockStart="200">
                <DatePicker
                  month={resumeMonth}
                  year={resumeYear}
                  selected={resumeDate}
                  onMonthChange={handleResumeMonthChange}
                  onChange={handleResumeDateChange}
                  disableDatesBefore={new Date()}
                  allowRange={false}
                />
              </Box>
              <Box paddingBlockStart="300">
                <TextField
                  label="Time"
                  type="time"
                  value={resumeTime}
                  onChange={handleResumeTimeChange}
                  autoComplete="off"
                />
              </Box>
            </Box>
            <Banner tone="info">
              <Text variant="bodyMd">
                Selected: {resumeDate.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} at {resumeTime}
              </Text>
            </Banner>
          </BlockStack>
        </Modal.Section>
      </Modal>

      {/* Cancel Bundle Subscription Modal */}
      {(() => {
        const isPrepaidWithPending =
          paymentSummary?.subscriptionType === "Prepaid" &&
          (paymentSummary?.pending || 0) > 0;
        const directRefundAvailable =
          isPrepaidWithPending &&
          (paymentSummary?.parentOrderRefundable || 0) >= (paymentSummary?.pending || 0);

        return (
        <Modal
          open={showCancelModal}
          onClose={() => setShowCancelModal(false)}
          title="Cancel Bundle Subscription"
          primaryAction={
            directRefundAvailable
              ? {
                  content: "Direct Refund",
                  destructive: true,
                  onAction: () => handleCancelBundleSubscription("direct"),
                  loading: isProcessingCancel,
                }
              : {
                  content: "Cancel Subscription",
                  destructive: true,
                  onAction: () => handleCancelBundleSubscription(),
                  loading: isProcessingCancel,
                }
          }
          secondaryActions={
            directRefundAvailable
              ? [
                  {
                    content: "Issue Store Credit",
                    destructive: true,
                    onAction: () => handleCancelBundleSubscription("credit"),
                  },
                  {
                    content: "Keep Subscription",
                    onAction: () => setShowCancelModal(false),
                  },
                ]
              : isPrepaidWithPending
                ? [
                    {
                      content: "Issue Store Credit",
                      destructive: true,
                      onAction: () => handleCancelBundleSubscription("credit"),
                    },
                    {
                      content: "Keep Subscription",
                      onAction: () => setShowCancelModal(false),
                    },
                  ]
                : [
                    {
                      content: "Keep Subscription",
                      onAction: () => setShowCancelModal(false),
                    },
                  ]
          }
        >
          <Modal.Section>
            <BlockStack gap="400">
              {isPrepaidWithPending ? (
                <>
                  <Text variant="bodyMd">
                    You are about to cancel this bundle subscription. There are {paymentSummary?.pendingOrders || 0} pending deliveries.
                  </Text>
                  <Text variant="bodyMd" fontWeight="bold">
                    Refund Amount: {paymentSummary?.currencyCode} {paymentSummary?.pending?.toFixed(2) || "0.00"}
                  </Text>
                  {!directRefundAvailable && (
                    <Banner tone="warning">
                      <Text variant="bodyMd">
                        <strong>Direct refund unavailable.</strong> The parent
                        order has been cancelled or fully refunded in Shopify, so
                        the original transaction can no longer be refunded.
                        <br />
                        <br />
                        If you've already refunded the customer through Shopify,
                        just <strong>Cancel Subscription</strong>. Otherwise
                        issue store credit.
                      </Text>
                    </Banner>
                  )}
                  <Text variant="bodyMd">
                    Choose a refund method:
                  </Text>
                  <ul>
                    {directRefundAvailable && (
                      <li>
                        <Text variant="bodyMd">
                          <strong>Direct Refund:</strong> Refund to original payment method
                        </Text>
                      </li>
                    )}
                    <li>
                      <Text variant="bodyMd">
                        <strong>Store Credit:</strong> Issue store credit for future purchases
                      </Text>
                    </li>
                  </ul>
                </>
              ) : (
                <>
                  <Text variant="bodyMd">
                    You are about to cancel this bundle subscription. This action cannot be undone.
                  </Text>
                  {paymentSummary?.subscriptionType === "Pay As You Go" && (
                    <Text variant="bodyMd">
                      No refund is required for pay-as-you-go subscriptions. Pending deliveries will be cancelled.
                    </Text>
                  )}
                </>
              )}
              <TextField
                label="Cancellation Reason (Optional)"
                value={cancelReason}
                onChange={(value) => setCancelReason(value)}
                multiline={3}
                placeholder="e.g., Customer request, No longer needed, etc."
              />
            </BlockStack>
          </Modal.Section>
        </Modal>
        );
      })()}
    </Page>
  );
}
