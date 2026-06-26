/**
 * Default WhatsApp templates — the canonical, centralised content.
 *
 * Seeded as GLOBAL rows (shop = NULL) by init-whatsapp-templates.server.ts,
 * exactly like email. A merchant/operator copies this copy into Meta (or their
 * BSP) for approval; the app does NOT submit templates — it only reflects the
 * approval state via the template_status_update webhook.
 *
 * Body copy uses Meta's positional placeholders {{1}}, {{2}}, …; `variable_order`
 * is the ordered list of context field names that fill them. Field names and CTA
 * targets are aligned to the email templates (see temp-docs/whatsapp-template-audit.md):
 *   - cta_url_type → button_url_var (Dynamic URL buttons: the base ends at the slash and
 *     Meta appends its own {{1}} — never put {{1}} in the base itself):
 *       portal_subscription → "portal_detail_suffix"  (base …/apps/stackback-portal/ , {{1}}={type}/{id})
 *       payment            → "pay_url_suffix"         (base …/apps/stackback-portal/pay/ , {{1}}={type}/{id}/{n})
 *       portal_root        → null (static …/apps/stackback-portal button, no variable)
 */

export interface DefaultWhatsappTemplate {
  template_key: string;
  event_key: string;
  name: string;
  header: string;
  body: string;
  category: string;
  cta_label: string;
  cta_url_type: "portal_subscription" | "portal_root" | "payment";
  variables_schema: Record<string, { type: string; example: string }>;
  provider_template_name: string;
  variable_order: string[];
  button_url_var: string | null;
  is_system: boolean;
}

export const DEFAULT_WHATSAPP_TEMPLATES: DefaultWhatsappTemplate[] = [
  {
    template_key: "sub_setup_confirmation",
    event_key: "sub_setup_confirmation",
    name: "Subscription Setup Confirmation",
    header: "Subscription confirmed",
    body:
      "Hi {{1}},\n\nYour subscription to {{2}} is confirmed. First delivery ships on {{3}}, recurring {{4}}.\n\nYou can manage your subscription anytime from your customer portal.",
    category: "Utility",
    cta_label: "Manage subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
      next_delivery_date: { type: "text", example: "15 June 2026" },
      frequency: { type: "text", example: "every 2 weeks" },
    },
    provider_template_name: "sub_setup_confirmation",
    variable_order: ["customer_first_name", "plan_name", "next_delivery_date", "frequency"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "bundle_sub_setup_confirmation",
    event_key: "bundle_sub_setup_confirmation",
    name: "Bundle Subscription Setup",
    header: "Bundle subscription confirmed",
    body:
      "Hi {{1}},\n\nYour subscription to {{2}} is confirmed. First delivery ships on {{3}}, with deliveries continuing {{4}} thereafter.\n\nYou can manage your subscription anytime from your customer portal.",
    category: "Utility",
    cta_label: "Manage subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      bundle_name: { type: "text", example: "Wellness Box" },
      next_delivery_date: { type: "text", example: "15 June 2026" },
      frequency: { type: "text", example: "every 2 weeks" },
    },
    provider_template_name: "bundle_sub_setup_confirmation",
    variable_order: ["customer_first_name", "bundle_name", "next_delivery_date", "frequency"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "bundle_one_time_ack",
    event_key: "bundle_one_time_ack",
    name: "Bundle One-Time Order",
    header: "Order confirmed",
    body:
      "Hi {{1}},\n\nThank you for your order. Your order number is {{2}}.\n\nWe're getting your {{3}} ready to ship.\n\nYou'll receive shipping confirmation once your order is on its way.",
    category: "Utility",
    // Matches email (bundle_one_time_ack → "Open portal" → customer_portal_url).
    cta_label: "Open portal",
    cta_url_type: "portal_root",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      order_name: { type: "text", example: "SB-1042" },
      bundle_name: { type: "text", example: "Wellness Box" },
    },
    provider_template_name: "bundle_one_time_ack",
    variable_order: ["customer_first_name", "order_name", "bundle_name"],
    button_url_var: null,
    is_system: true,
  },
  {
    template_key: "payg_invoice_initial",
    event_key: "payg_invoice_initial",
    name: "PAYG Invoice (Initial)",
    header: "Payment due",
    body:
      "Hi {{1}},\n\nA payment of {{2}} is due for your next delivery of {{3}} on {{4}}. Complete payment to keep your delivery on schedule.",
    category: "Utility",
    cta_label: "Pay now",
    cta_url_type: "payment",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      amount_due: { type: "text", example: "₹450" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
      due_date: { type: "text", example: "12 June 2026" },
    },
    provider_template_name: "payg_invoice_initial",
    variable_order: ["customer_first_name", "amount_due", "plan_name", "due_date"],
    button_url_var: "pay_url_suffix",
    is_system: true,
  },
  {
    template_key: "payg_invoice_reminder",
    event_key: "payg_invoice_reminder",
    name: "PAYG Invoice Reminder",
    header: "Payment due soon",
    body:
      "Hello {{1}},\n\nYour payment of {{2}} for {{3}} is due on {{4}}.\n\nPlease ignore this message if you've already paid.",
    category: "Utility",
    cta_label: "Pay now",
    cta_url_type: "payment",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      amount_due: { type: "text", example: "₹450" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
      due_date: { type: "text", example: "12 June 2026" },
    },
    provider_template_name: "payg_invoice_reminder",
    variable_order: ["customer_first_name", "amount_due", "plan_name", "due_date"],
    button_url_var: "pay_url_suffix",
    is_system: true,
  },
  {
    template_key: "payg_payment_success",
    event_key: "payg_payment_success",
    name: "PAYG Payment Success",
    header: "Payment received",
    body: "Hi {{1}},\n\nWe've received your payment of {{2}} for {{3}}.\n\nThank you.",
    category: "Utility",
    // Matches email (payg_payment_success → "Open portal" → customer_portal_url).
    cta_label: "Open portal",
    cta_url_type: "portal_root",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      amount_paid: { type: "text", example: "₹450" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
    },
    provider_template_name: "payg_payment_success",
    variable_order: ["customer_first_name", "amount_paid", "plan_name"],
    button_url_var: null,
    is_system: true,
  },
  {
    template_key: "reschedule_single_confirm",
    event_key: "reschedule_single_confirm",
    name: "Reschedule Single Delivery",
    header: "Delivery rescheduled",
    body:
      "Hi {{1}},\n\nYour delivery of {{2}} originally scheduled for {{3}} has been rescheduled to {{4}}. Your other upcoming deliveries remain unchanged.",
    category: "Utility",
    cta_label: "View subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
      previous_date: { type: "text", example: "15 June 2026" },
      new_date: { type: "text", example: "18 June 2026" },
    },
    provider_template_name: "reschedule_single_confirm",
    variable_order: ["customer_first_name", "plan_name", "previous_date", "new_date"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "reschedule_all_confirm",
    event_key: "reschedule_all_confirm",
    name: "Reschedule All Deliveries",
    header: "Deliveries rescheduled",
    body:
      "Hi {{1}},\n\nYour upcoming deliveries for {{2}} have been rescheduled. Your next delivery is now scheduled for {{3}}, and all subsequent deliveries have shifted accordingly.",
    category: "Utility",
    cta_label: "View subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
      new_date: { type: "text", example: "22 June 2026" },
    },
    provider_template_name: "reschedule_all_confirm",
    variable_order: ["customer_first_name", "plan_name", "new_date"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "edit_delivery_summary",
    event_key: "edit_delivery_summary",
    name: "Edit Delivery Summary",
    header: "Delivery updated",
    body:
      "Hi {{1}}, your changes to your upcoming delivery on {{2}} have been saved. You can review the updated delivery from your customer portal.",
    category: "Utility",
    cta_label: "View subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      delivery_date: { type: "text", example: "15 June 2026" },
    },
    provider_template_name: "edit_delivery_summary",
    variable_order: ["customer_first_name", "delivery_date"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "upcoming_delivery_reminder",
    event_key: "upcoming_delivery_reminder",
    name: "Upcoming Delivery Reminder",
    header: "Upcoming delivery",
    body:
      "Hi {{1}}, your next delivery of {{2}} is scheduled for {{3}}. You can swap, add or skip items before it ships.\n\nYou'll receive shipping confirmation once your order is on its way.",
    category: "Utility",
    cta_label: "Manage subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
      delivery_date: { type: "text", example: "15 June 2026" },
    },
    provider_template_name: "upcoming_delivery_reminder",
    variable_order: ["customer_first_name", "plan_name", "delivery_date"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "pause_confirm",
    event_key: "pause_confirm",
    name: "Subscription Paused",
    header: "Subscription paused",
    body:
      "Hi {{1}},\n\nYour subscription {{2}} has been paused. No deliveries will be scheduled until you resume. You can resume anytime via your customer portal account.",
    category: "Utility",
    // Email links the subscription detail page (no dedicated "resume action" URL exists).
    cta_label: "Open portal",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
    },
    provider_template_name: "pause_confirm",
    variable_order: ["customer_first_name", "plan_name"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "cancel_request_received",
    event_key: "cancel_request_received",
    name: "Cancellation Request Received",
    header: "Cancellation request received",
    body:
      "Hi {{1}},\n\nWe've received your cancellation request for {{2}}. We'll process it shortly and send a confirmation once it's done.",
    category: "Utility",
    cta_label: "View subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
    },
    provider_template_name: "cancel_request_received",
    variable_order: ["customer_first_name", "plan_name"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "cancel_prepaid_approved",
    event_key: "cancel_prepaid_approved",
    name: "Cancel Prepaid Approved",
    header: "Subscription canceled",
    // {{3}} = refund AMOUNT (what email computes), not a business-day window.
    body:
      "{{1}}, your subscription {{2}} has been canceled. A refund of {{3}} for unfulfilled deliveries will be processed.\n\nThank you for being with us.",
    category: "Utility",
    cta_label: "View subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
      refund_amount: { type: "text", example: "₹1,350" },
    },
    provider_template_name: "cancel_prepaid_approved",
    variable_order: ["customer_first_name", "plan_name", "refund_amount"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
  {
    template_key: "cancel_payg_confirm",
    event_key: "cancel_payg_confirm",
    name: "Cancel PAYG Confirmed",
    header: "Subscription canceled",
    // Greets by first name to match every other template + email.
    body:
      "Hi {{1}},\n\nThis is to confirm your subscription {{2}} has been successfully canceled. No further deliveries will be scheduled.\n\nThank you for being with us.",
    category: "Utility",
    cta_label: "View subscription",
    cta_url_type: "portal_subscription",
    variables_schema: {
      customer_first_name: { type: "text", example: "Sumant" },
      plan_name: { type: "text", example: "Daily Coconut Water" },
    },
    provider_template_name: "cancel_payg_confirm",
    variable_order: ["customer_first_name", "plan_name"],
    button_url_var: "portal_detail_suffix",
    is_system: true,
  },
];
