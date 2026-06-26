/**
 * Dispatcher payload → flat string context, per event key.
 *
 * The dispatcher hands WhatsApp the SAME payload the email handlers receive
 * (see EMAIL_HANDLERS in notification-dispatcher.server.ts). Each mapper flattens
 * that into named string fields; the merchant's whatsappTemplates.variable_order
 * decides which fields fill {{1}}, {{2}}, ... in the approved template.
 *
 * Unmapped event key → {} → worker logs `skipped_no_mapping` (no send).
 * Field names are a stable contract once a merchant maps against them.
 */

type Mapper = (payload: any) => Record<string, string>;

function formatDate(d: any): string {
  if (!d) return "";
  const date = new Date(d);
  if (isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function formatMoney(amount: any, currency = "INR"): string {
  const n = Number(amount);
  if (isNaN(n)) return "";
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

/** First token of the customer's name (templates greet by first name, like email). */
function firstName(p: any): string {
  return String(p?.customerData?.name ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * Suffix for the portal-detail WhatsApp button, whose approved base is
 * https://{shop}/apps/stackback-portal/{{1}} — mirrors getPortalDetailUrl's tail.
 * `typeOverride` forces bundle/subscription when the payload doesn't carry
 * subscriptionType (bundle-setup events, like the email, hardcode 'bundle').
 */
function portalDetailSuffix(p: any, typeOverride?: "subscription" | "bundle"): string {
  const type = typeOverride ?? (p?.subscriptionType === "bundle" ? "bundle" : "subscription");
  const id = p?.subscriptionId ?? "";
  return id !== "" ? `${type}/${id}` : "";
}

// PAYG invoice/reminder — contract from the dispatcher routing (commit 8a2db20):
// { subscriptionId, subscriptionType, customerData:{email,name,phone},
//   paygData:{subscriptionCode, deliveryIndex, deliveryData, reminderNumber, totalReminders} }
const paygMapper: Mapper = (p) => {
  const d = p?.paygData?.deliveryData ?? {};
  const subType = p?.subscriptionType === "bundle" ? "bundle" : "subscription";
  const subId = p?.subscriptionId ?? "";
  const deliveryIndex = p?.paygData?.deliveryIndex ?? d.deliveryNumber ?? "";
  // Suffix that completes the payment button, base …/apps/stackback-portal/pay/{{1}}
  // — mirrors getStablePaymentUrl's tail so it resolves to the latest payment link.
  const payUrlSuffix = subId !== "" && deliveryIndex !== "" ? `${subType}/${subId}/${deliveryIndex}` : "";
  return {
    customer_first_name: firstName(p),
    amount_due: formatMoney(d.totalAmount ?? d.price, d.currency),
    // NOTE: PAYG dispatcher payload carries no plan/subscription name yet — blank
    // until the PAYG context is extended (see whatsapp-template-audit.md §4.7).
    plan_name: p?.paygData?.planName ?? p?.setupData?.planName ?? "",
    due_date: formatDate(d.datetime),
    pay_url: d.latest_payment_link ?? "",
    pay_url_suffix: payUrlSuffix,
  };
};

// Each mapper reads from the SAME payload slice the matching email handler uses
// (see EMAIL_HANDLERS in notification-dispatcher.server.ts + email-notifications.server.ts).
const mappers: Record<string, Mapper> = {
  payg_invoice_initial: paygMapper,
  payg_invoice_reminder: paygMapper,

  // sendPaygPaymentSuccessEmail(shop, subscriptionId, customerData, paymentData, subscriptionType)
  payg_payment_success: (p) => ({
    customer_first_name: firstName(p),
    amount_paid: formatMoney(p?.paymentData?.amountPaid, p?.paymentData?.currency),
    plan_name: p?.paymentData?.planName ?? p?.setupData?.planName ?? "",
  }),

  // sendSubscriptionSetupEmail(shop, subscriptionId, customerData, setupData)
  // SubscriptionSetupData: { planName, paymentMode, deliveriesTotal,
  //   nextDeliveryDate, frequency, items[], currency, totalAmount }
  sub_setup_confirmation: (p) => ({
    customer_first_name: firstName(p),
    plan_name: p?.setupData?.planName ?? "",
    next_delivery_date: formatDate(p?.setupData?.nextDeliveryDate),
    frequency: p?.setupData?.frequency ?? "",
    portal_detail_suffix: portalDetailSuffix(p),
  }),

  // sendBundleSubscriptionSetupEmail(shop, subscriptionId, customerData, setupData)
  // BundleSetupData adds: { bundleName, bundleType, pricingType }
  bundle_sub_setup_confirmation: (p) => ({
    customer_first_name: firstName(p),
    bundle_name: p?.setupData?.bundleName ?? "",
    next_delivery_date: formatDate(p?.setupData?.nextDeliveryDate),
    frequency: p?.setupData?.frequency ?? "",
    portal_detail_suffix: portalDetailSuffix(p, "bundle"),
  }),

  // sendBundleOneTimeEmail(shop, customerData, orderData) — no subscriptionId (portal_root CTA).
  // BundleOneTimeData: { bundleName, bundleType, pricingType, items[], currency, totalAmount, orderName }
  bundle_one_time_ack: (p) => ({
    customer_first_name: firstName(p),
    order_name: p?.orderData?.orderName ?? "",
    bundle_name: p?.orderData?.bundleName ?? "",
  }),

  // sendRescheduleSingleEmail(shop, subscriptionId, deliveryIndex, customerData, rescheduleData, subscriptionType)
  // rescheduleData: { previousDate, newDate, planName? }
  reschedule_single_confirm: (p) => ({
    customer_first_name: firstName(p),
    plan_name: p?.rescheduleData?.planName ?? "",
    previous_date: formatDate(p?.rescheduleData?.previousDate),
    new_date: formatDate(p?.rescheduleData?.newDate),
    portal_detail_suffix: portalDetailSuffix(p),
  }),

  // sendRescheduleAllEmail(shop, subscriptionId, customerData, rescheduleData, subscriptionType)
  // rescheduleData: { deliveryNumber, previousDate, newDate, affectedCount, planName? }
  reschedule_all_confirm: (p) => ({
    customer_first_name: firstName(p),
    plan_name: p?.rescheduleData?.planName ?? "",
    new_date: formatDate(p?.rescheduleData?.newDate),
    portal_detail_suffix: portalDetailSuffix(p),
  }),

  // sendEditDeliverySummaryEmail(shop, subscriptionId, deliveryIndex, customerData, editData, subscriptionType)
  // editData: { changes[], netDelta, invoiceUrl?, planName?, currency, deliveryDate?, storeCreditAmount? }
  edit_delivery_summary: (p) => ({
    customer_first_name: firstName(p),
    delivery_date: formatDate(p?.editData?.deliveryDate),
    portal_detail_suffix: portalDetailSuffix(p),
  }),

  // sendPauseConfirmEmail(shop, subscriptionId, customerData, pauseData, subscriptionType)
  // pauseData: { planName?, paymentMode?, actor }
  pause_confirm: (p) => ({
    customer_first_name: firstName(p),
    plan_name: p?.pauseData?.planName ?? "",
    portal_detail_suffix: portalDetailSuffix(p),
  }),

  // sendCancelRequestReceivedEmail(shop, subscriptionId, customerData, cancelData, subscriptionType)
  // cancelData: { planName? }
  cancel_request_received: (p) => ({
    customer_first_name: firstName(p),
    plan_name: p?.cancelData?.planName ?? "",
    portal_detail_suffix: portalDetailSuffix(p),
  }),

  // sendCancelPrepaidApprovedEmail(shop, subscriptionId, customerData, cancelData, subscriptionType)
  // cancelData: { planName?, refundAmount, refundMethod, undeliveredCount?, currency, actor }
  cancel_prepaid_approved: (p) => ({
    customer_first_name: firstName(p),
    plan_name: p?.cancelData?.planName ?? "",
    refund_amount: formatMoney(p?.cancelData?.refundAmount, p?.cancelData?.currency),
    portal_detail_suffix: portalDetailSuffix(p),
  }),

  // sendCancelPaygConfirmEmail(shop, subscriptionId, customerData, cancelData, subscriptionType)
  // cancelData: { planName?, actor }
  cancel_payg_confirm: (p) => ({
    customer_first_name: firstName(p),
    plan_name: p?.cancelData?.planName ?? "",
    portal_detail_suffix: portalDetailSuffix(p),
  }),

  // sendUpcomingDeliveryReminderEmail(shop, subscriptionId, customerData, deliveryData, subscriptionType)
  // deliveryData: DeliveryData { deliveryNumber, datetime, products[], ... } & { freebies? }
  upcoming_delivery_reminder: (p) => ({
    customer_first_name: firstName(p),
    // The reminder names the product(s); use the first product title like the email body.
    plan_name: p?.deliveryData?.products?.[0]?.productTitle ?? p?.deliveryData?.productTitle ?? "",
    delivery_date: formatDate(p?.deliveryData?.datetime),
    portal_detail_suffix: portalDetailSuffix(p),
  }),
};

export function mapEventPayload(eventType: string, payload: any): Record<string, string> {
  const m = mappers[eventType];
  if (!m) return {};
  try {
    return m(payload);
  } catch {
    return {};
  }
}
