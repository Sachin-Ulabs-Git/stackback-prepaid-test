// app/routes/webhooks.app.orders-create.tsx
// REFACTORED: Unified subscription processing with single createTimeline call
import { authenticate } from "../shopify.server";
import { getNextSubscriptionCode, getNextBundleDetailsCode, processCustomerAndShipping } from "../models/Subscribe.server";
import { db } from "../db.server";
import {
  subscriptionDetailsTable,
  settingsTable,
  bundleDetailsTable,
  bundleTable,
} from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import {
  addWebhookProcessingJob,
  scheduleDeliveryJobs,
  schedulePayAsYouGoEmailJobs,
  scheduleSingleDeliveryJob,
  destroyJob,
  jobPrefix
} from "../services/queue/shop-queue-manager";
import {
  detectSubscriptionItems,
  processSubscriptionItem,
  groupOneTimeBundleItems,
  type DetectedItem,
} from "../utils/subscription-processor";
import { completeSubscriptionEdit } from "../utils/subscription-edit-processor";
import { addPaymentLinksToTimeline } from "../utils/order-edit-cart";
import { trackSubscriptionUsage } from "../utils/billing";
import { getPlanOptionFrequency, rescheduleTimelineDates, scheduleResumeJobs } from "../utils/subscription-resume.server";
import { dispatchNotification } from "../services/notification-dispatcher.server";
import { resolvePlanName } from "../services/notifications/plan-name.server";
import { createAdminNotification } from "../services/admin-notifications.server";

// ==========================================
// GRAPHQL MUTATIONS
// ==========================================

const ADD_TAGS_MUTATION = `
  mutation addTags($id: ID!, $tags: [String!]!) {
    tagsAdd(id: $id, tags: $tags) {
      node { id }
      userErrors { message }
    }
  }
`;

const ADD_CUSTOMER_TAGS_MUTATION = `
  mutation addCustomerTags($id: ID!, $tags: [String!]!) {
    tagsAdd(id: $id, tags: $tags) {
      node { id }
      userErrors { message }
    }
  }
`;

const addTagsToOrder = async (admin, orderId, tags) => {
  try {
    const response = await admin.graphql(ADD_TAGS_MUTATION, {
      variables: { id: orderId, tags }
    });
    const result = await response.json();
    return !(result.data?.tagsAdd?.userErrors?.length > 0);
  } catch (error) {
    return false;
  }
};

const addTagsToCustomer = async (admin, customerId, tags) => {
  try {
    const response = await admin.graphql(ADD_CUSTOMER_TAGS_MUTATION, {
      variables: { id: customerId, tags }
    });
    const result = await response.json();
    return !(result.data?.tagsAdd?.userErrors?.length > 0);
  } catch (error) {
    return false;
  }
};

const ORDER_FULFILLMENT_ORDERS_QUERY = `
  query orderFulfillmentOrders($id: ID!) {
    order(id: $id) {
      fulfillmentOrders(first: 10) {
        nodes { id status }
      }
    }
  }
`;

const FULFILLMENT_CREATE_MUTATION = `
  mutation fulfillmentCreate($fulfillment: FulfillmentInput!) {
    fulfillmentCreate(fulfillment: $fulfillment) {
      fulfillment { id status }
      userErrors { field message }
    }
  }
`;

/**
 * Auto-fulfill a "payment order" (dummy/placeholder-variant order) so it doesn't
 * linger in Shopify's unfulfilled queue. Fulfills at the ORDER level — every open
 * fulfillment order on it — so all dummy lines (consolidated "Payment For" line,
 * custom-checkout bundle members, sb-cc-shipping) are swept up in one pass.
 *
 * Best-effort (mirrors addTagsToOrder): never throws out of the webhook. No-op when
 * the order has no open fulfillment orders (e.g. a no-shipping dummy Shopify already
 * marked fulfilled). notifyCustomer=false — these are placeholders, not real shipments.
 */
const autoFulfillOrder = async (admin: any, orderId: string): Promise<boolean> => {
  try {
    const foResponse = await admin.graphql(ORDER_FULFILLMENT_ORDERS_QUERY, {
      variables: { id: orderId },
    });
    const foResult = await foResponse.json();
    const allFulfillmentOrders = foResult.data?.order?.fulfillmentOrders?.nodes || [];
    // Only OPEN / IN_PROGRESS fulfillment orders can be passed to fulfillmentCreate.
    // SCHEDULED / ON_HOLD / CLOSED / CANCELLED / INCOMPLETE are skipped.
    const fulfillmentOrders = allFulfillmentOrders.filter(
      (fo: any) => fo.status === "OPEN" || fo.status === "IN_PROGRESS"
    );
    if (fulfillmentOrders.length === 0) return true; // nothing to fulfill

    let allOk = true;
    for (const fo of fulfillmentOrders) {
      const response = await admin.graphql(FULFILLMENT_CREATE_MUTATION, {
        variables: {
          fulfillment: {
            lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: fo.id }],
            notifyCustomer: false,
          },
        },
      });
      const result = await response.json();
      const errors = result.data?.fulfillmentCreate?.userErrors || [];
      if (errors.length > 0) {
        allOk = false;
        console.error(`[orders-create] auto-fulfill order=${orderId} fo=${fo.id} userErrors:`, errors);
      }
    }
    return allOk;
  } catch (error: any) {
    console.error(`[orders-create] auto-fulfill order=${orderId} FAILED:`, error?.message);
    return false;
  }
};

// ==========================================
// SHARED HELPERS (used by save fns)
// ==========================================

/**
 * Stamp first_payment on timeline entries.
 * Prepaid: all entries (customer paid upfront for every delivery).
 * PAYG: only index 1 (customer paid for first delivery at checkout; 2..N via payment links).
 */
function stampFirstPayment(timeline: any[], paymentMethod: 'prepaid' | 'pay_as_you_go'): any[] {
  return timeline.map((entry: any, idx: number) => {
    if (idx === 0) return entry; // skip null placeholder
    if (paymentMethod === 'prepaid') return { ...entry, first_payment: true };
    if (idx === 1) return { ...entry, first_payment: true };
    return entry;
  });
}

/**
 * Map a Shopify webhook payload's shipping/billing address into the shape
 * addPaymentLinksToTimeline expects.
 */
function buildShippingAddressFromPayload(payload: any): {
  firstName?: string; lastName?: string; address1?: string; address2?: string;
  city?: string; province?: string; country?: string; zip?: string; phone?: string;
} | undefined {
  const raw = payload.shipping_address || payload.billing_address;
  if (!raw) return undefined;
  return {
    firstName: raw.first_name,
    lastName:  raw.last_name,
    address1:  raw.address1,
    address2:  raw.address2,
    city:      raw.city,
    province:  raw.province_code,
    country:   raw.country_code,
    zip:       raw.zip,
    phone:     raw.phone,
  };
}

/**
 * Tag both the parent order and the customer with subscription/bundle identifiers.
 * Note the tag-prefix asymmetry: single uses `id-N`, bundle uses `bundle-id-N`.
 */
async function applyParentTags(
  admin: any,
  payload: any,
  opts: { kind: 'subscription' | 'bundle'; id: number; paymentMethod: 'prepaid' | 'pay_as_you_go' },
): Promise<void> {
  const isBundle = opts.kind === 'bundle';
  await addTagsToCustomer(admin, payload?.customer?.admin_graphql_api_id, [`${isBundle ? 'bundle' : 'subscription'}-id-${opts.id}`]);
  const tags: string[] = ['parent'];
  if (isBundle) tags.push('bundle');
  if (opts.paymentMethod === 'pay_as_you_go') tags.push('pay-as-you-go');
  tags.push(`${isBundle ? 'bundle-id' : 'id'}-${opts.id}`);
  await addTagsToOrder(admin, payload.admin_graphql_api_id, tags);
}

/**
 * For PAYG subscriptions, decorate timeline entries 2..N with payment-link carts.
 * No-op for prepaid or when the dummy variant isn't configured.
 */
function addPaymentLinksIfPayg(
  timeline: any[],
  payload: any,
  opts: {
    paymentMethod: 'prepaid' | 'pay_as_you_go';
    kind: 'subscription' | 'bundle';
    id: number;
    shop: string;
    dummyVariantId?: string;
    customerEmail: string;
    planTitle: string;
  },
): any[] {
  if (opts.paymentMethod !== 'pay_as_you_go' || !opts.dummyVariantId || timeline.length === 0) {
    return timeline;
  }
  return addPaymentLinksToTimeline(
    timeline,
    opts.id,
    opts.kind,
    opts.shop,
    opts.dummyVariantId,
    opts.planTitle,
    { email: opts.customerEmail, shippingAddress: buildShippingAddressFromPayload(payload) },
  );
}

/**
 * Schedule the right set of BullMQ jobs for a new subscription.
 * - PAYG: delivery-#1 job (customer paid at checkout) + reminder/pause-check jobs for 2..N.
 * - Prepaid: all N delivery jobs (scheduleDeliveryJobs handles them).
 * Mutates `timeline[i].jobId` / `.emailJobId` in place. Callers do the DB update.
 */
async function scheduleSubscriptionJobs(opts: {
  shop: string;
  id: number;
  subscriptionCode: string | null;
  customerEmail: string;
  timeline: any[];
  paymentMethod: 'prepaid' | 'pay_as_you_go';
  purchase_option: 'subscription' | 'bundle';
}): Promise<any[]> {
  const { shop, id, subscriptionCode, customerEmail, timeline, paymentMethod, purchase_option } = opts;

  if (paymentMethod === 'pay_as_you_go') {
    if (timeline[1]) {
      const firstDeliveryJob = await scheduleSingleDeliveryJob(shop, {
        subscriptionId: id,
        subscriptionCode,
        customerEmail,
        orderIndex: 1,
        deliveryDate: timeline[1].datetime,
        purchase_option,
      }, 1000);
      timeline[1].jobId = firstDeliveryJob.jobId;
    }
    const jobs = await schedulePayAsYouGoEmailJobs(shop, {
      subscriptionId: id, subscriptionCode, customerEmail, timelineDetails: timeline, purchase_option,
    });
    jobs.forEach((j: any) => { if (timeline[j.deliveryIndex]) timeline[j.deliveryIndex].emailJobId = j.jobId; });
  } else {
    const jobs = await scheduleDeliveryJobs(shop, {
      subscriptionId: id, subscriptionCode, customerEmail, timelineDetails: timeline, purchase_option,
    });
    jobs.forEach((j: any) => { if (timeline[j.orderIndex]) timeline[j.orderIndex].jobId = j.jobId; });
  }
  return timeline;
}

// ==========================================
// PAYG PAYMENT COMPLETION (Cart-based flow)
// ==========================================

async function completePaygPayment(params: {
  subscriptionId: number;
  subscriptionType: 'subscription' | 'bundle';
  deliveryIndex: number;
  totalCharge: number;
  orderId: string;
  orderName: string;
  shop: string;
}): Promise<{ success: boolean; message: string }> {
  const { subscriptionId, subscriptionType, deliveryIndex, totalCharge, orderId, orderName, shop } = params;
  const isBundle = subscriptionType === 'bundle';
  const table = isBundle ? bundleDetailsTable : subscriptionDetailsTable;

  // 1. Find subscription
  const [subscription] = await db
    .select()
    .from(table)
    .where(and(
      eq(table.id, subscriptionId),
      eq(table.shop, shop)
    ))
    .limit(1);

  if (!subscription) {
    return { success: false, message: `Subscription ${subscriptionId} not found` };
  }

  const subscriptionCode = isBundle ? subscription.bundleCode : subscription.subscriptionCode;

  // 2. Parse timeline and get delivery
  let timeline;
  try {
    timeline = JSON.parse(subscription.details || "[]");
  } catch (e) {
    return { success: false, message: "Failed to parse timeline" };
  }

  if (deliveryIndex < 0 || deliveryIndex >= timeline.length || !timeline[deliveryIndex]) {
    return { success: false, message: `Invalid delivery index ${deliveryIndex}` };
  }

  const delivery = timeline[deliveryIndex];

  // 3. Check if already paid
  if (delivery.first_payment === true || delivery.status === 1) {
    return { success: true, message: "Already completed" };
  }

  // 4. Update timeline entry with payment info
  const now = new Date().toISOString();
  timeline[deliveryIndex] = {
    ...delivery,
    first_payment: true,  // Customer has paid for this delivery
    payment_completed_at: now,
    payment_order_id: orderId,
    payment_order_name: orderName,
    last_updated: now,
  };

  // 5. Save timeline
  await db
    .update(table)
    .set({ details: JSON.stringify(timeline) })
    .where(eq(table.id, subscriptionId));


  // 6. Destroy all pending PAYG reminder/email jobs
  const maxReminders = 10;

  for (let reminderNum = 1; reminderNum <= maxReminders; reminderNum++) {
    const reminderJobId = `${shop}-payg-reminder-${reminderNum}-${jobPrefix(subscriptionType)}-${subscriptionCode}-${deliveryIndex}`;
    try {
      const result = await destroyJob(reminderJobId);
      if (result.success) {
      }
    } catch (e) {
      // Job doesn't exist - fine
    }
  }

  // Destroy pause check job
  const pauseCheckJobId = `${shop}-payg-pause-check-${jobPrefix(subscriptionType)}-${subscriptionCode}-${deliveryIndex}`;
  try {
    const result = await destroyJob(pauseCheckJobId);
    if (result.success) {
    }
  } catch (e) {
    // Job doesn't exist - fine
  }

  // Destroy email job if exists
  if (delivery.emailJobId) {
    try {
      const result = await destroyJob(delivery.emailJobId);
      if (result.success) {
      }
    } catch (e) {
      // Job doesn't exist - fine
    }
  }

  // 7. Schedule delivery job
  try {
    const [settings] = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    const timingConfigs = settings?.timing_configs as any;
    const timeToDelivery = timingConfigs?.time_to_delivery || { measure: 7, unit: 'days' };

    const deliveryDate = new Date(delivery.datetime);
    const jobExecutionTime = new Date(deliveryDate);

    switch (timeToDelivery.unit) {
      case 'mins':
      case 'minutes':
        jobExecutionTime.setMinutes(jobExecutionTime.getMinutes() - timeToDelivery.measure);
        break;
      case 'hours':
        jobExecutionTime.setHours(jobExecutionTime.getHours() - timeToDelivery.measure);
        break;
      case 'days':
        jobExecutionTime.setDate(jobExecutionTime.getDate() - timeToDelivery.measure);
        break;
      case 'weeks':
        jobExecutionTime.setDate(jobExecutionTime.getDate() - (timeToDelivery.measure * 7));
        break;
      case 'months':
        jobExecutionTime.setMonth(jobExecutionTime.getMonth() - timeToDelivery.measure);
        break;
      default:
        jobExecutionTime.setDate(jobExecutionTime.getDate() - 7);
    }

    const nowMs = Date.now();
    const delay = jobExecutionTime.getTime() - nowMs;
    const finalDelay = delay > 0 ? delay : 60000; // Minimum 1 minute

    const scheduledJob = await scheduleSingleDeliveryJob(shop, {
      subscriptionId,
      subscriptionCode,
      customerEmail: subscription.customerEmail,
      orderIndex: deliveryIndex,
      deliveryDate: delivery.datetime,
      purchase_option: subscriptionType,
    }, finalDelay);


    // Update timeline with job ID
    timeline[deliveryIndex].jobId = scheduledJob.jobId;
    await db
      .update(table)
      .set({ details: JSON.stringify(timeline) })
      .where(eq(table.id, subscriptionId));

  } catch (schedulingError) {
    // Payment is still recorded even if scheduling fails
  }

  // 8. Auto-resume if subscription was paused
  const isPaused = isBundle
    ? subscription.status === 'paused'
    : subscription.planStatus === 'paused';

  if (isPaused) {

    try {
      // Get frequency from plan option
      const parentId = isBundle ? subscription.bundleId : subscription.planId;
      const frequency = await getPlanOptionFrequency(
        subscription.plan_option_code,
        parentId,
        isBundle
      );

      if (frequency) {
        // Calculate resume date = payment date + 1 frequency interval
        // (paid delivery is being processed now, next one should be NOW + frequency)
        const paymentDate = new Date();
        const resumeDate = new Date(paymentDate);

        // Add one frequency interval
        const unit = frequency.unit.toLowerCase();
        if (unit === 'days' || unit === 'day') {
          resumeDate.setDate(resumeDate.getDate() + frequency.value);
        } else if (unit === 'weeks' || unit === 'week') {
          resumeDate.setDate(resumeDate.getDate() + frequency.value * 7);
        } else if (unit === 'months' || unit === 'month') {
          resumeDate.setMonth(resumeDate.getMonth() + frequency.value);
        } else if (unit === 'minutes' || unit === 'minute' || unit === 'mins' || unit === 'min') {
          resumeDate.setMinutes(resumeDate.getMinutes() + frequency.value);
        } else if (unit === 'hours' || unit === 'hour') {
          resumeDate.setHours(resumeDate.getHours() + frequency.value);
        } else if (unit === 'years' || unit === 'year') {
          resumeDate.setFullYear(resumeDate.getFullYear() + frequency.value);
        }

        // Reschedule only FUTURE deliveries (after the paid one)
        const { updatedTimeline, rescheduledCount } = rescheduleTimelineDates(
          timeline,
          frequency,
          resumeDate,
          { startAfterIndex: deliveryIndex }  // Only reschedule deliveries AFTER the paid one
        );

        if (rescheduledCount > 0) {
          timeline = updatedTimeline;
        }
      }

      // Save updated timeline and status
      const updateData = isBundle
        ? { status: 'active', details: JSON.stringify(timeline) }
        : { planStatus: 'active', details: JSON.stringify(timeline) };

      await db.update(table).set(updateData).where(eq(table.id, subscriptionId));

      // Schedule future jobs
      await scheduleResumeJobs(shop, {
        subscriptionId,
        subscriptionCode: subscriptionCode || `SUB-${subscriptionId}`,
        customerEmail: subscription.customerEmail,
        timelineDetails: timeline,
        purchaseOption: isBundle ? 'bundle' : 'subscription',
      });

    } catch (e) {
      // Fallback: at minimum update status to active
      try {
        const updateData = isBundle ? { status: 'active' } : { planStatus: 'active' };
        await db.update(table).set(updateData).where(eq(table.id, subscriptionId));
      } catch (fallbackError) {
      }
    }
  }

  // Send PAYG payment success email
  try {
    await dispatchNotification('payg_payment_success', shop, {
      subscriptionId,
      subscriptionType,
      customerData: {
        email: subscription.customerEmail,
        name: subscription.customer,
        firstName: subscription.customer?.split(' ')[0],
        shopifyCustomerId: subscription.shopify_customer_id,
      },
      paymentData: {
        deliveryNumber: delivery.deliveryNumber || deliveryIndex,
        deliveryDate: delivery.datetime,
        amountPaid: totalCharge,
        currency: delivery.currency || 'USD',
        shopifyOrderId: orderId,
        orderName: orderName,
        // Real plan/bundle title for the WhatsApp payg_payment_success template's {{3}}
        // (plan_name). Resolver always returns non-empty (Meta rejects empty params, 131008).
        planName: await resolvePlanName(shop, {
          subscriptionId,
          isBundle,
          deliveryData: delivery,
          code: subscriptionCode,
        }),
        subtotalAmount: delivery.subtotalAmount,
        shippingCost: delivery.shippingCost,
        taxAmount: delivery.taxAmount,
        taxesIncluded: delivery.taxesIncluded,
      },
    });
  } catch (emailError) {
  }

  // Admin notification
  try {
    await createAdminNotification(shop, 'payg_payment_received', {
      delivery_number: delivery.deliveryNumber || deliveryIndex,
      amount: totalCharge,
      currency: delivery.currency || 'USD',
      customer_name: subscription.customer,
      subscription_id: subscriptionId,
    });
  } catch (_) {}

  return { success: true, message: `Payment completed for delivery #${deliveryIndex}` };
}

// ==========================================
// SAVE FUNCTIONS
// ==========================================

// ==========================================
// UNIFIED SUBSCRIPTION SAVE (single + bundle)
// ==========================================

interface InsertResult {
  id: number;
  subscriptionCode: string | null;  // single: subscriptionCode column; bundle: bundleCode
}

interface SaveSubscriptionOpts {
  kind: 'subscription' | 'bundle';
  item: DetectedItem;
  result: any;                 // { timeline, data, pricing } from processSubscriptionItem
  payload: any;
  shop: string;
  admin: any;
  settings: any;
  subscriptionCodeBase?: number;   // single-only
  index?: number;                  // single-only
}

async function insertSingleSubscriptionRow(opts: {
  item: DetectedItem;
  data: any;
  timeline: any[];
  payload: any;
  shop: string;
  subscriptionCodeBase: number;
  index: number;
  customerFirstName: string;
  customerEmail: string;
  shopify_customer_id: any;
  shippingAddress: any;
}): Promise<InsertResult | null> {
  const existing = await db
    .select()
    .from(subscriptionDetailsTable)
    .where(and(
      eq(subscriptionDetailsTable.parent_order_id, opts.payload.id),
      eq(subscriptionDetailsTable.shop, opts.shop),
      eq(subscriptionDetailsTable.variant_id, opts.data.productInfo.productVariantId),
    ))
    .limit(1);
  if (existing.length > 0) return null;

  try {
    const [row] = await db
      .insert(subscriptionDetailsTable)
      .values({
        planId: opts.data.subscriptionPlan.id,
        plan_option_code: opts.item.optionCode,
        shop: opts.shop,
        customer: opts.customerFirstName,
        customerEmail: opts.customerEmail,
        details: JSON.stringify(opts.timeline),
        subscriptionCode: String(opts.subscriptionCodeBase + opts.index),
        planStatus: 'active',
        parent_order_id: opts.payload.id,
        variant_id: opts.data.productInfo.productVariantId,
        shopify_customer_id: opts.shopify_customer_id,
        ...opts.shippingAddress,
      })
      .returning();
    return { id: row.id, subscriptionCode: row.subscriptionCode };
  } catch (err: any) {
    if (err.message?.includes('unique_parent_order_shop_variant') || err.code === '23505') return null;
    throw err;
  }
}

async function insertBundleSubscriptionRow(opts: {
  item: DetectedItem;
  data: any;
  pricing: any;
  timeline: any[];
  payload: any;
  shop: string;
  customerFirstName: string;
  customerEmail: string;
  shopify_customer_id: any;
  shippingAddress: any;
}): Promise<InsertResult | null> {
  const existing = await db
    .select()
    .from(bundleDetailsTable)
    .where(and(
      eq(bundleDetailsTable.parent_order_id, opts.payload.id),
      eq(bundleDetailsTable.shop, opts.shop),
      eq(bundleDetailsTable.bundleId, opts.data.bundle.id),
    ))
    .limit(1);
  if (existing.length > 0) return null;

  const bundleCode = String(await getNextBundleDetailsCode(opts.shop));

  const [row] = await db
    .insert(bundleDetailsTable)
    .values({
      bundleCode,
      bundleId: opts.data.bundle.id,
      plan_option_code: opts.item.planOptionCode,
      shop: opts.shop,
      customer: opts.customerFirstName,
      customerEmail: opts.customerEmail,
      parent_order_id: opts.payload.id,
      status: opts.pricing.duration > 1 ? 'active' : 'completed',
      shopify_customer_id: opts.shopify_customer_id,
      selected_products: opts.item.selectedProducts && Object.keys(opts.item.selectedProducts).length > 0 ? opts.item.selectedProducts : null,
      details: opts.timeline.length > 0 ? JSON.stringify(opts.timeline) : null,
      ...opts.shippingAddress,
    })
    .onConflictDoNothing({ target: [bundleDetailsTable.parent_order_id, bundleDetailsTable.shop, bundleDetailsTable.bundleId] })
    .returning();
  if (!row) return null;
  return { id: row.id, subscriptionCode: bundleCode };
}

async function updateTimelineOnRow(kind: 'subscription' | 'bundle', id: number, timeline: any[]): Promise<void> {
  if (kind === 'bundle') {
    await db.update(bundleDetailsTable)
      .set({ details: JSON.stringify(timeline), updated_at: new Date() })
      .where(eq(bundleDetailsTable.id, id));
  } else {
    await db.update(subscriptionDetailsTable)
      .set({ details: JSON.stringify(timeline), updated_at: new Date() })
      .where(eq(subscriptionDetailsTable.id, id));
  }
}

/**
 * Customer-facing recurrence phrase for setup confirmations, e.g.
 * { value: 1, unit: "weeks" } → "every week"; { value: 2, unit: "weeks" } → "every 2 weeks".
 * Reads naturally in the template copy ("...recurring {{4}}" / "...continuing {{4}} thereafter").
 */
function formatRecurrence(planFreq: any): string {
  const f = typeof planFreq === 'string'
    ? (() => { try { return JSON.parse(planFreq); } catch { return null; } })()
    : planFreq;
  const value = parseInt(f?.value, 10);
  const rawUnit = String(f?.unit ?? '').toLowerCase();
  if (!value || !rawUnit) return 'monthly'; // degraded fallback (no plan option)
  const singular = rawUnit.endsWith('s') ? rawUnit.slice(0, -1) : rawUnit;
  return value === 1 ? `every ${singular}` : `every ${value} ${singular}s`;
}

async function sendSetupEmail(opts: {
  kind: 'subscription' | 'bundle';
  inserted: InsertResult;
  shop: string;
  customerEmail: string;
  customerFirstName: string;
  shopifyCustomerId: any;
  timeline: any[];
  pricing: any;
  data: any;
  paymentMethod: 'prepaid' | 'pay_as_you_go';
}): Promise<void> {
  const { kind, inserted, shop, customerEmail, customerFirstName, shopifyCustomerId, timeline, pricing, data, paymentMethod } = opts;
  const firstDelivery = timeline.find((t: any) => t !== null);
  const deliveriesTotal = pricing.duration || timeline.filter((t: any) => t !== null).length;
  const customerData = { email: customerEmail, name: customerFirstName, firstName: customerFirstName, shopifyCustomerId };

  try {
    if (kind === 'subscription') {
      await dispatchNotification('sub_setup_confirmation', shop, {
        subscriptionId: inserted.id,
        subscriptionType: 'subscription',
        customerData,
        setupData: {
          planName: data.subscriptionPlan?.title || 'Subscription',
          paymentMode: paymentMethod,
          deliveriesTotal,
          nextDeliveryDate: firstDelivery?.datetime || new Date().toISOString(),
          frequency: formatRecurrence(data.planOption?.planFreq),
          items: [{
            title: data.productInfo?.productTitle || firstDelivery?.products?.[0]?.productTitle || 'Product',
            variantTitle: data.productInfo?.variantTitle || firstDelivery?.products?.[0]?.variantTitle,
            quantity: firstDelivery?.products?.[0]?.quantity || firstDelivery?.quantity || 1,
            price: firstDelivery?.products?.[0]?.price || firstDelivery?.subtotalAmount || 0,
          }],
          currency: firstDelivery?.currency || 'USD',
          totalAmount: firstDelivery?.totalAmount || firstDelivery?.subtotalAmount || 0,
        },
      });
    } else {
      const bundleProducts = firstDelivery?.products || [];
      await dispatchNotification('bundle_sub_setup_confirmation', shop, {
        subscriptionId: inserted.id,
        subscriptionType: 'bundle',
        customerData,
        setupData: {
          planName: data.planOption?.title || 'Bundle Subscription',
          paymentMode: paymentMethod,
          deliveriesTotal,
          nextDeliveryDate: firstDelivery?.datetime || new Date().toISOString(),
          frequency: formatRecurrence(data.planOption?.planFreq),
          bundleName: data.bundle?.title || 'Bundle',
          bundleType: data.bundle?.bundle_type || 'fixed',
          pricingType: data.bundle?.pricing_type || 'fixed_price',
          items: bundleProducts.map((p: any) => ({
            title: p.productTitle || p.title || 'Product',
            variantTitle: p.variantTitle,
            quantity: p.quantity || 1,
            price: p.price || 0,
          })),
          currency: firstDelivery?.currency || 'USD',
          totalAmount: firstDelivery?.totalAmount || firstDelivery?.bundle_price || 0,
        },
      });
    }
  } catch (e: any) {
    console.error(`[sendSetupEmail] ${kind} ${inserted.id} failed:`, e?.message);
  }
}

async function sendAdminNotification(opts: {
  kind: 'subscription' | 'bundle';
  inserted: InsertResult;
  shop: string;
  customerFirstName: string;
  timeline: any[];
  pricing: any;
  data: any;
  paymentMethod: 'prepaid' | 'pay_as_you_go';
}): Promise<void> {
  const { kind, inserted, shop, customerFirstName, timeline, pricing, data, paymentMethod } = opts;
  const firstDelivery = timeline.find((t: any) => t !== null);

  try {
    if (kind === 'subscription') {
      const templateKey = paymentMethod === 'prepaid' ? 'purchase_new_prepaid' : 'purchase_new_payg';
      await createAdminNotification(shop, templateKey, {
        plan_name: data.subscriptionPlan?.title || 'Subscription',
        customer_name: customerFirstName,
        amount: firstDelivery?.totalAmount || 0,
        currency: firstDelivery?.currency || 'USD',
        delivery_count: pricing.duration || timeline.filter((t: any) => t !== null).length,
        first_delivery_date: firstDelivery?.datetime,
        next_delivery_date: firstDelivery?.datetime,
        subscription_id: inserted.id,
      });
    } else {
      await createAdminNotification(shop, 'purchase_new_bundle', {
        bundle_name: data.bundle?.title || 'Bundle',
        customer_name: customerFirstName,
        amount: firstDelivery?.totalAmount || 0,
        currency: firstDelivery?.currency || 'USD',
        subscription_id: inserted.id,
      });
    }
  } catch (e: any) {
    console.error(`[sendAdminNotification] ${kind} ${inserted.id} failed:`, e?.message);
  }
}

async function saveSubscription(opts: SaveSubscriptionOpts): Promise<{ id: number } | null> {
  let { timeline, data, pricing } = opts.result;
  // Save fn only handles subscription items (one-time bundles go through saveOneTimeBundleOrder)
  const paymentMethod = opts.item.paymentMethod as 'prepaid' | 'pay_as_you_go';

  timeline = stampFirstPayment(timeline, paymentMethod);

  const { customer, shippingAddress, shopify_customer_id } =
    await processCustomerAndShipping(opts.payload, opts.shop);
  const customerFirstName = customer.first_name || "Unknown";
  const customerEmail     = customer.email      || "Unknown";

  const inserted = opts.kind === 'subscription'
    ? await insertSingleSubscriptionRow({
        item: opts.item, data, timeline, payload: opts.payload, shop: opts.shop,
        subscriptionCodeBase: opts.subscriptionCodeBase!, index: opts.index!,
        customerFirstName, customerEmail, shopify_customer_id, shippingAddress,
      })
    : await insertBundleSubscriptionRow({
        item: opts.item, data, pricing, timeline, payload: opts.payload, shop: opts.shop,
        customerFirstName, customerEmail, shopify_customer_id, shippingAddress,
      });
  if (!inserted) return null;

  // Billing (fire-and-forget)
  try { await trackSubscriptionUsage(opts.shop); }
  catch (e: any) { console.error(`[trackSubscriptionUsage] failed for ${opts.shop}:`, e?.message); }

  // Tags
  await applyParentTags(opts.admin, opts.payload, {
    kind: opts.kind, id: inserted.id, paymentMethod,
  });

  // Payment links (PAYG only)
  timeline = addPaymentLinksIfPayg(timeline, opts.payload, {
    paymentMethod, kind: opts.kind, id: inserted.id, shop: opts.shop,
    dummyVariantId: opts.settings?.dummy_variant_id, customerEmail,
    planTitle: opts.kind === 'bundle'
      ? (data.bundle?.title || 'Bundle')
      : (data.subscriptionPlan?.title || 'Subscription'),
  });

  // Schedule jobs. Bundles with duration === 1 are immediately "completed" and skip scheduling.
  const shouldSchedule = opts.kind === 'subscription' || (pricing.duration > 1 && timeline.length > 0);
  if (shouldSchedule) {
    try {
      await scheduleSubscriptionJobs({
        shop: opts.shop, id: inserted.id, subscriptionCode: inserted.subscriptionCode,
        customerEmail, timeline, paymentMethod, purchase_option: opts.kind,
      });
      await updateTimelineOnRow(opts.kind, inserted.id, timeline);
    } catch (e: any) {
      console.error(`[saveSubscription] schedule-jobs FAILED for ${opts.kind} ${inserted.id} paymentMethod=${paymentMethod}:`, e?.message, e?.stack);
    }
  }

  await sendSetupEmail({
    kind: opts.kind, inserted, shop: opts.shop, customerEmail, customerFirstName,
    shopifyCustomerId: shopify_customer_id,
    timeline, pricing, data, paymentMethod,
  });
  await sendAdminNotification({
    kind: opts.kind, inserted, shop: opts.shop, customerFirstName,
    timeline, pricing, data, paymentMethod,
  });

  return { id: inserted.id };
}

/**
 * Save a one-time bundle order (non-subscription bundle)
 * Creates a bundleDetailsTable entry with status='completed' and single timeline entry
 */
async function saveOneTimeBundleOrder(
  groupItems: DetectedItem[],
  bundleCode: number,
  payload: any,
  shop: string,
  admin: any
) {
  const firstItem = groupItems[0];

  // Fetch bundle from database
  const [bundle] = await db.select().from(bundleTable)
    .where(and(
      eq(bundleTable.bundle_code, bundleCode),
      eq(bundleTable.shop, shop)
    ))
    .limit(1);

  if (!bundle) {
    return null;
  }

  // Check duplicates
  const existing = await db
    .select()
    .from(bundleDetailsTable)
    .where(and(
      eq(bundleDetailsTable.parent_order_id, String(payload.id)),
      eq(bundleDetailsTable.shop, shop),
      eq(bundleDetailsTable.bundleId, bundle.id)
    ))
    .limit(1);

  if (existing.length > 0) {
    return null;
  }

  // Process customer and shipping
  const { customer, shippingAddress, shopify_customer_id } = await processCustomerAndShipping(payload, shop);
  const customerFirstName = customer.first_name || "Unknown";
  const customerEmail = customer.email || "Unknown";

  // Build products array from order line items
  const products = groupItems.map(item => ({
    variantId: `gid://shopify/ProductVariant/${item.lineItem.variant_id}`,
    productId: `gid://shopify/Product/${item.lineItem.product_id}`,
    productTitle: item.lineItem.title,
    price: parseFloat(item.lineItem.price),
    quantity: item.lineItem.quantity,
  }));

  // Calculate totals from products
  const subtotalAmount = products.reduce((sum, p) => sum + p.price * p.quantity, 0);

  // Build single completed timeline entry
  // Use presentment currency since order prices are in presentment currency
  const currency = payload.presentment_currency || payload.currency || 'USD';

  const timeline = [
    null,
    {
      datetime: payload.created_at,
      deliveryNumber: 1,
      status: 1,  // completed
      orderName: payload.name,
      orderNumber: `gid://shopify/Order/${payload.id}`,
      bundle_code: String(bundleCode),
      bundle_type: bundle.bundle_type,
      products,
      subtotalAmount,
      totalAmount: parseFloat(payload.total_price),
      taxAmount: parseFloat(payload.total_tax || '0'),
      shippingCost: parseFloat(payload.total_shipping_price_set?.presentment_money?.amount || payload.total_shipping_price_set?.shop_money?.amount || '0'),
      currency,
      payment_method: 'one_time',
    }
  ];

  const detailsCode = String(await getNextBundleDetailsCode(shop));

  try {
    const [newBundle] = await db
      .insert(bundleDetailsTable)
      .values({
        bundleCode: detailsCode,
        bundleId: bundle.id,
        plan_option_code: null,  // No plan for one-time
        shop,
        customer: customerFirstName,
        customerEmail,
        parent_order_id: String(payload.id),
        status: 'completed',  // One-time is immediately completed
        shopify_customer_id,
        selected_products: firstItem.selectedProducts && Object.keys(firstItem.selectedProducts).length > 0
          ? firstItem.selectedProducts
          : null,
        details: JSON.stringify(timeline),
        ...shippingAddress,
      })
      .onConflictDoNothing({ target: [bundleDetailsTable.parent_order_id, bundleDetailsTable.shop, bundleDetailsTable.bundleId] })
      .returning();

    if (!newBundle) {
      return null;
    }


    // Tag customer and order
    await addTagsToCustomer(admin, payload?.customer?.admin_graphql_api_id, [`bundle-id-${newBundle.id}`]);
    await addTagsToOrder(admin, payload.admin_graphql_api_id, ['bundle', 'one-time', `bundle-id-${newBundle.id}`]);

    // Send one-time bundle order acknowledgement email
    try {
      await dispatchNotification('bundle_one_time_ack', shop, {
        customerData: {
          email: customerEmail,
          name: customerFirstName,
          firstName: customerFirstName,
          shopifyCustomerId: shopify_customer_id,
        },
        orderData: {
          bundleName: bundle.title || 'Bundle',
          bundleType: bundle.bundle_type || 'fixed',
          pricingType: bundle.pricing_type || 'fixed_price',
          items: products.map((p: any) => ({
            title: p.productTitle || 'Product',
            variantTitle: undefined,
            quantity: p.quantity || 1,
            price: p.price || 0,
          })),
          currency,
          totalAmount: parseFloat(payload.total_price),
          orderName: payload.name,
        },
      });
    } catch (emailError) {
    }

    return newBundle;
  } catch (err) {
    return null;
  }
}

// ==========================================
// MAIN ACTION
// ==========================================

export const action = async ({ request }) => {
  const { admin, shop, payload } = await authenticate.webhook(request);

  try {
    // 1. Queue tracking job
    await addWebhookProcessingJob(shop, {
      orderId: payload?.id?.toString(),
      customerId: payload?.customer?.id?.toString(),
      customerEmail: payload?.customer?.email || "unknown@example.com",
      orderName: payload?.name,
      totalPrice: payload?.total_price
    });

    const lineItems = payload?.line_items || [];

    // Payment orders (dummy/placeholder-variant orders) get auto-fulfilled at the end so
    // they don't sit in Shopify's unfulfilled queue. Flipped true by the dummy-line
    // detection branches below; one-time bundles (real products) deliberately don't flip it.
    let shouldFulfill = false;

    // 2. Get settings (needed for backward compat Order Edits variant detection)
    const [settings] = await db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
    const orderEditsVariantId = settings?.order_edits_variant_id;

    // 3. Process subscription payments/edits from cart
    for (const lineItem of lineItems) {
      const props = lineItem.properties || [];

      // Primary detection: _sb_order_edit attribute (new method)
      const isOrderEditByAttribute = props.find(p => p.name === "_sb_order_edit")?.value === "true";

      // Backward compat: variant ID check (legacy, pre-widget-cutover carts).
      // TODO: remove once no old in-flight carts could still be checking out.
      const isOrderEditByVariant = orderEditsVariantId &&
        String(lineItem.variant_id) === String(orderEditsVariantId).replace('gid://shopify/ProductVariant/', '');

      const isOrderEdit = isOrderEditByAttribute || isOrderEditByVariant;

      if (isOrderEdit) {
        // Payment-link order (PAYG `original` / edit `modified`) — dummy variant line.
        shouldFulfill = true;
        const subscriptionId = parseInt(props.find(p => p.name === "_subscription_id")?.value || "0");
        const subscriptionType = props.find(p => p.name === "_subscription_type")?.value as "subscription" | "bundle";
        const deliveryIndex = parseInt(props.find(p => p.name === "_delivery_index")?.value || "0");
        const linkType = props.find(p => p.name === "_link_type")?.value;
        const updateIndex = parseInt(props.find(p => p.name === "_update_index")?.value || "0");
        const totalCharge = parseFloat(props.find(p => p.name === "_total_charge")?.value || "0");

        if (subscriptionId) {
          // Differentiate: link_type="original" means PAYG payment, link_type="modified" means edit
          if (linkType === "original") {
            // PAYG PAYMENT (not an edit, just regular delivery payment)

            try {
              const result = await completePaygPayment({
                subscriptionId,
                subscriptionType,
                deliveryIndex,
                totalCharge,
                orderId: `gid://shopify/Order/${payload.id}`,
                orderName: payload.name,
                shop,
              });

              if (!result.success) {
                console.error(`[orders-create] PAYG-PAYMENT sub=${subscriptionId} delivery=${deliveryIndex} returned failure:`, result.message);
              }
            } catch (e: any) {
              console.error(`[orders-create] PAYG-PAYMENT sub=${subscriptionId} delivery=${deliveryIndex} FAILED:`, e?.message, e?.stack);
            }
          } else if (linkType === "modified") {
            // SUBSCRIPTION EDIT (link_type="modified", read updateIndex)

            try {
              const result = await completeSubscriptionEdit({
                subscriptionId,
                subscriptionType,
                deliveryIndex,
                updateIndex,
                totalCharge,
                orderId: `gid://shopify/Order/${payload.id}`,
                orderName: payload.name,
                shop,
              }, "webhook");

              if (!result.success) {
                console.error(`[orders-create] SUBSCRIPTION-EDIT sub=${subscriptionId} delivery=${deliveryIndex} update=${updateIndex} returned failure:`, result.message);
              }
            } catch (e: any) {
              console.error(`[orders-create] SUBSCRIPTION-EDIT sub=${subscriptionId} delivery=${deliveryIndex} update=${updateIndex} FAILED:`, e?.message, e?.stack);
            }
          }
        }
      }
    }

    // 4. Check settings for subscription processing.
    // Bypass this gate for custom-checkout orders (any line carries
    // _sb_custom_checkout=true): those use a per-plan dummy product, not the
    // shop-level Cart Transform "Payment For" dummy, so they don't need it.
    const isCustomCheckoutOrder = lineItems.some((li: any) =>
      (li.properties || []).some((p: any) => p?.name === "_sb_custom_checkout" && p?.value === "true")
    );
    if (!isCustomCheckoutOrder && (!settings?.dummy_product_id || !settings?.dummy_variant_id)) {
      return new Response("Settings not configured", { status: 400 });
    }

    // 5. UNIFIED: Detect all subscription items
    const detectedItems = detectSubscriptionItems(lineItems, settings);
    if (detectedItems.length === 0) {
      // Payment-link orders (PAYG `original` / edit `modified`) carry only the dummy edit
      // line — no detectable subscription items — so they exit here. Still auto-fulfill them.
      if (shouldFulfill) await autoFulfillOrder(admin, payload.admin_graphql_api_id);
      return new Response("OK", { status: 200 });
    }

    const subscriptionCodeBase = await getNextSubscriptionCode(shop);

    // 6. Separate by type
    const singleItems = detectedItems.filter(i => i.type === 'single_product');
    const bundlePrepaid = detectedItems.filter(i => i.type === 'bundle' && i.paymentMethod === 'prepaid');
    const bundlePayg = detectedItems.filter(i => i.type === 'bundle' && i.paymentMethod === 'pay_as_you_go');

    // Initial subscription/bundle purchases (standard Cart-Transform dummy + custom-checkout
    // dummy) are payment orders → auto-fulfill. One-time bundles below carry REAL products,
    // so they intentionally don't flip the flag.
    if (singleItems.length || bundlePrepaid.length || bundlePayg.length) shouldFulfill = true;

    // 7. UNIFIED: Process each item with single createTimeline call
    for (const [idx, item] of singleItems.entries()) {
      try {
        const result = await processSubscriptionItem(item, shop, payload, lineItems, settings, admin);
        if (result) await saveSubscription({
          kind: 'subscription', item, result, payload, shop, admin, settings,
          subscriptionCodeBase, index: idx,
        });
      } catch (e: any) {
        console.error(`[orders-create] SINGLE idx=${idx} FAILED:`, e?.message, e?.stack);
      }
    }

    for (const item of bundlePrepaid) {
      try {
        const result = await processSubscriptionItem(item, shop, payload, lineItems, settings, admin);
        if (result) await saveSubscription({ kind: 'bundle', item, result, payload, shop, admin, settings });
      } catch (e: any) {
        console.error(`[orders-create] BUNDLE-PREPAID FAILED:`, e?.message, e?.stack);
      }
    }

    for (const item of bundlePayg) {
      try {
        const result = await processSubscriptionItem(item, shop, payload, lineItems, settings, admin);
        if (result) await saveSubscription({ kind: 'bundle', item, result, payload, shop, admin, settings });
      } catch (e: any) {
        console.error(`[orders-create] BUNDLE-PAYG FAILED:`, e?.message, e?.stack);
      }
    }

    // 8. Process one-time bundle orders (grouped by bundleCode)
    const bundleOneTime = detectedItems.filter(i => i.type === 'bundle_one_time');
    const oneTimeBundleGroups = groupOneTimeBundleItems(bundleOneTime);

    for (const [bundleCode, groupItems] of oneTimeBundleGroups.entries()) {
      try {
        await saveOneTimeBundleOrder(groupItems, bundleCode, payload, shop, admin);
      } catch (e: any) {
        console.error(`[orders-create] ONE-TIME-BUNDLE bundleCode=${bundleCode} FAILED:`, e?.message, e?.stack);
      }
    }

    // Auto-fulfill payment orders (dummy/placeholder variants) so they don't sit unfulfilled.
    // Order-level by GID → sweeps up every dummy line (primary + custom-checkout members +
    // sb-cc-shipping) in one pass. One-time bundles (real products) never set the flag.
    if (shouldFulfill) await autoFulfillOrder(admin, payload.admin_graphql_api_id);

    return new Response("OK", { status: 200 });
  } catch (error: any) {
    console.error(`[orders-create] unhandled error:`, error?.message, error?.stack);
    return new Response("Internal Server Error", { status: 500 });
  }
};
