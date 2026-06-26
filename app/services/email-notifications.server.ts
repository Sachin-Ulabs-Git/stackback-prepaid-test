/**
 * Centralized Email Notifications Service
 *
 * This service provides uniform functions for sending all subscription lifecycle emails.
 * Each function handles a specific email type and builds the appropriate variables.
 *
 * Pattern follows sendPaymentReminderEmail in order-edit-cart.ts
 */

import { sendTemplatedEmail } from "./email-ses.server";
import {
  buildEmailVariables,
  fetchFreebiesCatalog,
  type CustomerData,
  type DeliveryData,
} from "../utils/email-variables";
import { db } from "../db.server";
import { subscriptionDetailsTable, bundleDetailsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Resolve a DB ID to the display code: `#SUB-{n}` for single subscriptions
 * or `#BUN-{n}` for bundles. Uses the stored subscriptionCode/bundleCode when
 * present, otherwise the raw ID. Idempotent against values that already carry
 * a `SUB-`/`BUN-` (or `#SUB-`/`#BUN-`) prefix.
 */
function formatDisplayCode(raw: string, prefix: "SUB" | "BUN"): string {
  if (raw.startsWith(`#${prefix}-`)) return raw;
  if (raw.startsWith(`${prefix}-`)) return `#${raw}`;
  return `#${prefix}-${raw}`;
}

async function resolveSubscriptionCode(
  subscriptionId: string | number,
  subscriptionType: "subscription" | "bundle" = "subscription"
): Promise<string> {
  const id = Number(subscriptionId);
  const prefix = subscriptionType === "bundle" ? "BUN" : "SUB";
  try {
    if (subscriptionType === "bundle") {
      const [row] = await db
        .select({ bundleCode: bundleDetailsTable.bundleCode })
        .from(bundleDetailsTable)
        .where(eq(bundleDetailsTable.id, id))
        .limit(1);
      return formatDisplayCode(row?.bundleCode || String(subscriptionId), prefix);
    }
    const [row] = await db
      .select({ subscriptionCode: subscriptionDetailsTable.subscriptionCode })
      .from(subscriptionDetailsTable)
      .where(eq(subscriptionDetailsTable.id, id))
      .limit(1);
    return formatDisplayCode(row?.subscriptionCode || String(subscriptionId), prefix);
  } catch {
    return formatDisplayCode(String(subscriptionId), prefix);
  }
}

// ============================================================================
// TYPES
// ============================================================================

export interface SubscriptionSetupData {
  planName: string;
  paymentMode: "prepaid" | "pay_as_you_go";
  deliveriesTotal: number;
  nextDeliveryDate: string;
  frequency: string;
  items: Array<{
    title: string;
    variantTitle?: string;
    quantity: number;
    price: number;
  }>;
  currency: string;
  totalAmount: number;
}

export interface BundleSetupData extends SubscriptionSetupData {
  bundleName: string;
  bundleType: "fixed" | "mix_and_match";
  pricingType: "fixed_price" | "sum_of_products" | "percentage_off" | "tiered";
}

export interface BundleOneTimeData {
  bundleName: string;
  bundleType: "fixed" | "mix_and_match";
  pricingType: string;
  items: Array<{
    title: string;
    variantTitle?: string;
    quantity: number;
    price: number;
  }>;
  currency: string;
  totalAmount: number;
  orderName: string;
}

export interface PaygPaymentSuccessData {
  deliveryNumber: number;
  deliveryDate: string;
  amountPaid: number;
  currency: string;
  shopifyOrderId: string;
  orderName: string;
  // Optional breakdown — when provided, the email renders a Subtotal /
  // Shipping / Tax / Total table instead of just the bare total.
  subtotalAmount?: number;
  shippingCost?: number;
  taxAmount?: number;
  taxesIncluded?: boolean;
}

export interface RescheduleData {
  deliveryNumber?: number;
  previousDate: string;
  newDate: string;
  rescheduleDeltaDays: number;
  deliveriesTotal?: number;
}

export interface PauseData {
  actor: "customer" | "merchant";
  effectiveFrom?: string;
}

export interface CancelPrepaidData {
  refundAmount: number;
  refundMethod: "original" | "store_credit";
  undeliveredCount: number;
  currency: string;
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Build the customer portal URL for a shop
 */
export function getPortalUrl(shop: string): string {
  const cleanShop = shop.replace(".myshopify.com", "");
  return `https://${cleanShop}.myshopify.com/apps/stackback-portal`;
}

/**
 * Build the customer portal subscription URL
 */
export function getPortalSubscriptionUrl(shop: string, subscriptionId: string | number): string {
  return `${getPortalUrl(shop)}/subscription/${subscriptionId}`;
}

/**
 * Build the customer portal detail URL based on subscription type
 * - For subscriptions: /subscription/{id}
 * - For bundles: /bundle/{id}
 */
export function getPortalDetailUrl(
  shop: string,
  id: string | number,
  type: 'subscription' | 'bundle'
): string {
  const path = type === 'bundle' ? 'bundle' : 'subscription';
  return `${getPortalUrl(shop)}/${path}/${id}`;
}

/**
 * Build a stable payment redirect URL that always points to the latest payment link
 *
 * This creates a URL that redirects to the current `latest_payment_link` in the timeline entry.
 * Use this in emails so payment links never become stale after customer edits.
 *
 * Pattern: /apps/stackback-portal/pay/{type}/{id}/{deliveryIndex}
 *
 * @param shop - Shop domain (e.g., "pilot-ready.myshopify.com")
 * @param subscriptionType - "subscription" or "bundle"
 * @param subscriptionId - Database ID of the subscription/bundle
 * @param deliveryIndex - Timeline array index (1-based delivery number)
 * @returns Stable redirect URL
 */
export function getStablePaymentUrl(
  shop: string,
  subscriptionType: 'subscription' | 'bundle',
  subscriptionId: number | string,
  deliveryIndex: number
): string {
  const cleanShop = shop.replace(".myshopify.com", "");
  return `https://${cleanShop}.myshopify.com/apps/stackback-portal/pay/${subscriptionType}/${subscriptionId}/${deliveryIndex}`;
}

/**
 * Format date for display
 */
function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/**
 * Format refund method for display in emails
 */
function formatRefundMethod(method: string): string {
  const methodMap: Record<string, string> = {
    original: "Original payment method",
    original_payment: "Original payment method",
    direct: "Original payment method",
    store_credit: "Store credit",
    credit: "Store credit",
  };
  return methodMap[method?.toLowerCase()] || method || "Original payment method";
}

// ============================================================================
// SETUP EMAILS
// ============================================================================

/**
 * Send subscription setup confirmation email (single product)
 */
export async function sendSubscriptionSetupEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  setupData: SubscriptionSetupData
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const deliveryData: DeliveryData = {
      deliveryNumber: 1,
      datetime: setupData.nextDeliveryDate,
      totalAmount: setupData.totalAmount,
      currency: setupData.currency,
      products: setupData.items.map((item) => ({
        productTitle: item.title,
        variantTitle: item.variantTitle,
        quantity: item.quantity,
        price: item.price,
      })),
      freebieIds: (setupData as any).freebies || [],
    };

    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, 'subscription');
    const variables = await buildEmailVariables(shop, customerData, deliveryData, {
      subscription_id: subscriptionCode,
      plan_name: setupData.planName,
      payment_mode: setupData.paymentMode,
      deliveries_total: setupData.deliveriesTotal,
      next_delivery_date: formatDate(setupData.nextDeliveryDate),
      frequency: setupData.frequency,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, 'subscription'),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "sub_setup_confirmation",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [SETUP] Subscription setup email sent to ${customerData.email} for subscription ${subscriptionId}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [SETUP] Failed to send subscription setup email:`, error);
    return { success: false, error: error.message };
  }
}

/**
 * Send bundle subscription setup confirmation email
 */
export async function sendBundleSubscriptionSetupEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  setupData: BundleSetupData
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const deliveryData: DeliveryData = {
      deliveryNumber: 1,
      datetime: setupData.nextDeliveryDate,
      totalAmount: setupData.totalAmount,
      currency: setupData.currency,
      products: setupData.items.map((item) => ({
        productTitle: item.title,
        variantTitle: item.variantTitle,
        quantity: item.quantity,
        price: item.price,
      })),
      freebieIds: (setupData as any).freebies || [],
    };

    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, 'bundle');
    const variables = await buildEmailVariables(shop, customerData, deliveryData, {
      subscription_id: subscriptionCode,
      plan_name: setupData.planName,
      payment_mode: setupData.paymentMode,
      deliveries_total: setupData.deliveriesTotal,
      next_delivery_date: formatDate(setupData.nextDeliveryDate),
      frequency: setupData.frequency,
      bundle_name: setupData.bundleName,
      bundle_type: setupData.bundleType,
      pricing_type: setupData.pricingType,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, 'bundle'),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "bundle_sub_setup_confirmation",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [SETUP] Bundle subscription setup email sent to ${customerData.email} for subscription ${subscriptionId}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [SETUP] Failed to send bundle subscription setup email:`, error);
    return { success: false, error: error.message };
  }
}

/**
 * Send bundle one-time order acknowledgement email
 */
export async function sendBundleOneTimeEmail(
  shop: string,
  customerData: CustomerData,
  orderData: BundleOneTimeData
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const deliveryData: DeliveryData = {
      totalAmount: orderData.totalAmount,
      currency: orderData.currency,
      products: orderData.items.map((item) => ({
        productTitle: item.title,
        variantTitle: item.variantTitle,
        quantity: item.quantity,
        price: item.price,
      })),
      freebieIds: (orderData as any).freebies || [],
    };

    const variables = await buildEmailVariables(shop, customerData, deliveryData, {
      bundle_name: orderData.bundleName,
      bundle_type: orderData.bundleType,
      pricing_type: orderData.pricingType,
      order_name: orderData.orderName,
      customer_portal_url: getPortalUrl(shop),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "bundle_one_time_ack",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [SETUP] Bundle one-time order email sent to ${customerData.email}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [SETUP] Failed to send bundle one-time email:`, error);
    return { success: false, error: error.message };
  }
}

// ============================================================================
// PAYG EMAILS
// ============================================================================

/**
 * Send PAYG payment success email
 */
export async function sendPaygPaymentSuccessEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  paymentData: PaygPaymentSuccessData,
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const deliveryData: DeliveryData = {
      deliveryNumber: paymentData.deliveryNumber,
      datetime: paymentData.deliveryDate,
      totalAmount: paymentData.amountPaid,
      currency: paymentData.currency,
      subtotalAmount: paymentData.subtotalAmount,
      shippingCost: paymentData.shippingCost,
      taxAmount: paymentData.taxAmount,
      taxesIncluded: paymentData.taxesIncluded,
    };

    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const freebiesCatalog = await fetchFreebiesCatalog(shop, subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(
      shop,
      customerData,
      deliveryData,
      {
        subscription_id: subscriptionCode,
        shopify_order_id: paymentData.shopifyOrderId,
        order_name: paymentData.orderName,
        amount_paid: paymentData.amountPaid.toFixed(2),
        customer_portal_url: getPortalUrl(shop),
        customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
      },
      freebiesCatalog,
    );

    const result = await sendTemplatedEmail({
      shop,
      templateType: "payg_payment_success",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [PAYG] Payment success email sent to ${customerData.email} for delivery #${paymentData.deliveryNumber}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [PAYG] Failed to send payment success email:`, error);
    return { success: false, error: error.message };
  }
}

// ============================================================================
// RESCHEDULE EMAILS
// ============================================================================

/**
 * Send single delivery reschedule confirmation email
 */
export async function sendRescheduleSingleEmail(
  shop: string,
  subscriptionId: string | number,
  deliveryIndex: number,
  customerData: CustomerData,
  rescheduleData: { previousDate: string; newDate: string; planName?: string },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const previousDateTime = new Date(rescheduleData.previousDate);
    const newDateTime = new Date(rescheduleData.newDate);
    const deltaDays = Math.round((newDateTime.getTime() - previousDateTime.getTime()) / (1000 * 60 * 60 * 24));

    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(shop, customerData, undefined, {
      subscription_id: subscriptionCode,
      delivery_number: deliveryIndex,
      previous_date: formatDate(rescheduleData.previousDate),
      new_date: formatDate(rescheduleData.newDate),
      reschedule_delta_days: deltaDays,
      plan_name: rescheduleData.planName,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "reschedule_single_confirm",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [RESCHEDULE] Single reschedule email sent to ${customerData.email} for delivery #${rescheduleData.deliveryNumber}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [RESCHEDULE] Failed to send single reschedule email:`, error);
    return { success: false, error: error.message };
  }
}

/**
 * Send all deliveries reschedule confirmation email
 */
export async function sendRescheduleAllEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  rescheduleData: { deliveryNumber: number; previousDate: string; newDate: string; affectedCount: number; planName?: string },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const newDateTime = new Date(rescheduleData.newDate);
    const previousDateTime = rescheduleData.previousDate ? new Date(rescheduleData.previousDate) : null;
    const deltaDays = previousDateTime
      ? Math.round((newDateTime.getTime() - previousDateTime.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(shop, customerData, undefined, {
      subscription_id: subscriptionCode,
      previous_date: rescheduleData.previousDate ? formatDate(rescheduleData.previousDate) : "",
      new_date: formatDate(rescheduleData.newDate),
      reschedule_delta_days: deltaDays,
      deliveries_total: rescheduleData.affectedCount,
      plan_name: rescheduleData.planName,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "reschedule_all_confirm",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [RESCHEDULE] All deliveries reschedule email sent to ${customerData.email}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [RESCHEDULE] Failed to send all reschedule email:`, error);
    return { success: false, error: error.message };
  }
}

// ============================================================================
// EDIT EMAILS
// ============================================================================

/**
 * Send edit delivery summary email
 */
export async function sendEditDeliverySummaryEmail(
  shop: string,
  subscriptionId: string | number,
  deliveryIndex: number,
  customerData: CustomerData,
  editData: { changes: any[]; netDelta: number; invoiceUrl?: string | null; planName?: string; currency: string; deliveryDate?: string; storeCreditAmount?: number },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    // Use stable payment URL for email links (never becomes stale after further edits)
    // Only include payment link if there's an amount due (netDelta > 0)
    const stablePaymentUrl = editData.netDelta > 0 && editData.invoiceUrl
      ? getStablePaymentUrl(shop, subscriptionType, subscriptionId, deliveryIndex)
      : undefined;

    const deliveryData: DeliveryData = {
      deliveryNumber: deliveryIndex,
      datetime: editData.deliveryDate,
      currency: editData.currency,
      latest_payment_link: stablePaymentUrl,
    };

    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(shop, customerData, deliveryData, {
      subscription_id: subscriptionCode,
      delivery_number: deliveryIndex,
      changes: editData.changes,
      net_delta: editData.netDelta,
      amount_due: editData.netDelta > 0 ? editData.netDelta.toFixed(2) : undefined,
      store_credit_amount: editData.netDelta < 0 ? Math.abs(editData.netDelta).toFixed(2) : undefined,
      invoice_link_url: stablePaymentUrl,
      plan_name: editData.planName,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "edit_delivery_summary",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [EDIT] Edit delivery summary email sent to ${customerData.email} for delivery #${editData.deliveryNumber}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [EDIT] Failed to send edit delivery summary email:`, error);
    return { success: false, error: error.message };
  }
}

// ============================================================================
// PAUSE/CANCEL EMAILS
// ============================================================================

/**
 * Send subscription paused confirmation email
 */
export async function sendPauseConfirmEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  pauseData: { planName?: string; paymentMode?: string; actor: 'customer' | 'merchant' },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(shop, customerData, undefined, {
      subscription_id: subscriptionCode,
      plan_name: pauseData.planName,
      payment_mode: pauseData.paymentMode,
      actor: pauseData.actor,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "pause_confirm",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [PAUSE] Pause confirmation email sent to ${customerData.email}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [PAUSE] Failed to send pause confirmation email:`, error);
    return { success: false, error: error.message };
  }
}

/**
 * Send prepaid cancellation approved email (with refund info)
 */
export async function sendCancelPrepaidApprovedEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  cancelData: { planName?: string; refundAmount: number; refundMethod: string; undeliveredCount?: number; currency: string; actor: 'customer' | 'merchant' },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(shop, customerData, undefined, {
      subscription_id: subscriptionCode,
      plan_name: cancelData.planName,
      refund_amount: cancelData.refundAmount.toFixed(2),
      refund_method: formatRefundMethod(cancelData.refundMethod),
      undelivered_count: cancelData.undeliveredCount || 0,
      currency: cancelData.currency,
      actor: cancelData.actor,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "cancel_prepaid_approved",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [CANCEL] Prepaid cancellation email sent to ${customerData.email}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [CANCEL] Failed to send prepaid cancellation email:`, error);
    return { success: false, error: error.message };
  }
}

/**
 * Send PAYG cancellation confirmation email
 */
export async function sendCancelPaygConfirmEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  cancelData: { planName?: string; actor: 'customer' | 'merchant' },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(shop, customerData, undefined, {
      subscription_id: subscriptionCode,
      plan_name: cancelData.planName,
      actor: cancelData.actor,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "cancel_payg_confirm",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [CANCEL] PAYG cancellation email sent to ${customerData.email}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [CANCEL] Failed to send PAYG cancellation email:`, error);
    return { success: false, error: error.message };
  }
}

/**
 * Send cancellation request received email
 */
export async function sendCancelRequestReceivedEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  cancelData: { planName?: string },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(shop, customerData, undefined, {
      subscription_id: subscriptionCode,
      plan_name: cancelData.planName,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "cancel_request_received",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [CANCEL] Cancel request received email sent to ${customerData.email}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [CANCEL] Failed to send cancel request received email:`, error);
    return { success: false, error: error.message };
  }
}

// ============================================================================
// UPCOMING DELIVERY REMINDER
// ============================================================================

/**
 * Send upcoming delivery reminder email (prepaid only)
 */
export async function sendUpcomingDeliveryReminderEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  deliveryData: DeliveryData & {
    freebies?: Array<{ title: string; quantity: number }>;
  },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  try {
    const subscriptionCode = await resolveSubscriptionCode(subscriptionId, subscriptionType);
    const variables = await buildEmailVariables(shop, customerData, deliveryData, {
      subscription_id: subscriptionCode,
      freebies: deliveryData.freebies || [],
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    });

    const result = await sendTemplatedEmail({
      shop,
      templateType: "upcoming_delivery_reminder",
      recipientEmail: customerData.email,
      variables,
    });

    if (result.success) {
      console.log(`📧 [REMINDER] Upcoming delivery reminder sent to ${customerData.email} for delivery #${deliveryData.deliveryNumber}`);
    }

    return result;
  } catch (error: any) {
    console.error(`❌ [REMINDER] Failed to send upcoming delivery reminder:`, error);
    return { success: false, error: error.message };
  }
}

// ============================================================================
// PAYG INVOICE / REMINDER
// ============================================================================

/**
 * Send a PAYG invoice/reminder email via the notification dispatcher seam.
 *
 * Thin adapter from the dispatcher payload contract to the existing
 * sendPaymentReminderEmail (app/utils/order-edit-cart.ts). Template selection
 * (payg_invoice_initial vs payg_invoice_reminder) stays inside that function,
 * driven by reminderNumber === 1. Imported dynamically because order-edit-cart
 * imports from this module — a static import would be circular.
 */
export async function sendPaygInvoiceEmail(
  shop: string,
  subscriptionId: string | number,
  customerData: CustomerData,
  paygData: {
    subscriptionCode: string;
    deliveryIndex: number;
    deliveryData: any;
    reminderNumber?: number;
    totalReminders?: number;
  },
  subscriptionType: 'subscription' | 'bundle' = 'subscription'
): Promise<{ success: boolean; error?: string; messageId?: string }> {
  const { sendPaymentReminderEmail } = await import("../utils/order-edit-cart");
  return sendPaymentReminderEmail({
    shop,
    customerEmail: customerData.email,
    customerName: customerData.name,
    subscriptionCode: paygData.subscriptionCode,
    subscriptionId,
    subscriptionType,
    deliveryData: paygData.deliveryData,
    deliveryIndex: paygData.deliveryIndex,
    emailType: 'payg_reminder',
    reminderNumber: paygData.reminderNumber,
    totalReminders: paygData.totalReminders,
  });
}
