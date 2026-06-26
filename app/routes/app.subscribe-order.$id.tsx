// app/routes/app.subscribe-order.$id.tsx - COMPLETE OPTIMIZED VERSION
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { json } from "@remix-run/node";
import {
  useLoaderData,
  useSearchParams,
  useFetcher,
  useNavigate,
  useActionData,
} from "@remix-run/react";
import {
  Page,
  Card,
  DataTable,
  Text,
  InlineStack,
  BlockStack,
  Badge,
  InlineGrid,
  Pagination,
  Box,
  Thumbnail,
  Button,
  ButtonGroup,
  Modal,
  TextField,
  Select,
  Banner,
  DatePicker,
  Spinner,
  Icon,
  Tooltip,
  Divider,
  Layout,
} from "@shopify/polaris";
import {
  AlertCircleIcon,
  CheckCircleIcon,
  InfoIcon,
} from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import {
  subscriptionDetailsTable,
  subscribeTable,
  subscribeProductTable,
  subscribePlanOptionTable,
  customerTable,
} from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { clearSubscriptionJobs } from "../services/queue/job-cleanup";
import {
  getDummyVariantId,
  recalculateFutureDates,
} from "../models/Subscribe.server";
import { dispatchNotification } from "../services/notification-dispatcher.server";

// Removed - not used in this file and causes Vite bundling error

// ==========================================
// UTILITY FUNCTIONS & HELPERS
// ==========================================

class OrderUtils {
  // Unified order display numbering (FIXES SERIAL NUMBER MISMATCH)
  static getOrderDisplayNumber(index, startFrom = 1) {
    return index + startFrom;
  }

  // Safe date creation and validation (FIXES RESCHEDULE MODAL GLITCHES)
  static createSafeDate(dateInput, fallbackDate = null) {
    try {
      const date = new Date(dateInput);
      if (isNaN(date.getTime())) {
        return fallbackDate ? new Date(fallbackDate) : new Date();
      }
      return new Date(date.getTime()); // Return new instance to prevent mutation
    } catch (error) {
      console.error("Date creation error:", error);
      return fallbackDate ? new Date(fallbackDate) : new Date();
    }
  }

  // Time validation and formatting
  static validateTime(timeString) {
    if (!timeString || !timeString.includes(":")) return false;

    const [hours, minutes] = timeString.split(":");
    const hourNum = parseInt(hours);
    const minuteNum = parseInt(minutes);

    return (
      !isNaN(hourNum) &&
      !isNaN(minuteNum) &&
      hourNum >= 0 &&
      hourNum <= 23 &&
      minuteNum >= 0 &&
      minuteNum <= 59
    );
  }

  // Combine date and time safely
  static combineDateAndTime(date, timeString) {
    if (!OrderUtils.validateTime(timeString)) {
      throw new Error("Invalid time format");
    }

    const [hours, minutes] = timeString.split(":");
    const combinedDate = new Date(date.getTime());
    combinedDate.setHours(parseInt(hours), parseInt(minutes), 0, 0);

    return combinedDate;
  }

  // Order status helpers
  static getOrderStatus(order, subscription = null) {
    if (!order) return { badge: "Unknown", tone: "subdued" };

    // If subscription is cancelled, all orders show as cancelled
    if (subscription?.planStatus === "cancelled") {
      return { badge: "Cancelled", tone: "critical" };
    }

    switch (order.status) {
      case 0:
        // Show "Paused" for pending orders when subscription is paused
        if (subscription?.planStatus === "paused") {
          return { badge: "Paused", tone: "subdued" };
        }
        return { badge: "Scheduled", tone: "info" };
      case 1:
        return { badge: "Completed", tone: "success" };
      case 2:
        return { badge: "Cancelled", tone: "critical" };
      default:
        return { badge: "Unknown", tone: "subdued" };
    }
  }

  static getSwapStatus(order) {
    if (!order?.swap_status) return null;

    switch (order.swap_status) {
      case "completed":
        return { badge: "Swapped", tone: "success" };
      case "pending":
        return { badge: "Swap Pending", tone: "warning" };
      default:
        return null;
    }
  }

}

// ==========================================
// 🔢 UTILITY FUNCTIONS
// ==========================================

// Format shipping address
function formatShippingAddress(subscription) {
  const parts = [
    subscription.shipping_address_line1,
    subscription.shipping_address_line2,
    subscription.shipping_city,
    subscription.shipping_state,
    subscription.shipping_postal_code,
    subscription.shipping_country,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : "No address provided";
}

// LOADER - ENHANCED WITH ALL DATA
// ==========================================

export async function loader({ request, params }) {
  console.log("🔹 LOADER: Fetching Subscription Details for ID", params.id);

  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const subscriptionId = parseInt(params.id, 10);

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
  const shopCurrency = shopData.data?.shop?.currencyCode || "USD";

  if (isNaN(subscriptionId)) {
    throw new Response("Invalid subscription ID", { status: 400 });
  }

  // Get subscription details with shop filter and customer info
  const [subscriptionData] = await db
    .select({
      subscription: subscriptionDetailsTable,
      customer: customerTable,
    })
    .from(subscriptionDetailsTable)
    .leftJoin(
      customerTable,
      eq(
        subscriptionDetailsTable.shopify_customer_id,
        customerTable.shopify_customer_id,
      ),
    )
    .where(
      and(
        eq(subscriptionDetailsTable.id, subscriptionId),
        eq(subscriptionDetailsTable.shop, shop),
      ),
    );

  if (!subscriptionData) {
    throw new Response("Subscription not found", { status: 404 });
  }

  // Merge subscription with customer data
  const subscription = {
    ...subscriptionData.subscription,
    customer_first_name: subscriptionData.customer?.first_name,
    customer_last_name: subscriptionData.customer?.last_name,
  };

  // Get plan details
  const [plan] = await db
    .select()
    .from(subscribeTable)
    .where(eq(subscribeTable.id, subscription.planId));

  console.log("🔍 Loader: Plan data fetched:", {
    planId: plan?.id,
    planTitle: plan?.title,
    planShop: plan?.shop,
    planActive: plan?.active,
  });

  // Get plan products with Shopify data
  const planProducts = await db
    .select()
    .from(subscribeProductTable)
    .where(eq(subscribeProductTable.subscribeId, subscription.planId));

  // Get plan options
  const planOptions = await db
    .select()
    .from(subscribePlanOptionTable)
    .where(eq(subscribePlanOptionTable.subscribeId, subscription.planId));

  // Parse timeline details
  let timelineDetails = [];
  try {
    timelineDetails = JSON.parse(subscription.details || "[]");

    // Enhance with product titles from Shopify (NEW: uses products array)
    if (timelineDetails.length > 0) {
      const uniqueVariantIds = [
        ...new Set(
          timelineDetails
            .filter((entry) => entry && entry.products?.length > 0)
            .flatMap((entry) => entry.products.map((p) => p.variantId))
            .filter(Boolean),
        ),
      ];

      if (uniqueVariantIds.length > 0) {
        const variantQueries = uniqueVariantIds
          .map(
            (variantId, index) => `
          variant${index}: productVariant(id: "${variantId}") {
            id
            product {
              title
            }
          }
        `,
          )
          .join("\n");

        const batchQuery = `#graphql
          query GetVariantTitles {
            ${variantQueries}
          }
        `;

        const response = await admin.graphql(batchQuery);
        const data = await response.json();

        const titleMap = {};
        uniqueVariantIds.forEach((variantId, index) => {
          const variantData = data.data?.[`variant${index}`];
          titleMap[variantId] =
            variantData?.product?.title || "Product Not Found";
        });

        // Update product titles in the products array
        timelineDetails.forEach((entry) => {
          if (entry && entry.products) {
            entry.products.forEach((product) => {
              product.productTitle = titleMap[product.variantId] || product.productTitle || "Unknown Product";
            });
          }
        });
      }
    }
  } catch (error) {
    console.error("Error parsing subscription details:", error);
  }

  // Get actual subscribed product and plan option from timeline
  let subscribedProductDetails = null;
  let subscribedPlanOption = null;

  // Get plan option from already-loaded planOptions using subscription.plan_option_code
  if (subscription.plan_option_code) {
    subscribedPlanOption = planOptions.find(opt => opt.optionCode === subscription.plan_option_code);
    console.log("🔍 subscribedPlanOption:", subscribedPlanOption?.planFreq);
  }

  if (timelineDetails.length > 0) {
    const firstOrder = timelineDetails.find((entry) => entry); // Skip null entries

    // Get the actual subscribed product details from Shopify (NEW: uses products array)
    const firstProductId = firstOrder?.products?.[0]?.productId;
    if (firstProductId) {
      try {
        const productResponse = await admin.graphql(
          `#graphql
          query getSubscribedProductDetails($id: ID!) {
            product(id: $id) {
              id
              title
              description
              images(first: 1) {
                nodes {
                  url
                  altText
                }
              }
              priceRangeV2 {
                minVariantPrice {
                  amount
                  currencyCode
                }
              }
            }
          }
        `,
          {
            variables: { id: firstProductId },
          },
        );

        const productJson = await productResponse.json();
        subscribedProductDetails = productJson.data?.product;

        console.log("🔍 Found subscribed product details:", {
          productTitle: subscribedProductDetails?.title,
          productId: subscribedProductDetails?.id,
        });
      } catch (error) {
        console.error("Error fetching subscribed product details:", error);
      }
    }
  }

  // Calculate payment summary from timeline data
  // Determine if subscription is prepaid or pay-as-you-go from timeline details
  const firstOrder = timelineDetails.find((entry) => entry);
  const isPrepaid = firstOrder?.payment_method === "prepaid";

  // For prepaid subscriptions, check whether the parent order can still be
  // refunded directly (merchant may have cancelled/refunded it on Shopify side).
  let parentOrderRefundable = 0;
  if (isPrepaid && subscription.parent_order_id) {
    try {
      const { getOrderRefundableAmount } = await import("../utils/order-edit-cart");
      const refundable = await getOrderRefundableAmount(admin, String(subscription.parent_order_id));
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

  // Section 1: Calculate subscription value by summing ALL timeline entries
  // Use ORIGINAL prices for subtotal (before discount)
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

  // Calculate total discount from products (originalPrice - price) * quantity
  const subscriptionDiscount = timelineDetails
    .filter((entry) => entry && entry.products)
    .reduce((sum, entry) => {
      const entryDiscount = entry.products.reduce((pSum, product) => {
        const originalPrice = parseFloat(product.originalPrice) || 0;
        const price = parseFloat(product.price) || 0;
        const quantity = parseInt(product.quantity) || 1;
        return pSum + (originalPrice - price) * quantity;
      }, 0);
      return sum + entryDiscount;
    }, 0);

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
  const subscriptionTotal = subscriptionSubtotal - subscriptionDiscount + subscriptionTaxes + subscriptionShipping;

  // Section 2: Calculate Total Paid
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

  const paymentSummary = {
    // Subscription value
    subtotal: subscriptionSubtotal,
    discount: subscriptionDiscount,
    taxes: subscriptionTaxes,
    shipping: subscriptionShipping,
    total: subscriptionTotal,
    // Payment status
    paid: totalPaid,
    pending: isPrepaid
      ? Math.max(0, subscriptionTotal - completedDeliveryValue)  // Prepaid: refundable amount
      : subscriptionTotal - totalPaid,
    // Metadata
    currencyCode: firstOrder?.currency || "USD",
    subscriptionType: isPrepaid ? "Prepaid" : "Pay As You Go",
    completedOrders,
    pendingOrders,
    totalOrders,
    parentOrderRefundable,
  };

  console.log("💰 Payment summary calculated from timeline:", paymentSummary);

  // Fetch freebie product details
  let freebieProductDetails = {};

  if (timelineDetails.length > 0) {
    // Collect all unique freebie variant IDs across all timeline entries
    const allFreebieIds = timelineDetails
      .filter((entry) => entry)
      .flatMap((entry) => entry.freebieIds || [])
      .filter((id, index, array) => array.indexOf(id) === index); // Remove duplicates

    if (allFreebieIds.length > 0) {
      console.log("🔍 Fetching freebie product details for:", allFreebieIds);

      try {
        const variantQueries = allFreebieIds
          .map(
            (variantId, index) => `
          variant${index}: productVariant(id: "${variantId}") {
            id
            title
            price
            product {
              id
              title
              handle
              images(first: 1) {
                nodes {
                  url
                  altText
                }
              }
            }
          }
        `,
          )
          .join("\n");

        const batchQuery = `#graphql
          query GetFreebieDetails {
            ${variantQueries}
          }
        `;

        const response = await admin.graphql(batchQuery);
        const data = await response.json();

        // Create a mapping of variant ID to product details
        allFreebieIds.forEach((variantId, index) => {
          const variantData = data.data?.[`variant${index}`];
          if (variantData) {
            freebieProductDetails[variantId] = {
              id: variantData.product.id,
              variantId: variantData.id,
              title: variantData.product.title,
              variantTitle: variantData.title,
              price: parseFloat(variantData.price || 0),
              image: variantData.product.images?.nodes?.[0]?.url,
              handle: variantData.product.handle,
            };
          }
        });

        console.log(
          "✅ Freebie product details loaded:",
          freebieProductDetails,
        );
      } catch (error) {
        console.error("❌ Error fetching freebie details:", error);
      }
    }
  }

  console.log("✅ Loader completed successfully. Returning data:", {
    subscriptionId: subscription.id,
    planId: plan.id,
    planProductsCount: planProducts.length,
    planOptionsCount: planOptions.length,
    timelineCount: timelineDetails.length,
  });

  return json({
    subscription,
    plan,
    planProducts,
    planOptions,
    subscribedProductDetails,
    subscribedPlanOption,
    timelineDetails,
    paymentSummary,
    freebieProductDetails,
    dummyVariantId: await getDummyVariantId(admin),
    shop,
    shopCurrency,
  });
}

// ==========================================
// ACTION HANDLER - ENHANCED WITH SESSION MANAGEMENT
// ==========================================

export async function action({ request, params }) {
  console.log("🔥 ACTION CALLED with method:", request.method);

  try {
    const { admin, session } = await authenticate.admin(request);

    // Enhanced session validation
    if (!session?.shop || !session?.accessToken) {
      return json(
        {
          success: false,
          error: "Session expired. Please refresh the page and try again.",
          requiresAuth: true,
        },
        { status: 401 },
      );
    }

    const formData = await request.formData();
    const actionType = formData.get("action");
    const subscriptionId = parseInt(params.id, 10);

    console.log("🔥 ACTION TYPE:", actionType);

    switch (actionType) {
      case "pauseSubscription": {
        try {
          console.log(`🔄 Pausing subscription ${subscriptionId}`);

          // Get subscription details
          const [subscription] = await db
            .select()
            .from(subscriptionDetailsTable)
            .where(
              and(
                eq(subscriptionDetailsTable.id, subscriptionId),
                eq(subscriptionDetailsTable.shop, session.shop),
              ),
            );

          if (!subscription) {
            return json(
              {
                success: false,
                error: "Subscription not found",
              },
              { status: 404 },
            );
          }

          if (subscription.planStatus === "paused") {
            return json(
              {
                success: false,
                error: "Subscription is already paused",
              },
              { status: 400 },
            );
          }

          // Update subscription status to paused
          await db
            .update(subscriptionDetailsTable)
            .set({ planStatus: "paused" })
            .where(eq(subscriptionDetailsTable.id, subscriptionId));

          // Clear all scheduled jobs for this paused subscription
          console.log(
            "🧹 Clearing scheduled delivery jobs for paused subscription...",
          );
          try {
            await clearSubscriptionJobs(
              session.shop,
              subscription.subscriptionCode || `SUB-${subscriptionId}`,
              subscription.details || "[]",
              "subscription_paused",
            );
            console.log("✅ Successfully cleared scheduled delivery jobs");
          } catch (jobError) {
            console.error("⚠️ Failed to clear scheduled jobs:", jobError);
            // Don't fail the entire pause if job cleanup fails
          }

          console.log("✅ Subscription paused successfully");

          // Send pause confirmation email (non-blocking)
          try {
            const timeline = JSON.parse(subscription.details || "[]");
            const paymentMethod = timeline[1]?.payment_method || "prepaid";
            await dispatchNotification('pause_confirm', session.shop, {
              subscriptionId,
              customerData: {
                email: subscription.customerEmail || "",
                name: subscription.customer || "Customer",
                firstName: subscription.customer?.split(" ")[0] || "Customer",
              },
              pauseData: {
                planName: subscription.subscriptionCode || "Subscription Plan",
                paymentMode: paymentMethod,
                actor: "merchant",
              },
              subscriptionType: 'subscription',
            });
          } catch (emailError) {
            console.error("⚠️ Failed to send pause confirmation email:", emailError);
          }

          return json({
            success: true,
            message: "Subscription paused successfully!",
          });
        } catch (error) {
          console.error("❌ Subscription pause failed:", error);
          return json(
            {
              success: false,
              error: `Failed to pause subscription: ${error.message}`,
            },
            { status: 500 },
          );
        }
        break;
      }

      case "resumeSubscription": {
        try {
          const resumeDateStr = formData.get("resumeDate");
          console.log(`▶️ Resuming subscription ${subscriptionId} with start date: ${resumeDateStr}`);

          // Get subscription details
          const [subscription] = await db
            .select()
            .from(subscriptionDetailsTable)
            .where(
              and(
                eq(subscriptionDetailsTable.id, subscriptionId),
                eq(subscriptionDetailsTable.shop, session.shop),
              ),
            );

          if (!subscription) {
            return json(
              {
                success: false,
                error: "Subscription not found",
              },
              { status: 404 },
            );
          }

          if (subscription.planStatus !== "paused") {
            return json(
              {
                success: false,
                error: "Subscription is not paused",
              },
              { status: 400 },
            );
          }

          // Parse timeline details
          let timelineDetails = JSON.parse(subscription.details || "[]");
          const subscriptionCode =
            subscription.subscriptionCode || `SUB-${subscription.id}`;

          // Get frequency from form data (passed from component which has it from loader)
          const frequencyValue = formData.get("frequencyValue");
          const frequencyUnit = formData.get("frequencyUnit");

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
              .update(subscriptionDetailsTable)
              .set({
                planStatus: "active",
                details: JSON.stringify(timelineDetails)
              })
              .where(eq(subscriptionDetailsTable.id, subscriptionId));
          } else {
            // No resume date provided - just update status (fallback)
            await db
              .update(subscriptionDetailsTable)
              .set({ planStatus: "active" })
              .where(eq(subscriptionDetailsTable.id, subscriptionId));
          }

          // Recreate pending Redis jobs using queue manager
          console.log("🔄 Recreating Redis jobs for pending orders with new dates");

          // Dynamic import to avoid Vite bundling server-only code
          const { scheduleDeliveryJobs, schedulePayAsYouGoEmailJobs } =
            await import("../services/queue/shop-queue-manager");

          try {
            // 1. Reschedule delivery jobs
            const deliveryJobs = await scheduleDeliveryJobs(session.shop, {
              subscriptionId: subscription.id,
              subscriptionCode: subscriptionCode,
              customerEmail: subscription.customerEmail,
              timelineDetails: timelineDetails,
              purchase_option: "subscription",
            });

            console.log(`✅ Rescheduled ${deliveryJobs.length} delivery jobs`);

            // 2. Check if any orders are pay-as-you-go and reschedule email jobs
            const hasPayAsYouGo = timelineDetails.some(
              (order: any) => order && order.payment_method === "pay_as_you_go",
            );

            if (hasPayAsYouGo) {
              console.log("📧 Rescheduling pay-as-you-go email jobs");

              const emailJobs = await schedulePayAsYouGoEmailJobs(
                session.shop,
                {
                  subscriptionId: subscription.id,
                  subscriptionCode: subscriptionCode,
                  customerEmail: subscription.customerEmail,
                  timelineDetails: timelineDetails,
                  purchase_option: "subscription",
                },
              );

              console.log(
                `✅ Rescheduled ${emailJobs.length} pay-as-you-go email jobs`,
              );
            }
          } catch (jobError) {
            console.error("⚠️ Error recreating Redis jobs:", jobError);
            // Continue - subscription is still resumed but jobs might not be scheduled
          }

          console.log("✅ Subscription resumed successfully");

          // Send resume confirmation email (non-blocking)
          try {
            const pendingCount = timelineDetails.filter((d: any) => d && d.status === 0).length;
            await dispatchNotification('reschedule_all_confirm', session.shop, {
              subscriptionId,
              customerData: {
                email: subscription.customerEmail || "",
                name: subscription.customer || "Customer",
                firstName: subscription.customer?.split(" ")[0] || "Customer",
              },
              rescheduleData: {
                deliveryNumber: 0,
                previousDate: originalNextDate,
                newDate: resumeDateStr || "",
                affectedCount: pendingCount,
                planName: subscription.subscriptionCode || "Subscription",
              },
              subscriptionType: 'subscription',
            });
          } catch (emailError) {
            console.error("⚠️ Failed to send resume confirmation email:", emailError);
          }

          return json({
            success: true,
            message: "Subscription resumed successfully with new delivery schedule!",
          });
        } catch (error) {
          console.error("❌ Subscription resume failed:", error);
          return json(
            {
              success: false,
              error: `Failed to resume subscription: ${error.message}`,
            },
            { status: 500 },
          );
        }
        break;
      }

      case "cancelSubscription": {
        const refundAmount = parseFloat(formData.get("refundAmount") || "0");
        const refundMethod = formData.get("refundMethod"); // "direct" or "credit" or null
        const cancelReason = formData.get("cancelReason") || "Customer request";
        const subscriptionType = formData.get("subscriptionType"); // "prepaid" or "pay_as_you_go"

        try {
          console.log(`🚫 Cancelling subscription ${subscriptionId}`);
          console.log(
            `💰 Refund amount: ${refundAmount}, Method: ${refundMethod}, Type: ${subscriptionType}`,
          );

          // Get subscription details
          const [subscription] = await db
            .select()
            .from(subscriptionDetailsTable)
            .where(
              and(
                eq(subscriptionDetailsTable.id, subscriptionId),
                eq(subscriptionDetailsTable.shop, session.shop),
              ),
            );

          if (!subscription) {
            throw new Error("Subscription not found");
          }

          // Parse timeline details to destroy jobs
          const timelineDetails = JSON.parse(subscription.details || "[]");
          const subscriptionCode =
            subscription.subscriptionCode || `SUB-${subscriptionId}`;

          // STEP 1: Process refund (only for prepaid subscriptions with refund amount > 0)
          let refundSkipped = false;
          if (
            subscriptionType === "prepaid" &&
            refundAmount > 0 &&
            refundMethod
          ) {
            console.log(
              `💳 Processing ${refundMethod} refund for prepaid subscription`,
            );

            // Dynamic import - only load when needed (like timeline-order does)
            const { issueStoreCredit, processDirectRefund } = await import(
              "../models/Subscribe.server"
            );

            if (!subscription.parent_order_id) {
              throw new Error(
                "Parent order ID not found - cannot process refund",
              );
            }

            let refundResult;

            if (refundMethod === "direct") {
              // Direct refund to original payment method
              refundResult = await processDirectRefund(
                admin,
                subscription.parent_order_id,
                refundAmount,
                `Subscription cancellation: ${cancelReason}`,
                true, // notify customer
              );
            } else if (refundMethod === "credit") {
              // Issue store credit
              refundResult = await issueStoreCredit(
                admin,
                subscription.shopify_customer_id,
                refundAmount,
                subscription.currency || "USD",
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
              "📧 Pay-as-you-go subscription - no refund needed, will only destroy jobs",
            );
          } else {
            console.log(
              "⚠️ No refund to process (amount: $0 or no refund method)",
            );
          }

          // STEP 2: Update subscription status to cancelled
          await db
            .update(subscriptionDetailsTable)
            .set({
              planStatus: "cancelled",
            })
            .where(eq(subscriptionDetailsTable.id, subscriptionId));

          console.log("✅ Subscription status updated to cancelled");

          // STEP 3: Clear all scheduled jobs for this cancelled subscription
          console.log(
            "🧹 Clearing scheduled delivery jobs for cancelled subscription...",
          );
          try {
            await clearSubscriptionJobs(
              session.shop,
              subscriptionCode,
              JSON.stringify(timelineDetails),
              "subscription_cancelled",
            );
            console.log("✅ Successfully cleared scheduled delivery jobs");
          } catch (jobError) {
            console.error("⚠️ Failed to clear scheduled jobs:", jobError);
            // Don't fail the entire cancellation if job cleanup fails
          }

          const refundCurrency = subscription.currency || "USD";
          const refundActuallyHappened =
            subscriptionType === "prepaid" && refundAmount > 0 && !!refundMethod && !refundSkipped;

          const message = refundActuallyHappened
            ? refundMethod === "direct"
              ? `Subscription cancelled and refund of ${refundCurrency} ${refundAmount} processed successfully!`
              : `Subscription cancelled and store credit of ${refundCurrency} ${refundAmount} issued successfully!`
            : refundSkipped
              ? "Subscription cancelled. Direct refund could not be processed because the parent order is no longer refundable."
              : "Subscription cancelled successfully!";

          // Send cancellation confirmation email (non-blocking)
          try {
            const customerData = {
              email: subscription.customerEmail || "",
              name: subscription.customer || "Customer",
              firstName: subscription.customer?.split(" ")[0] || "Customer",
            };

            if (refundActuallyHappened) {
              // Prepaid cancellation with refund actually issued (direct or credit)
              const undeliveredCount = timelineDetails.filter((d: any) => d && d.status === 0).length;
              await dispatchNotification('cancel_prepaid_approved', session.shop, {
                subscriptionId,
                customerData,
                cancelData: {
                  planName: subscription.subscriptionCode || "Subscription Plan",
                  refundAmount: refundAmount,
                  refundMethod: refundMethod === "direct" ? "original_payment" : "store_credit",
                  undeliveredCount,
                  currency: subscription.currency || "USD",
                  actor: "merchant",
                },
                subscriptionType: 'subscription',
              });
            } else if (
              subscriptionType === "pay_as_you_go" ||
              refundSkipped ||
              (subscriptionType === "prepaid" && !refundMethod)
            ) {
              // PAYG cancellation
              await dispatchNotification('cancel_payg_confirm', session.shop, {
                subscriptionId,
                customerData,
                cancelData: {
                  planName: subscription.subscriptionCode || "Subscription Plan",
                  actor: "merchant",
                },
                subscriptionType: 'subscription',
              });
            }
          } catch (emailError) {
            console.error("⚠️ Failed to send cancellation confirmation email:", emailError);
          }

          return json({
            success: true,
            message: message,
            refundAmount: refundAmount,
          });
        } catch (error) {
          console.error("❌ Subscription cancellation failed:", error);
          return json(
            {
              success: false,
              error: `Failed to cancel subscription: ${error.message}`,
            },
            { status: 500 },
          );
        }
        break;
      }

      case "editCustomerAddress": {
        try {
          console.log(
            `📝 Updating customer address for subscription ${subscriptionId}`,
          );

          // Get address data from form
          const addressData = {
            shipping_address_line1: formData.get("shipping_address_line1"),
            shipping_address_line2:
              formData.get("shipping_address_line2") || null,
            shipping_city: formData.get("shipping_city"),
            shipping_state: formData.get("shipping_state"),
            shipping_postal_code: formData.get("shipping_postal_code"),
            shipping_country: formData.get("shipping_country"),
            shipping_phone: formData.get("shipping_phone") || null,
          };

          // Validate required fields
          if (
            !addressData.shipping_address_line1 ||
            !addressData.shipping_city ||
            !addressData.shipping_state ||
            !addressData.shipping_postal_code ||
            !addressData.shipping_country
          ) {
            return json(
              {
                success: false,
                error: "Missing required address fields",
              },
              { status: 400 },
            );
          }

          // Update address in database
          await db
            .update(subscriptionDetailsTable)
            .set(addressData)
            .where(
              and(
                eq(subscriptionDetailsTable.id, subscriptionId),
                eq(subscriptionDetailsTable.shop, session.shop),
              ),
            );

          console.log("✅ Customer address updated successfully");

          return json({
            success: true,
            message: "Customer address updated successfully!",
          });
        } catch (error) {
          console.error("❌ Address update failed:", error);
          return json(
            {
              success: false,
              error: `Failed to update address: ${error.message}`,
            },
            { status: 500 },
          );
        }
        break;
      }

      default:
        return json(
          {
            success: false,
            error: `Unknown action: ${actionType}`,
          },
          { status: 400 },
        );
    }
  } catch (error) {
    console.error(`Action error:`, error);
    return json(
      {
        success: false,
        error: error.message || "An unexpected error occurred",
        requiresAuth: error.status === 401,
      },
      { status: error.status || 500 },
    );
  }
}

// ==========================================
// MAIN COMPONENT - COMPLETE OPTIMIZED VERSION
// ==========================================

export default function SubscribeOrderDetailsPage() {
  const {
    subscription,
    plan,
    planProducts,
    planOptions,
    subscribedProductDetails,
    subscribedPlanOption,
    timelineDetails,
    paymentSummary,
    freebieProductDetails,
    dummyVariantId,
    shop,
    shopCurrency,
  } = useLoaderData();

  const actionData = useActionData();

  // Check if subscription is completed (all deliveries fulfilled)
  const isSubscriptionCompleted = paymentSummary.pendingOrders === 0 &&
    paymentSummary.completedOrders > 0 &&
    subscription.planStatus !== "cancelled";

  const [searchParams, setSearchParams] = useSearchParams();
  const fetcher = useFetcher();
  const navigate = useNavigate();

  // Fix hydration issues with client-only state
  const [isClient, setIsClient] = useState(false);

  // State management
  const currentPage = parseInt(searchParams.get("page") || "1");
  const ordersPerPage = 10;
  const [loadingStates, setLoadingStates] = useState({});

  // Modal states
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [isProcessingCancel, setIsProcessingCancel] = useState(false);

  const [showPauseModal, setShowPauseModal] = useState(false);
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

  const [showEditAddressModal, setShowEditAddressModal] = useState(false);
  const [addressForm, setAddressForm] = useState({
    shipping_address_line1: subscription.shipping_address_line1 || "",
    shipping_address_line2: subscription.shipping_address_line2 || "",
    shipping_city: subscription.shipping_city || "",
    shipping_state: subscription.shipping_state || "",
    shipping_postal_code: subscription.shipping_postal_code || "",
    shipping_country: subscription.shipping_country || "",
    shipping_phone: subscription.shipping_phone || "",
  });

  // Handle action responses
  useEffect(() => {
    if (actionData?.success && actionData?.message?.includes("cancelled")) {
      // Cancellation was successful, close modal and reset states
      setShowCancelModal(false);
      setIsProcessingCancel(false);
      setCancelReason("");
    }
  }, [actionData]);

  // Handle subscription pause - show modal
  const handlePauseSubscription = () => {
    setShowPauseModal(true);
  };

  // Confirm pause subscription
  const confirmPauseSubscription = async () => {
    try {
      const formData = new FormData();
      formData.append("action", "pauseSubscription");
      formData.append("subscriptionId", subscription.id.toString());

      fetcher.submit(formData, { method: "post" });
      setShowPauseModal(false);
    } catch (error) {
      console.error("Error pausing subscription:", error);
      shopify.toast.show("Failed to pause subscription", {
        duration: 3000,
        isError: true,
      });
    }
  };

  // Handle subscription resume - show modal
  const handleResumeSubscription = () => {
    setShowResumeModal(true);
  };

  // Handle resume date change
  const handleResumeDateChange = (date: { start: Date; end: Date }) => {
    // Preserve the current time when date changes
    const [hours, minutes] = resumeTime.split(":").map(Number);
    const newDate = new Date(date.start);
    newDate.setHours(hours, minutes, 0, 0);
    setResumeDate(newDate);
  };

  const handleResumeTimeChange = (value: string) => {
    setResumeTime(value);
    // Update resumeDate with new time
    const [hours, minutes] = value.split(":").map(Number);
    const newDate = new Date(resumeDate);
    newDate.setHours(hours, minutes, 0, 0);
    setResumeDate(newDate);
  };

  const handleResumeMonthChange = (month: number, year: number) => {
    setResumeMonth(month);
    setResumeYear(year);
  };

  // Confirm resume subscription
  const confirmResumeSubscription = async () => {
    try {
      const formData = new FormData();
      formData.append("action", "resumeSubscription");
      formData.append("subscriptionId", subscription.id.toString());
      formData.append("resumeDate", resumeDate.toISOString());
      console.log("📅 Resume date with time:", resumeDate.toISOString());
      // Pass frequency from already-loaded plan option
      if (subscribedPlanOption?.planFreq) {
        formData.append("frequencyValue", subscribedPlanOption.planFreq.value.toString());
        formData.append("frequencyUnit", subscribedPlanOption.planFreq.unit);
      }

      fetcher.submit(formData, { method: "post" });
      setShowResumeModal(false);
    } catch (error) {
      console.error("Error resuming subscription:", error);
      shopify.toast.show("Failed to resume subscription", {
        duration: 3000,
        isError: true,
      });
    }
  };

  // Handle edit customer address - show modal
  const handleEditAddress = () => {
    // Reset form with current subscription address
    setAddressForm({
      shipping_address_line1: subscription.shipping_address_line1 || "",
      shipping_address_line2: subscription.shipping_address_line2 || "",
      shipping_city: subscription.shipping_city || "",
      shipping_state: subscription.shipping_state || "",
      shipping_postal_code: subscription.shipping_postal_code || "",
      shipping_country: subscription.shipping_country || "",
      shipping_phone: subscription.shipping_phone || "",
    });
    setShowEditAddressModal(true);
  };

  // Confirm edit address
  const confirmEditAddress = async () => {
    try {
      const formData = new FormData();
      formData.append("action", "editCustomerAddress");
      Object.entries(addressForm).forEach(([key, value]) => {
        formData.append(key, value);
      });

      fetcher.submit(formData, { method: "post" });
      setShowEditAddressModal(false);
    } catch (error) {
      console.error("Error updating address:", error);
      shopify.toast.show("Failed to update address", {
        duration: 3000,
        isError: true,
      });
    }
  };

  // Handle subscription cancellation - submit via direct/credit refund method
  const handleCancelSubscription = async (
    refundMethod?: "direct" | "credit",
  ) => {
    try {
      setIsProcessingCancel(true);

      // Use existing paymentSummary data to determine refund amount
      const refundAmount = paymentSummary?.pending || 0;
      const subscriptionType =
        paymentSummary?.subscriptionType === "Prepaid"
          ? "prepaid"
          : "pay_as_you_go";

      console.log(
        `🔄 Cancelling ${subscriptionType} subscription, refund amount: ${paymentSummary?.currencyCode || ""} ${refundAmount}, method: ${refundMethod || "none"}`,
      );

      // Build form data
      const formData = new FormData();
      formData.append("action", "cancelSubscription");
      formData.append("subscriptionId", subscription.id.toString());
      formData.append("refundAmount", refundAmount.toString());
      formData.append("subscriptionType", subscriptionType);
      formData.append(
        "cancelReason",
        cancelReason || "Subscription cancelled by customer",
      );

      // Only add refund method for prepaid with amount > 0
      if (subscriptionType === "prepaid" && refundAmount > 0 && refundMethod) {
        formData.append("refundMethod", refundMethod);
      }

      // Use fetcher to submit the action
      fetcher.submit(formData, { method: "post" });

      // Note: fetcher will handle the response, and we'll use useEffect to monitor it
      // Modal will close when the action completes successfully
    } catch (error) {
      console.error("❌ Error cancelling subscription:", error);
      shopify.toast.show("Failed to cancel subscription. Please try again.", {
        duration: 3000,
        isError: true,
      });
      setIsProcessingCancel(false);
    }
  };

  // Handle fetcher response for subscription cancellation
  useEffect(() => {
    if (fetcher.data && fetcher.state === "idle") {
      const response = fetcher.data;

      if (response.success) {
        // Success: close modal and show success message
        setShowCancelModal(false);
        setIsProcessingCancel(false);

        // Don't automatically reload - it can cause blank screens during async operations
        alert(
          `✅ ${response.message || "Subscription cancelled successfully"}`,
        );
      } else {
        // Error: show error message and reset processing state
        setIsProcessingCancel(false);
        alert(`Failed to cancel subscription: ${response.error}`);
      }
    }
  }, [fetcher.data, fetcher.state]);

  // Fix hydration by ensuring client-side rendering for dynamic content
  useEffect(() => {
    setIsClient(true);
  }, []);

  // Safe date formatting function to prevent hydration issues
  const formatDateSafe = useCallback(
    (dateString) => {
      if (!isClient || !dateString) return "Loading...";
      try {
        return new Date(dateString).toLocaleString();
      } catch (error) {
        return "Invalid Date";
      }
    },
    [isClient],
  );

  const formatDateSimple = useCallback(
    (dateString) => {
      if (!isClient || !dateString) return "Loading...";
      try {
        // Force consistent UTC date display without timezone conversion
        const date = new Date(dateString);
        const utcYear = date.getUTCFullYear();
        const utcMonth = date.getUTCMonth() + 1;
        const utcDay = date.getUTCDate();
        return `${utcMonth}/${utcDay}/${utcYear}`;
      } catch (error) {
        return "Invalid Date";
      }
    },
    [isClient],
  );

  // Pagination logic (filter out null at index 0 - timeline is 1-indexed)
  const validOrders = timelineDetails.filter((entry) => entry);
  const totalOrders = validOrders.length;
  const totalPages = Math.ceil(totalOrders / ordersPerPage);
  const startIndex = (currentPage - 1) * ordersPerPage;
  const endIndex = startIndex + ordersPerPage;
  const paginatedOrders = validOrders.slice(startIndex, endIndex);

  // Check if this is a subscription API order (has fulfillmentOrderLineItemId)
  const isSubscriptionApiOrder = useMemo(() => {
    return (
      timelineDetails.length > 0 &&
      timelineDetails.some((order) => order && order.fulfillmentOrderLineItemId)
    );
  }, [timelineDetails]);

  // Enhanced message handling
  // Page change handler
  const handlePageChange = (page) => {
    setSearchParams({ page: page.toString() });
  };

  // Fetcher response handler
  useEffect(() => {
    if (fetcher.data) {
      const { success, message, error, requiresAuth } = fetcher.data;

      if (requiresAuth) {
        shopify.toast.show(
          "Session expired. Please refresh the page and try again.",
          {
            duration: 5000,
            isError: true,
          },
        );
        return;
      }

      if (success) {
        shopify.toast.show(message || "Action completed successfully", {
          duration: 3000,
        });
      } else if (error) {
        shopify.toast.show(error, {
          duration: 5000,
          isError: true,
        });
      }

      setLoadingStates({});
    }
  }, [fetcher.data]);

  // Prepare table data with enhanced formatting (FIXES SERIAL NUMBER CONSISTENCY)
  const tableRows = useMemo(() => {
    if (!isClient) {
      // Return loading state for SSR
      return paginatedOrders
        .filter((order) => order)
        .map((order, index) => [
          "Loading...",
          "Loading...",
          "Loading...",
          "Loading...",
          "Loading...",
          "Loading...",
        ]);
    }

    return paginatedOrders
      .filter((order) => order)
      .map((order, paginatedIndex) => {
        const orderNumber = order.deliveryNumber || (startIndex + paginatedIndex + 1); // Use deliveryNumber from DB
        const actualIndex = orderNumber; // Timeline index matches deliveryNumber (both are 1-based, timeline[0] is null)
        const status = OrderUtils.getOrderStatus(order, subscription);
        const swapStatus = OrderUtils.getSwapStatus(order);
        const isLoading =
          loadingStates[`reschedule-${actualIndex}`] ||
          loadingStates[`push-${actualIndex}`];

        // For completed orders (status 1), show orderName as clickable link to Shopify order
        const shopifyOrderId = order.orderNumber || order.shopify_order_id;

        const handleOrderClick = () => {
          const orderUrl = `https://${subscription.shop}/admin/orders/${shopifyOrderId.split("/").pop()}`;

          try {
            if (window.parent && window.parent !== window) {
              // We're in an iframe, navigate the parent window
              window.parent.location.href = orderUrl;
            } else {
              // Fallback for non-iframe context
              window.location.href = orderUrl;
            }
          } catch (error) {
            console.error("Order redirect failed:", error);
            // Final fallback - open in new tab if cross-origin restrictions apply
            window.open(orderUrl, "_blank");
          }
        };

        let orderDisplay;

        // Completed order - show Shopify order name as clickable link
        if (order.status === 1 && order.orderName && shopifyOrderId) {
          orderDisplay = (
            <button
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
        }
        // Default: Show order number
        else {
          orderDisplay = orderNumber.toString();
        }

        return [
          orderDisplay,
          `${shopCurrency} ${order.totalAmount?.toFixed(2) || order.products?.[0]?.price?.toFixed(2) || "0.00"}`,
          order.products?.[0]?.quantity || 1,
          formatDateSafe(order.datetime),
          <InlineStack gap="100" key={`status-${actualIndex}`}>
            <Badge tone={status.tone}>{status.badge}</Badge>
            {swapStatus && (
              <Badge tone={swapStatus.tone}>{swapStatus.badge}</Badge>
            )}
          </InlineStack>,
          <InlineStack gap="200" key={`actions-${actualIndex}`}>
            <Tooltip content="View order details">
              <Button
                size="slim"
                onClick={() =>
                  navigate(
                    `/app/timeline-order-v3/subscription/${subscription.id}/${actualIndex}`,
                  )
                }
              >
                View Details
              </Button>
            </Tooltip>
          </InlineStack>,
        ];
      });
  }, [
    paginatedOrders,
    startIndex,
    loadingStates,
    isClient,
    formatDateSafe,
    navigate,
    subscription.id,
  ]);

  if (!subscription) {
    return (
      <Page title="Error">
        <Card>
          <Box padding="400">
            <InlineStack gap="200" align="center">
              <Icon source={AlertCircleIcon} tone="critical" />
              <Text variant="headingMd">Subscription Not Found</Text>
            </InlineStack>
          </Box>
        </Card>
      </Page>
    );
  }

  return (
    <Page
      title={`Subscription ${subscription.subscriptionCode}`}
      subtitle="Manage subscription details and order timeline"
      backAction={{
        content: "← Purchase Contracts",
        url: "/app/purchase-contracts",
      }}
      primaryAction={{
        content: "Cancel Subscription",
        destructive: true,
        disabled: subscription.planStatus === "cancelled" || isSubscriptionCompleted,
        onAction: () => setShowCancelModal(true),
      }}
      secondaryActions={[
        {
          content:
            subscription.planStatus === "paused"
              ? "Resume Subscription"
              : "Pause Subscription",
          disabled: subscription.planStatus === "cancelled" || isSubscriptionCompleted,
          onAction: () => {
            if (subscription.planStatus === "paused") {
              handleResumeSubscription();
            } else {
              handlePauseSubscription();
            }
          },
        },
      ]}
    >
      <BlockStack gap="400">
        {/* Cancellation Request Banner */}
        {subscription.cancellation_requested_at &&
          subscription.planStatus !== "cancelled" && (
            <Banner title="Cancellation Request Pending" tone="attention">
              <BlockStack gap="200">
                <Text>
                  Customer requested cancellation on{" "}
                  {new Date(
                    subscription.cancellation_requested_at,
                  ).toLocaleDateString()}
                  .
                </Text>
                {subscription.cancellation_reason && (
                  <Text>
                    <strong>Reason:</strong> {subscription.cancellation_reason}
                  </Text>
                )}
                <Text>Review the request and take appropriate action.</Text>
              </BlockStack>
            </Banner>
          )}

        {/* Paused Subscription Banner */}
        {subscription.planStatus === "paused" && (
          <Banner title="Subscription Paused" tone="warning">
            This subscription is paused. All pending deliveries have been
            stopped. Click "Resume Subscription" to restart deliveries.
          </Banner>
        )}

        {/* Cancelled Subscription Banner */}
        {subscription.planStatus === "cancelled" && (
          <Banner title="Subscription Cancelled" tone="critical">
            This subscription has been cancelled. No future deliveries will be
            processed and all scheduled jobs have been removed.
          </Banner>
        )}

        {/* Completed Subscription Banner */}
        {isSubscriptionCompleted && (
          <Banner title="Subscription Completed" tone="success">
            This subscription has been completed. All {paymentSummary.completedOrders} deliveries
            have been fulfilled successfully.
          </Banner>
        )}

        {/* Two-Column Layout Following Shopify Details Template */}
        <Layout>
          {/* PRIMARY COLUMN - Main Content */}
          <Layout.Section>
            <BlockStack gap="400">
              {/* Subscription Information */}
              <Card>
                <BlockStack gap="400">
                  <Text variant="headingMd" as="h2">
                    Subscription Details
                  </Text>

                  <InlineGrid columns={2} gap="400">
                    <div>
                      <Text variant="bodySm" color="subdued">
                        Subscription Code
                      </Text>
                      <Text variant="bodyMd" fontWeight="semibold">
                        {subscription.subscriptionCode || `#${subscription.id}`}
                      </Text>
                    </div>

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Plan Name
                      </Text>
                      <Text variant="bodyMd" fontWeight="semibold">
                        {plan?.title || "Unknown Plan"}
                      </Text>
                    </div>

                    {subscribedPlanOption && subscribedPlanOption.planFreq && (
                      <div>
                        <Text variant="bodySm" color="subdued">
                          Delivery Frequency
                        </Text>
                        <Text variant="bodyMd">
                          Every {subscribedPlanOption.planFreq.value}{" "}
                          {subscribedPlanOption.planFreq.unit}
                        </Text>
                      </div>
                    )}

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Total Orders
                      </Text>
                      <Text variant="bodyMd" fontWeight="medium">
                        {totalOrders}
                      </Text>
                    </div>

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Status
                      </Text>
                      <Badge
                        tone={
                          subscription.planStatus === "active"
                            ? "success"
                            : subscription.planStatus === "cancelled"
                              ? "critical"
                              : "subdued"
                        }
                      >
                        {subscription.planStatus === "cancelled"
                          ? "CANCELLED"
                          : subscription.planStatus || "Unknown"}
                      </Badge>
                    </div>
                  </InlineGrid>

                  {/* Subscribed Product Card */}
                  {subscribedProductDetails && (
                    <Card>
                      <InlineStack gap="400" align="start">
                        {subscribedProductDetails?.images?.nodes?.[0] && (
                          <Thumbnail
                            source={
                              subscribedProductDetails.images.nodes[0].url
                            }
                            alt={subscribedProductDetails.title}
                            size="large"
                          />
                        )}
                        <BlockStack gap="200">
                          <Text variant="headingSm" fontWeight="semibold">
                            {subscribedProductDetails.title}
                          </Text>
                          <Text variant="bodyLg" fontWeight="medium">
                            {shopCurrency}{" "}
                            {subscribedProductDetails.priceRangeV2
                              ?.minVariantPrice?.amount || "0.00"}
                          </Text>
                        </BlockStack>
                      </InlineStack>
                    </Card>
                  )}
                </BlockStack>
              </Card>

              {/* Orders Table */}
              <Card>
                <BlockStack gap="400">
                  <InlineStack align="space-between">
                    <Text variant="headingMd" as="h2">
                      Order Timeline
                    </Text>
                    <Badge tone="info">{totalOrders} total orders</Badge>
                  </InlineStack>

                  {timelineDetails.length > 0 ? (
                    <>
                      <DataTable
                        columnContentTypes={[
                          "text",
                          "text",
                          "numeric",
                          "text",
                          "text",
                          "text",
                        ]}
                        headings={[
                          "Order #",
                          "Price",
                          "Quantity",
                          "Delivery Date & Time",
                          "Status",
                          "Actions",
                        ]}
                        rows={tableRows}
                        footerContent={
                          totalPages > 1
                            ? `Page ${currentPage} of ${totalPages} • ${totalOrders} total orders`
                            : `${totalOrders} total order${totalOrders !== 1 ? "s" : ""}`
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
                    </>
                  ) : (
                    <Box padding="400">
                      <InlineStack gap="200" align="center">
                        <Icon source={InfoIcon} tone="subdued" />
                        <Text variant="bodyMd">
                          No orders found for this subscription.
                        </Text>
                      </InlineStack>
                    </Box>
                  )}
                </BlockStack>
              </Card>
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

                    {/* First Name */}
                    {subscription.customer_first_name && (
                      <div>
                        <Text variant="bodySm" color="subdued">
                          First Name
                        </Text>
                        <Text variant="bodyMd" fontWeight="semibold">
                          {subscription.customer_first_name}
                        </Text>
                      </div>
                    )}

                    {/* Last Name */}
                    {subscription.customer_last_name && (
                      <div>
                        <Text variant="bodySm" color="subdued">
                          Last Name
                        </Text>
                        <Text variant="bodyMd" fontWeight="semibold">
                          {subscription.customer_last_name}
                        </Text>
                      </div>
                    )}

                    {/* Full Name (Fallback if first/last not available) */}
                    {!subscription.customer_first_name &&
                      !subscription.customer_last_name && (
                        <div>
                          <Text variant="bodySm" color="subdued">
                            Name
                          </Text>
                          <Text variant="bodyMd" fontWeight="semibold">
                            {subscription.customer}
                          </Text>
                        </div>
                      )}

                    <div>
                      <Text variant="bodySm" color="subdued">
                        Email
                      </Text>
                      <Text variant="bodyMd">{subscription.customerEmail}</Text>
                    </div>

                    {/* View Customer Button */}
                    {subscription?.shopify_customer_id && (
                      <Button
                        url={`shopify:admin/customers/${subscription.shopify_customer_id}`}
                        fullWidth
                      >
                        View Customer
                      </Button>
                    )}
                  </BlockStack>
                </Card>

                {/* Shipping Address */}
                <Card>
                  <BlockStack gap="300">
                    <Text variant="headingMd">Shipping Address</Text>
                    <Text variant="bodyMd">
                      {formatShippingAddress(subscription)}
                    </Text>
                    <Button onClick={handleEditAddress} fullWidth>
                      Edit Address
                    </Button>
                  </BlockStack>
                </Card>

                {/* Payment Summary */}
                <Card>
                  <BlockStack gap="300">
                    <Text variant="headingMd">Payment Summary</Text>

                    {/* Subscription Type */}
                    <div>
                      <Text variant="bodySm" color="subdued">
                        Subscription Type
                      </Text>
                      <Badge
                        tone={
                          paymentSummary.subscriptionType === "Prepaid"
                            ? "info"
                            : "attention"
                        }
                      >
                        {paymentSummary.subscriptionType || "Unknown"}
                      </Badge>
                    </div>

                    <Divider />

                    {/* Order Progress */}
                    <div>
                      <Text variant="bodySm" color="subdued">
                        Order Progress
                      </Text>
                      <InlineStack gap="200" align="start">
                        <Text variant="bodyMd" fontWeight="semibold">
                          {paymentSummary.completedOrders} /{" "}
                          {paymentSummary.totalOrders}
                        </Text>
                        <Text variant="bodySm" tone="subdued">
                          ({paymentSummary.pendingOrders} pending)
                        </Text>
                      </InlineStack>
                    </div>

                    <Divider />

                    {/* Total Subscription Value */}
                    <Text variant="headingSm">Total Subscription Value</Text>

                    <InlineStack align="space-between">
                      <Text variant="bodySm">Subtotal</Text>
                      <Text variant="bodySm">
                        {shopCurrency} {paymentSummary.subtotal.toFixed(2)}
                      </Text>
                    </InlineStack>

                    {paymentSummary.discount > 0 && (
                      <InlineStack align="space-between">
                        <Text variant="bodySm" tone="success">
                          Discount ({((paymentSummary.discount / paymentSummary.subtotal) * 100).toFixed(0)}%)
                        </Text>
                        <Text variant="bodySm" tone="success">
                          -{shopCurrency} {paymentSummary.discount.toFixed(2)}
                        </Text>
                      </InlineStack>
                    )}

                    <InlineStack align="space-between">
                      <Text variant="bodySm">Taxes</Text>
                      <Text variant="bodySm">
                        {shopCurrency} {paymentSummary.taxes.toFixed(2)}
                      </Text>
                    </InlineStack>

                    <InlineStack align="space-between">
                      <Text variant="bodySm">Shipping</Text>
                      <Text variant="bodySm">
                        {shopCurrency} {paymentSummary.shipping.toFixed(2)}
                      </Text>
                    </InlineStack>

                    <InlineStack align="space-between">
                      <Text variant="bodyMd" fontWeight="semibold">
                        Total
                      </Text>
                      <Text variant="bodyMd" fontWeight="bold">
                        {shopCurrency} {paymentSummary.total.toFixed(2)}
                      </Text>
                    </InlineStack>

                    <Divider />

                    {/* Total Paid Value */}
                    <Text variant="headingSm">Total Paid Value</Text>

                    <InlineStack align="space-between">
                      <Text variant="bodySm" tone="success">
                        Paid
                      </Text>
                      <Text variant="bodySm" tone="success">
                        {shopCurrency} {paymentSummary.paid.toFixed(2)}
                      </Text>
                    </InlineStack>

                    <InlineStack align="space-between">
                      <Text
                        variant="bodySm"
                        tone={
                          paymentSummary.pending > 0 ? "critical" : "subdued"
                        }
                      >
                        Remaining
                      </Text>
                      <Text
                        variant="bodySm"
                        tone={
                          paymentSummary.pending > 0 ? "critical" : "subdued"
                        }
                      >
                        {shopCurrency} {paymentSummary.pending.toFixed(2)}
                      </Text>
                    </InlineStack>
                  </BlockStack>
                </Card>
              </BlockStack>
            </div>
          </Layout.Section>
        </Layout>

        {/* Cancel Subscription Modal */}
        {isClient && (() => {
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
            title="Cancel Subscription"
            primaryAction={
              directRefundAvailable
                ? {
                    content: "Direct Refund",
                    destructive: true,
                    onAction: () => handleCancelSubscription("direct"),
                    loading: isProcessingCancel,
                  }
                : {
                    content: "Cancel Subscription",
                    destructive: true,
                    onAction: () => handleCancelSubscription(),
                    loading: isProcessingCancel,
                  }
            }
            secondaryActions={
              directRefundAvailable
                ? [
                    {
                      content: "Issue Store Credit",
                      destructive: true,
                      onAction: () => handleCancelSubscription("credit"),
                      disabled: isProcessingCancel,
                    },
                    {
                      content: "Keep Subscription",
                      onAction: () => setShowCancelModal(false),
                      disabled: isProcessingCancel,
                    },
                  ]
                : isPrepaidWithPending
                  ? [
                      {
                        content: "Issue Store Credit",
                        destructive: true,
                        onAction: () => handleCancelSubscription("credit"),
                        disabled: isProcessingCancel,
                      },
                      {
                        content: "Keep Subscription",
                        onAction: () => setShowCancelModal(false),
                        disabled: isProcessingCancel,
                      },
                    ]
                  : [
                      {
                        content: "Keep Subscription",
                        onAction: () => setShowCancelModal(false),
                        disabled: isProcessingCancel,
                      },
                    ]
            }
          >
            <Modal.Section>
              <BlockStack gap="400">
                <Text variant="bodyMd">
                  {paymentSummary?.subscriptionType === "Prepaid"
                    ? "This will cancel the subscription and refund all pending orders. This action cannot be undone."
                    : "This will cancel the subscription and stop all pending deliveries. This action cannot be undone."}
                </Text>

                {isPrepaidWithPending && (
                  <BlockStack gap="200">
                    <Text variant="bodyMd" fontWeight="semibold">
                      Refund Amount: {shopCurrency}{" "}
                      {(paymentSummary?.pending || 0).toFixed(2)}
                    </Text>
                    <Text variant="bodySm" tone="subdued">
                      Choose how to refund the customer for pending orders
                    </Text>
                  </BlockStack>
                )}

                {isPrepaidWithPending && !directRefundAvailable && (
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

                <TextField
                  label="Reason for cancellation (optional)"
                  value={cancelReason}
                  onChange={setCancelReason}
                  placeholder="e.g. Customer request, product discontinued..."
                  multiline={3}
                  disabled={isProcessingCancel}
                />

                <Banner tone="warning">
                  <Text variant="bodyMd">
                    {isPrepaidWithPending ? (
                      <>
                        {directRefundAvailable && (
                          <>
                            <strong>Direct Refund:</strong> Refund will be
                            processed to the original payment method.
                            <br />
                            <br />
                          </>
                        )}
                        <strong>Store Credit:</strong> Customer will receive
                        store credit that can be used for future purchases.
                      </>
                    ) : (
                      "All pending deliveries will be cancelled and scheduled jobs will be destroyed."
                    )}
                  </Text>
                </Banner>
              </BlockStack>
            </Modal.Section>
          </Modal>
          );
        })()}

        {/* Pause Subscription Modal */}
        {isClient && (
          <Modal
            open={showPauseModal}
            onClose={() => setShowPauseModal(false)}
            title="Pause Subscription"
            primaryAction={{
              content: "Pause Subscription",
              onAction: confirmPauseSubscription,
              loading: fetcher.state !== "idle",
              disabled: fetcher.state !== "idle",
            }}
            secondaryActions={[
              {
                content: "Cancel",
                onAction: () => setShowPauseModal(false),
              },
            ]}
          >
            <Modal.Section>
              <BlockStack gap="400">
                <Text variant="bodyMd">
                  This will pause the subscription and stop all pending
                  deliveries. All scheduled jobs will be destroyed.
                </Text>
                <Banner tone="warning">
                  <Text variant="bodyMd">
                    You can resume the subscription at any time, and pending
                    deliveries will be rescheduled.
                  </Text>
                </Banner>
              </BlockStack>
            </Modal.Section>
          </Modal>
        )}

        {/* Resume Subscription Modal */}
        {isClient && (
          <Modal
            open={showResumeModal}
            onClose={() => setShowResumeModal(false)}
            title="Resume Subscription"
            primaryAction={{
              content: "Resume Subscription",
              onAction: confirmResumeSubscription,
              loading: fetcher.state !== "idle",
              disabled: fetcher.state !== "idle",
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
                  This will resume the subscription and reschedule all pending
                  deliveries starting from the selected date.
                </Text>
                <Box>
                  <Text variant="bodyMd" fontWeight="semibold">
                    Select New Start Date & Time
                  </Text>
                  <Text variant="bodySm" color="subdued">
                    All pending deliveries will be rescheduled from this date
                    {subscribedPlanOption?.planFreq && (
                      <> (every {subscribedPlanOption.planFreq.value} {subscribedPlanOption.planFreq.unit})</>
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
        )}

        {/* Edit Address Modal */}
        {isClient && (
          <Modal
            open={showEditAddressModal}
            onClose={() => setShowEditAddressModal(false)}
            title="Edit Shipping Address"
            primaryAction={{
              content: "Save Address",
              onAction: confirmEditAddress,
            }}
            secondaryActions={[
              {
                content: "Cancel",
                onAction: () => setShowEditAddressModal(false),
              },
            ]}
          >
            <Modal.Section>
              <BlockStack gap="400">
                <TextField
                  label="Address Line 1"
                  value={addressForm.shipping_address_line1}
                  onChange={(value) =>
                    setAddressForm({
                      ...addressForm,
                      shipping_address_line1: value,
                    })
                  }
                  placeholder="123 Main Street"
                  autoComplete="off"
                  requiredIndicator
                />

                <TextField
                  label="Address Line 2"
                  value={addressForm.shipping_address_line2}
                  onChange={(value) =>
                    setAddressForm({
                      ...addressForm,
                      shipping_address_line2: value,
                    })
                  }
                  placeholder="Apt 4B (optional)"
                  autoComplete="off"
                />

                <TextField
                  label="City"
                  value={addressForm.shipping_city}
                  onChange={(value) =>
                    setAddressForm({ ...addressForm, shipping_city: value })
                  }
                  placeholder="New York"
                  autoComplete="off"
                  requiredIndicator
                />

                <TextField
                  label="State/Province"
                  value={addressForm.shipping_state}
                  onChange={(value) =>
                    setAddressForm({ ...addressForm, shipping_state: value })
                  }
                  placeholder="NY"
                  autoComplete="off"
                  requiredIndicator
                />

                <TextField
                  label="Postal Code"
                  value={addressForm.shipping_postal_code}
                  onChange={(value) =>
                    setAddressForm({
                      ...addressForm,
                      shipping_postal_code: value,
                    })
                  }
                  placeholder="10001"
                  autoComplete="off"
                  requiredIndicator
                />

                <TextField
                  label="Country"
                  value={addressForm.shipping_country}
                  onChange={(value) =>
                    setAddressForm({ ...addressForm, shipping_country: value })
                  }
                  placeholder="United States"
                  autoComplete="off"
                  requiredIndicator
                />

                <TextField
                  label="Phone"
                  value={addressForm.shipping_phone}
                  onChange={(value) =>
                    setAddressForm({ ...addressForm, shipping_phone: value })
                  }
                  placeholder="+1 (555) 123-4567 (optional)"
                  autoComplete="off"
                  type="tel"
                />
              </BlockStack>
            </Modal.Section>
          </Modal>
        )}
      </BlockStack>
    </Page>
  );
}
