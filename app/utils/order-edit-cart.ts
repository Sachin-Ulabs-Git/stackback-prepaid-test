// app/utils/order-edit-cart.ts
// Helper functions for creating cart permalinks with Order Edits product

import { sendTemplatedEmail } from "../services/email-ses.server";
import { buildEmailVariables, buildItemsArray, fetchFreebiesCatalog } from "./email-variables";
import { getStablePaymentUrl, getPortalUrl, getPortalDetailUrl } from "../services/email-notifications.server";

// Checkout prefill data for cart permalinks
export interface CheckoutPrefill {
  email?: string;
  shippingAddress?: {
    firstName?: string;
    lastName?: string;
    address1?: string;
    address2?: string;
    city?: string;
    province?: string;
    country?: string;
    zip?: string;
    phone?: string;
  };
}

export interface OrderEditDetails {
  subscriptionId: string | number;
  subscriptionType: 'subscription' | 'bundle';
  deliveryIndex: string | number;
  paymentMethod: 'prepaid' | 'pay_as_you_go';

  // Update tracking (index in updates array) - for edits
  updateIndex?: number;

  // Link type - distinguishes payment type
  // 'original' = PAYG original payment (no edit)
  // 'modified' = Edit payment (timeline route or portal)
  linkType?: 'original' | 'modified';

  // Pricing
  totalCharge: number;
  useConsolidatedPricing: boolean;

  // Shipping rate for display/tracking (in cents)
  shippingRate?: {
    service: string;      // e.g., "Standard"
    perDelivery: number;  // in cents, e.g., 690
  };

  // Single product swap (for subscriptions)
  selectedProduct?: {
    variantId: string;
    productId: string;
    title: string;
    price: number;
  } | null;

  // Original product (for tracking)
  originalProduct?: {
    variantId: string;
    productId: string;
    title: string;
    price: number;
  } | null;

  // Bundle product swaps
  bundleSwaps?: Record<string, {
    originalVariantId: string;
    originalTitle: string;
    originalPrice: number;
    newVariantId: string;
    newProductId: string;
    newTitle: string;
    newPrice: number;
    priceDifference: number;
  }> | null;

  // Additional products
  additionalProducts?: Array<{
    variantId: string;
    productId: string;
    title: string;
    price: number;
    quantity: number;
    isExisting?: boolean;
  }>;

  // Removed products (for tracking)
  removedProducts?: Array<{
    variantId: string;
    title: string;
    price: number;
    quantity: number;
  }>;

  // Quantity changes
  quantityChanges?: Array<{
    variantId: string;
    title: string;
    price: number;
    fromQuantity: number;
    toQuantity: number;
  }>;

  // Customer-visible context (used by createOrderEditCartLink for the Info attribute on original-flow links)
  planTitle?: string;         // Subscription plan or bundle title
  deliveryNumber?: number;    // 1-indexed delivery number (N)
  deliveriesTotal?: number;   // Total deliveries in the subscription (M), for "N of M"
}

/**
 * Extract numeric ID from Shopify GID
 */
export function extractNumericId(gid: string): string {
  if (!gid) return '';

  // If already numeric, return as-is
  if (/^\d+$/.test(gid)) return gid;

  // Extract from GID format: gid://shopify/ProductVariant/12345
  const match = gid.match(/\/(\d+)$/);
  return match ? match[1] : gid;
}

/**
 * Clean shop domain for cart URL
 */
function cleanShopDomain(shop: string): string {
  let domain = shop;

  // Remove protocol
  domain = domain.replace(/^https?:\/\//, '');

  // Remove trailing slash
  domain = domain.replace(/\/$/, '');

  // Remove admin prefix
  domain = domain.replace(/^admin\./, '');

  // Add .myshopify.com if not present
  if (!domain.includes('.myshopify.com')) {
    domain = `${domain}.myshopify.com`;
  }

  return domain;
}

/**
 * Build the customer-visible cart-line properties (Info, Swap, Added,
 * Removed, Quantity) for an edit/PAYG order. Used by both the cart-permalink
 * path (createOrderEditCartLink) and the portal cart-add path (which posts
 * to /cart/add.js with these same properties on the dummy line).
 */
export function buildEditDisplayProperties(editDetails: OrderEditDetails): Record<string, string> {
  const properties: Record<string, string> = {};

  if (editDetails.linkType === 'original' && editDetails.planTitle) {
    const parts: string[] = [];
    if (editDetails.deliveryNumber) {
      parts.push(editDetails.deliveriesTotal
        ? `Delivery ${editDetails.deliveryNumber} of ${editDetails.deliveriesTotal}`
        : `Delivery ${editDetails.deliveryNumber}`);
    }
    parts.push(editDetails.planTitle);
    properties.Info = parts.join(' — ');
    return properties;
  }

  if (editDetails.linkType === 'modified') {
    if (editDetails.planTitle) {
      const loc = editDetails.deliveryNumber
        ? (editDetails.deliveriesTotal
            ? `Delivery ${editDetails.deliveryNumber} of ${editDetails.deliveriesTotal}`
            : `Delivery ${editDetails.deliveryNumber}`)
        : null;
      properties.Info = loc
        ? `Edit for ${loc} — ${editDetails.planTitle}`
        : `Edit — ${editDetails.planTitle}`;
    }

    const labelFor = (base: string, i: number, total: number) =>
      total > 1 ? `${base} ${i + 1}` : base;

    const swaps: Array<{ from: string; to: string }> = [];
    if (editDetails.selectedProduct && editDetails.originalProduct) {
      swaps.push({
        from: editDetails.originalProduct.title,
        to: editDetails.selectedProduct.title,
      });
    }
    if (editDetails.bundleSwaps) {
      for (const s of Object.values(editDetails.bundleSwaps)) {
        swaps.push({ from: s.originalTitle, to: s.newTitle });
      }
    }
    swaps.forEach((s, i) => {
      properties[labelFor('Swap', i, swaps.length)] = `${s.from} → ${s.to}`;
    });

    const adds = (editDetails.additionalProducts || []).filter(p => !p.isExisting);
    adds.forEach((p, i) => {
      properties[labelFor('Added', i, adds.length)] =
        p.quantity > 1 ? `${p.title} × ${p.quantity}` : p.title;
    });

    const removes = editDetails.removedProducts || [];
    removes.forEach((p, i) => {
      properties[labelFor('Removed', i, removes.length)] =
        p.quantity > 1 ? `${p.title} × ${p.quantity}` : p.title;
    });

    const qtys = editDetails.quantityChanges || [];
    qtys.forEach((q, i) => {
      properties[labelFor('Quantity', i, qtys.length)] =
        `${q.title}: ${q.fromQuantity} → ${q.toQuantity}`;
    });
  }

  return properties;
}

/**
 * Create a cart permalink for Order Edits / PAYG payments
 *
 * This creates a URL that adds the Future Items (dummy) product to cart
 * with all edit details encoded in line item properties.
 *
 * The cart transform function will:
 * 1. Detect this as an order edit via _sb_edit attribute
 * 2. Set the correct price based on _total_charge
 *
 * The webhook will detect via _sb_order_edit output attribute and process the edit.
 */
export function createOrderEditCartLink(params: {
  shop: string;
  dummyVariantId: string;  // Uses Future Items variant (consolidated)
  editDetails: OrderEditDetails;
  checkoutPrefill?: CheckoutPrefill;
}): {
  cartUrl: string;
  properties: Record<string, string>;
  encodedProperties: string;
} {
  const { shop, dummyVariantId, editDetails, checkoutPrefill } = params;

  // Build consolidated _sb_edit JSON (replaces 7 individual properties)
  // Presence of _sb_edit = _sb_order_edit:true (distinguishes from prepaid dummy products)
  const sbEditObj: Record<string, string> = {
    sid: editDetails.subscriptionId.toString(),
    st: editDetails.subscriptionType,
    di: editDetails.deliveryIndex.toString(),
    tc: editDetails.totalCharge.toFixed(2),
  };

  if (editDetails.linkType) {
    sbEditObj.lt = editDetails.linkType;
  }
  if (editDetails.updateIndex !== undefined) {
    sbEditObj.ui = editDetails.updateIndex.toString();
  }

  const properties: Record<string, string> = {
    _sb_edit: JSON.stringify(sbEditObj),
    ...buildEditDisplayProperties(editDetails),
  };

  // Build consolidated _sb_ship JSON for shipping
  if (editDetails.shippingRate) {
    const sbShipObj: Record<string, string | number> = {
      svc: editDetails.shippingRate.service,
      ppd: editDetails.shippingRate.perDelivery.toString(),
    };
    properties._sb_ship = JSON.stringify(sbShipObj);
  }

  // Base64 encode properties (URL-safe) - use Buffer for Unicode support
  const encoded = Buffer.from(JSON.stringify(properties), 'utf-8').toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  // Get numeric variant ID
  const numericVariantId = extractNumericId(dummyVariantId);

  // Clean shop domain
  const shopDomain = cleanShopDomain(shop);

  // Build checkout prefill query params (email + shipping address + billing address)
  let checkoutParams = '';
  if (checkoutPrefill) {
    const params: string[] = [];

    if (checkoutPrefill.email) {
      params.push(`checkout[email]=${encodeURIComponent(checkoutPrefill.email)}`);
    }

    const addr = checkoutPrefill.shippingAddress;
    if (addr) {
      // Prefill shipping address
      if (addr.firstName) params.push(`checkout[shipping_address][first_name]=${encodeURIComponent(addr.firstName)}`);
      params.push(`checkout[shipping_address][last_name]=${encodeURIComponent(addr.lastName || '')}`);
      if (addr.address1) params.push(`checkout[shipping_address][address1]=${encodeURIComponent(addr.address1)}`);
      if (addr.address2) params.push(`checkout[shipping_address][address2]=${encodeURIComponent(addr.address2)}`);
      if (addr.city) params.push(`checkout[shipping_address][city]=${encodeURIComponent(addr.city)}`);
      if (addr.province) params.push(`checkout[shipping_address][province]=${encodeURIComponent(addr.province)}`);
      if (addr.country) params.push(`checkout[shipping_address][country]=${encodeURIComponent(addr.country)}`);
      if (addr.zip) params.push(`checkout[shipping_address][zip]=${encodeURIComponent(addr.zip)}`);
      if (addr.phone) params.push(`checkout[shipping_address][phone]=${encodeURIComponent(addr.phone)}`);

      // Prefill billing address (same as shipping for prepaid)
      if (addr.firstName) params.push(`checkout[billing_address][first_name]=${encodeURIComponent(addr.firstName)}`);
      params.push(`checkout[billing_address][last_name]=${encodeURIComponent(addr.lastName || '')}`);
      if (addr.address1) params.push(`checkout[billing_address][address1]=${encodeURIComponent(addr.address1)}`);
      if (addr.address2) params.push(`checkout[billing_address][address2]=${encodeURIComponent(addr.address2)}`);
      if (addr.city) params.push(`checkout[billing_address][city]=${encodeURIComponent(addr.city)}`);
      if (addr.province) params.push(`checkout[billing_address][province]=${encodeURIComponent(addr.province)}`);
      if (addr.country) params.push(`checkout[billing_address][country]=${encodeURIComponent(addr.country)}`);
      if (addr.zip) params.push(`checkout[billing_address][zip]=${encodeURIComponent(addr.zip)}`);
      if (addr.phone) params.push(`checkout[billing_address][phone]=${encodeURIComponent(addr.phone)}`);
    }

    if (params.length > 0) {
      checkoutParams = '&' + params.join('&');
    }
  }

  // Build cart URL
  // Format: https://shop.myshopify.com/cart/VARIANT_ID:QUANTITY?properties=ENCODED&checkout[...]
  const cartUrl = `https://${shopDomain}/cart/${numericVariantId}:1?properties=${encoded}${checkoutParams}`;

  console.log(`🔗 Order Edit Cart URL created:`, {
    shop: shopDomain,
    variantId: numericVariantId,
    totalCharge: editDetails.totalCharge,
    hasCheckoutPrefill: !!checkoutPrefill,
    cartUrl: cartUrl.substring(0, 100) + '...',
  });

  return {
    cartUrl,
    properties,
    encodedProperties: encoded,
  };
}

/**
 * Decode properties from cart URL (for debugging/testing)
 */
export function decodeCartProperties(encoded: string): Record<string, string> {
  try {
    // Reverse URL-safe base64
    let base64 = encoded
      .replace(/-/g, '+')
      .replace(/_/g, '/');

    // Add padding if needed
    while (base64.length % 4) {
      base64 += '=';
    }

    return JSON.parse(atob(base64));
  } catch (error) {
    console.error('Failed to decode cart properties:', error);
    return {};
  }
}

// ==========================================
// REFUND FUNCTIONS
// ==========================================

/**
 * Issue store credit to a customer
 */
export async function issueStoreCredit(
  admin: any,
  customerId: string,
  amount: number,
  currency: string
): Promise<{ success: boolean; error?: string; transaction?: any }> {
  try {
    console.log(`💳 Issuing store credit of ${amount} ${currency} to customer ${customerId}`);

    const creditMutation = `#graphql
      mutation storeCreditAccountCredit($id: ID!, $creditInput: StoreCreditAccountCreditInput!) {
        storeCreditAccountCredit(id: $id, creditInput: $creditInput) {
          storeCreditAccountTransaction {
            amount { amount currencyCode }
            account { id balance { amount currencyCode } }
          }
          userErrors { message field }
        }
      }
    `;

    const variables = {
      id: customerId.startsWith('gid://') ? customerId : `gid://shopify/Customer/${customerId}`,
      creditInput: {
        creditAmount: {
          amount: amount.toString(),
          currencyCode: currency,
        },
      },
    };

    const response = await admin.graphql(creditMutation, { variables });
    const result = await response.json();

    if (result?.data?.storeCreditAccountCredit?.storeCreditAccountTransaction) {
      console.log(`✅ Store credit issued successfully`);
      return {
        success: true,
        transaction: result.data.storeCreditAccountCredit.storeCreditAccountTransaction
      };
    } else {
      const error = result?.data?.storeCreditAccountCredit?.userErrors?.[0]?.message || "Failed to issue store credit";
      console.error(`❌ Failed to issue store credit:`, error);
      return { success: false, error };
    }
  } catch (error: any) {
    console.error("❌ Error issuing store credit:", error);
    return { success: false, error: error.message };
  }
}

/**
 * Process a direct refund against an order
 */
export async function processDirectRefund(
  admin: any,
  orderId: string,
  amount: number,
  reason: string,
  notify: boolean = true
): Promise<{ success: boolean; error?: string; refund?: any }> {
  try {
    console.log(`💰 Processing direct refund of ${amount} for order ${orderId}`);

    const orderGID = orderId.startsWith('gid://') ? orderId : `gid://shopify/Order/${orderId}`;

    // Fetch order to get payment transaction
    const orderQuery = `#graphql
      query getOrder($id: ID!) {
        order(id: $id) {
          id
          currencyCode
          transactions {
            id
            kind
            status
            gateway
            amountSet { shopMoney { amount currencyCode } }
          }
        }
      }
    `;

    const orderResponse = await admin.graphql(orderQuery, { variables: { id: orderGID } });
    const orderResult = await orderResponse.json();

    if (!orderResult.data?.order) {
      return { success: false, error: 'Order not found' };
    }

    const order = orderResult.data.order;

    // Find successful payment transaction
    const originalTransaction = order.transactions?.find(
      (t: any) => (t.kind === 'SALE' || t.kind === 'CAPTURE') && t.status === 'SUCCESS'
    );

    if (!originalTransaction) {
      return { success: false, error: 'No successful payment transaction found to refund against' };
    }

    console.log(`✅ Found transaction to refund: ${originalTransaction.kind} - ${originalTransaction.id}`);

    const refundCurrency = originalTransaction.amountSet?.shopMoney?.currencyCode || order.currencyCode || 'USD';

    // Create refund
    const refundMutation = `#graphql
      mutation refundCreate($input: RefundInput!) {
        refundCreate(input: $input) {
          refund {
            id
            totalRefundedSet { presentmentMoney { amount currencyCode } }
          }
          userErrors { field message }
        }
      }
    `;

    const refundInput = {
      orderId: orderGID,
      notify,
      note: reason,
      currency: refundCurrency,
      transactions: [{
        orderId: orderGID,
        parentId: originalTransaction.id,
        amount: amount.toString(),
        kind: "REFUND",
        gateway: originalTransaction.gateway
      }]
    };

    const refundResponse = await admin.graphql(refundMutation, { variables: { input: refundInput } });
    const refundResult = await refundResponse.json();

    if (refundResult.data?.refundCreate?.userErrors?.length > 0) {
      return { success: false, error: refundResult.data.refundCreate.userErrors[0].message };
    }

    console.log("✅ Refund processed successfully:", refundResult.data?.refundCreate?.refund?.id);

    return {
      success: true,
      refund: refundResult.data?.refundCreate?.refund
    };
  } catch (error: any) {
    console.error("❌ Error processing refund:", error);
    return { success: false, error: error.message };
  }
}

// ==========================================
// REFUNDABLE ORDER HELPER
// ==========================================

export interface RefundableOrder {
  orderId: string;
  orderName: string;
  refundableAmount: number;
  currency: string;
  source: 'parent' | 'update';
  updateIndex?: number;
}

/**
 * Get refundable amount for a single order
 */
export async function getOrderRefundableAmount(
  admin: any,
  orderId: string
): Promise<{ orderId: string; orderName: string; refundableAmount: number; currency: string } | null> {
  try {
    const orderGID = orderId.startsWith('gid://') ? orderId : `gid://shopify/Order/${orderId}`;

    const orderQuery = `#graphql
      query getOrderRefundable($id: ID!) {
        order(id: $id) {
          id
          name
          currencyCode
          totalPriceSet {
            shopMoney { amount currencyCode }
          }
          totalRefundedSet {
            shopMoney { amount currencyCode }
          }
          transactions {
            kind
            status
            amountSet { shopMoney { amount } }
          }
        }
      }
    `;

    const response = await admin.graphql(orderQuery, { variables: { id: orderGID } });
    const result = await response.json();

    if (!result.data?.order) {
      console.log(`⚠️ Order not found: ${orderId}`);
      return null;
    }

    const order = result.data.order;

    // Check if there's a successful payment
    const hasPayment = order.transactions?.some(
      (t: any) => (t.kind === 'SALE' || t.kind === 'CAPTURE') && t.status === 'SUCCESS'
    );

    if (!hasPayment) {
      console.log(`⚠️ No successful payment found for order: ${order.name}`);
      return null;
    }

    const totalPaid = parseFloat(order.totalPriceSet?.shopMoney?.amount || '0');
    const totalRefunded = parseFloat(order.totalRefundedSet?.shopMoney?.amount || '0');
    const refundableAmount = totalPaid - totalRefunded;

    if (refundableAmount <= 0) {
      console.log(`⚠️ No refundable amount for order: ${order.name}`);
      return null;
    }

    return {
      orderId: order.id,
      orderName: order.name,
      refundableAmount,
      currency: order.currencyCode || 'USD',
    };
  } catch (error: any) {
    console.error(`❌ Error fetching refundable amount for ${orderId}:`, error);
    return null;
  }
}

/**
 * Get all refundable orders for a subscription
 * Returns parent order + any paid update orders
 */
export async function getRefundableOrders(
  admin: any,
  parentOrderId: string | number | null,
  timelineEntry: any
): Promise<RefundableOrder[]> {
  const refundableOrders: RefundableOrder[] = [];

  // 1. Check parent order
  if (parentOrderId) {
    const parentResult = await getOrderRefundableAmount(admin, String(parentOrderId));
    if (parentResult) {
      refundableOrders.push({
        ...parentResult,
        source: 'parent',
      });
    }
  }

  // 2. Check paid updates in timeline entry
  const updates = timelineEntry?.updates || [];
  for (let i = 0; i < updates.length; i++) {
    const update = updates[i];
    if (update.payment_status === 'completed' && update.order_id) {
      const updateResult = await getOrderRefundableAmount(admin, update.order_id);
      if (updateResult) {
        refundableOrders.push({
          ...updateResult,
          source: 'update',
          updateIndex: i,
        });
      }
    }
  }

  // 3. Check timeline entry's own order (for PAYG completed deliveries)
  const entryOrderId = timelineEntry?.orderNumber || timelineEntry?.order_id;
  if (entryOrderId) {
    // Avoid duplicates
    const alreadyIncluded = refundableOrders.some(o => o.orderId === entryOrderId || o.orderId.includes(entryOrderId.replace('gid://shopify/Order/', '')));
    if (!alreadyIncluded) {
      const entryResult = await getOrderRefundableAmount(admin, entryOrderId);
      if (entryResult) {
        refundableOrders.push({
          ...entryResult,
          source: 'update',
        });
      }
    }
  }

  console.log(`📋 Found ${refundableOrders.length} refundable orders`);
  return refundableOrders;
}

// ==========================================
// PAYG CART URL GENERATION
// ==========================================

/**
 * Generate cart URLs for all PAYG deliveries in a timeline
 * Called after subscription is saved (when we have subscriptionId)
 *
 * @param timeline - The timeline array [null, delivery1, delivery2, ...]
 * @param subscriptionId - The saved subscription/bundle ID
 * @param subscriptionType - 'subscription' or 'bundle'
 * @param shop - Shop domain
 * @param dummyVariantId - The Future Items (dummy) product variant ID
 * @param planTitle - Subscription plan or bundle title (used for the customer-visible Info attribute on checkout)
 * @param checkoutPrefill - Optional email and shipping address to prefill at checkout
 * @returns Updated timeline with latest_payment_link for each PAYG delivery
 */
export function addPaymentLinksToTimeline(
  timeline: any[],
  subscriptionId: number,
  subscriptionType: 'subscription' | 'bundle',
  shop: string,
  dummyVariantId: string,
  planTitle: string,
  checkoutPrefill?: CheckoutPrefill
): any[] {
  if (!dummyVariantId) {
    console.warn('⚠️ No dummyVariantId provided, skipping cart URL generation');
    return timeline;
  }

  const deliveriesTotal = timeline.filter((t: any) => t !== null).length;

  return timeline.map((entry, index) => {
    // Skip null entries (timeline[0])
    if (!entry) return entry;

    // Skip completed deliveries
    if (entry.status === 1) return entry;

    // Only generate for PAYG deliveries
    if (entry.payment_method !== 'pay_as_you_go') return entry;

    // Extract shipping and tax from timeline entry (stored as dollars)
    const shippingCost = entry.shippingCost || 0;
    const shippingService = entry.shippingTitles?.[0] || 'Standard';
    // Only include tax if taxes are NOT included in prices
    const taxAmount = entry.taxesIncluded ? 0 : (entry.taxAmount || 0);

    // Use subtotalAmount (products) + shippingCost + taxAmount (all included in price)
    // Carrier service removed - shipping and tax must be included in total charge
    const productTotal = entry.subtotalAmount || 0;
    const totalWithShippingAndTax = productTotal + shippingCost + taxAmount;

    // Generate cart URL for this delivery
    const { cartUrl } = createOrderEditCartLink({
      shop,
      dummyVariantId,
      editDetails: {
        subscriptionId,
        subscriptionType,
        deliveryIndex: index,
        paymentMethod: 'pay_as_you_go',
        linkType: 'original', // PAYG original payment (not an edit)
        totalCharge: totalWithShippingAndTax, // Products + shipping + tax included in price
        useConsolidatedPricing: true, // Full delivery amount
        planTitle,
        deliveryNumber: entry.deliveryNumber,
        deliveriesTotal,
        // Keep shipping info for display/tracking (not for carrier service)
        ...(shippingCost > 0 && {
          shippingRate: {
            service: shippingService,
            perDelivery: Math.round(shippingCost * 100), // Convert dollars to cents
          },
        }),
      },
      checkoutPrefill,
    });

    console.log(`🔗 Generated payment link for delivery #${entry.deliveryNumber}: ${cartUrl.substring(0, 80)}...`);

    return {
      ...entry,
      latest_payment_link: cartUrl,
    };
  });
}

// ==========================================
// PAYG REMINDER EMAIL
// ==========================================

export type PaymentEmailType = 'payg_reminder' | 'prepaid_edit';

export interface SendPaymentReminderParams {
  shop: string;
  customerEmail: string;
  customerName: string;
  subscriptionCode: string;
  subscriptionId: number | string;
  subscriptionType: 'subscription' | 'bundle';
  deliveryData: any;
  deliveryIndex: number;
  emailType?: PaymentEmailType;
  reminderNumber?: number;
  totalReminders?: number;
}

/**
 * Send payment reminder email using latest_payment_link
 * Used by: scheduler (processPayAsYouGoEmail), timeline route (manual send, prepaid edits)
 */
export async function sendPaymentReminderEmail(params: SendPaymentReminderParams): Promise<{
  success: boolean;
  error?: string;
  messageId?: string;
}> {
  const {
    shop,
    customerEmail,
    customerName,
    subscriptionCode,
    subscriptionId,
    subscriptionType,
    deliveryData,
    deliveryIndex,
    emailType = 'payg_reminder',
    reminderNumber = 1,
    totalReminders = 1,
  } = params;

  const actualPaymentLink = deliveryData.latest_payment_link;

  if (!actualPaymentLink) {
    return {
      success: false,
      error: `No payment link found for delivery ${deliveryIndex}`,
    };
  }

  // Generate stable redirect URL for email links
  // This URL always redirects to the latest payment link, so emails never become stale
  const stablePaymentUrl = getStablePaymentUrl(shop, subscriptionType, subscriptionId, deliveryIndex);

  // Select template based on email type
  // For PAYG: use initial template for first reminder, reminder template for subsequent
  const templateType = emailType === 'prepaid_edit'
    ? 'edit_delivery_summary'
    : reminderNumber === 1
      ? 'payg_invoice_initial'
      : 'payg_invoice_reminder';

  // Prepare delivery data with stable payment URL (not the direct cart link)
  const enrichedDeliveryData = {
    ...deliveryData,
    latest_payment_link: stablePaymentUrl,
  };

  // Hydrate freebie titles from the plan-option's freebies catalog so the
  // email template can render real product names instead of "Freebie".
  const freebiesCatalog = await fetchFreebiesCatalog(shop, subscriptionId, subscriptionType);

  // Build variables using the centralized helper (includes brand settings)
  const variables = await buildEmailVariables(
    shop,
    {
      email: customerEmail,
      name: customerName,
      firstName: customerName?.split(' ')[0],
    },
    enrichedDeliveryData,
    {
      subscription_id: subscriptionCode,
      subscription_code: subscriptionCode,
      subscriptionCode,
      customer_portal_url: getPortalUrl(shop),
      customer_portal_subscription_url: getPortalDetailUrl(shop, subscriptionId, subscriptionType),
    },
    freebiesCatalog,
  );

  // Add PAYG-specific variables
  if (emailType === 'payg_reminder') {
    const deliveryDateObj = new Date(deliveryData.datetime);
    variables.dueDate = deliveryDateObj.toLocaleDateString();
    variables.reminderNumber = reminderNumber;
    variables.totalReminders = totalReminders;
  }

  // Add changes to PAYG invoice if edits are present
  if (emailType !== 'prepaid_edit' && deliveryData.updates?.length > 0) {
    const latestUpdate = deliveryData.updates[deliveryData.updates.length - 1];
    variables.changes = latestUpdate.changes || [];
  }

  // Add edit-specific variables for prepaid_edit emails
  // The edit_delivery_summary template needs changes, net_delta, amount_due, invoice_link_url, etc.
  if (emailType === 'prepaid_edit' && deliveryData.updates?.length > 0) {
    const latestUpdate = deliveryData.updates[deliveryData.updates.length - 1];
    const totalCharge = latestUpdate.total_charge || 0;

    variables.changes = latestUpdate.changes || [];
    variables.net_delta = totalCharge;
    variables.amount_due = totalCharge > 0 ? totalCharge.toFixed(2) : undefined;
    variables.store_credit_amount = totalCharge < 0 ? Math.abs(totalCharge).toFixed(2) : undefined;
    variables.invoice_link_url = stablePaymentUrl;
    variables.customer_portal_url = getPortalUrl(shop);
    variables.customer_portal_subscription_url = getPortalDetailUrl(shop, subscriptionId, subscriptionType);
  }

  const emailResult = await sendTemplatedEmail({
    shop,
    templateType,
    recipientEmail: customerEmail,
    variables,
  });

  if (!emailResult.success) {
    return { success: false, error: emailResult.error };
  }

  const logPrefix = emailType === 'prepaid_edit' ? '[PREPAID EDIT]' : '[PAYG]';
  console.log(`📧 ${logPrefix} Payment email sent to ${customerEmail}`);

  return { success: true, messageId: emailResult.messageId };
}

// Backwards compatibility alias
export const sendPaygReminderEmail = sendPaymentReminderEmail;
