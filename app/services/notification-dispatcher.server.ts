/**
 * Notification Dispatcher
 *
 * Thin layer that routes notifications to enabled channels (email, SMS, WhatsApp).
 * Wraps existing email functions — no changes to email-notifications.server.ts.
 */

import { db } from "../db.server";
import { eq } from "drizzle-orm";
import { settingsTable } from "../../drizzle/schema";
import {
  sendSubscriptionSetupEmail,
  sendBundleSubscriptionSetupEmail,
  sendBundleOneTimeEmail,
  sendPaygPaymentSuccessEmail,
  sendRescheduleSingleEmail,
  sendRescheduleAllEmail,
  sendEditDeliverySummaryEmail,
  sendPauseConfirmEmail,
  sendCancelPrepaidApprovedEmail,
  sendCancelPaygConfirmEmail,
  sendCancelRequestReceivedEmail,
  sendUpcomingDeliveryReminderEmail,
  sendPaygInvoiceEmail,
} from "./email-notifications.server";
import { sendSmsNotification } from "./channels/sms-channel.server";
import { sendWhatsAppNotification } from "./channels/whatsapp-channel.server";
import { resolveCustomerContact } from "./customer-contact.server";

// ============================================================================
// TYPES
// ============================================================================

export interface NotificationChannels {
  email: { enabled: boolean };
  sms: { enabled: boolean; provider: string | null };
  whatsapp: { enabled: boolean; provider: string | null };
  event_overrides: Record<string, Record<string, boolean>>;
}

export interface ChannelResult {
  success: boolean;
  error?: string;
  messageId?: string;
  /** True when the channel was intentionally skipped (e.g. no valid email) —
   *  consumers should NOT treat this as a genuine failure. */
  skipped?: boolean;
}

export interface DispatchResult {
  channels: Record<string, ChannelResult>;
}

const DEFAULT_CHANNELS: NotificationChannels = {
  email: { enabled: true },
  sms: { enabled: false, provider: null },
  whatsapp: { enabled: false, provider: null },
  event_overrides: {},
};

// ============================================================================
// CHANNEL SETTINGS
// ============================================================================

export async function getNotificationChannels(shop: string): Promise<NotificationChannels> {
  try {
    const rows = await db
      .select({ notification_channels: settingsTable.notification_channels })
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    if (rows[0]?.notification_channels) {
      return { ...DEFAULT_CHANNELS, ...(rows[0].notification_channels as any) };
    }
  } catch (error) {
    console.error(`[NOTIFY] Failed to read channel settings for ${shop}:`, error);
  }
  return DEFAULT_CHANNELS;
}

function isChannelEnabled(
  channels: NotificationChannels,
  channel: "email" | "sms" | "whatsapp",
  eventType: string
): boolean {
  // Check event-level override first
  const override = channels.event_overrides?.[eventType]?.[channel];
  if (override !== undefined) return override;
  // Fall back to global channel setting
  return channels[channel]?.enabled ?? (channel === "email");
}

/** customerEmail is NOT NULL but can hold junk ("Unknown", ""), so validate the shape. */
function isValidEmail(email: unknown): email is string {
  return typeof email === "string" && /\S+@\S+\.\S+/.test(email.trim());
}

// ============================================================================
// EMAIL HANDLER MAP
// ============================================================================

const EMAIL_HANDLERS: Record<string, (shop: string, p: any) => Promise<ChannelResult>> = {
  sub_setup_confirmation: (shop, p) =>
    sendSubscriptionSetupEmail(shop, p.subscriptionId, p.customerData, p.setupData),

  bundle_sub_setup_confirmation: (shop, p) =>
    sendBundleSubscriptionSetupEmail(shop, p.subscriptionId, p.customerData, p.setupData),

  bundle_one_time_ack: (shop, p) =>
    sendBundleOneTimeEmail(shop, p.customerData, p.orderData),

  payg_payment_success: (shop, p) =>
    sendPaygPaymentSuccessEmail(shop, p.subscriptionId, p.customerData, p.paymentData, p.subscriptionType),

  reschedule_single_confirm: (shop, p) =>
    sendRescheduleSingleEmail(shop, p.subscriptionId, p.deliveryIndex, p.customerData, p.rescheduleData, p.subscriptionType),

  reschedule_all_confirm: (shop, p) =>
    sendRescheduleAllEmail(shop, p.subscriptionId, p.customerData, p.rescheduleData, p.subscriptionType),

  edit_delivery_summary: (shop, p) =>
    sendEditDeliverySummaryEmail(shop, p.subscriptionId, p.deliveryIndex, p.customerData, p.editData, p.subscriptionType),

  pause_confirm: (shop, p) =>
    sendPauseConfirmEmail(shop, p.subscriptionId, p.customerData, p.pauseData, p.subscriptionType),

  cancel_request_received: (shop, p) =>
    sendCancelRequestReceivedEmail(shop, p.subscriptionId, p.customerData, p.cancelData, p.subscriptionType),

  cancel_prepaid_approved: (shop, p) =>
    sendCancelPrepaidApprovedEmail(shop, p.subscriptionId, p.customerData, p.cancelData, p.subscriptionType),

  cancel_payg_confirm: (shop, p) =>
    sendCancelPaygConfirmEmail(shop, p.subscriptionId, p.customerData, p.cancelData, p.subscriptionType),

  upcoming_delivery_reminder: (shop, p) =>
    sendUpcomingDeliveryReminderEmail(shop, p.subscriptionId, p.customerData, p.deliveryData, p.subscriptionType),

  // PAYG invoice/reminder — both keys map to one wrapper; template (initial vs
  // reminder) is chosen inside it by paygData.reminderNumber. Two keys exist so
  // a shop can gate WhatsApp/SMS separately per key via event_overrides.
  payg_invoice_initial: (shop, p) =>
    sendPaygInvoiceEmail(shop, p.subscriptionId, p.customerData, p.paygData, p.subscriptionType),

  payg_invoice_reminder: (shop, p) =>
    sendPaygInvoiceEmail(shop, p.subscriptionId, p.customerData, p.paygData, p.subscriptionType),
};

// ============================================================================
// DISPATCHER
// ============================================================================

export async function dispatchNotification(
  eventType: string,
  shop: string,
  payload: any
): Promise<DispatchResult> {
  const channels = await getNotificationChannels(shop);
  const results: Record<string, ChannelResult> = {};

  // Resolve the canonical contact ONCE (customers table → caller fallback → Shopify,
  // with write-back), then use it for every channel.
  const contact = await resolveCustomerContact(shop, {
    subscriptionId: payload.subscriptionId,
    subscriptionType: payload.subscriptionType,
    shopifyCustomerId: payload.customerData?.shopifyCustomerId,
    fallbackEmail: payload.customerData?.email,
    fallbackPhone: payload.customerData?.phone,
  });
  payload = {
    ...payload,
    customerData: { ...payload.customerData, email: contact.email, phone: contact.phone },
  };

  // Email channel
  if (isChannelEnabled(channels, "email", eventType)) {
    if (!isValidEmail(payload.customerData?.email)) {
      // No usable email — skip cleanly (don't hit SES with a junk recipient).
      // WhatsApp below covers the customer instead.
      results.email = { success: false, skipped: true, error: "No valid email address" };
    } else {
      const handler = EMAIL_HANDLERS[eventType];
      if (handler) {
        try {
          results.email = await handler(shop, payload);
        } catch (error: any) {
          console.error(`[NOTIFY] Email failed for ${eventType}:`, error);
          results.email = { success: false, error: error.message };
        }
      } else {
        console.warn(`[NOTIFY] No email handler for event: ${eventType}`);
        results.email = { success: false, error: `Unknown event type: ${eventType}` };
      }
    }
  }

  // SMS channel
  if (isChannelEnabled(channels, "sms", eventType)) {
    try {
      const phone = payload.customerData?.phone || payload.recipientPhone;
      if (phone) {
        results.sms = await sendSmsNotification(shop, eventType, phone, payload);
      } else {
        results.sms = { success: false, error: "No phone number available" };
      }
    } catch (error: any) {
      results.sms = { success: false, error: error.message };
    }
  }

  // WhatsApp channel
  if (isChannelEnabled(channels, "whatsapp", eventType)) {
    try {
      // Phone is already resolved into customerData above (canonical contact).
      const phone = payload.customerData?.phone || payload.recipientPhone;
      if (phone) {
        results.whatsapp = await sendWhatsAppNotification(shop, eventType, phone, payload);
      } else {
        results.whatsapp = { success: false, error: "No phone number available" };
      }
    } catch (error: any) {
      results.whatsapp = { success: false, error: error.message };
    }
  }

  return { channels: results };
}
