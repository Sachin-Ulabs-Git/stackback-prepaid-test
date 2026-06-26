// app/routes/app.timeline-order-v2.$subscriptionId.$index.tsx
// V2: Simplified cart-based edits
import {
  json,
  type LoaderFunctionArgs,
  type ActionFunctionArgs,
} from "@remix-run/node";
import { useLoaderData, useNavigate, useFetcher, type ShouldRevalidateFunction } from "@remix-run/react";
import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import {
  Page,
  Card,
  BlockStack,
  Text,
  Badge,
  InlineStack,
  Button,
  Banner,
  TextField,
  Divider,
  Layout,
  Modal,
  TextContainer,
  DatePicker,
  Icon,
  Tooltip,
  InlineGrid,
  Box,
  ChoiceList,
  Select,
} from "@shopify/polaris";
import {
  ClockIcon,
  DeliveryIcon,
  InfoIcon,
  CheckCircleIcon,
  AlertCircleIcon,
} from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import {
  subscriptionDetailsTable,
  bundleDetailsTable,
} from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
// V2: Get Future Items (dummy) variant ID for order edits
import { getDummyVariantId } from "../models/Subscribe.server";
import { sendTemplatedEmail } from "../services/email-ses.server";
import {
  sendRescheduleSingleEmail,
  sendRescheduleAllEmail,
} from "../services/email-notifications.server";
import { getRefundableOrders, sendPaymentReminderEmail, type RefundableOrder } from "../utils/order-edit-cart";
import { PriceCalculator, type PriceCalculationInput, type TimelineEntryData } from "../utils/price-calculator";
import { completeSubscriptionEdit } from "../utils/subscription-edit-processor";
import { rescheduleDeliveryInTimeline, rescheduleTimelineDates, getPlanOptionFrequency } from "../utils/subscription-resume.server";
import { calculateEditShipping } from "../services/shipping-estimator.server";
// V2: Use manager classes for edit operations and job management
import { TimelineEditManager } from "../utils/timeline-edit-manager";
import { SubscriptionJobManager } from "../utils/subscription-job-manager";
import { getTimelineCTAs, type CTAAction } from "../utils/timeline-cta-manager";

// ==========================================
// PREVENT REVALIDATION FOR SHIPPING CALCULATIONS
// ==========================================
export const shouldRevalidate: ShouldRevalidateFunction = ({
  formData,
  formAction,
  actionResult,
  defaultShouldRevalidate,
}) => {
  // Don't revalidate loader when just calculating shipping
  // Check formData (for regular form submissions)
  if (formData?.get("action") === "calculateShipping") {
    return false;
  }
  // Check actionResult (for JSON submissions) - if action returned shipping data, skip revalidation
  if (actionResult?.availableRates !== undefined || actionResult?.shippingDifference !== undefined) {
    return false;
  }
  return defaultShouldRevalidate;
};

// ==========================================
// UTILITY CLASSES & FUNCTIONS
// ==========================================

// Helper to ensure variant ID is in correct GID format
function ensureVariantGID(variantId: string): string {
  if (!variantId) return variantId;

  // If it already has gid://shopify/ProductVariant/, return as is
  if (variantId.startsWith("gid://shopify/ProductVariant/")) {
    return variantId;
  }

  // If it has gid://shopify/Product/, extract the number and convert
  if (variantId.startsWith("gid://shopify/Product/")) {
    const numericId = variantId.split("/").pop();
    return `gid://shopify/ProductVariant/${numericId}`;
  }

  // If it's just a number, add the GID prefix
  if (/^\d+$/.test(variantId)) {
    return `gid://shopify/ProductVariant/${variantId}`;
  }

  // Otherwise return as is and let Shopify handle it
  return variantId;
}

// Helper to ensure customer ID is in correct GID format
function ensureCustomerGID(customerId: string | undefined): string | undefined {
  if (!customerId) return undefined;

  // If it already has gid://shopify/Customer/, return as is
  if (customerId.startsWith("gid://shopify/Customer/")) {
    return customerId;
  }

  // If it's just a number, add the GID prefix
  if (/^\d+$/.test(customerId)) {
    return `gid://shopify/Customer/${customerId}`;
  }

  // Otherwise return as is
  return customerId;
}

/**
 * Check if there are any unpaid prior PAYG deliveries
 * Returns true if editing should be blocked
 */
function hasUnpaidPriorDelivery(
  timeline: any[],
  currentIndex: number,
  paymentMethod: string
): boolean {
  // Only applies to PAYG
  if (paymentMethod !== "pay_as_you_go") return false;

  // Check all deliveries before current index (skip index 0 which is always null)
  for (let i = 1; i < currentIndex; i++) {
    const entry = timeline[i];
    if (!entry || entry.payment_method !== "pay_as_you_go") continue;

    // A delivery is considered PAID if:
    // 1. status === 1 (order completed - includes initial order paid via Shopify checkout)
    // 2. first_payment === true (draft order payment received)
    const isPaid = entry.status === 1 || entry.first_payment === true;

    if (!isPaid) {
      return true;
    }
  }
  return false;
}

class OrderUtils {
  static getOrderDisplayNumber(index, startFrom = 1) {
    return index + startFrom;
  }

  // Safe date creation and validation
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

  static getOrderStatus(order, subscription = null) {
    if (!order) return { badge: "Unknown", tone: "subdued" };

    if (subscription?.planStatus === "cancelled") {
      return { badge: "Cancelled", tone: "critical" };
    }

    switch (order.status) {
      case 0:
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
// PRICE CALCULATOR ORDER SUMMARY COMPONENT
// ==========================================

interface PriceCalculatorOrderSummaryProps {
  // Timeline data
  timelineEntry: any;
  subscriptionType: 'subscription' | 'bundle';
  subscriptionId: string | number;
  deliveryIndex: number;
  onTotalChange?: (totalCharge: number) => void;

  // Current edits state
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
  bundleSwaps?: Record<number, {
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

  // Shipping info from pending update (calculated server-side)
  shippingInfo?: {
    original: number;
    new: number;
    difference: number;
    service: string;
    taxDifference?: number;
    originalTax?: number;
    newTax?: number;
  } | null;

  // Shipping rate selection
  availableShippingRates?: Array<{
    handle: string;
    title: string;
    price: number;
    currencyCode: string;
  }>;
  selectedShippingRate?: { title: string; price: number } | null;
  onShippingRateChange?: (rate: { title: string; price: number }) => void;
  isLoadingShipping?: boolean;

  // Display
  shopCurrency: string;
}

function PriceCalculatorOrderSummary({
  timelineEntry,
  subscriptionType,
  subscriptionId,
  deliveryIndex,
  onTotalChange,
  productSwap,
  bundleSwaps,
  additionalProducts = [],
  removedProducts = [],
  quantityChanges = [],
  shippingInfo,
  availableShippingRates = [],
  selectedShippingRate,
  onShippingRateChange,
  isLoadingShipping,
  shopCurrency,
}: PriceCalculatorOrderSummaryProps) {
  // Build calculator input using new shippingChange/taxChange pattern
  const calculatorInput: PriceCalculationInput = {
    subscriptionId,
    subscriptionType,
    deliveryIndex,
    timelineEntry: timelineEntry as TimelineEntryData,
    productSwap: productSwap || undefined,
    bundleSwaps: bundleSwaps || {},
    additionalProducts: additionalProducts.map(p => ({
      ...p,
      isExisting: p.isExisting || false,
    })),
    removedProducts,
    quantityChanges,
    // NEW: pass raw values for internal calculation
    shippingChange: shippingInfo ? {
      originalCost: shippingInfo.original || 0,
      newCost: shippingInfo.new || shippingInfo.original || 0,
      service: shippingInfo.service,
    } : undefined,
    taxChange: shippingInfo ? {
      originalAmount: shippingInfo.originalTax || 0,
      newAmount: shippingInfo.newTax || shippingInfo.originalTax || 0,
    } : undefined,
  };

  // Calculate
  const calculator = new PriceCalculator(calculatorInput);
  const result = calculator.calculate();
  const hasChanges = calculator.hasChanges();

  // Notify parent of total change
  useEffect(() => {
    onTotalChange?.(result.totalCharge);
  }, [result.totalCharge, onTotalChange]);

  // Get products from timeline
  const products = timelineEntry.products || [];
  const isPAYG = timelineEntry.payment_method === 'pay_as_you_go';
  const isUnpaidPAYG = isPAYG && !timelineEntry.first_payment;

  return (
    <BlockStack gap="300">
      <InlineStack align="space-between" blockAlign="center">
        <Text variant="headingSm" fontWeight="semibold">
          Order Summary
        </Text>
      </InlineStack>

      <div
        style={{
          padding: "12px",
          backgroundColor: "#f8f9fa",
          borderRadius: "6px",
          border: "1px solid #e1e3e5",
        }}
      >
        <BlockStack gap="200">
          {/* Current Products in Delivery */}
          <Text variant="bodySm" fontWeight="semibold" tone="subdued">
            DELIVERY ITEMS
          </Text>

          {products.map((product: any, idx: number) => {
            const hasDiscount = product.originalPrice && product.originalPrice > product.price;
            return (
              <InlineStack key={idx} align="space-between">
                <Text variant="bodyMd">
                  {product.productTitle} {product.quantity > 1 ? `(×${product.quantity})` : ''}
                </Text>
                <InlineStack gap="100">
                  {hasDiscount && (
                    <Text variant="bodyMd" tone="subdued" textDecorationLine="line-through">
                      {shopCurrency}{(product.originalPrice * (product.quantity || 1)).toFixed(2)}
                    </Text>
                  )}
                  <Text variant="bodyMd" fontWeight="medium">
                    {shopCurrency}{(product.price * (product.quantity || 1)).toFixed(2)}
                  </Text>
                </InlineStack>
              </InlineStack>
            );
          })}

          {/* Existing Additional Products */}
          {additionalProducts.filter(p => p.isExisting).map((product, idx) => (
            <InlineStack key={`existing-${idx}`} align="space-between">
              <Text variant="bodyMd" tone="subdued">
                {product.title} (×{product.quantity})
              </Text>
              <Text variant="bodyMd" fontWeight="medium">
                {shopCurrency}{(product.price * product.quantity).toFixed(2)}
              </Text>
            </InlineStack>
          ))}

          <Divider />

          {/* Subtotal */}
          <InlineStack align="space-between">
            <Text variant="bodyMd">
              Subtotal
              {timelineEntry.taxesIncluded && timelineEntry.taxAmount > 0 && (
                <Text as="span" variant="bodySm" tone="subdued"> (incl. tax)</Text>
              )}
            </Text>
            <Text variant="bodyMd" fontWeight="medium">
              {shopCurrency}{result.baseDeliveryAmount.toFixed(2)}
            </Text>
          </InlineStack>

          {/* Tax - only show if exclusive (not included in subtotal) */}
          {!timelineEntry.taxesIncluded && timelineEntry.taxAmount > 0 && (
            <InlineStack align="space-between">
              <Text variant="bodyMd" tone="subdued">Tax (excl.)</Text>
              <Text variant="bodyMd" fontWeight="medium">
                {shopCurrency}{(timelineEntry.taxAmount || 0).toFixed(2)}
              </Text>
            </InlineStack>
          )}

          {/* Shipping - dropdown only when editing with multiple rates */}
          <InlineStack align="space-between" blockAlign="center">
            <Text variant="bodyMd" tone="subdued">Shipping</Text>
            {isLoadingShipping ? (
              <Text variant="bodySm" tone="subdued">Calculating...</Text>
            ) : availableShippingRates.length > 1 && hasChanges && onShippingRateChange ? (
              <div style={{ minWidth: '180px' }}>
                <Select
                  label=""
                  labelHidden
                  options={availableShippingRates.map((rate) => ({
                    label: `${rate.title} - ${shopCurrency}${rate.price.toFixed(2)}`,
                    value: rate.title,
                  }))}
                  value={selectedShippingRate?.title || ''}
                  onChange={(value) => {
                    const rate = availableShippingRates.find(r => r.title === value);
                    if (rate) onShippingRateChange({ title: rate.title, price: rate.price });
                  }}
                />
              </div>
            ) : (
              <Text variant="bodyMd" fontWeight="medium">
                {selectedShippingRate
                  ? `${selectedShippingRate.title} - ${shopCurrency}${selectedShippingRate.price.toFixed(2)}`
                  : `${shopCurrency}${result.shippingCost.toFixed(2)}`
                }
              </Text>
            )}
          </InlineStack>

          {/* Changes Section */}
          {hasChanges && (
            <>
              <Divider />
              <Text variant="bodySm" fontWeight="semibold" tone="subdued">
                CHANGES
              </Text>

              {result.breakdown
                .filter(item => item.type !== 'base')
                .map((item, idx) => (
                  <InlineStack key={idx} align="space-between">
                    <Text variant="bodyMd" tone="subdued">{item.label}</Text>
                    <Text
                      variant="bodyMd"
                      fontWeight="medium"
                      tone={item.type === 'add' ? 'critical' : 'success'}
                    >
                      {item.type === 'add' ? '+' : '-'}{shopCurrency}{item.amount.toFixed(2)}
                    </Text>
                  </InlineStack>
                ))}
            </>
          )}

          <Divider />

          {/* Total Charge */}
          <InlineStack align="space-between">
            <Text variant="bodyMd" fontWeight="semibold">
              {result.useConsolidatedPricing
                ? "Total to Pay"
                : hasChanges
                  ? "Change Amount"
                  : "Amount Due"}
            </Text>
            <Text variant="bodyMd" fontWeight="bold">
              {result.totalCharge < 0 && '-'}
              {shopCurrency}{Math.abs(result.totalCharge).toFixed(2)}
            </Text>
          </InlineStack>

          {/* Pricing Mode Info */}
          {result.useConsolidatedPricing && (
            <Text variant="bodySm" tone="subdued">
              Includes base delivery + shipping + changes
            </Text>
          )}

          {!result.useConsolidatedPricing && hasChanges && result.totalCharge > 0 && (
            <Text variant="bodySm" tone="subdued">
              Additional charge for changes only
            </Text>
          )}

          {!result.useConsolidatedPricing && hasChanges && result.totalCharge < 0 && (
            <Text variant="bodySm" tone="success">
              Credit will be applied to account
            </Text>
          )}

          {!hasChanges && !result.useConsolidatedPricing && (
            <Text variant="bodySm" tone="subdued">
              No changes made
            </Text>
          )}
        </BlockStack>
      </div>
    </BlockStack>
  );
}

// Tab button component
function TabButton({ active, onClick, icon, label, badge, count }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: "12px 16px",
        border: "none",
        background: active ? "#f0f9ff" : "transparent",
        borderBottom: active ? "2px solid #007bff" : "2px solid transparent",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: "8px",
        fontSize: "14px",
      }}
    >
      <span>{icon}</span>
      <span style={{ fontWeight: active ? "600" : "normal" }}>{label}</span>
      {badge && <Badge tone="info">{count || badge}</Badge>}
    </button>
  );
}

// ==========================================
// RESCHEDULE MODAL COMPONENT
// ==========================================

const RescheduleModal = React.memo(
  ({
    isOpen,
    onClose,
    order,
    orderIndex,
    onSubmit,
    isLoading,
    shopCurrency,
  }) => {
    // Enhanced state management with proper initialization
    const [selectedDate, setSelectedDate] = useState(() => {
      if (!order?.datetime) {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(12, 0, 0, 0);
        return tomorrow;
      }
      return OrderUtils.createSafeDate(order.datetime);
    });

    const [selectedTime, setSelectedTime] = useState(() => {
      if (!order?.datetime) return "12:00";

      try {
        const date = new Date(order.datetime);
        return date.toTimeString().slice(0, 5);
      } catch (error) {
        return "12:00";
      }
    });

    const [validationError, setValidationError] = useState("");
    const [isClient, setIsClient] = useState(false);
    const [rescheduleMode, setRescheduleMode] = useState(["current"]); // "current" or "shift_all"

    // Fix hydration issues
    useEffect(() => {
      setIsClient(true);
    }, []);

    // Memoized date constraints
    const { minDate, maxDate } = useMemo(() => {
      const today = new Date();
      const min = new Date(today);
      min.setHours(0, 0, 0, 0); // Start of today (TEMPORARY: allowing today)

      const max = new Date(today);
      max.setFullYear(today.getFullYear() + 1); // One year from now

      return { minDate: min, maxDate: max };
    }, []);

    // Enhanced date validation
    const validateDateTime = useCallback((date, time) => {
      if (!date || !time) return "Please select both date and time";

      if (!OrderUtils.validateTime(time)) {
        return "Please enter a valid time (HH:MM format)";
      }

      try {
        const combinedDateTime = OrderUtils.combineDateAndTime(date, time);

        if (combinedDateTime.getTime() <= Date.now()) {
          return "Please select a future date and time";
        }

        return null;
      } catch (error) {
        return "Invalid date or time format";
      }
    }, []);

    // Validated combined datetime
    const previewDateTime = useMemo(() => {
      try {
        if (!OrderUtils.validateTime(selectedTime)) return null;

        const combined = OrderUtils.combineDateAndTime(
          selectedDate,
          selectedTime,
        );
        const error = validateDateTime(selectedDate, selectedTime);

        return error ? null : combined;
      } catch (error) {
        return null;
      }
    }, [selectedDate, selectedTime, validateDateTime]);

    // FIXED: Enhanced date change handler
    const handleDateChange = useCallback((changes) => {
      setValidationError("");

      console.log("📅 DatePicker onChange called with:", changes);

      // Handle different types of date changes from Polaris DatePicker
      if (changes && typeof changes === "object") {
        let newDate;

        // If changes has selected property (single date selection)
        if (changes.selected) {
          newDate = new Date(changes.selected);
        }
        // If changes has start property (date range - use start)
        else if (changes.start) {
          newDate = new Date(changes.start);
        }
        // If changes has end property (date range - use end)
        else if (changes.end) {
          newDate = new Date(changes.end);
        }
        // If changes is the date object itself
        else {
          newDate = new Date(changes);
        }

        // Validate the new date
        if (newDate && !isNaN(newDate.getTime())) {
          console.log("✅ Setting new date:", newDate);
          setSelectedDate(new Date(newDate.getTime()));
        } else {
          console.error("❌ Invalid date received:", changes);
        }
      } else if (changes instanceof Date && !isNaN(changes.getTime())) {
        // Direct Date object
        console.log("✅ Setting new date (direct):", changes);
        setSelectedDate(new Date(changes.getTime()));
      } else {
        console.error("❌ Unhandled date change format:", changes);
      }
    }, []);

    // FIXED: Month/Year change handler
    const handleMonthChange = useCallback(
      (month, year) => {
        console.log("📅 Month/Year change:", { month, year });

        const newDate = new Date(selectedDate);
        newDate.setMonth(month);
        newDate.setFullYear(year);

        // Keep the same day if possible, otherwise use the last day of the month
        const originalDay = selectedDate.getDate();
        const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
        const targetDay = Math.min(originalDay, lastDayOfMonth);

        newDate.setDate(targetDay);

        console.log("✅ Setting date after month/year change:", newDate);
        setSelectedDate(new Date(newDate.getTime()));
      },
      [selectedDate],
    );

    // Time change handler with validation
    const handleTimeChange = useCallback((newTime) => {
      console.log("🕐 Time change:", newTime);
      setValidationError("");

      if (OrderUtils.validateTime(newTime)) {
        setSelectedTime(newTime);
        console.log("✅ Time updated:", newTime);
      } else {
        setValidationError("Please enter a valid time (HH:MM format)");
      }
    }, []);

    // Submit handler with comprehensive validation
    const handleSubmit = useCallback(() => {
      console.log("🚀 Submit called with:", { selectedDate, selectedTime });

      const error = validateDateTime(selectedDate, selectedTime);
      if (error) {
        setValidationError(error);
        return;
      }

      if (!previewDateTime) {
        setValidationError("Please select a valid date and time");
        return;
      }

      console.log("✅ Submitting reschedule with:", previewDateTime, "mode:", rescheduleMode[0]);
      onSubmit(previewDateTime, rescheduleMode[0]);
    }, [
      selectedDate,
      selectedTime,
      validateDateTime,
      previewDateTime,
      onSubmit,
      rescheduleMode,
    ]);

    // Reset state when modal opens/closes
    useEffect(() => {
      if (isOpen && order) {
        console.log("🔄 Resetting modal state for order:", order);

        const orderDate = OrderUtils.createSafeDate(order.datetime);
        const now = new Date();

        // If order date is in the past, set to tomorrow
        if (orderDate.getTime() <= now.getTime()) {
          const tomorrow = new Date(now);
          tomorrow.setDate(tomorrow.getDate() + 1);
          tomorrow.setHours(12, 0, 0, 0);
          setSelectedDate(tomorrow);
          setSelectedTime("12:00");
          console.log("📅 Set to tomorrow (past date):", tomorrow);
        } else {
          setSelectedDate(new Date(orderDate.getTime()));
          setSelectedTime(orderDate.toTimeString().slice(0, 5));
          console.log("📅 Set to order date:", orderDate);
        }
        setValidationError("");
      }
    }, [isOpen, order]);

    const orderDisplayNumber = OrderUtils.getOrderDisplayNumber(orderIndex);

    // Don't render during SSR to avoid hydration issues
    if (!isClient) {
      return null;
    }

    return (
      <Modal
        open={isOpen}
        onClose={onClose}
        title={`Reschedule Order #${orderDisplayNumber}`}
        primaryAction={{
          content: "Reschedule Order",
          onAction: handleSubmit,
          loading: isLoading,
          disabled:
            !previewDateTime ||
            previewDateTime.getTime() <= Date.now() ||
            !!validationError,
        }}
        secondaryActions={[
          {
            content: "Cancel",
            onAction: onClose,
          },
        ]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            {/* Current Order Info - Moved to top */}
            <Card>
              <BlockStack gap="300">
                <Text variant="headingSm" fontWeight="semibold">
                  Current Order Details
                </Text>
                <InlineGrid columns={2} gap="200">
                  <Text variant="bodyMd">
                    <strong>Product:</strong>{" "}
                    {order?.products?.[0]?.productTitle || order?.productTitle || order?.bundle_products?.[0]?.productTitle || "Subscription Product"}
                  </Text>
                  <Text variant="bodyMd">
                    <strong>Quantity:</strong> {order?.products?.[0]?.quantity || order?.quantity || 1}
                  </Text>
                  <Text variant="bodyMd">
                    <strong>Current Date:</strong>{" "}
                    {order ? new Date(order.datetime).toLocaleString() : "N/A"}
                  </Text>
                  <Text variant="bodyMd">
                    <strong>Price:</strong> {shopCurrency}{" "}
                    {(order?.products?.[0]?.price || order?.price || order?.bundle_price || 0).toFixed(2)}
                  </Text>
                </InlineGrid>
              </BlockStack>
            </Card>

            {/* Reschedule Mode Selection */}
            <Card>
              <BlockStack gap="300">
                <Text variant="headingSm" fontWeight="semibold">
                  Reschedule Options
                </Text>
                <ChoiceList
                  title=""
                  choices={[
                    {
                      label: "Reschedule only this delivery",
                      value: "current",
                      helpText: "Only the current delivery will be moved to the new date",
                    },
                    {
                      label: "Shift all future deliveries",
                      value: "shift_all",
                      helpText: "This delivery and all future pending deliveries will be shifted by the same time difference",
                    },
                  ]}
                  selected={rescheduleMode}
                  onChange={setRescheduleMode}
                />
              </BlockStack>
            </Card>

            {/* FIXED: Date & Time Selection */}
            <Card>
              <BlockStack gap="400">
                <Text variant="headingSm" fontWeight="semibold">
                  Select New Date & Time
                </Text>

                <InlineGrid columns={2} gap="400">
                  <Box>
                    <Text variant="bodyMd" fontWeight="medium">
                      Delivery Date
                    </Text>
                    <Box paddingBlockStart="200">
                      <DatePicker
                        month={selectedDate.getMonth()}
                        year={selectedDate.getFullYear()}
                        selected={selectedDate}
                        onMonthChange={handleMonthChange}
                        onChange={handleDateChange}
                        disableDatesBefore={minDate}
                        disableDatesAfter={maxDate}
                        allowRange={false}
                      />
                    </Box>
                    <Box paddingBlockStart="200">
                      <Text variant="bodySm" color="subdued">
                        Selected: {selectedDate.toLocaleDateString()}
                      </Text>
                    </Box>
                  </Box>

                  <Box>
                    <Text variant="bodyMd" fontWeight="medium">
                      Delivery Time
                    </Text>
                    <Box paddingBlockStart="200">
                      <TextField
                        type="time"
                        value={selectedTime}
                        onChange={handleTimeChange}
                        helpText="24-hour format (HH:MM)"
                        error={
                          validationError.includes("time")
                            ? validationError
                            : undefined
                        }
                        autoComplete="off"
                      />
                    </Box>
                    <Box paddingBlockStart="200">
                      <Text variant="bodySm" color="subdued">
                        Selected: {selectedTime}
                      </Text>
                    </Box>
                  </Box>
                </InlineGrid>

                {/* Enhanced Preview */}
                {previewDateTime && (
                  <Box
                    padding="300"
                    background="bg-surface-success-subdued"
                    borderRadius="200"
                  >
                    <InlineStack gap="200" align="center">
                      <Icon source={CheckCircleIcon} tone="success" />
                      <BlockStack gap="100">
                        <Text variant="bodyMd" fontWeight="medium">
                          New delivery time: {previewDateTime.toLocaleString()}
                        </Text>
                        <Text variant="bodySm" color="subdued">
                          {previewDateTime.getTime() > Date.now()
                            ? `⏰ ${Math.ceil((previewDateTime.getTime() - Date.now()) / (1000 * 60 * 60 * 24))} days from now`
                            : "⚠️ This date is in the past"}
                        </Text>
                      </BlockStack>
                    </InlineStack>
                  </Box>
                )}

                {/* Enhanced Error Display */}
                {validationError && (
                  <Box
                    padding="300"
                    background="bg-surface-critical-subdued"
                    borderRadius="200"
                  >
                    <InlineStack gap="200" align="center">
                      <Icon source={AlertCircleIcon} tone="critical" />
                      <Text variant="bodyMd" tone="critical">
                        {validationError}
                      </Text>
                    </InlineStack>
                  </Box>
                )}

                {/* Debug Information (remove in production) */}
                {process.env.NODE_ENV === "development" && (
                  <Box
                    padding="200"
                    background="bg-surface-subdued"
                    borderRadius="100"
                  >
                    <Text variant="bodySm" color="subdued">
                      <strong>Debug:</strong> Date: {selectedDate.toISOString()}{" "}
                      | Time: {selectedTime} | Valid:{" "}
                      {previewDateTime ? "Yes" : "No"}
                    </Text>
                  </Box>
                )}
              </BlockStack>
            </Card>
          </BlockStack>
        </Modal.Section>
      </Modal>
    );
  },
);

// ==========================================
// PUSH TO SHOPIFY MODAL COMPONENT
// ==========================================

const PushToShopifyModal = React.memo(
  ({ isOpen, onClose, order, orderIndex, onConfirm, isLoading }) => {
    const [isClient, setIsClient] = useState(false);

    // Fix hydration issues
    useEffect(() => {
      setIsClient(true);
    }, []);

    const orderDisplayNumber = OrderUtils.getOrderDisplayNumber(orderIndex);

    // Don't render during SSR to avoid hydration issues
    if (!isClient) {
      return null;
    }

    return (
      <Modal
        open={isOpen}
        onClose={onClose}
        title={`Push Order #${orderDisplayNumber} to Shopify`}
        primaryAction={{
          content: "Create Order",
          onAction: onConfirm,
          loading: isLoading,
          destructive: false,
        }}
        secondaryActions={[
          {
            content: "Cancel",
            onAction: onClose,
          },
        ]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            {/* Warning Banner */}
            <Banner tone="warning">
              <Text variant="bodyMd" fontWeight="medium">
                This will create a Shopify order immediately. This action cannot
                be undone.
              </Text>
            </Banner>

            {/* Order Details */}
            <Card>
              <BlockStack gap="300">
                <Text variant="headingSm" fontWeight="semibold">
                  Order Details
                </Text>
                <InlineGrid columns={2} gap="200">
                  <Text variant="bodyMd">
                    <strong>Product:</strong>
                  </Text>
                  <Text variant="bodyMd">
                    {order?.productTitle || "Subscription Product"}
                  </Text>

                  <Text variant="bodyMd">
                    <strong>Quantity:</strong>
                  </Text>
                  <Text variant="bodyMd">{order?.quantity || 1}</Text>

                  <Text variant="bodyMd">
                    <strong>Delivery Date:</strong>
                  </Text>
                  <Text variant="bodyMd">
                    {order?.datetime
                      ? new Date(order.datetime).toLocaleDateString()
                      : "N/A"}
                  </Text>

                  {order?.price != null && (
                    <>
                      <Text variant="bodyMd">
                        <strong>Price:</strong>
                      </Text>
                      <Text variant="bodyMd">
                        ${(parseFloat(order.price) || 0).toFixed(2)}
                      </Text>
                    </>
                  )}
                </InlineGrid>

                {/* Additional Products */}
                {order?.additionalProducts &&
                  order.additionalProducts.length > 0 && (
                    <>
                      <Divider />
                      <BlockStack gap="200">
                        <Text variant="headingSm" fontWeight="semibold">
                          Additional Products
                        </Text>
                        {order.additionalProducts.map((product, idx) => (
                          <InlineStack key={idx} align="space-between">
                            <Text variant="bodyMd">
                              {product.title} × {product.quantity || 1}
                            </Text>
                            <Text variant="bodyMd">
                              $
                              {(
                                (parseFloat(product.price) || 0) *
                                (product.quantity || 1)
                              ).toFixed(2)}
                            </Text>
                          </InlineStack>
                        ))}
                      </BlockStack>
                    </>
                  )}

                {/* Freebies */}
                {order?.freebieIds && order.freebieIds.length > 0 && (
                  <>
                    <Divider />
                    <BlockStack gap="200">
                      <Text variant="headingSm" fontWeight="semibold">
                        Freebies
                      </Text>
                      <Text variant="bodyMd" tone="subdued">
                        {order.freebieIds.length} freebie item(s) will be
                        included
                      </Text>
                    </BlockStack>
                  </>
                )}
              </BlockStack>
            </Card>

            {/* Confirmation Text */}
            <Card>
              <BlockStack gap="200">
                <InlineStack align="space-between">
                  <Text variant="headingSm" fontWeight="semibold">
                    Ready to proceed?
                  </Text>
                  <Icon source={DeliveryIcon} tone="base" />
                </InlineStack>
                <Text variant="bodyMd" tone="subdued">
                  The order will be created in Shopify immediately and the
                  customer will receive order confirmation.
                </Text>
              </BlockStack>
            </Card>
          </BlockStack>
        </Modal.Section>
      </Modal>
    );
  },
);

// ==========================================
// LOADER
// ==========================================

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const { type, subscriptionId, index } = params;

  if (!type || !subscriptionId || index === undefined) {
    throw new Response("Missing required parameters", { status: 400 });
  }

  const timelineIndex = parseInt(index);
  const isBundle = type === "bundle";

  // V2: Fetch Order Edits variant ID for cart-based payment collection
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
    // Map currency code to symbol
    const currencySymbols: Record<string, string> = {
      USD: "$",
      INR: "₹",
      EUR: "€",
      GBP: "£",
      CAD: "CA$",
      AUD: "A$",
    };
    shopCurrency = currencySymbols[currencyCode] || currencyCode;
  } catch (e) {
    console.error("⚠️ Could not fetch shop currency:", e);
  }

  try {
    let subscriptionData = null;
    let timeline = [];

    if (isBundle) {
      console.log(`🎁 [BUNDLE LOADER] Fetching bundle ID: ${subscriptionId}, timeline index: ${timelineIndex}`);
      // Fetch from bundle_details
      const bundle = await db
        .select()
        .from(bundleDetailsTable)
        .where(
          and(
            eq(bundleDetailsTable.id, subscriptionId),
            eq(bundleDetailsTable.shop, shop)
          )
        )
        .limit(1);

      if (bundle.length === 0) {
        console.error(`❌ [BUNDLE LOADER] Bundle not found: ${subscriptionId}`);
        throw new Response("Bundle not found", { status: 404 });
      }

      subscriptionData = bundle[0];
      timeline = JSON.parse(subscriptionData.details || "[]");
      console.log(`✅ [BUNDLE LOADER] Bundle found, timeline length: ${timeline.length}`);
    } else {
      // Fetch from subscription_details
      const subscription = await db
        .select()
        .from(subscriptionDetailsTable)
        .where(
          and(
            eq(subscriptionDetailsTable.id, subscriptionId),
            eq(subscriptionDetailsTable.shop, shop)
          )
        )
        .limit(1);

      if (subscription.length === 0) {
        throw new Response("Subscription not found", { status: 404 });
      }

      subscriptionData = subscription[0];
      timeline = JSON.parse(subscriptionData.details || "[]");
    }

    const timelineEntry = timeline[timelineIndex] || null;

    if (!timelineEntry) {
      console.error(`❌ [BUNDLE LOADER] Timeline entry not found at index ${timelineIndex}`);
      throw new Response("Timeline entry not found", { status: 404 });
    }

    console.log(`📦 [BUNDLE LOADER] Timeline entry found:`, {
      deliveryNumber: timelineEntry.deliveryNumber,
      products_count: timelineEntry.products?.length || 0,
      bundle_type: timelineEntry.bundle_type,
      subtotalAmount: timelineEntry.subtotalAmount
    });

    // Fetch bundle product details for bundles (products array is used for both single and bundle)
    let bundleProductDetails = [];
    if (isBundle && timelineEntry.products && timelineEntry.products.length > 0) {
      try {
        console.log(`💰 [BUNDLE LOADER] Fetching ${timelineEntry.products.length} bundle products`);

        for (const product of timelineEntry.products) {
          console.log(`  🔍 [BUNDLE LOADER] Fetching product variant: ${product.variantId}, price in timeline: ${product.price}`);
          try {
            const variantResponse = await admin.graphql(
              `#graphql
              query getProductVariant($id: ID!) {
                productVariant(id: $id) {
                  id
                  title
                  price
                  product {
                    id
                    title
                    featuredImage {
                      url
                    }
                  }
                }
              }`,
              { variables: { id: product.variantId } },
            );

            const variantData = await variantResponse.json();
            if (variantData?.data?.productVariant) {
              const variant = variantData.data.productVariant;
              const quantity = product.quantity || 1;

              // Use the price from timeline directly - it's already the actual price charged
              // The bundle pricing logic was already applied when the timeline was created
              const actualPriceCharged = parseFloat(product.price || 0);
              const isFree = actualPriceCharged === 0;

              console.log(`  ✅ [BUNDLE LOADER] Product: ${variant.product.title}, price from timeline: $${actualPriceCharged}, current Shopify price: $${variant.price}`);

              bundleProductDetails.push({
                id: variant.product.id,
                variantId: variant.id,
                productId: variant.product.id,
                title: `${variant.product.title}${variant.title !== "Default Title" ? ` - ${variant.title}` : ""}`,
                price: actualPriceCharged, // Use price from timeline (already calculated with discounts)
                originalPrice: parseFloat(product.originalPrice || variant.price || actualPriceCharged), // Original Shopify price from timeline
                currentShopifyPrice: parseFloat(variant.price),
                image: variant.product.featuredImage?.url,
                quantity: quantity,
                isFree: isFree,
              });
            }
          } catch (error) {
            console.error(`  ❌ [BUNDLE LOADER] Error fetching product ${product.variantId}:`, error);
            // Add placeholder for failed product using timeline data
            bundleProductDetails.push({
              id: product.productId,
              variantId: product.variantId,
              productId: product.productId,
              title: product.productTitle || "Product",
              price: parseFloat(product.price || 0),
              originalPrice: parseFloat(product.originalPrice || product.price || 0),
              currentShopifyPrice: 0,
              image: null,
              quantity: product.quantity || 1,
              isFree: parseFloat(product.price || 0) === 0,
            });
          }
        }
        console.log(`✅ [BUNDLE LOADER] Loaded ${bundleProductDetails.length} bundle products:`,
          bundleProductDetails.map(p => ({ title: p.title, price: p.price }))
        );
      } catch (error) {
        console.error("❌ [BUNDLE LOADER] Error fetching bundle product details:", error);
      }
    }

    // Fetch freebie product details if freebies exist
    let freebieProductDetails = {};
    if (timelineEntry.freebieIds && timelineEntry.freebieIds.length > 0) {
      try {
        const freebieVariantIds = timelineEntry.freebieIds;

        for (const variantId of freebieVariantIds) {
          try {
            const variantResponse = await admin.graphql(
              `#graphql
              query getProductVariant($id: ID!) {
                productVariant(id: $id) {
                  id
                  title
                  price
                  product {
                    id
                    title
                    featuredImage {
                      url
                    }
                  }
                }
              }`,
              { variables: { id: variantId } },
            );

            const variantData = await variantResponse.json();
            if (variantData?.data?.productVariant) {
              const variant = variantData.data.productVariant;
              freebieProductDetails[variantId] = {
                id: variant.product.id,
                variantId: variant.id,
                title: `${variant.product.title}${variant.title !== "Default Title" ? ` - ${variant.title}` : ""}`,
                price: parseFloat(variant.price),
                image: variant.product.featuredImage?.url,
              };
            }
          } catch (error) {
            console.error(
              `Error fetching freebie variant ${variantId}:`,
              error,
            );
          }
        }
      } catch (error) {
        console.error("Error fetching freebie details:", error);
      }
    }

    return json({
      shop,
      subscriptionId,
      timelineIndex,
      timelineEntry,
      subscriptionData,
      isBundle,
      timeline,
      bundleProductDetails,
      freebieProductDetails,
      shopCurrency,
      dummyVariantId: dummyVariantId || null, // V2: For cart-based payment
      // Block editing if prior PAYG deliveries are unpaid
      hasUnpaidPriorDelivery: hasUnpaidPriorDelivery(
        timeline,
        timelineIndex,
        timelineEntry?.payment_method
      ),
    });
  } catch (error) {
    console.error("❌ Error loading timeline order:", error);
    throw new Response("Error loading timeline order", { status: 500 });
  }
};


export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const { type, subscriptionId, index } = params;
  const timelineIndex = parseInt(index || "0");
  const isBundle = type === "bundle";

  try {
    const formData = await request.json();
    const actionType = formData.action;

    console.log(`🔵 [V2 ACTION] ${actionType}`, { subscriptionId, timelineIndex, isBundle });

    // Get Order Edits variant ID
    const dummyVariantId = await getDummyVariantId(admin);
    if (!dummyVariantId) {
      return json({
        success: false,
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
      return json({ success: false, error: "Subscription not found" }, { status: 404 });
    }

    const timeline = JSON.parse(subscription.details || "[]");
    const timelineEntry = timeline[timelineIndex];

    if (!timelineEntry) {
      return json({ success: false, error: "Timeline entry not found" }, { status: 404 });
    }

    // Block editing PAYG deliveries with unpaid prior deliveries
    if (timelineEntry.payment_method === "pay_as_you_go") {
      const hasPriorUnpaid = hasUnpaidPriorDelivery(
        timeline,
        timelineIndex,
        timelineEntry.payment_method
      );

      if (hasPriorUnpaid && actionType !== "reschedule") {
        return json({
          success: false,
          error: "Cannot edit this delivery. Please complete payment for prior deliveries first."
        }, { status: 400 });
      }
    }

    // ========================================
    // ACTION: Collect PAYG Payment (Full delivery payment)
    // DEPRECATED: Cart URLs are now pre-generated in webhook via addPaymentLinksToTimeline
    // The latest_payment_link is stored on the timeline entry and displayed in UI
    // ========================================
    // if (actionType === "collectPayment") {
    //   // Convert timeline entry to PriceCalculator format
    //   const calculatorInput: PriceCalculationInput = {
    //     subscriptionId: subscriptionId!,
    //     subscriptionType: isBundle ? 'bundle' : 'subscription',
    //     deliveryIndex: timelineIndex,
    //     timelineEntry: timelineEntry as TimelineEntryData,
    //     // No edits - just collecting base delivery payment
    //   };
    //
    //   const calculator = new PriceCalculator(calculatorInput);
    //   const result = calculator.calculate();
    //
    //   if (result.totalCharge <= 0) {
    //     return json({
    //       success: false,
    //       error: "No payment required for this delivery",
    //     }, { status: 400 });
    //   }
    //
    //   // Generate cart link using calculator output
    //   const { cartUrl, properties } = createOrderEditCartLink({
    //     shop,
    //     dummyVariantId,
    //     editDetails: result.editDetails,
    //   });
    //
    //   console.log(`✅ [V2 ACTION] Cart URL generated for PAYG payment:`, {
    //     totalCharge: result.totalCharge,
    //     useConsolidatedPricing: result.useConsolidatedPricing,
    //     breakdown: result.breakdown,
    //     cartUrl: cartUrl.substring(0, 80) + '...',
    //   });
    //
    //   return json({
    //     success: true,
    //     cartUrl,
    //     totalCharge: result.totalCharge,
    //     breakdown: result.breakdown,
    //     message: `Checkout link generated. Total: $${result.totalCharge.toFixed(2)}`,
    //   });
    // }

    // ========================================
    // ACTION: Generate Edit Link (with changes)
    // ========================================
    if (actionType === "generateEditLink") {
      const { productSwap, bundleSwaps, additionalProducts, removedProducts, quantityChanges, selectedShipping } = formData;

      const editManager = new TimelineEditManager({
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType: isBundle ? 'bundle' : 'subscription',
        deliveryIndex: timelineIndex,
        timeline,
        subscription,
        shop,
        dummyVariantId,
        admin,
        initiatedBy: "merchant",
      });

      const result = await editManager.generateEditLink({
        productSwap,
        bundleSwaps,
        additionalProducts,
        removedProducts,
        quantityChanges,
        shippingChange: selectedShipping ? {
          original: selectedShipping.original,
          new: selectedShipping.price,
          difference: selectedShipping.difference,
          service: selectedShipping.service,
        } : null,
      });

      if (!result.success) {
        return json({ success: false, error: result.error }, { status: 400 });
      }

      return json(result);
    }

    // ========================================
    // ACTION: Process Refund (with edit payload)
    // ========================================
    if (actionType === "processRefund") {
      const { refundMethod, refundOrderId, productSwap, bundleSwaps, additionalProducts, removedProducts, quantityChanges } = formData;

      const editManager = new TimelineEditManager({
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType: isBundle ? 'bundle' : 'subscription',
        deliveryIndex: timelineIndex,
        timeline,
        subscription,
        shop,
        dummyVariantId,
        admin,
        initiatedBy: "merchant",
      });

      const result = await editManager.processRefund(
        { productSwap, bundleSwaps, additionalProducts, removedProducts, quantityChanges },
        refundMethod,
        refundOrderId
      );

      if (!result.success) {
        return json({ success: false, error: result.error }, { status: result.error?.includes("required") ? 400 : 500 });
      }

      return json(result);
    }

    // ========================================
    // ACTION: Save Changes (zero total - no payment)
    // ========================================
    if (actionType === "saveChanges") {
      const { productSwap, bundleSwaps, additionalProducts, removedProducts, quantityChanges, freebies } = formData;

      const editManager = new TimelineEditManager({
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType: isBundle ? 'bundle' : 'subscription',
        deliveryIndex: timelineIndex,
        timeline,
        subscription,
        shop,
        dummyVariantId,
        admin,
        initiatedBy: "merchant",
      });

      const result = await editManager.saveChanges({
        productSwap, bundleSwaps, additionalProducts, removedProducts, quantityChanges, freebies
      });

      if (!result.success) {
        return json({ success: false, error: result.error }, { status: 400 });
      }

      return json(result);
    }

    // ========================================
    // ACTION: Get Refundable Orders
    // ========================================
    if (actionType === "getRefundableOrders") {
      console.log(`📋 [V2 ACTION] Fetching refundable orders for subscription ${subscriptionId}`);

      const refundableOrders = await getRefundableOrders(
        admin,
        subscription.parent_order_id,
        timelineEntry
      );

      return json({
        success: true,
        refundableOrders,
      });
    }

    // ========================================
    // ACTION: Send Payment Reminder Email
    // Supports both PAYG reminders and prepaid edit payments
    // Manual send only - no DB updates (those happen via queue manager)
    // ========================================
    if (actionType === "sendReminder") {
      const paymentMethod = timelineEntry.payment_method;

      if (!timelineEntry.latest_payment_link) {
        return json({
          success: false,
          error: "No payment link available for this delivery",
        }, { status: 400 });
      }

      // Determine email type based on payment method
      const emailType = paymentMethod === "pay_as_you_go" ? "payg_reminder" : "prepaid_edit";

      console.log(`📧 [V2 ACTION] Sending ${emailType} email for delivery ${timelineIndex}`);

      const emailResult = await sendPaymentReminderEmail({
        shop,
        customerEmail: subscription.customerEmail,
        customerName: subscription.customer,
        subscriptionCode: isBundle ? subscription.bundleCode : subscription.subscriptionCode,
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType: isBundle ? 'bundle' : 'subscription',
        deliveryData: timelineEntry,
        deliveryIndex: timelineIndex,
        emailType,
      });

      if (!emailResult.success) {
        return json({
          success: false,
          error: emailResult.error || "Failed to send reminder email",
        }, { status: 500 });
      }

      console.log(`✅ [V2 ACTION] ${emailType} email sent to ${subscription.customerEmail}`);

      return json({
        success: true,
        message: `Payment email sent to ${subscription.customerEmail}`,
      });
    }

    // ========================================
    // ACTION: Calculate Shipping for Edit Preview
    // Real-time shipping calculation as admin makes changes
    // ========================================
    if (actionType === "calculateShipping") {
      const { products } = formData;

      if (!products || products.length === 0) {
        return json({
          success: true,
          newShippingCost: 0,
          originalShippingCost: 0,
          shippingDifference: 0,
          selectedService: '',
          availableRates: [],
          newTaxAmount: 0,
          originalTaxAmount: 0,
          taxDifference: 0,
        });
      }

      // Get shipping address from subscription
      const shippingAddress = {
        address1: subscription.shipping_address_line1,
        city: subscription.shipping_city,
        province: subscription.shipping_state,
        country: subscription.shipping_country || 'US',
        postalCode: subscription.shipping_postal_code,
      };

      // Get original shipping and tax from timeline entry
      const originalShippingCost = timelineEntry.shippingCost || 0;
      const originalShippingService = timelineEntry.shippingTitles?.[0];
      const originalTaxAmount = timelineEntry.taxesIncluded ? 0 : (timelineEntry.taxAmount || 0);

      // Calculate discount percentage from timeline products (for accurate tax calculation)
      const timelineProducts = timelineEntry.products || [];
      let discountPercent = 0;
      for (const p of timelineProducts) {
        if (p.originalPrice && p.price && p.originalPrice > p.price) {
          discountPercent = Math.round(((p.originalPrice - p.price) / p.originalPrice) * 10000) / 100;
          break; // Use first product's discount (assuming uniform discount)
        }
      }

      console.log(`🚢 [V2 ACTION] calculateShipping for ${products.length} products (discount: ${discountPercent}%)`);

      const result = await calculateEditShipping(admin, {
        products,
        shippingAddress,
        originalShippingCost,
        originalShippingService,
        originalTaxAmount,
        // Apply same discount as original order for accurate tax comparison
        appliedDiscount: discountPercent > 0 ? {
          valueType: 'PERCENTAGE',
          value: discountPercent,
          description: 'Subscription discount',
        } : undefined,
      });

      return json(result);
    }

    // ========================================
    // ACTION: Push to Shopify (Instant Order Placement)
    // ========================================
    if (actionType === "pushToShopify") {
      if (timelineEntry.status === 1) {
        return json({
          success: false,
          error: "Order has already been completed",
        }, { status: 400 });
      }

      // PAYG: Send payment link email (same as sendReminder action)
      if (timelineEntry.payment_method === "pay_as_you_go") {
        const paymentLink = timelineEntry.payment_link || timelineEntry.latest_payment_link;
        if (!paymentLink) {
          return json({
            success: false,
            error: "No payment link available for this delivery",
          }, { status: 400 });
        }

        console.log(`📧 [V2 ACTION] pushToShopify PAYG - Sending payment email for delivery ${timelineIndex}`);

        const emailResult = await sendPaymentReminderEmail({
          shop,
          customerEmail: subscription.customerEmail,
          customerName: subscription.customer,
          subscriptionCode: isBundle ? subscription.bundleCode : subscription.subscriptionCode,
          subscriptionId: parseInt(subscriptionId!),
          subscriptionType: isBundle ? 'bundle' : 'subscription',
          deliveryData: timelineEntry,
          deliveryIndex: timelineIndex,
          emailType: "payg_reminder",
        });

        if (!emailResult.success) {
          return json({
            success: false,
            error: emailResult.error || "Failed to send payment email",
          }, { status: 500 });
        }

        console.log(`✅ [V2 ACTION] Payment email sent to ${subscription.customerEmail}`);

        return json({
          success: true,
          message: `Payment link sent to ${subscription.customerEmail}`,
        });
      }

      // PREPAID: Create order immediately
      try {
        const { createorders } = await import("../utils/scheduler");

        console.log(`📦 [V2 ACTION] pushToShopify Prepaid - Creating order for delivery ${timelineIndex}`);

        const orderResult = await createorders(
          subscription.customerEmail,
          timelineEntry,
          subscriptionId,
          shop,
          isBundle ? 'bundle' : 'subscription'
        );

        if (!orderResult.success) {
          return json({
            success: false,
            error: orderResult.error || "Failed to create order",
          }, { status: 400 });
        }

        // Update timeline
        timelineEntry.status = 1;
        timelineEntry.orderName = orderResult.order?.name;
        timelineEntry.orderNumber = orderResult.order?.orderNumber;
        timelineEntry.processedAt = new Date().toISOString();
        timeline[timelineIndex] = timelineEntry;

        await db
          .update(table)
          .set({ details: JSON.stringify(timeline) })
          .where(eq(table.id, subscriptionId));

        console.log(`✅ [V2 ACTION] Order created: ${orderResult.order?.name}`);

        return json({
          success: true,
          message: `Order created! #${orderResult.order?.name}`,
          orderName: orderResult.order?.name,
        });
      } catch (error: any) {
        console.error(`❌ [V2 ACTION] pushToShopify error:`, error);
        return json({
          success: false,
          error: error.message,
        }, { status: 500 });
      }
    }

    // Resend checkout email for pending prepaid edits
    if (actionType === "resendCheckoutEmail") {
      const checkoutLink = timelineEntry.latest_payment_link;

      if (!checkoutLink) {
        return json({
          success: false,
          error: "No checkout link available for this delivery",
        }, { status: 400 });
      }

      console.log(`📧 [V2 ACTION] resendCheckoutEmail - Sending checkout email for delivery ${timelineIndex}`);

      const emailResult = await sendPaymentReminderEmail({
        shop,
        customerEmail: subscription.customerEmail,
        customerName: subscription.customer,
        subscriptionCode: isBundle ? subscription.bundleCode : subscription.subscriptionCode,
        subscriptionId: parseInt(subscriptionId!),
        subscriptionType: isBundle ? 'bundle' : 'subscription',
        deliveryData: timelineEntry,
        deliveryIndex: timelineIndex,
        emailType: "prepaid_checkout_reminder",
      });

      if (!emailResult.success) {
        return json({
          success: false,
          error: emailResult.error || "Failed to send checkout email",
        }, { status: 500 });
      }

      return json({
        success: true,
        message: `Checkout link sent to ${subscription.customerEmail}`,
      });
    }

    // Reschedule delivery
    if (actionType === "rescheduleOrder") {
      const newDate = formData.newDate;
      const rescheduleMode = formData.rescheduleMode || "current";

      if (!newDate) {
        return json({ success: false, error: "New date is required" }, { status: 400 });
      }

      const newDateTime = new Date(newDate);
      if (isNaN(newDateTime.getTime()) || newDateTime.getTime() <= Date.now()) {
        return json({ success: false, error: "Please provide a valid future date and time" }, { status: 400 });
      }

      // Cannot reschedule completed deliveries
      if (timelineEntry.status === 1) {
        return json({ success: false, error: "Cannot reschedule a completed delivery" }, { status: 400 });
      }

      try {
        console.log(`🔄 [V2 ACTION] rescheduleOrder - Rescheduling delivery ${timelineIndex} to ${newDateTime.toISOString()} (mode: ${rescheduleMode})`);

        let updatedTimeline: any[];
        let affectedCount: number;

        if (rescheduleMode === "shift_all") {
          // For shift_all: update target delivery, then recalculate all future dates using frequency
          // subscription.plan_option_code is the integer option code from DB
          // subscription.planId references subscribeTable.id (for single product subscriptions)
          // subscription.bundleId references bundleTable.id (for bundles)
          const planOptionCode = subscription.plan_option_code;
          const parentId = isBundle ? subscription.bundleId : subscription.planId;

          console.log(`🔍 [V2 ACTION] Getting frequency - planOptionCode: ${planOptionCode}, parentId: ${parentId}, isBundle: ${isBundle}`);

          // Get frequency from plan option
          const frequency = await getPlanOptionFrequency(
            planOptionCode,
            parentId,
            isBundle
          );

          if (!frequency) {
            return json({ success: false, error: "Could not determine delivery frequency" }, { status: 400 });
          }

          // First, update the target delivery
          const tempTimeline = [...timeline];
          tempTimeline[timelineIndex] = {
            ...tempTimeline[timelineIndex],
            datetime: newDateTime.toISOString(),
          };

          // Then recalculate all future deliveries using frequency (starting after targetIndex)
          const { updatedTimeline: finalTimeline, rescheduledCount } = rescheduleTimelineDates(
            tempTimeline,
            frequency,
            newDateTime,
            { startAfterIndex: timelineIndex }
          );

          updatedTimeline = finalTimeline;
          affectedCount = rescheduledCount + 1; // +1 for the target delivery

          console.log(`📅 [V2 ACTION] shift_all: Updated ${affectedCount} deliveries using frequency ${frequency.value} ${frequency.unit}`);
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
        const updateData = { details: JSON.stringify(updatedTimeline) };

        if (isBundle) {
          await db.update(bundleDetailsTable).set(updateData).where(eq(bundleDetailsTable.id, parseInt(subscriptionId!)));
        } else {
          await db.update(subscriptionDetailsTable).set(updateData).where(eq(subscriptionDetailsTable.id, parseInt(subscriptionId!)));
        }

        // Use job manager to reschedule all jobs
        const subscriptionCode = isBundle ? subscription.bundleCode : subscription.subscriptionCode;
        const jobManager = new SubscriptionJobManager({
          shop,
          subscriptionId: parseInt(subscriptionId!),
          subscriptionCode: subscriptionCode || `SUB-${subscriptionId}`,
          subscriptionType: isBundle ? 'bundle' : 'subscription',
          customerEmail: subscription.customerEmail,
          timeline: updatedTimeline,
        });
        await jobManager.rescheduleAllJobs();

        const message = rescheduleMode === "shift_all"
          ? `Successfully rescheduled ${affectedCount} deliveries. All future deliveries shifted.`
          : `Order rescheduled to ${newDateTime.toLocaleString()}`;

        console.log(`✅ [V2 ACTION] rescheduleOrder complete: ${affectedCount} delivery(s) affected`);

        // Send reschedule confirmation email (non-blocking)
        try {
          const customerData = {
            email: subscription.customerEmail || "",
            name: subscription.customer || "Customer",
            firstName: subscription.customer?.split(" ")[0] || "Customer",
          };
          const previousDate = timelineEntry.datetime;

          if (rescheduleMode === "shift_all") {
            // Reschedule all future deliveries
            await sendRescheduleAllEmail(
              shop,
              subscriptionId!,
              customerData,
              {
                deliveryNumber: timelineIndex,
                previousDate: previousDate,
                newDate: newDateTime.toISOString(),
                affectedCount: affectedCount,
                planName: subscription.planName || "Subscription Plan",
              },
              isBundle ? 'bundle' : 'subscription'
            );
          } else {
            // Reschedule single delivery
            await sendRescheduleSingleEmail(
              shop,
              subscriptionId!,
              timelineIndex,
              customerData,
              {
                previousDate: previousDate,
                newDate: newDateTime.toISOString(),
                planName: subscription.planName || "Subscription Plan",
              },
              isBundle ? 'bundle' : 'subscription'
            );
          }
        } catch (emailError) {
          console.error("⚠️ Failed to send reschedule confirmation email:", emailError);
        }

        return json({
          success: true,
          message,
          affectedCount,
          updatedDate: newDateTime.toISOString(),
        });
      } catch (error) {
        console.error("❌ [V2 ACTION] Reschedule error:", error);
        return json({ success: false, error: "Failed to reschedule order. Please try again." }, { status: 500 });
      }
    }

    // Unknown action
    return json({
      success: false,
      error: `Unknown action: ${actionType}`,
    }, { status: 400 });

  } catch (error) {
    console.error("❌ [V2 ACTION] Error:", error);
    return json({
      success: false,
      error: error.message || "An error occurred",
    }, { status: 500 });
  }
};



// ==========================================
// COMPONENT
// ==========================================

export default function TimelineOrderPage() {
  const {
    shop,
    subscriptionId,
    timelineIndex,
    timelineEntry,
    subscriptionData,
    isBundle,
    timeline,
    bundleProductDetails,
    freebieProductDetails,
    shopCurrency,
    dummyVariantId,
    hasUnpaidPriorDelivery,
  } = useLoaderData<typeof loader>();

  const navigate = useNavigate();
  const fetcher = useFetcher();

  // V2: State for cart URL - initialized from timeline entry's latest_payment_link
  const [cartUrl, setCartUrl] = useState<string | null>(timelineEntry.latest_payment_link || null);
  const [previewTotalCharge, setPreviewTotalCharge] = useState<number>(0);
  const [refundPayload, setRefundPayload] = useState<any>(null);

  // Handle fetcher response
  // Note: Remix automatically revalidates loaders after fetcher actions complete
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data) {
      if (fetcher.data.success) {
        shopify.toast.show(
          fetcher.data.message || "Action completed successfully",
          {
            duration: 3000,
          },
        );
        // V2: Capture cart URL if returned
        if (fetcher.data.cartUrl) {
          setCartUrl(fetcher.data.cartUrl);
        }
      } else if (fetcher.data.error) {
        shopify.toast.show(fetcher.data.error || "An error occurred", {
          duration: 5000,
          isError: true,
        });
      }
    }
  }, [fetcher.state, fetcher.data]);

  // Edit state (inline editing - no modal)
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [originalProduct, setOriginalProduct] = useState(null);
  const [bundleProductSwaps, setBundleProductSwaps] = useState({}); // Track swaps for each bundle product by index
  const [swappingBundleProductIndex, setSwappingBundleProductIndex] = useState(null); // Track which bundle product is being swapped
  const [freebies, setFreebies] = useState([]);
  const [additionalProducts, setAdditionalProducts] = useState([]);
  const [removedProducts, setRemovedProducts] = useState([]); // Track removed existing products
  const [isSelectingProduct, setIsSelectingProduct] = useState(false);
  const [isSelectingFreebie, setIsSelectingFreebie] = useState(false);
  const [isSelectingAdditional, setIsSelectingAdditional] = useState(false);
  const [activeSection, setActiveSection] = useState("main");
  const [isProcessing, setIsProcessing] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refundAmount, setRefundAmount] = useState(0);
  const [refundReason, setRefundReason] = useState("");
  const [refundableOrders, setRefundableOrders] = useState<RefundableOrder[]>([]);
  const [selectedRefundOrder, setSelectedRefundOrder] = useState<string | null>(null);
  const [loadingRefundableOrders, setLoadingRefundableOrders] = useState(false);
  const [showOrderSelection, setShowOrderSelection] = useState(false);
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [pushToShopifyModalOpen, setPushToShopifyModalOpen] = useState(false);
  const [isClient, setIsClient] = useState(false);

  // V2: Real-time shipping calculation
  const shippingFetcher = useFetcher();
  const [availableShippingRates, setAvailableShippingRates] = useState<Array<{
    handle: string;
    title: string;
    price: number;
    currencyCode: string;
  }>>([]);
  const [selectedShippingRate, setSelectedShippingRate] = useState<{
    title: string;
    price: number;
  } | null>(null);
  const [originalShippingCost, setOriginalShippingCost] = useState<number>(0);
  const [calculatedShipping, setCalculatedShipping] = useState<{
    difference: number;
    original: number;
    new: number;
    service: string;
    taxDifference?: number;
    originalTax?: number;
    newTax?: number;
  } | null>(null);

  // V2: Removed payment method tracking states

  // Fix hydration issues
  useEffect(() => {
    setIsClient(true);
  }, []);

  // V2: Detect pending update and create working timeline entry
  const pendingUpdate = useMemo(() => {
    const updates = timelineEntry.updates || [];
    return updates.find((u: any) => u.payment_status === "pending" || u.payment_status === "pending_refund");
  }, [timelineEntry.updates]);

  // Create working timeline entry with pending changes applied (inline to avoid server import)
  const workingTimelineEntry = useMemo(() => {
    if (!pendingUpdate) {
      return timelineEntry;
    }

    // Deep clone
    const working = JSON.parse(JSON.stringify(timelineEntry));
    const changes = pendingUpdate.changes || [];

    // Apply each change
    for (const change of changes) {
      switch (change.type) {
        case "product_swap":
          if (!isBundle && change.to_product) {
            working.variantId = change.to_product.variantId;
            working.productId = change.to_product.productId;
            working.productTitle = change.to_product.title;
            working.price = change.to_product.price;
            if (working.products && working.products.length > 0) {
              working.products[0] = {
                ...working.products[0],
                variantId: change.to_product.variantId,
                productId: change.to_product.productId,
                productTitle: change.to_product.title,
                price: change.to_product.price,
              };
            }
          }
          break;
        case "bundle_product_swap":
          if (isBundle && change.to_product) {
            const productsKey = working.products ? "products" : "bundle_products";
            const products = working[productsKey] || [];
            if (products[change.index]) {
              products[change.index] = {
                ...products[change.index],
                variantId: change.to_product.variantId,
                productId: change.to_product.productId,
                productTitle: change.to_product.title,
                price: change.to_product.price,
              };
              working[productsKey] = products;
            }
          }
          break;
        case "add_products":
          if (!working.additionalProducts) working.additionalProducts = [];
          for (const product of (change.products || [])) {
            working.additionalProducts.push({
              variantId: product.variantId,
              productId: product.productId,
              title: product.title,
              price: product.price,
              quantity: product.quantity || 1,
              image: null,
            });
          }
          break;
        case "remove_products":
          if (working.additionalProducts) {
            for (const product of (change.products || [])) {
              const idx = working.additionalProducts.findIndex((p: any) => p.variantId === product.variantId);
              if (idx !== -1) working.additionalProducts.splice(idx, 1);
            }
          }
          break;
        case "quantity_change":
          if (working.additionalProducts) {
            for (const qtyChange of (change.products || [])) {
              const product = working.additionalProducts.find((p: any) => p.variantId === qtyChange.variantId);
              if (product) product.quantity = qtyChange.to_quantity;
            }
          }
          break;
      }
    }

    // Recalculate totals
    const productsKey = working.products ? "products" : (isBundle ? "bundle_products" : null);
    const additionalProducts = working.additionalProducts || [];
    let newSubtotal = 0;
    if (productsKey && working[productsKey]) {
      newSubtotal = working[productsKey].reduce((sum: number, p: any) => sum + ((p.price || 0) * (p.quantity || 1)), 0);
    } else if (!isBundle && working.price) {
      newSubtotal = working.price * (working.quantity || 1);
    }
    newSubtotal += additionalProducts.reduce((sum: number, p: any) => sum + ((p.price || 0) * (p.quantity || 1)), 0);
    working.subtotalAmount = newSubtotal;
    working.totalAmount = newSubtotal + (working.shippingCost || 0) + (working.taxAmount || 0);

    console.log("📋 [V2] Working timeline entry created from pending update:", {
      pendingUpdateIndex: pendingUpdate.update_index,
      totalCharge: pendingUpdate.total_charge,
      newSubtotal: working.subtotalAmount,
    });

    return working;
  }, [timelineEntry, pendingUpdate, isBundle]);

  // V2: Removed payment method tracking useEffect

  // V2: Build products list for shipping calculation
  const buildProductsForShipping = useCallback(() => {
    const products: { variantId: string; quantity: number }[] = [];

    // Get base products from working timeline entry
    const baseProducts = workingTimelineEntry.products || [];
    baseProducts.forEach((p: any) => {
      products.push({ variantId: p.variantId, quantity: p.quantity || 1 });
    });

    // Apply swap (single product subscription)
    if (selectedProduct && !isBundle) {
      const originalVariantId = originalProduct?.variantId || timelineEntry.products?.[0]?.variantId;
      const idx = products.findIndex(p => p.variantId === originalVariantId);
      if (idx >= 0) {
        products[idx].variantId = selectedProduct.variantId;
      }
    }

    // Apply bundle swaps
    if (isBundle && Object.keys(bundleProductSwaps).length > 0) {
      Object.entries(bundleProductSwaps).forEach(([indexStr, swap]: [string, any]) => {
        const bundleIdx = parseInt(indexStr);
        if (products[bundleIdx]) {
          products[bundleIdx].variantId = swap.variantId;
        }
      });
    }

    // Add additional products
    additionalProducts.forEach((p: any) => {
      products.push({ variantId: p.variantId, quantity: p.quantity || 1 });
    });

    // Remove products that were removed
    const removedVariantIds = removedProducts.map((p: any) => p.variantId);
    return products.filter(p => !removedVariantIds.includes(p.variantId) && p.quantity > 0);
  }, [workingTimelineEntry, selectedProduct, originalProduct, isBundle, bundleProductSwaps, additionalProducts, removedProducts, timelineEntry]);

  // V2: Trigger shipping calculation when there are actual edits
  const hasEdits = !!(selectedProduct || Object.keys(bundleProductSwaps).length > 0 || additionalProducts.length > 0 || removedProducts.length > 0);

  useEffect(() => {
    // Only calculate shipping when there are actual edits
    if (!hasEdits) return;

    const products = buildProductsForShipping();
    if (products.length === 0) return;

    // Debounce shipping calculation
    const timer = setTimeout(() => {
      shippingFetcher.submit(
        { action: "calculateShipping", products },
        { method: "post", encType: "application/json" }
      );
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasEdits, selectedProduct?.variantId, JSON.stringify(Object.keys(bundleProductSwaps)), additionalProducts.length, removedProducts.length]);

  // V2: Handle shipping calculation response - populate available rates
  const lastFetcherDataRef = useRef<any>(null);
  useEffect(() => {
    // Prevent processing same data twice
    if (!shippingFetcher.data?.success || shippingFetcher.data === lastFetcherDataRef.current) return;
    lastFetcherDataRef.current = shippingFetcher.data;

    const rates = shippingFetcher.data.availableRates || [];
    setAvailableShippingRates(rates);
    setOriginalShippingCost(shippingFetcher.data.originalShippingCost || 0);

    // Auto-select: try to match original service, otherwise use first rate
    const originalService = timelineEntry.shippingTitles?.[0]?.toLowerCase()?.trim();
    let defaultRate = rates[0];

    if (originalService && rates.length > 0) {
      const matchedRate = rates.find((r: any) =>
        r.title.toLowerCase().trim() === originalService ||
        r.title.toLowerCase().includes(originalService) ||
        originalService.includes(r.title.toLowerCase())
      );
      if (matchedRate) defaultRate = matchedRate;
    }

    if (defaultRate) {
      setSelectedShippingRate({ title: defaultRate.title, price: defaultRate.price });
    }
  }, [shippingFetcher.data, timelineEntry.shippingTitles]);

  // V2: Update calculatedShipping when selected rate changes
  // Also capture tax difference from the shipping calculation response
  useEffect(() => {
    if (selectedShippingRate) {
      const difference = Math.round((selectedShippingRate.price - originalShippingCost) * 100) / 100;
      // Get tax info from the latest fetcher response
      const taxDifference = shippingFetcher.data?.taxDifference || 0;
      const originalTax = shippingFetcher.data?.originalTaxAmount || 0;
      const newTax = shippingFetcher.data?.newTaxAmount || 0;
      setCalculatedShipping({
        difference,
        original: originalShippingCost,
        new: selectedShippingRate.price,
        service: selectedShippingRate.title,
        taxDifference,
        originalTax,
        newTax,
      });
    }
  }, [selectedShippingRate, originalShippingCost, shippingFetcher.data]);

  // Format date
  const formatDate = (dateString?: string) => {
    if (!dateString) return "N/A";
    return new Date(dateString).toLocaleDateString();
  };

  // Handle reschedule submission
  const handleRescheduleSubmit = useCallback(
    (newDate: Date, mode: string) => {
      fetcher.submit(
        {
          action: "rescheduleOrder",
          newDate: newDate.toISOString(),
          rescheduleMode: mode || "current"
        },
        { method: "post", encType: "application/json" },
      );
      setRescheduleModalOpen(false);
    },
    [fetcher],
  );

  // Handle push to shopify submission
  const handlePushToShopify = useCallback(() => {
    fetcher.submit(
      { action: "pushToShopify" },
      { method: "post", encType: "application/json" },
    );
    setPushToShopifyModalOpen(false);
  }, [fetcher]);

  // Handle resend checkout email for pending prepaid edits
  const handleResendCheckoutEmail = useCallback(() => {
    fetcher.submit(
      { action: "resendCheckoutEmail" },
      { method: "post", encType: "application/json" },
    );
  }, [fetcher]);

  // Handle discard changes - reset to saved state
  const handleDiscardChanges = useCallback(() => {
    // Reset to original state - only discard NEW changes
    // Keep existing swap (already saved to DB)
    if (selectedProduct && !selectedProduct.isExisting) {
      setSelectedProduct(null);
    }

    // Reset to existing items only (remove new ones)
    setAdditionalProducts(
      (timelineEntry.additionalProducts || []).map((p: any) => ({
        ...p,
        id: p.variantId,
        isExisting: true,
      }))
    );

    setFreebies(
      (timelineEntry.freebieIds || []).map((variantId: string, index: number) => {
        const productDetails = freebieProductDetails[variantId];
        if (productDetails) {
          return {
            id: productDetails.id,
            variantId: productDetails.variantId,
            title: productDetails.title,
            quantity: 1,
            price: 0,
            image: productDetails.image,
            isExisting: true,
          };
        } else {
          return {
            id: `fallback_${index}`,
            variantId: variantId,
            title: `Product (ID: ${variantId.replace("gid://shopify/ProductVariant/", "")})`,
            quantity: 1,
            price: 0,
            isExisting: true,
            isPlaceholder: true,
          };
        }
      })
    );

    // Reset removed products (clear all removals)
    setRemovedProducts([]);

    // Reset bundle product swaps to existing saved swaps only
    if (timelineEntry.swap_status === "pending" && timelineEntry.swapped_bundle_products) {
      try {
        const swappedBundleProducts = JSON.parse(timelineEntry.swapped_bundle_products);
        const loadedSwaps: Record<string, any> = {};
        Object.keys(swappedBundleProducts).forEach((index) => {
          loadedSwaps[index] = {
            ...swappedBundleProducts[index],
            isExisting: true,
          };
        });
        setBundleProductSwaps(loadedSwaps);
      } catch (error) {
        console.error("Error parsing swapped bundle products:", error);
        setBundleProductSwaps({});
      }
    } else {
      // No pending bundle swaps - clear all
      setBundleProductSwaps({});
    }
  }, [timelineEntry, selectedProduct, freebieProductDetails]);

  // Build items array from timeline data
  const items = [];

  // Main product (using standardized products array)
  const mainProduct = timelineEntry.products?.[0];
  if (mainProduct) {
    items.push({
      title: mainProduct.productTitle,
      variantTitle: null,
      quantity: mainProduct.quantity || 1,
      price: mainProduct.price,
    });
  }

  // Additional products
  if (
    timelineEntry.additionalProducts &&
    timelineEntry.additionalProducts.length > 0
  ) {
    timelineEntry.additionalProducts.forEach((product: any) => {
      items.push({
        title: product.productTitle || product.title,
        variantTitle: product.variantTitle || null,
        quantity: product.quantity || 1,
        price: product.price,
      });
    });
  }

  // Freebies
  if (timelineEntry.freebieIds && timelineEntry.freebieIds.length > 0) {
    timelineEntry.freebieIds.forEach((freebieId: string) => {
      items.push({
        title: "Freebie Item",
        variantTitle: `Variant ID: ${freebieId}`,
        quantity: 1,
        price: 0,
        isFreebie: true,
      });
    });
  }

  const deliveryNumber = timelineEntry.deliveryNumber || timelineIndex + 1;

  // Initialize data on mount
  useEffect(() => {
    // Set original product
    // If swap was completed, use the stored original product details
    // Otherwise use the current timeline entry details
    if (
      timelineEntry.swap_status === "completed" &&
      timelineEntry.original_product_title
    ) {
      setOriginalProduct({
        id: timelineEntry.original_variant_id || "",
        title: timelineEntry.original_product_title || "Unknown Product",
        price: parseFloat(timelineEntry.original_price || 0),
      });
    } else {
      // Use standardized products array
      const mainProd = timelineEntry.products?.[0];
      setOriginalProduct({
        id: mainProd?.variantId || "",
        title: mainProd?.productTitle || "Unknown Product",
        price: parseFloat(mainProd?.price || 0),
      });
    }

    // Load existing additional products (use workingTimelineEntry to include pending changes)
    // Mark them all as existing since they represent the current/pending state
    const existingAdditionalProducts = (
      workingTimelineEntry.additionalProducts || []
    ).map((p: any) => ({
      ...p,
      id: p.variantId,
      isExisting: true, // These are either saved or part of pending update
    }));
    setAdditionalProducts(existingAdditionalProducts);


    // Load existing freebies
    if (
      timelineEntry.freebieIds &&
      timelineEntry.freebieIds.length > 0 &&
      freebieProductDetails
    ) {
      const existingFreebieObjects = timelineEntry.freebieIds.map(
        (variantId, index) => {
          const productDetails = freebieProductDetails[variantId];
          if (productDetails) {
            return {
              id: productDetails.id,
              variantId: productDetails.variantId,
              title: productDetails.title,
              quantity: 1,
              price: 0,
              image: productDetails.image,
              isExisting: true,
            };
          } else {
            return {
              id: `fallback_${index}`,
              variantId: variantId,
              title: `Product (ID: ${variantId.replace("gid://shopify/ProductVariant/", "")})`,
              quantity: 1,
              price: 0,
              isExisting: true,
              isPlaceholder: true,
            };
          }
        },
      );
      setFreebies(existingFreebieObjects);
    } else {
      // No freebies - clear freebies state
      setFreebies([]);
    }

    // Load existing product swap
    // - If pending: Load to show as "will replace after payment"
    // - If completed: Don't load (it's already the main product)
    if (
      timelineEntry.swap_status === "pending" &&
      timelineEntry.swapped_product_details
    ) {
      try {
        const swappedProduct = JSON.parse(
          timelineEntry.swapped_product_details,
        );
        console.log("🔄 Loading pending product swap:", swappedProduct);

        setSelectedProduct({
          ...swappedProduct,
          isExisting: true, // Already saved to DB
        });
      } catch (error) {
        console.error("Error parsing swapped product details:", error);
      }
    } else {
      // No pending swap - clear selectedProduct state
      setSelectedProduct(null);
    }

    // Load pending bundle product swaps (same pattern)
    if (
      timelineEntry.swap_status === "pending" &&
      timelineEntry.swapped_bundle_products
    ) {
      try {
        const swappedBundleProducts = JSON.parse(
          timelineEntry.swapped_bundle_products,
        );
        console.log("🔄 Loading pending bundle swaps:", swappedBundleProducts);

        // Load each swapped product into bundleProductSwaps state
        const loadedSwaps = {};
        Object.keys(swappedBundleProducts).forEach(index => {
          loadedSwaps[index] = {
            ...swappedBundleProducts[index],
            isExisting: true, // Already saved to DB
          };
        });

        setBundleProductSwaps(loadedSwaps);
      } catch (error) {
        console.error("Error parsing swapped bundle products:", error);
      }
    } else {
      // No pending bundle swaps - clear bundleProductSwaps state
      setBundleProductSwaps({});
    }

    // Reconstruct edit states from pending update changes (V2 approach)
    if (pendingUpdate?.changes?.length > 0) {
      console.log("📋 [V2] Reconstructing edit states from pending update changes:", pendingUpdate.changes);

      for (const change of pendingUpdate.changes) {
        switch (change.type) {
          case "product_swap":
            if (change.to_product) {
              setSelectedProduct({
                id: change.to_product.variantId,
                variantId: change.to_product.variantId,
                productId: change.to_product.productId,
                title: change.to_product.title,
                price: change.to_product.price,
                isExisting: true,
              });
              setOriginalProduct({
                id: change.from_product?.variantId || "",
                title: change.from_product?.title || "",
                price: change.from_product?.price || 0,
              });
            }
            break;
          case "bundle_product_swap":
            setBundleProductSwaps(prev => ({
              ...prev,
              [change.index]: {
                ...change.to_product,
                originalVariantId: change.from_product?.variantId,
                originalTitle: change.from_product?.title,
                originalPrice: change.from_product?.price,
                priceDifference: change.price_difference,
                isExisting: true,
              },
            }));
            break;
          case "remove_products":
            if (change.products?.length > 0) {
              setRemovedProducts(change.products.map((p: any) => ({
                variantId: p.variantId,
                title: p.title,
                price: p.price,
                quantity: p.quantity || 1,
              })));
            }
            break;
          // add_products handled by workingTimelineEntry.additionalProducts
          // quantity_change handled by workingTimelineEntry.additionalProducts quantities
        }
      }
    } else {
      // No pending update - clear edit states
      setRemovedProducts([]);
      if (!timelineEntry.swap_status) {
        setSelectedProduct(null);
        setBundleProductSwaps({});
      }
    }

    // Clear temporary UI states
    setSwappingBundleProductIndex(null);
    setIsSelectingProduct(false);
    setIsSelectingFreebie(false);
    setIsSelectingAdditional(false);
  }, [timelineEntry, workingTimelineEntry, freebieProductDetails, pendingUpdate]);

  // Debug: Monitor selectedProduct changes
  useEffect(() => {
    console.log("🔍 selectedProduct state changed:", selectedProduct);
  }, [selectedProduct]);

  // Handle fetcher response
  useEffect(() => {
    if (fetcher.data && fetcher.state === "idle") {
      console.log("📦 Fetcher response:", fetcher.data);

      if (fetcher.data.success && fetcher.data.requiresRefund) {
        // Changes saved but require refund (customer is owed money)
        if (selectedProduct) {
          setSelectedProduct((prev) => ({ ...prev, isExisting: true }));
        }
        setAdditionalProducts((prev) =>
          prev.map((p) => ({ ...p, isExisting: true })),
        );

        shopify.toast.show(fetcher.data.message, {
          duration: 5000,
        });

        // Automatically open refund modal with the amount
        setRefundAmount(fetcher.data.refundAmount || 0);
        setShowRefundModal(true);
      } else if (
        fetcher.data.success &&
        fetcher.data.changesCompleted &&
        !fetcher.data.requiresRefund
      ) {
        // Changes completed without payment or refund (totalChargeAmount === 0)
        // Remix will automatically revalidate loader → useEffect will sync states
        shopify.toast.show(fetcher.data.message, {
          duration: 3000,
        });
      } else if (
        fetcher.data.success &&
        fetcher.data.message &&
        fetcher.data.message.includes("freebie")
      ) {
        // Freebies saved directly
        setFreebies((prev) => prev.map((f) => ({ ...f, isExisting: true })));

        shopify.toast.show(fetcher.data.message, {
          duration: 3000,
        });
      } else if (fetcher.data.error) {
        shopify.toast.show("Error: " + fetcher.data.error, {
          duration: 5000,
          isError: true,
        });
      }
    }
  }, [fetcher.data, fetcher.state]);

  // Product selection handlers
  const handleProductSelect = async (bundleProductIndex = null) => {
    if (!window.shopify?.resourcePicker) {
      alert(
        "Resource picker is not available. Please refresh the page and try again.",
      );
      return;
    }

    try {
      setIsSelectingProduct(true);

      // If swapping a bundle product, track which one
      if (bundleProductIndex !== null) {
        setSwappingBundleProductIndex(bundleProductIndex);
      }

      const products = await window.shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: false,
      });

      if (products && products.length > 0) {
        const product = products[0];
        const variant = product.variants?.[0];

        console.log("📦 Product selected from picker:", {
          productTitle: product.title,
          productId: product.id,
          variantId: variant?.id,
          variantPrice: variant?.price,
          image: product.images?.[0]?.originalSrc,
          fullProduct: product,
          bundleProductIndex: bundleProductIndex,
        });

        if (variant) {
          const newProduct = {
            id: variant.id,
            variantId: variant.id,
            productId: product.id,
            title: product.title,
            price: parseFloat(variant.price),
            image: product.images?.[0]?.originalSrc,
            isExisting: false, // Mark as NEW (not saved to DB yet)
          };

          // If swapping a bundle product, store in bundleProductSwaps
          if (bundleProductIndex !== null) {
            const originalProduct = bundleProductDetails[bundleProductIndex];
            console.log(`✅ Setting bundle product swap at index ${bundleProductIndex}:`, newProduct);
            const rawPriceDiff = (parseFloat(variant.price) || 0) - (originalProduct?.price || 0);
            const roundedPriceDiff = Math.round(rawPriceDiff * 100) / 100; // Round to 2 decimals
            setBundleProductSwaps(prev => ({
              ...prev,
              [bundleProductIndex]: {
                ...newProduct,
                originalPrice: originalProduct?.price || 0, // Store original price for calculation
                priceDifference: roundedPriceDiff,
              }
            }));
          } else {
            // Regular single product swap
            console.log("✅ Setting selectedProduct state:", newProduct);
            setSelectedProduct(newProduct);
          }
        }
      }
    } catch (error) {
      console.error("Error selecting product:", error);
      alert("Error opening product picker: " + error.message);
    } finally {
      setIsSelectingProduct(false);
      setSwappingBundleProductIndex(null);
    }
  };

  // Freebie handlers
  const handleAddFreebie = async () => {
    if (!window.shopify?.resourcePicker) {
      alert(
        "Resource picker is not available. Please refresh the page and try again.",
      );
      return;
    }

    try {
      setIsSelectingFreebie(true);
      const products = await window.shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: true,
      });

      if (products && products.length > 0) {
        const newFreebies = products.map((product) => ({
          id: product.id,
          variantId: product.variants?.[0]?.id,
          title: product.title,
          quantity: 1,
          price: 0,
          isExisting: false,
        }));

        setFreebies((prev) => [...prev, ...newFreebies]);
      }
    } catch (error) {
      console.error("Error adding freebies:", error);
      alert("Error opening freebie picker: " + error.message);
    } finally {
      setIsSelectingFreebie(false);
    }
  };

  const handleEditFreebie = async (index) => {
    if (!window.shopify?.resourcePicker) {
      alert(
        "Resource picker is not available. Please refresh the page and try again.",
      );
      return;
    }

    try {
      const products = await window.shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: false,
      });

      if (products && products.length > 0) {
        const product = products[0];
        const updatedFreebie = {
          id: product.id,
          variantId: product.variants?.[0]?.id,
          title: product.title,
          quantity: freebies[index].quantity || 1,
          price: 0,
          isExisting: freebies[index].isExisting || false,
        };

        setFreebies((prev) =>
          prev.map((item, i) => (i === index ? updatedFreebie : item)),
        );
      }
    } catch (error) {
      console.error("Error editing freebie:", error);
      alert("Error opening freebie picker: " + error.message);
    }
  };

  const handleRemoveFreebie = (index) => {
    setFreebies((prev) => prev.filter((_, i) => i !== index));
  };

  // Additional product handlers
  const handleAddAdditionalProduct = async () => {
    // Prevent multiple clicks
    if (isSelectingAdditional) {
      console.log("🔵 Already selecting additional products, ignoring click");
      return;
    }

    if (!window.shopify?.resourcePicker) {
      alert(
        "Resource picker is not available. Please refresh the page and try again.",
      );
      return;
    }

    try {
      setIsSelectingAdditional(true);
      console.log("🔵 Opening product picker for additional products");

      const products = await window.shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: true,
      });

      console.log("🔵 Selected products:", products);

      if (products && products.length > 0) {
        const newProducts = products.map((product) => ({
          id: product.id,
          variantId: product.variants?.[0]?.id,
          title: product.title,
          quantity: 1,
          price: parseFloat(product.variants?.[0]?.price || 0),
          isExisting: false,
        }));

        console.log("🔵 Adding new products:", newProducts);
        setAdditionalProducts((prev) => {
          console.log("🔵 Previous additional products:", prev);
          const updated = [...prev, ...newProducts];
          console.log("🔵 Updated additional products:", updated);
          return updated;
        });
      }
    } catch (error) {
      console.error("Error adding additional products:", error);
      alert("Error opening additional product picker: " + error.message);
    } finally {
      setIsSelectingAdditional(false);
    }
  };

  const handleEditAdditionalProduct = async (index) => {
    if (!window.shopify?.resourcePicker) {
      alert(
        "Resource picker is not available. Please refresh the page and try again.",
      );
      return;
    }

    try {
      const products = await window.shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: false,
      });

      if (products && products.length > 0) {
        const product = products[0];
        const updatedProduct = {
          id: product.id,
          variantId: product.variants?.[0]?.id,
          title: product.title,
          quantity: additionalProducts[index].quantity || 1,
          price: parseFloat(product.variants?.[0]?.price || 0),
          isExisting: additionalProducts[index].isExisting || false,
        };

        setAdditionalProducts((prev) =>
          prev.map((item, i) => (i === index ? updatedProduct : item)),
        );
      }
    } catch (error) {
      console.error("Error editing additional product:", error);
      alert("Error opening additional product picker: " + error.message);
    }
  };

  const handleRemoveAdditionalProduct = (index) => {
    const productToRemove = additionalProducts[index];

    // If this is an existing (paid for) product, add it to removedProducts list
    if (productToRemove.isExisting) {
      setRemovedProducts((prev) => [...prev, productToRemove]);
      console.log(
        `🗑️ Removing existing product: ${productToRemove.title} ($${productToRemove.price})`,
      );
    }

    setAdditionalProducts((prev) => prev.filter((_, i) => i !== index));
  };

  // V2: Generate checkout link for edits
  const handleSaveAllChanges = async () => {
    setIsProcessing(true);
    setCartUrl(null);

    // Build productSwap for single product subscriptions
    let productSwap = null;
    if (selectedProduct && !isBundle) {
      const original = originalProduct || (timelineEntry.products?.[0] ? {
        variantId: timelineEntry.products[0].variantId,
        productId: timelineEntry.products[0].productId,
        title: timelineEntry.products[0].productTitle,
        price: timelineEntry.products[0].price,
      } : null);

      if (original) {
        productSwap = {
          originalVariantId: original.variantId,
          originalProductId: original.productId,
          originalTitle: original.title,
          originalPrice: original.price,
          newVariantId: selectedProduct.variantId,
          newProductId: selectedProduct.productId,
          newTitle: selectedProduct.title,
          newPrice: selectedProduct.price,
        };
      }
    }

    // Build bundleSwaps for bundle subscriptions
    const bundleSwaps: Record<string, any> = {};
    if (isBundle && Object.keys(bundleProductSwaps).length > 0) {
      Object.entries(bundleProductSwaps).forEach(([idx, swap]: [string, any]) => {
        const originalProduct = bundleProductDetails[parseInt(idx)];
        if (originalProduct) {
          bundleSwaps[idx] = {
            index: parseInt(idx),
            originalVariantId: originalProduct.variantId,
            originalTitle: originalProduct.title,
            originalPrice: originalProduct.price,
            newVariantId: swap.variantId,
            newProductId: swap.productId,
            newTitle: swap.title,
            newPrice: swap.price,
            priceDifference: swap.price - originalProduct.price,
          };
        }
      });
    }

    // Build additionalProducts array
    const additionalProductsPayload = additionalProducts.map((p: any) => ({
      variantId: p.variantId,
      productId: p.productId,
      title: p.title,
      price: p.price,
      quantity: p.quantity || 1,
      isExisting: p.isExisting || false,
    }));

    // Build removedProducts array
    const removedProductsPayload = removedProducts.map((p: any) => ({
      variantId: p.variantId,
      title: p.title,
      price: p.price,
      quantity: p.quantity || 1,
    }));

    // TODO: Add quantity changes tracking if needed
    const quantityChanges: any[] = [];

    // Build freebies payload
    const freebiesPayload = {
      current: freebies.map((f: any) => ({
        variantId: f.variantId,
        productId: f.productId,
        title: f.title,
        isExisting: f.isExisting || false,
      })),
      original: timelineEntry.freebieIds || [],
    };

    const payload = {
      productSwap,
      bundleSwaps,
      additionalProducts: additionalProductsPayload,
      removedProducts: removedProductsPayload,
      quantityChanges,
      freebies: freebiesPayload,
      // Pass user-selected shipping rate if available
      selectedShipping: calculatedShipping ? {
        service: calculatedShipping.service,
        price: calculatedShipping.new,
        difference: calculatedShipping.difference,
        original: calculatedShipping.original,
      } : null,
    };

    // Route to different actions based on price impact
    if (previewTotalCharge > 0) {
      // Positive: Generate checkout link
      console.log("🔗 [V2] Generating checkout link:", payload);
      fetcher.submit(
        { action: "generateEditLink", ...payload },
        { method: "post", encType: "application/json" }
      );
    } else if (previewTotalCharge < 0) {
      // Negative: Show refund method picker
      console.log("💰 [V2] Refund needed, showing picker:", payload);
      setRefundPayload(payload);
      setRefundAmount(Math.abs(previewTotalCharge));
      setShowRefundModal(true);
    } else {
      // Zero: Just save changes
      console.log("✅ [V2] Saving changes (no payment):", payload);
      fetcher.submit(
        { action: "saveChanges", ...payload },
        { method: "post", encType: "application/json" }
      );
    }

    setIsProcessing(false);
  };

  // Unified CTA action handler - must be after handleSaveAllChanges
  const handleCTAAction = useCallback((action: CTAAction) => {
    switch (action) {
      case 'generateCheckoutLink':
      case 'processRefund':
      case 'saveChanges':
        handleSaveAllChanges();
        break;
      case 'sendPaymentEmail':
        handlePushToShopify();
        break;
      case 'pushToShopify':
        setPushToShopifyModalOpen(true);
        break;
      case 'resendCheckoutEmail':
        handleResendCheckoutEmail();
        break;
      case 'rescheduleDelivery':
        setRescheduleModalOpen(true);
        break;
      case 'discardChanges':
        handleDiscardChanges();
        break;
    }
  }, [handlePushToShopify, handleResendCheckoutEmail, handleDiscardChanges]);

  // V2: Removed send invoice function
  const handleSendInvoice = async () => {
    console.log("V2: Send invoice not applicable");
  };

  // V2: Fetch refundable orders for direct refund
  const handleFetchRefundableOrders = async () => {
    setLoadingRefundableOrders(true);
    setShowOrderSelection(true);

    console.log("📋 [V2] Fetching refundable orders...");

    fetcher.submit(
      { action: "getRefundableOrders" },
      { method: "post", encType: "application/json" }
    );
  };

  // Handle fetcher response for refundable orders
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.refundableOrders) {
      setRefundableOrders(fetcher.data.refundableOrders);
      setLoadingRefundableOrders(false);
      // Auto-select first order if available
      if (fetcher.data.refundableOrders.length > 0) {
        setSelectedRefundOrder(fetcher.data.refundableOrders[0].orderId);
      }
    }
  }, [fetcher.state, fetcher.data?.refundableOrders]);

  // V2: Process refund with selected method
  const handleProcessRefund = async (method: "direct" | "credit") => {
    if (!refundPayload) return;

    // For direct refund, require selected order
    if (method === "direct" && !selectedRefundOrder) {
      shopify.toast.show("Please select an order to refund from", { isError: true });
      return;
    }

    setIsProcessing(true);
    setShowRefundModal(false);
    setShowOrderSelection(false);

    console.log("💰 [V2] Processing refund:", { method, refundAmount, selectedRefundOrder });

    fetcher.submit(
      {
        action: "processRefund",
        refundMethod: method,
        refundOrderId: method === "direct" ? selectedRefundOrder : null,
        ...refundPayload,
      },
      { method: "post", encType: "application/json" }
    );

    setRefundPayload(null);
    setSelectedRefundOrder(null);
    setRefundableOrders([]);
    setIsProcessing(false);
  };

  // Reset refund modal state when closing
  const handleCloseRefundModal = () => {
    setShowRefundModal(false);
    setShowOrderSelection(false);
    setRefundableOrders([]);
    setSelectedRefundOrder(null);
    setLoadingRefundableOrders(false);
  };

  // Split changes into PAID changes and FREE changes
  // Check for quantity changes in existing products
  const hasQuantityChanges = additionalProducts.some((p) => {
    if (p.isExisting) {
      const originalProduct = (timelineEntry.additionalProducts || []).find(
        (op: any) => op.variantId === p.variantId,
      );
      if (originalProduct) {
        return (p.quantity || 1) !== (originalProduct.quantity || 1);
      }
    }
    return false;
  });

  const hasPaidChanges =
    (selectedProduct && !selectedProduct.isExisting) ||
    Object.values(bundleProductSwaps).some((swap) => !swap.isExisting) || // Bundle product swaps (only if not existing)
    additionalProducts.some((p) => !p.isExisting) ||
    removedProducts.length > 0 ||
    hasQuantityChanges; // Quantity changes also require payment/refund adjustment

  // Check for NEW freebies OR REMOVED freebies
  const hasNewFreebies = freebies.some((f) => !f.isExisting);
  const originalFreebieCount = timelineEntry.freebieIds?.length || 0;
  const currentFreebieCount = freebies.length;
  const hasRemovedFreebies = currentFreebieCount < originalFreebieCount;
  const hasFreeChanges = hasNewFreebies || hasRemovedFreebies;

  const hasAnyChanges = hasPaidChanges || hasFreeChanges;

  // V2: Payment method flag
  const isPayAsYouGo = timelineEntry.payment_method === "pay_as_you_go";

  // V2: Centralized CTA state management
  const ctaState = useMemo(() => getTimelineCTAs(
    {
      status: timelineEntry.status,
      paymentMethod: timelineEntry.payment_method as 'prepaid' | 'pay_as_you_go',
      hasLatestPaymentLink: !!timelineEntry.latest_payment_link,
      hasPendingUpdate: !!pendingUpdate,
      isBundle,
    },
    {
      hasChanges: hasAnyChanges,
      totalCharge: previewTotalCharge,
      hasUnpaidPriorDelivery,
      currency: subscriptionData.currency,
    }
  ), [timelineEntry.status, timelineEntry.payment_method, timelineEntry.latest_payment_link,
      pendingUpdate, isBundle, hasAnyChanges, previewTotalCharge, hasUnpaidPriorDelivery, subscriptionData.currency]);

  // Derive editing disabled from CTA state (backward compat)
  const isEditingDisabled = !ctaState.editing.canEditProducts;

  const orderStatus = OrderUtils.getOrderStatus(
    timelineEntry,
    subscriptionData,
  );
  const swapStatusInfo = OrderUtils.getSwapStatus(timelineEntry);
  const swapStatus = timelineEntry?.swap_status;

  return (
    <Page
      title={`${isBundle ? subscriptionData.bundleCode : subscriptionData.subscriptionCode} - Delivery #${deliveryNumber}`}
      backAction={{
        content: "Back",
        onAction: () =>
          navigate(
            isBundle
              ? `/app/bundle-order/${subscriptionId}`
              : `/app/subscribe-order/${subscriptionId}`,
          ),
      }}
    >
      <Layout>
        {/* Left Column - Items and Details */}
        <Layout.Section>
          <BlockStack gap="400">
            {/* Refund Banner */}
            {timelineEntry.refund_amount && timelineEntry.refund_amount > 0 && (
              <Banner tone="success">
                <BlockStack gap="100">
                  <Text variant="bodyMd" fontWeight="semibold">
                    💰 Refund Processed
                  </Text>
                  <Text variant="bodySm">
                    {timelineEntry.refund_method === "direct"
                      ? `Direct refund of $${timelineEntry.refund_amount} processed`
                      : `Store credit of $${timelineEntry.refund_amount} issued`}
                  </Text>
                  {timelineEntry.refund_reason && (
                    <Text variant="bodySm" tone="subdued">
                      Reason: {timelineEntry.refund_reason}
                    </Text>
                  )}
                </BlockStack>
              </Banner>
            )}

            {/* Unpaid Prior Delivery Warning */}
            {hasUnpaidPriorDelivery && (
              <Banner title="Editing Blocked" tone="warning">
                Cannot edit this delivery. There is an unpaid prior delivery that must be paid first.
              </Banner>
            )}

            {/* Status Header */}
            <Card>
              <InlineStack gap="400" align="space-between">
                <div>
                  <Text variant="headingLg" fontWeight="bold">
                    Delivery #{deliveryNumber}
                  </Text>
                  <Text variant="bodySm" tone="subdued">
                    {isBundle ? "Bundle Order" : "Subscription Order"}
                  </Text>
                </div>
                <InlineStack gap="200">
                  <Badge tone={orderStatus.tone}>{orderStatus.badge}</Badge>
                  {swapStatusInfo && (
                    <Badge tone={swapStatusInfo.tone}>
                      {swapStatusInfo.badge}
                    </Badge>
                  )}
                </InlineStack>
              </InlineStack>
            </Card>

            {/* Bundle Products OR Main Product */}
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <Text variant="headingMd" fontWeight="semibold">
                    {isBundle ? "Bundle Products" : "Main Product"}
                  </Text>
                  {!isBundle && !selectedProduct && timelineEntry.status !== 1 && !isEditingDisabled && (
                    <Button
                      onClick={() => handleProductSelect()}
                      size="slim"
                      loading={isSelectingProduct}
                    >
                      Swap product
                    </Button>
                  )}
                </InlineStack>

                {/* BUNDLE: Show all bundle products */}
                {isBundle && bundleProductDetails && bundleProductDetails.length > 0 ? (
                  <BlockStack gap="300">
                    {bundleProductDetails.map((product, idx) => {
                      const swappedProduct = bundleProductSwaps[idx];
                      const hasSwap = !!swappedProduct;

                      return (
                        <div
                          key={idx}
                          style={{
                            padding: "16px",
                            background: "#fff",
                            borderRadius: "8px",
                            border: "1px solid #e1e3e5",
                          }}
                        >
                          <BlockStack gap="300">
                            {/* Original Product */}
                            <InlineStack
                              gap="300"
                              align="space-between"
                              blockAlign="center"
                              style={{
                                padding: hasSwap ? "12px" : "0",
                                background: hasSwap ? "#fff7ed" : "transparent",
                                borderRadius: hasSwap ? "8px" : "0",
                                border: hasSwap ? "1px dashed #fed7aa" : "none",
                              }}
                            >
                              <InlineStack gap="300" blockAlign="center">
                                {product.image && (
                                  <img
                                    src={product.image}
                                    alt={product.title}
                                    style={{
                                      width: "60px",
                                      height: "60px",
                                      objectFit: "cover",
                                      borderRadius: "8px",
                                      border: "1px solid #e1e3e5",
                                    }}
                                  />
                                )}
                                <BlockStack gap="100">
                                  <Text variant="bodyMd" fontWeight="semibold">
                                    {product.title}
                                  </Text>
                                  {hasSwap && (
                                    <Badge tone="warning">Will be replaced</Badge>
                                  )}
                                  {product.isFree && (
                                    <Badge tone="success">FREE</Badge>
                                  )}
                                  <Text variant="bodySm" tone="subdued">
                                    Qty: {product.quantity || 1}
                                  </Text>
                                </BlockStack>
                              </InlineStack>
                              <InlineStack gap="200" blockAlign="center">
                                <div style={{ textAlign: 'right' }}>
                                  {/* Show original price struck through if discounted */}
                                  {product.originalPrice && product.originalPrice !== product.price && (
                                    <Text variant="bodySm" tone="subdued">
                                      <span style={{ textDecoration: 'line-through' }}>
                                        {shopCurrency}{(product.originalPrice || 0).toFixed(2)}
                                      </span>
                                    </Text>
                                  )}
                                  <Text variant="bodyMd" fontWeight="semibold">
                                    {shopCurrency}
                                    {(product.price || 0).toFixed(2)}
                                  </Text>
                                </div>
                                {!hasSwap && timelineEntry.status !== 1 && !isEditingDisabled && (
                                  <Button
                                    onClick={() => handleProductSelect(idx)}
                                    size="slim"
                                    loading={isSelectingProduct && swappingBundleProductIndex === idx}
                                  >
                                    Swap
                                  </Button>
                                )}
                              </InlineStack>
                            </InlineStack>

                            {/* Swapped Product Preview */}
                            {swappedProduct && (
                              <div
                                style={{
                                  padding: "12px",
                                  background: "#f0f9ff",
                                  borderRadius: "8px",
                                  border: "1px solid #7dd3fc",
                                }}
                              >
                                <InlineStack
                                  gap="300"
                                  align="space-between"
                                  blockAlign="center"
                                >
                                  <InlineStack gap="300" blockAlign="center">
                                    {swappedProduct.image && (
                                      <img
                                        src={swappedProduct.image}
                                        alt={swappedProduct.title}
                                        style={{
                                          width: "60px",
                                          height: "60px",
                                          objectFit: "cover",
                                          borderRadius: "8px",
                                          border: "1px solid #7dd3fc",
                                        }}
                                      />
                                    )}
                                    <BlockStack gap="100">
                                      <Text variant="bodyMd" fontWeight="semibold">
                                        {swappedProduct.title}
                                      </Text>
                                      <Badge tone="info">New product</Badge>
                                    </BlockStack>
                                  </InlineStack>
                                  <InlineStack gap="200" blockAlign="center">
                                    <BlockStack gap="100" inlineAlign="end">
                                      <Text variant="bodyMd" fontWeight="semibold">
                                        {shopCurrency}
                                        {(swappedProduct.price || 0).toFixed(2)}
                                      </Text>
                                      {swappedProduct.price !== product.price && (
                                        <Text
                                          variant="bodySm"
                                          tone={swappedProduct.price > product.price ? "critical" : "success"}
                                        >
                                          {swappedProduct.price > product.price ? "+" : ""}
                                          {shopCurrency}
                                          {(swappedProduct.price - product.price).toFixed(2)}
                                        </Text>
                                      )}
                                    </BlockStack>
                                    {!isEditingDisabled && (
                                      <Button
                                        size="slim"
                                        onClick={() => {
                                          setBundleProductSwaps(prev => {
                                            const newSwaps = { ...prev };
                                            delete newSwaps[idx];
                                            return newSwaps;
                                          });
                                        }}
                                      >
                                        Remove
                                      </Button>
                                    )}
                                  </InlineStack>
                                </InlineStack>
                              </div>
                            )}
                          </BlockStack>
                        </div>
                      );
                    })}
                    <div
                      style={{
                        padding: "12px 16px",
                        background: "#f8f9fa",
                        borderRadius: "8px",
                        border: "1px solid #e1e3e5",
                      }}
                    >
                      <InlineStack align="space-between">
                        <Text variant="bodyMd" fontWeight="semibold">
                          Bundle Total
                        </Text>
                        <div style={{ textAlign: 'right' }}>
                          {/* Show original total struck through if discounted */}
                          {(() => {
                            const originalTotal = (timelineEntry.products || []).reduce(
                              (sum, p) => sum + ((p.originalPrice || p.price || 0) * (p.quantity || 1)), 0
                            );
                            const discountedTotal = parseFloat(timelineEntry.subtotalAmount) || 0;
                            if (originalTotal > discountedTotal && originalTotal > 0) {
                              return (
                                <Text variant="bodySm" tone="subdued">
                                  <span style={{ textDecoration: 'line-through' }}>
                                    {shopCurrency}{originalTotal.toFixed(2)}
                                  </span>
                                </Text>
                              );
                            }
                            return null;
                          })()}
                          <Text variant="bodyMd" fontWeight="bold">
                            {shopCurrency}
                            {(parseFloat(timelineEntry.subtotalAmount) || 0).toFixed(2)}
                          </Text>
                        </div>
                      </InlineStack>
                    </div>
                  </BlockStack>
                ) : !isBundle ? (
                  /* SUBSCRIPTION: Show single product */
                  <div
                    style={{
                      padding: "16px",
                      background: selectedProduct ? "#fff7ed" : "#fff",
                      borderRadius: "8px",
                      border: selectedProduct
                        ? "1px dashed #fed7aa"
                        : "1px solid #e1e3e5",
                    }}
                  >
                    <InlineStack
                      gap="300"
                      align="space-between"
                      blockAlign="center"
                    >
                      <BlockStack gap="100">
                        <Text variant="bodyMd" fontWeight="semibold">
                          {selectedProduct
                            ? originalProduct?.title || timelineEntry.products?.[0]?.productTitle
                            : timelineEntry.products?.[0]?.productTitle}
                        </Text>
                        {selectedProduct && (
                          <Badge tone="warning">Will be replaced</Badge>
                        )}
                        {!selectedProduct &&
                          timelineEntry.swap_status === "completed" &&
                          timelineEntry.original_product_title && (
                            <Text variant="bodySm" tone="subdued">
                              Swapped from: {timelineEntry.original_product_title}
                            </Text>
                          )}
                      </BlockStack>
                      <BlockStack gap="100" inlineAlign="end">
                        <Text variant="bodySm" tone="subdued">
                          Qty: {timelineEntry.products?.[0]?.quantity || 1}
                        </Text>
                        <div>
                          {/* Show original price struck through if discounted */}
                          {timelineEntry.products?.[0]?.originalPrice &&
                            timelineEntry.products?.[0]?.originalPrice !== timelineEntry.products?.[0]?.price && (
                            <Text variant="bodySm" tone="subdued">
                              <span style={{ textDecoration: 'line-through' }}>
                                {shopCurrency}{(parseFloat(timelineEntry.products?.[0]?.originalPrice) || 0).toFixed(2)}
                              </span>
                            </Text>
                          )}
                          <Text variant="bodyMd" fontWeight="semibold">
                            {shopCurrency}
                            {(parseFloat(timelineEntry.products?.[0]?.price) || 0).toFixed(2)}
                          </Text>
                        </div>
                      </BlockStack>
                    </InlineStack>
                  </div>
                ) : null}

                {/* Pending Swap Product - Shows when swap_status is "pending" */}
                {selectedProduct && (
                  <div
                    style={{
                      padding: "16px",
                      background: "#f0f9ff",
                      borderRadius: "8px",
                      border: "1px solid #7dd3fc",
                    }}
                  >
                    <InlineStack
                      gap="300"
                      align="space-between"
                      blockAlign="center"
                    >
                      <InlineStack gap="300" blockAlign="center">
                        {selectedProduct.image && (
                          <img
                            src={selectedProduct.image}
                            alt={selectedProduct.title}
                            style={{
                              width: "60px",
                              height: "60px",
                              objectFit: "cover",
                              borderRadius: "8px",
                              border: "1px solid #7dd3fc",
                            }}
                          />
                        )}
                        <BlockStack gap="100">
                          <Text variant="bodyMd" fontWeight="semibold">
                            {selectedProduct.title}
                          </Text>
                          <Badge tone="info">Will replace after payment</Badge>
                        </BlockStack>
                      </InlineStack>
                      <BlockStack gap="100" inlineAlign="end">
                        <Text variant="bodySm" tone="subdued">
                          Qty: {timelineEntry.products?.[0]?.quantity || 1}
                        </Text>
                        <div>
                          <Text variant="bodyMd" fontWeight="semibold">
                            {shopCurrency}
                            {selectedProduct.price.toFixed(2)}
                          </Text>
                          {selectedProduct.price !==
                            (timelineEntry.products?.[0]?.price || 0) && (
                            <Text
                              variant="bodySm"
                              tone={
                                selectedProduct.price >
                                (timelineEntry.products?.[0]?.price || 0)
                                  ? "critical"
                                  : "success"
                              }
                            >
                              {selectedProduct.price >
                              (timelineEntry.products?.[0]?.price || 0)
                                ? "+"
                                : ""}
                              {shopCurrency}
                              {(
                                selectedProduct.price -
                                (timelineEntry.products?.[0]?.price || 0)
                              ).toFixed(2)}
                            </Text>
                          )}
                        </div>
                        {!isEditingDisabled && (
                          <Button
                            size="slim"
                            onClick={() => setSelectedProduct(null)}
                          >
                            Remove swap
                          </Button>
                        )}
                      </BlockStack>
                    </InlineStack>
                  </div>
                )}
              </BlockStack>
            </Card>

            {/* Additional Products */}
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <Text variant="headingMd" fontWeight="semibold">
                    Additional Products
                  </Text>
                  {timelineEntry.status !== 1 && !isEditingDisabled && (
                    <Button
                      onClick={handleAddAdditionalProduct}
                      size="slim"
                      loading={isSelectingAdditional}
                    >
                      Add products
                    </Button>
                  )}
                </InlineStack>

                {additionalProducts.length === 0 ? (
                  <div
                    style={{
                      padding: "32px",
                      textAlign: "center",
                      background: "#f9fafb",
                      borderRadius: "8px",
                      border: "2px dashed #d1d5db",
                    }}
                  >
                    <Text variant="bodyMd" tone="subdued">
                      No additional products added
                    </Text>
                  </div>
                ) : (
                  <BlockStack gap="200">
                    {additionalProducts.map((product, index) => (
                      <div
                        key={index}
                        style={{
                          padding: "16px",
                          background: product.isExisting
                            ? "#f0f9ff"
                            : "#fff7ed",
                          border: product.isExisting
                            ? "1px solid #7dd3fc"
                            : "1px solid #fed7aa",
                          borderRadius: "8px",
                        }}
                      >
                        <InlineStack
                          gap="300"
                          align="space-between"
                          blockAlign="center"
                        >
                          <BlockStack gap="100">
                            <Text variant="bodyMd" fontWeight="semibold">
                              {product.title}
                            </Text>
                            {product.isExisting ? (
                              <Badge tone="info">Existing</Badge>
                            ) : (
                              <Badge tone="warning">New</Badge>
                            )}
                          </BlockStack>
                          <InlineStack gap="200" blockAlign="center">
                            <TextField
                              type="number"
                              value={product.quantity?.toString() || "1"}
                              onChange={(value) => {
                                const qty = parseInt(value) || 1;
                                setAdditionalProducts((prev) =>
                                  prev.map((item, i) =>
                                    i === index
                                      ? { ...item, quantity: qty }
                                      : item,
                                  ),
                                );
                              }}
                              min={1}
                              suffix="qty"
                              disabled={timelineEntry.status === 1}
                              autoComplete="off"
                              label=""
                            />
                            <Text variant="bodyMd" fontWeight="semibold">
                              {shopCurrency}
                              {(
                                (product.price || 0) * (product.quantity || 1)
                              ).toFixed(2)}
                            </Text>
                            {timelineEntry.status !== 1 && !isEditingDisabled && (
                              <Button
                                size="slim"
                                tone="critical"
                                onClick={() =>
                                  handleRemoveAdditionalProduct(index)
                                }
                              >
                                Remove
                              </Button>
                            )}
                          </InlineStack>
                        </InlineStack>
                      </div>
                    ))}
                  </BlockStack>
                )}
              </BlockStack>
            </Card>

            {/* Freebies */}
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center">
                  <Text variant="headingMd" fontWeight="semibold">
                    Free Gifts
                  </Text>
                  {timelineEntry.status !== 1 && !isEditingDisabled && (
                    <Button
                      onClick={handleAddFreebie}
                      size="slim"
                      loading={isSelectingFreebie}
                    >
                      Add free gift
                    </Button>
                  )}
                </InlineStack>

                {freebies.length === 0 ? (
                  <div
                    style={{
                      padding: "32px",
                      textAlign: "center",
                      background: "#f9fafb",
                      borderRadius: "8px",
                      border: "2px dashed #d1d5db",
                    }}
                  >
                    <Text variant="bodyMd" tone="subdued">
                      No free gifts added
                    </Text>
                  </div>
                ) : (
                  <BlockStack gap="200">
                    {freebies.map((freebie, index) => (
                      <div
                        key={index}
                        style={{
                          padding: "16px",
                          background: freebie.isExisting
                            ? "#f0f9ff"
                            : "#f0fdf4",
                          border: freebie.isExisting
                            ? "1px solid #7dd3fc"
                            : "1px solid #86efac",
                          borderRadius: "8px",
                        }}
                      >
                        <InlineStack
                          gap="300"
                          align="space-between"
                          blockAlign="center"
                        >
                          <BlockStack gap="100">
                            <Text variant="bodyMd" fontWeight="semibold">
                              {freebie.title}
                            </Text>
                            {freebie.isExisting ? (
                              <Badge tone="info">Existing</Badge>
                            ) : (
                              <Badge tone="success">New</Badge>
                            )}
                          </BlockStack>
                          <InlineStack gap="200" blockAlign="center">
                            <Text variant="bodyMd" fontWeight="semibold">
                              Qty: {freebie.quantity || 1}
                            </Text>
                            <Text
                              variant="bodyMd"
                              fontWeight="bold"
                              tone="success"
                            >
                              FREE
                            </Text>
                            {timelineEntry.status !== 1 && !isEditingDisabled && (
                              <Button
                                size="slim"
                                tone="critical"
                                onClick={() => handleRemoveFreebie(index)}
                              >
                                Remove
                              </Button>
                            )}
                          </InlineStack>
                        </InlineStack>
                      </div>
                    ))}
                  </BlockStack>
                )}
              </BlockStack>
            </Card>

          </BlockStack>
        </Layout.Section>

        {/* Right Column - Customer & Shipping */}
        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            {/* Order Actions - Using centralized CTA manager */}
            <Card>
              <BlockStack gap="300">
                <Text variant="headingMd" fontWeight="semibold">
                  Actions
                </Text>
                <BlockStack gap="200">
                  {/* Primary CTA */}
                  {ctaState.primary && (
                    <>
                      <Button
                        onClick={() => handleCTAAction(ctaState.primary!.action)}
                        variant="primary"
                        fullWidth
                        loading={isProcessing || fetcher.state === "submitting"}
                        disabled={ctaState.primary.disabled}
                      >
                        {ctaState.primary.label}
                      </Button>
                      <Text as="span" variant="bodySm" tone="subdued">
                        {ctaState.primary.helpText}
                      </Text>
                    </>
                  )}

                  {/* Secondary CTAs */}
                  {ctaState.secondary.map((cta) => (
                    <React.Fragment key={cta.action}>
                      {cta.action === 'rescheduleDelivery' && <Divider />}
                      <Button
                        icon={cta.icon === 'clock' ? ClockIcon : undefined}
                        onClick={() => handleCTAAction(cta.action)}
                        fullWidth
                        disabled={cta.disabled}
                      >
                        {cta.label}
                      </Button>
                    </React.Fragment>
                  ))}
                </BlockStack>
              </BlockStack>
            </Card>

            {/* Delivery Information */}
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" fontWeight="semibold">
                  Delivery Information
                </Text>
                <BlockStack gap="300">
                  <InlineStack align="space-between">
                    <Text variant="bodySm" tone="subdued">
                      Scheduled For
                    </Text>
                    <Text variant="bodyMd" fontWeight="medium">
                      {formatDate(timelineEntry.datetime)}
                    </Text>
                  </InlineStack>

                  {timelineEntry.orderName && (
                    <InlineStack align="space-between">
                      <Text variant="bodySm" tone="subdued">
                        Shopify Order
                      </Text>
                      <Text variant="bodyMd" fontWeight="medium">
                        {timelineEntry.orderName}
                      </Text>
                    </InlineStack>
                  )}

                  {timelineEntry.payment_method && (
                    <InlineStack align="space-between">
                      <Text variant="bodySm" tone="subdued">
                        Payment Method
                      </Text>
                      <Text variant="bodyMd" fontWeight="medium">
                        {timelineEntry.payment_method === "prepaid"
                          ? "Prepaid"
                          : "Pay As You Go"}
                      </Text>
                    </InlineStack>
                  )}

                  {timelineEntry.planReferenceCode && (
                    <InlineStack align="space-between">
                      <Text variant="bodySm" tone="subdued">
                        Plan Reference
                      </Text>
                      <Text variant="bodyMd" fontWeight="medium">
                        {timelineEntry.planReferenceCode}
                      </Text>
                    </InlineStack>
                  )}
                </BlockStack>

                {/* Show completed status for paid orders */}
                {timelineEntry.status === 1 && (
                  <Banner status="success">
                    <Text variant="bodySm">This delivery has been completed.</Text>
                  </Banner>
                )}
              </BlockStack>
            </Card>

            {/* V2: Order Summary - Powered by PriceCalculator */}
            <Card>
              <PriceCalculatorOrderSummary
                timelineEntry={workingTimelineEntry}
                subscriptionType={isBundle ? 'bundle' : 'subscription'}
                subscriptionId={subscriptionId}
                deliveryIndex={timelineIndex}
                onTotalChange={setPreviewTotalCharge}
                productSwap={selectedProduct ? {
                  originalVariantId: originalProduct?.variantId || timelineEntry.products?.[0]?.variantId || '',
                  originalProductId: originalProduct?.productId || timelineEntry.products?.[0]?.productId || '',
                  originalTitle: originalProduct?.title || timelineEntry.products?.[0]?.productTitle || '',
                  originalPrice: originalProduct?.price || timelineEntry.products?.[0]?.price || 0,
                  newVariantId: selectedProduct.variantId,
                  newProductId: selectedProduct.productId,
                  newTitle: selectedProduct.title,
                  newPrice: selectedProduct.price,
                } : null}
                bundleSwaps={Object.keys(bundleProductSwaps).length > 0 ?
                  Object.entries(bundleProductSwaps).reduce((acc, [idx, swap]: [string, any]) => {
                    const originalProduct = bundleProductDetails[parseInt(idx)];
                    acc[idx] = {
                      index: parseInt(idx),
                      originalVariantId: originalProduct?.variantId || '',
                      originalTitle: originalProduct?.title || '',
                      originalPrice: originalProduct?.price || 0,
                      newVariantId: swap.variantId,
                      newProductId: swap.productId,
                      newTitle: swap.title,
                      newPrice: swap.price,
                      priceDifference: swap.price - (originalProduct?.price || 0),
                    };
                    return acc;
                  }, {} as Record<string, any>) : undefined
                }
                additionalProducts={additionalProducts.map(p => ({
                  variantId: p.variantId,
                  productId: p.productId,
                  title: p.title,
                  price: p.price,
                  quantity: p.quantity || 1,
                  isExisting: p.isExisting || false,
                }))}
                removedProducts={removedProducts.map(p => ({
                  variantId: p.variantId,
                  title: p.title,
                  price: p.price,
                  quantity: p.quantity || 1,
                }))}
                shippingInfo={calculatedShipping || pendingUpdate?.shipping}
                availableShippingRates={availableShippingRates}
                selectedShippingRate={selectedShippingRate}
                onShippingRateChange={setSelectedShippingRate}
                isLoadingShipping={shippingFetcher.state === 'submitting' || shippingFetcher.state === 'loading'}
                shopCurrency={shopCurrency}
              />
            </Card>

            {/* Payment Link (pre-generated or from edit) */}
            {(timelineEntry.latest_payment_link || cartUrl) && (() => {
              // Generate stable redirect URL that always points to latest payment link
              const cleanShop = shop.replace('.myshopify.com', '');
              const subscriptionType = isBundle ? 'bundle' : 'subscription';
              const stablePaymentUrl = `https://${cleanShop}.myshopify.com/apps/stackback-portal/pay/${subscriptionType}/${subscriptionId}/${timelineIndex}`;

              return (
                <Card>
                  <BlockStack gap="300">
                    <Banner status="success" title="Checkout link ready!">
                      <BlockStack gap="200">
                        <Text variant="bodySm">
                          Share this link with the customer to collect payment:
                        </Text>
                        <div style={{
                          background: '#f4f6f8',
                          padding: '8px 12px',
                          borderRadius: '4px',
                          wordBreak: 'break-all',
                          fontSize: '12px',
                          fontFamily: 'monospace'
                        }}>
                          {stablePaymentUrl}
                        </div>
                        <InlineStack gap="200">
                          <Button
                            onClick={() => {
                              navigator.clipboard.writeText(stablePaymentUrl);
                              shopify.toast.show("Link copied to clipboard!");
                            }}
                            size="slim"
                          >
                            Copy Link
                          </Button>
                          <Button
                            onClick={() => window.open(stablePaymentUrl, '_blank')}
                            size="slim"
                            variant="plain"
                          >
                            Open in New Tab
                          </Button>
                        </InlineStack>
                      </BlockStack>
                    </Banner>
                  </BlockStack>
                </Card>
              );
            })()}

            {/* Customer Information */}
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" fontWeight="semibold">
                  Customer
                </Text>
                <BlockStack gap="200">
                  <Text variant="bodyMd" fontWeight="medium">
                    {subscriptionData.customer || "Unknown Customer"}
                  </Text>
                  <Text variant="bodySm" tone="subdued">
                    {subscriptionData.customerEmail || "No email"}
                  </Text>
                </BlockStack>
              </BlockStack>
            </Card>

            {/* Shipping Address */}
            {(subscriptionData.shipping_address_line1 ||
              subscriptionData.shipping_city) && (
              <Card>
                <BlockStack gap="400">
                  <Text variant="headingMd" fontWeight="semibold">
                    Shipping Address
                  </Text>
                  <BlockStack gap="100">
                    {subscriptionData.shipping_address_line1 && (
                      <Text variant="bodyMd">
                        {subscriptionData.shipping_address_line1}
                      </Text>
                    )}
                    {subscriptionData.shipping_address_line2 && (
                      <Text variant="bodyMd">
                        {subscriptionData.shipping_address_line2}
                      </Text>
                    )}
                    {(subscriptionData.shipping_city ||
                      subscriptionData.shipping_state ||
                      subscriptionData.shipping_postal_code) && (
                      <Text variant="bodyMd">
                        {[
                          subscriptionData.shipping_city,
                          subscriptionData.shipping_state,
                          subscriptionData.shipping_postal_code,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                      </Text>
                    )}
                    {subscriptionData.shipping_country && (
                      <Text variant="bodyMd">
                        {subscriptionData.shipping_country}
                      </Text>
                    )}
                    {subscriptionData.shipping_phone && (
                      <Text variant="bodySm" tone="subdued">
                        Phone: {subscriptionData.shipping_phone}
                      </Text>
                    )}
                  </BlockStack>
                </BlockStack>
              </Card>
            )}
          </BlockStack>
        </Layout.Section>
      </Layout>

      {/* Refund Modal */}
      <Modal
        open={showRefundModal}
        onClose={handleCloseRefundModal}
        title={showOrderSelection ? "Select Order for Refund" : "Process Refund"}
        primaryAction={
          showOrderSelection
            ? {
                content: "Process Refund",
                onAction: () => handleProcessRefund("direct"),
                loading: isProcessing,
                disabled: !selectedRefundOrder || loadingRefundableOrders,
              }
            : {
                content: "Direct Refund",
                onAction: handleFetchRefundableOrders,
                loading: loadingRefundableOrders,
              }
        }
        secondaryActions={
          showOrderSelection
            ? [
                {
                  content: "Back",
                  onAction: () => {
                    setShowOrderSelection(false);
                    setRefundableOrders([]);
                    setSelectedRefundOrder(null);
                  },
                },
                {
                  content: "Cancel",
                  onAction: handleCloseRefundModal,
                },
              ]
            : [
                {
                  content: "Issue Store Credit",
                  onAction: () => handleProcessRefund("credit"),
                  loading: isProcessing,
                },
                {
                  content: "Cancel",
                  onAction: handleCloseRefundModal,
                },
              ]
        }
      >
        <Modal.Section>
          <TextContainer>
            <BlockStack gap="400">
              {!showOrderSelection ? (
                <>
                  <Text variant="bodyMd">
                    The order modification results in a lower total. Would you like
                    to refund ${refundAmount.toFixed(2)} to the customer?
                  </Text>
                  <TextField
                    label="Refund Reason (Optional)"
                    value={refundReason}
                    onChange={(value) => setRefundReason(value)}
                    placeholder="e.g., Product removed from order"
                    autoComplete="off"
                  />
                  <Text variant="bodySm" tone="subdued">
                    <strong>Direct Refund:</strong> Refund will be processed to the
                    original payment method. You'll select which order to refund from.
                  </Text>
                  <Text variant="bodySm" tone="subdued">
                    <strong>Store Credit:</strong> Customer will receive store
                    credit that can be used for future purchases.
                  </Text>
                </>
              ) : (
                <>
                  <Text variant="bodyMd">
                    Select an order to refund ${refundAmount.toFixed(2)} from:
                  </Text>
                  {loadingRefundableOrders ? (
                    <Text variant="bodySm" tone="subdued">Loading available orders...</Text>
                  ) : refundableOrders.length === 0 ? (
                    <Banner tone="warning">
                      No orders with refundable balance found. Please use Store Credit instead.
                    </Banner>
                  ) : (
                    <ChoiceList
                      title="Available Orders"
                      choices={refundableOrders.map((order) => ({
                        label: `${order.orderName} - Available: $${order.refundableAmount.toFixed(2)} ${order.currency}`,
                        value: order.orderId,
                        helpText: order.source === 'parent' ? 'Parent Order' : 'Edit Payment Order',
                      }))}
                      selected={selectedRefundOrder ? [selectedRefundOrder] : []}
                      onChange={(selected) => setSelectedRefundOrder(selected[0] || null)}
                    />
                  )}
                  {selectedRefundOrder && refundableOrders.length > 0 && (
                    <Text variant="bodySm" tone="subdued">
                      {(() => {
                        const selected = refundableOrders.find(o => o.orderId === selectedRefundOrder);
                        if (selected && refundAmount > selected.refundableAmount) {
                          return `⚠️ Refund amount ($${refundAmount.toFixed(2)}) exceeds available balance ($${selected.refundableAmount.toFixed(2)})`;
                        }
                        return `✓ Refund of $${refundAmount.toFixed(2)} will be processed from ${selected?.orderName}`;
                      })()}
                    </Text>
                  )}
                </>
              )}
            </BlockStack>
          </TextContainer>
        </Modal.Section>
      </Modal>

      {/* Reschedule Modal */}
      {isClient && (
        <RescheduleModal
          isOpen={rescheduleModalOpen}
          onClose={() => setRescheduleModalOpen(false)}
          order={timelineEntry}
          orderIndex={timelineIndex}
          onSubmit={handleRescheduleSubmit}
          isLoading={fetcher.state === "submitting"}
          shopCurrency={shopCurrency}
        />
      )}

      {/* Push to Shopify Modal */}
      {isClient && (
        <PushToShopifyModal
          isOpen={pushToShopifyModalOpen}
          onClose={() => setPushToShopifyModalOpen(false)}
          order={timelineEntry}
          orderIndex={timelineIndex}
          onConfirm={handlePushToShopify}
          isLoading={fetcher.state === "submitting"}
        />
      )}
    </Page>
  );
}
