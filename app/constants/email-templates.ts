/**
 * Email template constants - 14 customer email templates
 * Uses Handlebars syntax for rendering ({{#each}}, {{#if}}, helpers)
 */

/**
 * Template type options for UI dropdowns
 */
export const TEMPLATE_TYPE_OPTIONS = [
  // Setup
  { label: "Subscription Setup Confirmation", value: "sub_setup_confirmation" },
  { label: "Bundle Subscription Setup", value: "bundle_sub_setup_confirmation" },
  { label: "Bundle One-Time Order", value: "bundle_one_time_ack" },
  // PAYG
  { label: "PAYG Invoice (Initial)", value: "payg_invoice_initial" },
  { label: "PAYG Invoice Reminder", value: "payg_invoice_reminder" },
  { label: "PAYG Payment Success", value: "payg_payment_success" },
  // Scheduling
  { label: "Reschedule Single Delivery", value: "reschedule_single_confirm" },
  { label: "Reschedule All Deliveries", value: "reschedule_all_confirm" },
  // Edits
  { label: "Edit Delivery Summary", value: "edit_delivery_summary" },
  // Pre-fulfillment
  { label: "Upcoming Delivery Reminder", value: "upcoming_delivery_reminder" },
  // Pause/Cancel
  { label: "Subscription Paused", value: "pause_confirm" },
  { label: "Cancellation Request Received", value: "cancel_request_received" },
  { label: "Cancel Prepaid Approved", value: "cancel_prepaid_approved" },
  { label: "Cancel PAYG Confirmed", value: "cancel_payg_confirm" },
];

/**
 * Default template variables for testing/preview
 */
export const DEFAULT_TEMPLATE_VARIABLES: Record<string, Record<string, any>> = {
  sub_setup_confirmation: {
    customer_first_name: "John",
    customer_name: "John Doe",
    plan_name: "Monthly Wellness Box",
    shop_name: "Wellness Store",
    shop_domain: "wellness-store.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#005bd3",
    next_delivery_date: "January 25, 2026",
    payment_mode: "Prepaid",
    deliveries_total: 6,
    currency: "USD",
    items: [
      { title: "Vitamin D Supplement", variant: "60 capsules", qty: 1, price: "29.99" },
      { title: "Omega-3 Fish Oil", variant: "90 softgels", qty: 2, price: "24.99" },
    ],
    freebies: [
      { title: "Sample Pack", qty: 1 },
    ],
    support_email: "support@example.com",
    customer_portal_subscription_url: "https://example.com/portal/subscription/123",
    merchant_name: "Wellness Store Inc",
    merchant_address_line1: "123 Health St",
    merchant_address_line2: "Suite 100",
    merchant_city: "San Francisco",
    merchant_state: "CA",
    merchant_postcode: "94102",
    merchant_country: "USA",
  },
  bundle_sub_setup_confirmation: {
    customer_first_name: "Jane",
    bundle_name: "Build Your Box",
    shop_name: "Snack Shop",
    shop_domain: "snack-shop.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#005bd3",
    next_delivery_date: "February 1, 2026",
    bundle_type: "Mix & Match",
    pricing_type: "Tiered",
    payment_mode: "Pay as You Go",
    deliveries_total: 12,
    currency: "USD",
    items: [
      { title: "Chocolate Bar", variant: "Dark", qty: 2, price: "4.99" },
      { title: "Trail Mix", variant: "Classic", qty: 1, price: "6.99" },
    ],
    freebies: [],
    support_email: "help@snackshop.com",
    customer_portal_subscription_url: "https://example.com/portal/subscription/456",
    merchant_name: "Snack Shop LLC",
    merchant_address_line1: "456 Snack Ave",
    merchant_address_line2: "",
    merchant_city: "Los Angeles",
    merchant_state: "CA",
    merchant_postcode: "90001",
    merchant_country: "USA",
  },
  bundle_one_time_ack: {
    customer_first_name: "Mike",
    bundle_name: "Holiday Gift Box",
    shop_name: "Gift Emporium",
    shop_domain: "gift-emporium.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#c41e3a",
    bundle_type: "Curated",
    pricing_type: "Fixed",
    currency: "USD",
    items: [
      { title: "Candle Set", variant: "Vanilla", qty: 1, price: "19.99" },
      { title: "Hot Cocoa Mix", variant: "", qty: 2, price: "8.99" },
    ],
    freebies: [
      { title: "Gift Card", qty: 1 },
    ],
    support_email: "support@giftemporium.com",
    customer_portal_url: "https://example.com/portal",
    merchant_name: "Gift Emporium Co",
    merchant_address_line1: "789 Gift Blvd",
    merchant_address_line2: "",
    merchant_city: "New York",
    merchant_state: "NY",
    merchant_postcode: "10001",
    merchant_country: "USA",
  },
  payg_invoice_initial: {
    customer_first_name: "Sarah",
    delivery_number: 2,
    delivery_date: "January 28, 2026",
    amount_due: "49.99",
    currency: "USD",
    shop_name: "Coffee Club",
    shop_domain: "coffee-club.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#6f4e37",
    invoice_link_url: "https://example.com/invoice/123",
    items: [
      { title: "Premium Roast", variant: "Whole Bean", qty: 2, price: "19.99" },
    ],
    freebies: [],
    merchant_name: "Coffee Club Inc",
    merchant_address_line1: "321 Bean St",
    merchant_address_line2: "",
    merchant_city: "Seattle",
    merchant_state: "WA",
    merchant_postcode: "98101",
    merchant_country: "USA",
  },
  payg_invoice_reminder: {
    customer_first_name: "Tom",
    delivery_number: 3,
    delivery_date: "February 5, 2026",
    amount_due: "39.99",
    currency: "USD",
    shop_name: "Tea House",
    shop_domain: "tea-house.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#228b22",
    invoice_link_url: "https://example.com/invoice/456",
    items: [
      { title: "Green Tea Sampler", variant: "", qty: 1, price: "29.99" },
      { title: "Honey Sticks", variant: "", qty: 1, price: "9.99" },
    ],
    freebies: [
      { title: "Tea Infuser", qty: 1 },
    ],
    merchant_name: "Tea House LLC",
    merchant_address_line1: "555 Leaf Lane",
    merchant_address_line2: "",
    merchant_city: "Portland",
    merchant_state: "OR",
    merchant_postcode: "97201",
    merchant_country: "USA",
  },
  payg_payment_success: {
    customer_first_name: "Emma",
    delivery_number: 2,
    delivery_date: "January 30, 2026",
    amount_due: "59.99",
    currency: "USD",
    shopify_order_id: "#1234",
    shop_name: "Wellness Store",
    shop_domain: "wellness-store.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#005bd3",
    customer_portal_url: "https://example.com/portal",
    merchant_name: "Wellness Store Inc",
    merchant_address_line1: "123 Health St",
    merchant_address_line2: "",
    merchant_city: "San Francisco",
    merchant_state: "CA",
    merchant_postcode: "94102",
    merchant_country: "USA",
  },
  reschedule_single_confirm: {
    customer_first_name: "Alex",
    delivery_number: 3,
    previous_date: "February 10, 2026",
    new_date: "February 17, 2026",
    shop_name: "Pet Supplies",
    shop_domain: "pet-supplies.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#ff6b35",
    customer_portal_subscription_url: "https://example.com/portal/subscription/789",
    merchant_name: "Pet Supplies Co",
    merchant_address_line1: "999 Paw St",
    merchant_address_line2: "",
    merchant_city: "Denver",
    merchant_state: "CO",
    merchant_postcode: "80201",
    merchant_country: "USA",
  },
  reschedule_all_confirm: {
    customer_first_name: "Chris",
    previous_date: "February 15, 2026",
    new_date: "March 1, 2026",
    reschedule_delta_days: 14,
    deliveries_total: 8,
    shop_name: "Vitamin World",
    shop_domain: "vitamin-world.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#32cd32",
    customer_portal_subscription_url: "https://example.com/portal/subscription/101",
    merchant_name: "Vitamin World LLC",
    merchant_address_line1: "777 Health Ave",
    merchant_address_line2: "",
    merchant_city: "Miami",
    merchant_state: "FL",
    merchant_postcode: "33101",
    merchant_country: "USA",
  },
  edit_delivery_summary: {
    customer_first_name: "Jordan",
    delivery_number: 4,
    delivery_date: "March 5, 2026",
    shop_name: "Meal Prep Co",
    shop_domain: "meal-prep.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#ff4500",
    currency: "USD",
    changes: [
      {
        type: "product_swap",
        from_product: { title: "Chicken Bowl", price: 12.99 },
        to_product: { title: "Salmon Bowl", price: 15.99 },
        price_difference: 3.00,
      },
      {
        type: "add_products",
        products: [{ title: "Protein Shake", price: 12.99, quantity: 2 }],
      },
    ],
    net_delta: 15.99,
    amount_due: "15.99",
    invoice_link_url: "https://example.com/invoice/edit-789",
    customer_portal_subscription_url: "https://example.com/portal/subscription/202",
    merchant_name: "Meal Prep Co",
    merchant_address_line1: "888 Nutrition Blvd",
    merchant_address_line2: "",
    merchant_city: "Austin",
    merchant_state: "TX",
    merchant_postcode: "78701",
    merchant_country: "USA",
  },
  upcoming_delivery_reminder: {
    customer_first_name: "Taylor",
    delivery_number: 5,
    delivery_date: "March 10, 2026",
    shop_name: "Beauty Box",
    shop_domain: "beauty-box.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#ff69b4",
    items: [
      { title: "Face Serum", variant: "30ml", qty: 1 },
      { title: "Lip Balm Set", variant: "", qty: 1 },
    ],
    freebies: [
      { title: "Sample Mascara", qty: 1 },
    ],
    customer_portal_subscription_url: "https://example.com/portal/subscription/303",
    merchant_name: "Beauty Box Inc",
    merchant_address_line1: "444 Glow St",
    merchant_address_line2: "",
    merchant_city: "Chicago",
    merchant_state: "IL",
    merchant_postcode: "60601",
    merchant_country: "USA",
  },
  pause_confirm: {
    customer_first_name: "Morgan",
    subscription_id: "SUB-12345",
    effective_from: "March 15, 2026",
    shop_name: "Fitness Fuel",
    shop_domain: "fitness-fuel.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#00bfff",
    customer_portal_subscription_url: "https://example.com/portal/subscription/404",
    merchant_name: "Fitness Fuel LLC",
    merchant_address_line1: "222 Muscle Ave",
    merchant_address_line2: "",
    merchant_city: "Phoenix",
    merchant_state: "AZ",
    merchant_postcode: "85001",
    merchant_country: "USA",
  },
  cancel_request_received: {
    customer_first_name: "Casey",
    subscription_id: "SUB-67890",
    shop_name: "Snack Attack",
    shop_domain: "snack-attack.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#ffa500",
    customer_portal_subscription_url: "https://example.com/portal/subscription/505",
    merchant_name: "Snack Attack Co",
    merchant_address_line1: "111 Munch St",
    merchant_address_line2: "",
    merchant_city: "Atlanta",
    merchant_state: "GA",
    merchant_postcode: "30301",
    merchant_country: "USA",
  },
  cancel_prepaid_approved: {
    customer_first_name: "Riley",
    refund_amount: "89.97",
    currency: "USD",
    refund_method: "Original payment method",
    shipping_fee_refund: "15.00",
    undelivered_count: 3,
    shop_name: "Organic Eats",
    shop_domain: "organic-eats.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#228b22",
    customer_portal_subscription_url: "https://example.com/portal/subscription/606",
    merchant_name: "Organic Eats Inc",
    merchant_address_line1: "333 Farm Rd",
    merchant_address_line2: "",
    merchant_city: "San Diego",
    merchant_state: "CA",
    merchant_postcode: "92101",
    merchant_country: "USA",
  },
  cancel_payg_confirm: {
    customer_first_name: "Quinn",
    subscription_id: "SUB-11111",
    effective_immediately: true,
    shop_name: "Book Club",
    shop_domain: "book-club.myshopify.com",
    brand_logo_url: "https://example.com/logo.png",
    brand_primary_color: "#8b4513",
    customer_portal_subscription_url: "https://example.com/portal/subscription/707",
    merchant_name: "Book Club LLC",
    merchant_address_line1: "555 Reading Lane",
    merchant_address_line2: "",
    merchant_city: "Boston",
    merchant_state: "MA",
    merchant_postcode: "02101",
    merchant_country: "USA",
  },
};

/**
 * Default email templates - Global templates (shop=NULL)
 * 14 customer email templates with full HTML content
 * All styles are INLINE for maximum email client compatibility
 */
export const DEFAULT_EMAIL_TEMPLATES = [
  // ===========================================
  // 1. SUBSCRIPTION SETUP CONFIRMATION
  // ===========================================
  {
    template_key: "sub_setup_confirmation",
    template_type: "sub_setup_confirmation",
    name: "Subscription Setup Confirmation",
    description: "Sent when a new single-product subscription is created",
    subject: "Your subscription is set up - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Subscription Setup Confirmation</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;vertical-align:middle;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Your subscription is set up</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, your <strong>{{plan_name}}</strong> subscription at <strong>{{shop_name}}</strong> is now active.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Next delivery is scheduled for <strong>{{next_delivery_date}}</strong>. You can manage your subscription anytime from your portal.</p>
    <div style="margin:18px 0 4px;"><a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Manage subscription</a></div>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <div style="margin-bottom:8px;">
        <span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">Mode: {{payment_mode}}</span>
        <span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">Total deliveries: {{deliveries_total}}</span>
      </div>
      <table role="presentation" aria-label="Items" style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Item</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">Qty</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">Price</th></tr></thead>
        <tbody>
          {{#each items}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if variant}} — {{variant}}{{/if}}</td><td style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">{{qty}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">{{price}} {{../currency}}</td></tr>{{/each}}
        </tbody>
      </table>
    </div>
    {{#if freebies.length}}
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <h2 style="font-size:16px;margin:0 0 8px;">Freebies included</h2>
      <table role="presentation" aria-label="Freebies" style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Freebie</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Qty</th></tr></thead>
        <tbody>
          {{#each freebies}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if delivery_number}} (Delivery #{{delivery_number}}){{/if}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{qty}}</td></tr>{{/each}}
        </tbody>
      </table>
    </div>
    {{/if}}
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Questions? Reply to this email or contact us at {{support_email}}.</p>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Your {{plan_name}} subscription at {{shop_name}} is now active.

Next delivery is scheduled for {{next_delivery_date}}.

Mode: {{payment_mode}}
Total deliveries: {{deliveries_total}}

Manage your subscription: {{customer_portal_subscription_url}}

Questions? Contact us at {{support_email}}.

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      plan_name: { type: "string", required: true },
      shop_name: { type: "string", required: true },
      next_delivery_date: { type: "string", required: true },
      payment_mode: { type: "string", required: true },
      deliveries_total: { type: "number", required: true },
      currency: { type: "string", required: true },
      items: { type: "array", required: true },
      freebies: { type: "array", required: false },
    },
    is_system: true,
  },

  // ===========================================
  // 2. BUNDLE SUBSCRIPTION SETUP CONFIRMATION
  // ===========================================
  {
    template_key: "bundle_sub_setup_confirmation",
    template_type: "bundle_sub_setup_confirmation",
    name: "Bundle Subscription Setup",
    description: "Sent when a new bundle subscription is created",
    subject: "Your bundled subscription is active - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Bundled Subscription Setup</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;vertical-align:middle;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Your bundled subscription is active</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, your <strong>{{bundle_name}}</strong> subscription at <strong>{{shop_name}}</strong> is now active.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Next delivery is scheduled for <strong>{{next_delivery_date}}</strong>. Manage your bundle anytime from your portal.</p>
    <div style="margin:18px 0 4px;"><a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Manage subscription</a></div>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <div style="margin-bottom:8px;">
        <span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">Bundle: {{bundle_type}}</span>
        <span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">Pricing: {{pricing_type}}</span>
        <span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">Mode: {{payment_mode}}</span>
        <span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">Total deliveries: {{deliveries_total}}</span>
      </div>
      <table role="presentation" aria-label="Bundle items" style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Item</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">Qty</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">Price</th></tr></thead>
        <tbody>
          {{#each items}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if variant}} — {{variant}}{{/if}}</td><td style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">{{qty}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">{{price}} {{../currency}}</td></tr>{{/each}}
        </tbody>
      </table>
    </div>
    {{#if freebies.length}}
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <h2 style="font-size:16px;margin:0 0 8px;">Freebies included</h2>
      <table role="presentation" aria-label="Freebies" style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Freebie</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Qty</th></tr></thead>
        <tbody>
          {{#each freebies}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if delivery_number}} (Delivery #{{delivery_number}}){{/if}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{qty}}</td></tr>{{/each}}
        </tbody>
      </table>
    </div>
    {{/if}}
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Need help? Reply to this email or write to {{support_email}}.</p>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Your {{bundle_name}} subscription at {{shop_name}} is now active.

Next delivery: {{next_delivery_date}}
Bundle type: {{bundle_type}}
Pricing: {{pricing_type}}
Mode: {{payment_mode}}
Total deliveries: {{deliveries_total}}

Manage your subscription: {{customer_portal_subscription_url}}

Need help? Contact {{support_email}}.

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      bundle_name: { type: "string", required: true },
      shop_name: { type: "string", required: true },
      next_delivery_date: { type: "string", required: true },
      bundle_type: { type: "string", required: true },
      pricing_type: { type: "string", required: true },
      payment_mode: { type: "string", required: true },
      deliveries_total: { type: "number", required: true },
      items: { type: "array", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 3. BUNDLE ONE-TIME ACKNOWLEDGEMENT
  // ===========================================
  {
    template_key: "bundle_one_time_ack",
    template_type: "bundle_one_time_ack",
    name: "Bundle One-Time Order",
    description: "Sent when a one-time bundle order is placed",
    subject: "Thanks for your order - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Order Acknowledgement</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;vertical-align:middle;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Thanks for your order</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, we've received your <strong>{{bundle_name}}</strong> order at <strong>{{shop_name}}</strong>.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">You can review your order and discover more from the portal.</p>
    <div style="margin:18px 0 4px;"><a href="{{customer_portal_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Open portal</a></div>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <div style="margin-bottom:8px;"><span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">Bundle: {{bundle_type}}</span><span style="display:inline-block;padding:2px 8px;border:1px solid #eee;border-radius:999px;font-size:12px;color:#444;margin-right:6px;">Pricing: {{pricing_type}}</span></div>
      <table role="presentation" aria-label="Bundle items" style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Item</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">Qty</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">Price</th></tr></thead>
        <tbody>
          {{#each items}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if variant}} — {{variant}}{{/if}}</td><td style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">{{qty}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">{{price}} {{../currency}}</td></tr>{{/each}}
        </tbody>
      </table>
    </div>
    {{#if freebies.length}}
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <h2 style="font-size:16px;margin:0 0 8px;">Freebies included</h2>
      <table role="presentation" aria-label="Freebies" style="width:100%;border-collapse:collapse;"><tbody>
        {{#each freebies}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Qty {{qty}}</td></tr>{{/each}}
      </tbody></table>
    </div>
    {{/if}}
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">If you need help, reply to this email or contact {{support_email}}.</p>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Thanks for your {{bundle_name}} order at {{shop_name}}.

Bundle type: {{bundle_type}}
Pricing: {{pricing_type}}

View your order: {{customer_portal_url}}

If you need help, contact {{support_email}}.

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      bundle_name: { type: "string", required: true },
      shop_name: { type: "string", required: true },
      bundle_type: { type: "string", required: true },
      pricing_type: { type: "string", required: true },
      items: { type: "array", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 4. PAYG INVOICE INITIAL
  // ===========================================
  {
    template_key: "payg_invoice_initial",
    template_type: "payg_invoice_initial",
    name: "PAYG Invoice (Initial)",
    description: "First invoice sent for pay-as-you-go subscription delivery",
    subject: "Action needed: payment for Delivery #{{delivery_number}} - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Payment Needed</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;vertical-align:middle;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Action needed: payment for your next delivery</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, to keep your subscription on schedule, please complete payment for <strong>Delivery #{{delivery_number}}</strong>.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Delivery date: <strong>{{delivery_date}}</strong> • Amount due: <strong>{{amount_due}} {{currency}}</strong></p>
    <div style="margin:18px 0 4px;"><a href="{{invoice_link_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Pay now</a></div>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <h2 style="font-size:16px;margin:0 0 8px;">Summary</h2>
      <table role="presentation" aria-label="Items" style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Item</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">Qty</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">Price</th></tr></thead>
        <tbody>
          {{#each items}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if variant}} — {{variant}}{{/if}}</td><td style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">{{qty}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">{{price}} {{../currency}}</td></tr>{{/each}}
        </tbody>
      </table>
      {{#if freebies.length}}
      <div style="margin-top:8px;">
        <p style="color:#666;font-size:13px;margin:0 0 6px;"><strong>Freebies in this delivery</strong></p>
        <table role="presentation" aria-label="Freebies" style="width:100%;border-collapse:collapse;"><tbody>
          {{#each freebies}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Qty {{qty}}</td></tr>{{/each}}
        </tbody></table>
      </div>
      {{/if}}
    </div>
    {{#if changes.length}}
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <h2 style="font-size:16px;margin:0 0 8px;">What changed</h2>
      <div>
        {{#each changes}}
          {{#if (eq this.type "product_swap")}}
            <p style="display:block;margin:6px 0;">Product swapped: <strong>{{this.from_product.title}}</strong> → <strong>{{this.to_product.title}}</strong></p>
          {{/if}}
          {{#if (eq this.type "bundle_product_swap")}}
            <p style="display:block;margin:6px 0;">Product swapped: <strong>{{this.from_product.title}}</strong> → <strong>{{this.to_product.title}}</strong></p>
          {{/if}}
          {{#if (eq this.type "add_products")}}
            {{#each this.products}}
              <p style="display:block;margin:6px 0;">Added: <strong>{{this.title}}</strong> × {{this.quantity}} ({{this.price}} {{../../currency}})</p>
            {{/each}}
          {{/if}}
          {{#if (eq this.type "remove_products")}}
            {{#each this.products}}
              <p style="display:block;margin:6px 0;">Removed: <strong>{{this.title}}</strong> × {{this.quantity}}</p>
            {{/each}}
          {{/if}}
          {{#if (eq this.type "quantity_change")}}
            {{#each this.products}}
              <p style="display:block;margin:6px 0;">Quantity changed: <strong>{{this.title}}</strong> — {{this.oldQuantity}} → {{this.newQuantity}}</p>
            {{/each}}
          {{/if}}
        {{/each}}
      </div>
    </div>
    {{/if}}
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">If you've already paid, you can ignore this message.</p>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Action needed: payment for your next delivery.

Delivery #{{delivery_number}}
Delivery date: {{delivery_date}}
Amount due: {{amount_due}} {{currency}}

Pay now: {{invoice_link_url}}

If you've already paid, you can ignore this message.

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      delivery_number: { type: "number", required: true },
      delivery_date: { type: "string", required: true },
      amount_due: { type: "string", required: true },
      currency: { type: "string", required: true },
      invoice_link_url: { type: "string", required: true },
      items: { type: "array", required: true },
      changes: { type: "array", required: false },
    },
    is_system: true,
  },

  // ===========================================
  // 5. PAYG INVOICE REMINDER
  // ===========================================
  {
    template_key: "payg_invoice_reminder",
    template_type: "payg_invoice_reminder",
    name: "PAYG Invoice Reminder",
    description: "Reminder for unpaid pay-as-you-go invoice (sent by scheduler)",
    subject: "Reminder: payment due for Delivery #{{delivery_number}} - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Payment Reminder</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;vertical-align:middle;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Reminder: payment due for Delivery #{{delivery_number}}</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, this is a friendly reminder to complete payment so we can process your upcoming delivery.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Delivery date: <strong>{{delivery_date}}</strong> • Amount due: <strong>{{amount_due}} {{currency}}</strong></p>
    <div style="margin:18px 0 4px;"><a href="{{invoice_link_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Pay now</a></div>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <h2 style="font-size:16px;margin:0 0 8px;">Summary</h2>
      <table role="presentation" aria-label="Items" style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Item</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">Qty</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">Price</th></tr></thead>
        <tbody>
          {{#each items}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if variant}} — {{variant}}{{/if}}</td><td style="text-align:right;padding:8px 4px;border-bottom:1px solid #f0f0f0;font-size:14px;width:60px;">{{qty}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;width:100px;">{{price}} {{../currency}}</td></tr>{{/each}}
        </tbody>
      </table>
      {{#if freebies.length}}
      <div style="margin-top:8px;">
        <p style="color:#666;font-size:13px;margin:0 0 6px;"><strong>Freebies in this delivery</strong></p>
        <table role="presentation" aria-label="Freebies" style="width:100%;border-collapse:collapse;"><tbody>
          {{#each freebies}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Qty {{qty}}</td></tr>{{/each}}
        </tbody></table>
      </div>
      {{/if}}
    </div>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">If you've already paid, no action needed.</p>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Reminder: payment due for Delivery #{{delivery_number}}.

Delivery date: {{delivery_date}}
Amount due: {{amount_due}} {{currency}}

Pay now: {{invoice_link_url}}

If you've already paid, no action needed.

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      delivery_number: { type: "number", required: true },
      delivery_date: { type: "string", required: true },
      amount_due: { type: "string", required: true },
      currency: { type: "string", required: true },
      invoice_link_url: { type: "string", required: true },
      items: { type: "array", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 6. PAYG PAYMENT SUCCESS
  // ===========================================
  {
    template_key: "payg_payment_success",
    template_type: "payg_payment_success",
    name: "PAYG Payment Success",
    description: "Sent when PAYG invoice payment is received",
    subject: "Payment received for Delivery #{{delivery_number}} - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Payment Received</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;vertical-align:middle;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Payment received</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, we've received your payment for <strong>Delivery #{{delivery_number}}</strong>.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Delivery date: <strong>{{delivery_date}}</strong> • Amount: <strong>{{amount_due}} {{currency}}</strong></p>
    <div style="margin:18px 0 4px;"><a href="{{customer_portal_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Open portal</a></div>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;"><h2 style="font-size:16px;margin:0 0 8px;">Order reference</h2><p style="color:#666;font-size:13px;margin:0;">Order: <strong>{{order_name}}</strong></p></div>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">We'll process your order shortly. You'll receive standard updates from {{shop_name}} as it moves through fulfillment.</p>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Payment received for Delivery #{{delivery_number}}.

Delivery date: {{delivery_date}}
Amount: {{amount_due}} {{currency}}
Order: {{order_name}}

We'll process your order shortly.

View your portal: {{customer_portal_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      delivery_number: { type: "number", required: true },
      delivery_date: { type: "string", required: true },
      amount_due: { type: "string", required: true },
      currency: { type: "string", required: true },
      order_name: { type: "string", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 7. RESCHEDULE SINGLE DELIVERY CONFIRM
  // ===========================================
  {
    template_key: "reschedule_single_confirm",
    template_type: "reschedule_single_confirm",
    name: "Reschedule Single Delivery",
    description: "Sent when a single delivery is rescheduled",
    subject: "Delivery #{{delivery_number}} rescheduled - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Delivery Rescheduled</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Your delivery has been rescheduled</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, your <strong>Delivery #{{delivery_number}}</strong> was moved from <strong>{{previous_date}}</strong> to <strong>{{new_date}}</strong>.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">You can review or make changes anytime from your portal.</p>
    <div style="margin:18px 0 4px;"><a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">View subscription</a></div>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Your Delivery #{{delivery_number}} has been rescheduled.

Previous date: {{previous_date}}
New date: {{new_date}}

View subscription: {{customer_portal_subscription_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      delivery_number: { type: "number", required: true },
      previous_date: { type: "string", required: true },
      new_date: { type: "string", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 8. RESCHEDULE ALL DELIVERIES CONFIRM
  // ===========================================
  {
    template_key: "reschedule_all_confirm",
    template_type: "reschedule_all_confirm",
    name: "Reschedule All Deliveries",
    description: "Sent when all future deliveries are rescheduled",
    subject: "Your subscription schedule updated - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Schedule Updated</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Your subscription schedule has been updated</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, your upcoming deliveries were shifted from <strong>{{previous_date}}</strong> to start on <strong>{{new_date}}</strong> (shift: {{reschedule_delta_days}} days).</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Total deliveries in plan: {{deliveries_total}}. Review details in your portal.</p>
    <a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">View subscription</a>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Your subscription schedule has been updated.

Previous start date: {{previous_date}}
New start date: {{new_date}}
Shift: {{reschedule_delta_days}} days
Total deliveries: {{deliveries_total}}

View subscription: {{customer_portal_subscription_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      previous_date: { type: "string", required: true },
      new_date: { type: "string", required: true },
      reschedule_delta_days: { type: "number", required: true },
      deliveries_total: { type: "number", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 9. EDIT DELIVERY SUMMARY
  // ===========================================
  {
    template_key: "edit_delivery_summary",
    template_type: "edit_delivery_summary",
    name: "Edit Delivery Summary",
    description: "Sent when delivery edits (swaps, add-ons) are committed",
    subject: "Updates to Delivery #{{delivery_number}} - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Delivery Updated</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Updates to Delivery #{{delivery_number}}</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, we've updated your delivery scheduled for <strong>{{delivery_date}}</strong>.</p>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <h2 style="font-size:16px;margin:0 0 8px;">What changed</h2>
      <div>
        {{#each changes}}
          {{#if (eq this.type "product_swap")}}
            <p style="display:block;margin:6px 0;">Product swapped: <strong>{{this.from_product.title}}</strong> → <strong>{{this.to_product.title}}</strong></p>
          {{/if}}
          {{#if (eq this.type "bundle_product_swap")}}
            <p style="display:block;margin:6px 0;">Product swapped: <strong>{{this.from_product.title}}</strong> → <strong>{{this.to_product.title}}</strong></p>
          {{/if}}
          {{#if (eq this.type "add_products")}}
            {{#each this.products}}
              <p style="display:block;margin:6px 0;">Added: <strong>{{this.title}}</strong> × {{this.quantity}} ({{this.price}} {{../../currency}})</p>
            {{/each}}
          {{/if}}
          {{#if (eq this.type "remove_products")}}
            {{#each this.products}}
              <p style="display:block;margin:6px 0;">Removed: <strong>{{this.title}}</strong> × {{this.quantity}}</p>
            {{/each}}
          {{/if}}
          {{#if (eq this.type "quantity_change")}}
            {{#each this.products}}
              <p style="display:block;margin:6px 0;">Quantity changed: <strong>{{this.title}}</strong> — {{this.oldQuantity}} → {{this.newQuantity}}</p>
            {{/each}}
          {{/if}}
        {{/each}}
      </div>
    </div>

    {{#if (gt net_delta 0)}}
      <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">An additional payment is required to complete these changes.</p>
      <div style="margin:18px 0 4px;"><a href="{{invoice_link_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Pay additional {{amount_due}} {{currency}}</a></div>
    {{/if}}

    {{#if (lt net_delta 0)}}
      <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
        <h2 style="font-size:16px;margin:0 0 8px;">Store credit issued</h2>
        <p style="color:#666;font-size:13px;margin:0;">We've added <strong>{{store_credit_amount}} {{currency}}</strong> as store credit for future use.</p>
      </div>
    {{/if}}

    <div style="margin:18px 0 4px;"><a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">View subscription</a></div>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Updates to Delivery #{{delivery_number}} scheduled for {{delivery_date}}.

Changes have been applied to your delivery.

View subscription: {{customer_portal_subscription_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      delivery_number: { type: "number", required: true },
      delivery_date: { type: "string", required: true },
      changes: { type: "array", required: true },
      net_delta: { type: "number", required: false },
      currency: { type: "string", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 10. UPCOMING DELIVERY REMINDER
  // ===========================================
  {
    template_key: "upcoming_delivery_reminder",
    template_type: "upcoming_delivery_reminder",
    name: "Upcoming Delivery Reminder",
    description: "Reminder for prepaid subscription delivery (sent D-TAT-1)",
    subject: "Upcoming delivery on {{delivery_date}} - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Upcoming Delivery</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Upcoming delivery on {{delivery_date}}</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, your <strong>Delivery #{{delivery_number}}</strong> is coming up soon.</p>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <h2 style="font-size:16px;margin:0 0 8px;">What's included</h2>
      <table role="presentation" aria-label="Items" style="width:100%;border-collapse:collapse;"><thead><tr><th style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Item</th><th style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Qty</th></tr></thead><tbody>
        {{#each items}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}{{#if variant}} — {{variant}}{{/if}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{qty}}</td></tr>{{/each}}
      </tbody></table>
      {{#if freebies.length}}
      <div style="margin-top:8px;">
        <p style="color:#666;font-size:13px;margin:0 0 6px;"><strong>Freebies in this delivery</strong></p>
        <table role="presentation" aria-label="Freebies" style="width:100%;border-collapse:collapse;"><tbody>
          {{#each freebies}}<tr><td style="text-align:left;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">{{title}}</td><td style="text-align:right;padding:8px 0;border-bottom:1px solid #f0f0f0;font-size:14px;">Qty {{qty}}</td></tr>{{/each}}
        </tbody></table>
      </div>
      {{/if}}
    </div>
    <a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Manage subscription</a>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Upcoming delivery on {{delivery_date}}.

Delivery #{{delivery_number}} is coming up soon.

Manage subscription: {{customer_portal_subscription_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      delivery_number: { type: "number", required: true },
      delivery_date: { type: "string", required: true },
      items: { type: "array", required: true },
      freebies: { type: "array", required: false },
    },
    is_system: true,
  },

  // ===========================================
  // 11. PAUSE CONFIRMATION
  // ===========================================
  {
    template_key: "pause_confirm",
    template_type: "pause_confirm",
    name: "Subscription Paused",
    description: "Sent when subscription is paused",
    subject: "Your subscription is paused - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Subscription Paused</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Your subscription is paused</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, your subscription (ID: {{subscription_id}}) has been paused {{#if effective_from}}effective from <strong>{{effective_from}}</strong>{{/if}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">You can resume the subscription anytime from your portal.</p>
    <a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Open portal</a>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Your subscription (ID: {{subscription_id}}) has been paused{{#if effective_from}} effective from {{effective_from}}{{/if}}.

You can resume anytime from your portal: {{customer_portal_subscription_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      subscription_id: { type: "string", required: true },
      effective_from: { type: "string", required: false },
    },
    is_system: true,
  },

  // ===========================================
  // 12. CANCELLATION REQUEST RECEIVED
  // ===========================================
  {
    template_key: "cancel_request_received",
    template_type: "cancel_request_received",
    name: "Cancellation Request Received",
    description: "Sent when cancellation request is submitted",
    subject: "Cancellation request received - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Cancellation Request Received</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Your cancellation request is received</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, we've received your request to cancel subscription (ID: {{subscription_id}}).</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">We'll review this shortly and let you know the next steps.</p>
    <a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">View subscription</a>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

We've received your request to cancel subscription (ID: {{subscription_id}}).

We'll review this shortly and let you know the next steps.

View subscription: {{customer_portal_subscription_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      subscription_id: { type: "string", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 13. CANCEL PREPAID APPROVED
  // ===========================================
  {
    template_key: "cancel_prepaid_approved",
    template_type: "cancel_prepaid_approved",
    name: "Cancel Prepaid Approved",
    description: "Sent when prepaid subscription cancellation is approved with refund",
    subject: "Your subscription has been cancelled - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Subscription Cancelled (Refund Processing)</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Your subscription has been cancelled</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, your prepaid subscription has been cancelled. Your refund is being processed.</p>
    <div style="border:1px solid #eee;border-radius:8px;padding:16px;margin:16px 0;">
      <p style="color:#666;font-size:13px;margin:0;">Refund amount: <strong>{{refund_amount}} {{currency}}</strong><br>
      Refund method: <strong>{{refund_method}}</strong>{{#if shipping_fee_refund}}<br>Shipping fee refund: <strong>{{shipping_fee_refund}} {{currency}}</strong>{{/if}}<br>
      Undelivered deliveries: <strong>{{undelivered_count}}</strong></p>
    </div>
    <a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Open portal</a>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Your prepaid subscription has been cancelled. Your refund is being processed.

Refund amount: {{refund_amount}} {{currency}}
Refund method: {{refund_method}}
{{#if shipping_fee_refund}}Shipping fee refund: {{shipping_fee_refund}} {{currency}}{{/if}}
Undelivered deliveries: {{undelivered_count}}

Open portal: {{customer_portal_subscription_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      refund_amount: { type: "string", required: true },
      currency: { type: "string", required: true },
      refund_method: { type: "string", required: true },
      shipping_fee_refund: { type: "string", required: false },
      undelivered_count: { type: "number", required: true },
    },
    is_system: true,
  },

  // ===========================================
  // 14. CANCEL PAYG CONFIRMED
  // ===========================================
  {
    template_key: "cancel_payg_confirm",
    template_type: "cancel_payg_confirm",
    name: "Cancel PAYG Confirmed",
    description: "Sent when PAYG subscription is cancelled",
    subject: "Your subscription has been cancelled - {{shop_name}}",
    html_content: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><title>Subscription Cancelled</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#f6f7fb;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="max-width:640px;margin:0 auto;background:#fff;">
  <div style="padding:20px 24px;border-bottom:1px solid #eee;"><img src="{{brand_logo_url}}" alt="{{shop_name}}" style="height:28px;"></div>
  <div style="padding:24px;">
    <h1 style="font-size:18px;margin:0 0 8px;">Your subscription has been cancelled</h1>
    <p style="margin:0 0 14px;line-height:1.5;">Hi {{customer_first_name}}, your subscription (ID: {{subscription_id}}) has been cancelled. {{#if effective_immediately}}This takes effect immediately.{{/if}}</p>
    <a href="{{customer_portal_subscription_url}}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 16px;background:{{brand_primary_color}};color:#fff!important;text-decoration:none;border-radius:6px;font-weight:bold;">Open portal</a>
  </div>
  <div style="padding:20px 24px;color:#666;font-size:12px;">
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">This is a transactional message related to your purchase with {{shop_name}}.</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">{{merchant_name}} • {{shop_domain}}<br>{{merchant_address_line1}} {{merchant_address_line2}} {{merchant_city}} {{merchant_state}} {{merchant_postcode}} {{merchant_country}}</p>
    <p style="color:#666;font-size:13px;margin:0 0 14px;line-height:1.5;">Powered by <a href="https://www.stackback.ai" target="_blank" rel="noopener noreferrer" style="color:#666;text-decoration:none;font-weight:600;">StackBack</a></p>
  </div>
</div>
</body>
</html>`,
    text_content: `Hi {{customer_first_name}},

Your subscription (ID: {{subscription_id}}) has been cancelled.{{#if effective_immediately}} This takes effect immediately.{{/if}}

Open portal: {{customer_portal_subscription_url}}

- {{shop_name}}`,
    variables_schema: {
      customer_first_name: { type: "string", required: true },
      subscription_id: { type: "string", required: true },
      effective_immediately: { type: "boolean", required: false },
    },
    is_system: true,
  },
];
