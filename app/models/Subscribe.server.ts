// import invariant from "tiny-invariant";
import { db } from "../db.server";
import {
  subscribeTable,
  subscriptionDetailsTable,
  subscribeProductTable,
  subscribePlanOptionTable,
  bundlePlanOptionTable,
  bundleDetailsTable,
  settingsTable,
  customerTable
} from "../../drizzle/schema";
import { eq, desc, ne, and, sql, inArray } from "drizzle-orm";
import type { AdminApiContext } from "node_modules/@shopify/shopify-app-remix/dist/ts/server/clients";
import { unauthenticated } from "../shopify.server";
import { supabase, supabaseAdmin } from "../lib/supabase.server";
import { getMetaobjectDefinition, removeVariantPurchaseOption } from "../utils/shopify-metaobject.server";
import { deflateMetafield, normalizeMetafield } from "../utils/metafield-compact";
import { deleteSellingPlanGroup } from "../services/subscription.server";
import {
  syncSubscribeToMetaobject,
  removeSubscribeMetaobject,
  getSubscribeMetaobject,
} from "../services/subscribe-metaobject.server";



// ========== GET A SINGLE PLAN BY ID (with multiple products and options) ==========
// ...imports remain the same

// Update your getPlan function in Subscribe.server.ts
export async function getPlan(id: number, graphql: any, shop: string) {
  const plans = await db
    .select()
    .from(subscribeTable)
    .where(
      and(
        eq(subscribeTable.id, id),
        eq(subscribeTable.shop, shop), // 👈 Add shop filter
      ),
    )
    .limit(1);

  const plan = plans[0];
  if (!plan) return null;

  const products = await db
    .select()
    .from(subscribeProductTable)
    .where(
      and(
        eq(subscribeProductTable.subscribeId, plan.id),
        eq(subscribeProductTable.shop, shop), // 👈 Add shop filter
      ),
    );

  const productsWithShopify = await Promise.all(
    products.map(async (product) => {
      const shopifyData = await fetchShopifyProductData(product, graphql);
      return {
        ...shopifyData,
      };
    }),
  );

  const options = await db
    .select()
    .from(subscribePlanOptionTable)
    .where(
      and(
        eq(subscribePlanOptionTable.subscribeId, plan.id),
        eq(subscribePlanOptionTable.shop, shop), // 👈 Add shop filter
      ),
    );

  return {
    ...plan,
    products: productsWithShopify,
    options: options.map((opt) => ({
      id: opt.id,
      optionCode: opt.optionCode,
      title: opt.title,
      planFreq: typeof opt.planFreq === "string" ? JSON.parse(opt.planFreq) : opt.planFreq,
      planDuration: opt.planDuration,
      tag: typeof opt.tag === "string" ? JSON.parse(opt.tag) : opt.tag,
      discount: typeof opt.discount === "string" ? JSON.parse(opt.discount) : opt.discount,
      freebies: Array.isArray(opt.freebies)
        ? opt.freebies
        : typeof opt.freebies === "string"
          ? opt.freebies
            ? JSON.parse(opt.freebies)
            : []
          : [],
      plan_type: opt.plan_type ?? false,
      subtype: opt.subtype,
      subtype_config: typeof opt.subtype_config === "string" ? JSON.parse(opt.subtype_config) : opt.subtype_config,
      subtype_prepaid: typeof opt.subtype_config === "string"
        ? JSON.parse(opt.subtype_config)?.prepaid
        : opt.subtype_config?.prepaid ?? true,
      subtype_pay_as_you_go: typeof opt.subtype_config === "string"
        ? JSON.parse(opt.subtype_config)?.pay_as_you_go
        : opt.subtype_config?.pay_as_you_go ?? false,
      image: typeof opt.image === "string" ? JSON.parse(opt.image) : opt.image ?? null,
    })),
  };
}

export async function getPlans(shop: string) {
  const plans = await db
    .select()
    .from(subscribeTable)
    .where(eq(subscribeTable.shop, shop))
    .orderBy(desc(subscribeTable.id));

  if (plans.length === 0) return [];

  const planIds = plans.map(p => p.id);

  const [products, options] = await Promise.all([
    db
      .select()
      .from(subscribeProductTable)
      .where(
        and(
          eq(subscribeProductTable.shop, shop),
          inArray(subscribeProductTable.subscribeId, planIds),
        ),
      ),
    db
      .select()
      .from(subscribePlanOptionTable)
      .where(
        and(
          eq(subscribePlanOptionTable.shop, shop),
          inArray(subscribePlanOptionTable.subscribeId, planIds),
        ),
      ),
  ]);

  const productsByPlan = new Map<number, typeof products>();
  for (const p of products) {
    const arr = productsByPlan.get(p.subscribeId) ?? [];
    arr.push(p);
    productsByPlan.set(p.subscribeId, arr);
  }

  const optionsByPlan = new Map<number, typeof options>();
  for (const o of options) {
    const arr = optionsByPlan.get(o.subscribeId) ?? [];
    arr.push(o);
    optionsByPlan.set(o.subscribeId, arr);
  }

  return plans.map(plan => ({
    ...plan,
    products: productsByPlan.get(plan.id) ?? [],
    options: optionsByPlan.get(plan.id) ?? [],
  }));
}

// ========== ENRICH PRODUCT ENTRY WITH SHOPIFY PRODUCT DATA ==========
async function fetchShopifyProductData(product, graphql) {
  const response = await graphql(
    `
      query fetchingPlans($id: ID!) {
        product(id: $id) {
          title
          images(first: 1) {
            nodes {
              altText
              url
            }
          }
        }
      }
    `,
    { variables: { id: product.productId } },
  );

  const {
    data: { product: shopifyProduct },
  } = await response.json();
  return {
    ...product,
    productDeleted: !shopifyProduct?.title,
    productTitle: shopifyProduct?.title,
    productImage: shopifyProduct?.images?.nodes[0]?.url,
    productAlt: shopifyProduct?.images?.nodes[0]?.altText,
  };
}

// ========== GET ALL SUBSCRIPTIONS ==========
export async function getSubscriptions() {
  const subscriptions = await db
    .select()
    .from(subscriptionDetailsTable)
    .orderBy(desc(subscriptionDetailsTable.id));

  if (!subscriptions.length) return [];

  return subscriptions.map((sub) => ({
    id: sub.id,
    planId: sub.planId,
    customer: sub.customer,
    customerEmail: sub.customerEmail,
  }));
}

// ========== SHOPIFY METAFIELD UTILITIES (NO DB CHANGE) ==========
export async function getMetafield(
  admin: AdminApiContext,
) {
  const response = await admin.graphql(getMetafieldQuery, {
    variables: {
      key: "plans_config",
      namespace: "$app:subscribed",
      ownerType: "PRODUCTVARIANT", // Changed from PRODUCT
    },
  });

  const json = await response.json();
  return json.data?.metafieldDefinitions?.nodes?.[0];
}

const getMetafieldQuery = `#graphql
query getMetafield($key: String!, $namespace: String!, $ownerType: MetafieldOwnerType!) {
  metafieldDefinitions(first: 1, key: $key, namespace: $namespace, ownerType: $ownerType) {
    nodes {
      id
    }
  }
}
`;

export async function createMetafield(
  admin: AdminApiContext,
) {
  const response = await admin.graphql(createMetafieldMutation, {
    variables: {
      definition: {
        key: "plans_config",
        name: "Subscription Plans Configuration",
        namespace: "$app:subscribed",
        ownerType: "PRODUCTVARIANT", // Changed from PRODUCT
        type: "json",
        description:
          "Configuration for subscription plans - managed by Subscription App 2.0",
        access: {
          admin: "MERCHANT_READ",
          storefront: "PUBLIC_READ",
        },
      },
    },
  });

  const json = await response.json();
  return json.data?.metafieldDefinitionCreate?.createdDefinition;
}

const createMetafieldMutation = `#graphql
mutation metafieldDefinitionCreate($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) {
    createdDefinition {
      key
      namespace
    }
    userErrors {
      field
      message
    }
  }
}
`;

// Purchase Options Metafield - stores references to bundle/subscribe metaobjects
export async function getPurchaseOptionsMetafieldDefinition(
  admin: AdminApiContext,
) {
  const response = await admin.graphql(getMetafieldQuery, {
    variables: {
      key: "metaobjects",
      namespace: "$app:purchase_options",
      ownerType: "PRODUCTVARIANT",
    },
  });
  const json = await response.json();
  return json.data?.metafieldDefinitions?.nodes?.[0];
}

export async function createPurchaseOptionsMetafieldDefinition(
  admin: AdminApiContext,
) {
  // Fetch metaobject definition IDs for subscribe_plan and bundle
  const [subscribeDef, bundleDef] = await Promise.all([
    getMetaobjectDefinition(admin, "$app:subscribe_plan"),
    getMetaobjectDefinition(admin, "$app:bundle"),
  ]);

  const metaobjectDefinitionIds: string[] = [];
  if (subscribeDef?.id) metaobjectDefinitionIds.push(subscribeDef.id);
  if (bundleDef?.id) metaobjectDefinitionIds.push(bundleDef.id);

  if (metaobjectDefinitionIds.length === 0) {
    return null;
  }

  const response = await admin.graphql(createMetafieldMutation, {
    variables: {
      definition: {
        key: "metaobjects",
        name: "Purchase Options",
        namespace: "$app:purchase_options",
        ownerType: "PRODUCTVARIANT",
        type: "list.mixed_reference",
        description: "References to bundle and subscription metaobjects for this variant",
        access: {
          admin: "MERCHANT_READ",
          storefront: "PUBLIC_READ",
        },
        validations: [
          {
            name: "metaobject_definition_ids",
            value: JSON.stringify(metaobjectDefinitionIds),
          },
        ],
      },
    },
  });
  const json = await response.json();
  if (json.data?.metafieldDefinitionCreate?.userErrors?.length > 0) {
  }
  return json.data?.metafieldDefinitionCreate?.createdDefinition;
}

export async function updateMetafield(
  admin: AdminApiContext,
  variantId: string, // Changed parameter name from ownerId to variantId
  plansConfig: any,
) {
  const response = await admin.graphql(updateMetafieldQuery, {
    variables: {
      metafields: [
        {
          key: "plans_config",
          namespace: "$app:subscribed",
          ownerId: variantId, // Now expects variant ID
          type: "json",
          value: JSON.stringify(plansConfig),
        },
      ],
    },
  });

  const json = await response.json();
  return json.data?.metafieldsSet?.metafields?.[0];
}


const updateMetafieldQuery = `#graphql
mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields {
      key
      namespace
      value
      createdAt
      updatedAt
    }
    userErrors {
      field
      message
      code
    }
  }
}
`;

export async function getVariantMetafield(
  admin: AdminApiContext,
  variantId: string,
) {
  const response = await admin.graphql(getVariantMetafieldQuery, {
    variables: {
      id: variantId,
    },
  });

  const json = await response.json();
  const metafield = json.data?.productVariant?.metafield;

  if (metafield?.value) {
    try {
      return normalizeMetafield(JSON.parse(metafield.value));
    } catch (e) {
      return null;
    }
  }

  return null;
}

const getVariantMetafieldQuery = `#graphql
query GetVariantMetafield($id: ID!) {
  productVariant(id: $id) {
    id
    metafield(namespace: "$app:subscribed", key: "plans_config") {
      id
      namespace
      key
      value
      type
    }
  }
}
`;

export async function clearMetafield(
  admin: AdminApiContext,
  variantId: string, // Changed parameter name from ownerId to variantId
) {
  const response = await admin.graphql(clearMetafieldQuery, {
    variables: {
      metafields: [
        {
          key: "plans_config",
          namespace: "$app:subscribed",
          ownerId: variantId, // Now expects variant ID
          type: "json",
          value: "null",
        },
      ],
    },
  });

  const json = await response.json();
  return json.data?.metafieldsSet?.metafields?.[0];
}
const clearMetafieldQuery = `#graphql
mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields {
      key
      namespace
      value
      createdAt
      updatedAt
    }
    userErrors {
      field
      message
      code
    }
  }
}
`;

/**
 * Creates slim subscription metafield data for cart transform
 * OPTIMIZED: Only includes fields needed by cart transform
 *
 * Cart transform reads:
 * - options[].optionCode
 * - options[].plan_type
 * - options[].planFreq
 * - options[].planDuration
 * - options[].discount
 */
export function createVariantSpecificMetafieldJson(planRow, options, products, variantId) {
  const variantProduct = products.find(p => p.productVariantId === variantId);

  if (!variantProduct) {
    return null;
  }

  // Create SLIM Subscription data (cart transform only)
  const subscriptionData = {
    title: planRow.title,
    options: options.map((opt) => ({
      optionCode: opt.optionCode,
      plan_type: opt.plan_type ?? false,
      planFreq: opt.planFreq,
      planDuration: opt.planDuration,
      discount: opt.discount,
    })),
  };

  return { subscriptionData };
}

/**
 * Merges subscription data into metafield using Subscriptions[subscribe_code] structure
 * Supports multiple subscriptions per variant
 */
export function mergeSubscriptionWithExistingMetafield(
  subscriptionData: any,
  subscribeCode: number | string,
  existingMetafieldData: any | null
) {
  const code = String(subscribeCode);
  const existing = existingMetafieldData ? normalizeMetafield(existingMetafieldData) : null;

  let verbose: any;
  if (!existing) {
    verbose = { purchase_options: { Subscriptions: { [code]: subscriptionData } } };
  } else {
    const existingSubscriptions = existing.purchase_options?.Subscriptions || {};
    verbose = {
      purchase_options: {
        ...existing.purchase_options,
        Subscriptions: { ...existingSubscriptions, [code]: subscriptionData },
      },
    };
  }

  return deflateMetafield(verbose);
}

/**
 * Remove a subscription from metafield by subscribe_code
 */
export function removeSubscriptionFromMetafield(
  existingMetafieldData: any | null,
  subscribeCode: number | string
) {
  const existing = existingMetafieldData ? normalizeMetafield(existingMetafieldData) : null;

  if (!existing?.purchase_options?.Subscriptions) {
    return null;
  }

  const existingSubscriptions = existing.purchase_options.Subscriptions;
  const { [String(subscribeCode)]: removed, ...remainingSubscriptions } = existingSubscriptions;

  if (Object.keys(remainingSubscriptions).length === 0) {
    const { Subscriptions: _, ...otherOptions } = existing.purchase_options;
    if (Object.keys(otherOptions).length === 0) {
      return null;
    }
    return deflateMetafield({ purchase_options: otherOptions });
  }

  return deflateMetafield({
    purchase_options: {
      ...existing.purchase_options,
      Subscriptions: remainingSubscriptions,
    },
  });
}

// ========== BATCH METAFIELD OPERATIONS ==========

/**
 * Batch fetch variant metafields for multiple variants in 1 API call.
 * Uses nodes(ids:) instead of N individual getVariantMetafield calls.
 */
export async function batchGetVariantMetafields(
  admin: AdminApiContext,
  variantIds: string[]
): Promise<Map<string, any>> {
  if (variantIds.length === 0) return new Map();

  const response = await admin.graphql(`#graphql
    query GetVariantMetafields($ids: [ID!]!) {
      nodes(ids: $ids) {
        ... on ProductVariant {
          id
          metafield(namespace: "$app:subscribed", key: "plans_config") {
            value
          }
        }
      }
    }
  `, { variables: { ids: variantIds } });

  const json = await response.json();
  const result = new Map<string, any>();
  for (const node of json.data?.nodes || []) {
    if (node?.id) {
      let parsed = null;
      if (node.metafield?.value) {
        try { parsed = normalizeMetafield(JSON.parse(node.metafield.value)); } catch {}
      }
      result.set(node.id, parsed);
    }
  }
  return result;
}

// ========== PURE LOGIC HELPERS (NO DB/ORM CHANGE) ==========

export function calculateSubscriptionDates(
  frequencyValue: number,
  frequencyUnit: string,
  duration: number,
): string[] {
  const now = new Date();
  const dates: string[] = [];

  for (let i = 1; i <= duration; i++) {
    let futureDate = new Date(now);


    if (frequencyUnit === "minutes" || frequencyUnit === "mins" || frequencyUnit === "minute" || frequencyUnit === "min") {
      futureDate.setMinutes(futureDate.getMinutes() + frequencyValue * i);
    } else if (frequencyUnit === "days" || frequencyUnit === "day") {
      futureDate.setDate(futureDate.getDate() + frequencyValue * i);
    } else if (frequencyUnit === "weeks" || frequencyUnit === "week") {
      futureDate.setDate(futureDate.getDate() + frequencyValue * 7 * i);
    } else if (frequencyUnit === "months" || frequencyUnit === "month") {
      futureDate.setMonth(futureDate.getMonth() + frequencyValue * i);
    }

    dates.push(futureDate.toISOString());
  }

  return dates;
}

/**
 * Recalculate future dates starting from a specific date
 * Used for resume/reschedule operations
 * Follows same pattern as calculateSubscriptionDates
 */
export function recalculateFutureDates(
  frequencyValue: number,
  frequencyUnit: string,
  count: number,
  startDate: Date,
): string[] {
  const dates: string[] = [];

  for (let i = 0; i < count; i++) {
    let futureDate = new Date(startDate);


    if (frequencyUnit === "minutes" || frequencyUnit === "mins" || frequencyUnit === "minute" || frequencyUnit === "min") {
      futureDate.setMinutes(futureDate.getMinutes() + frequencyValue * i);
    } else if (frequencyUnit === "hours" || frequencyUnit === "hour") {
      futureDate.setHours(futureDate.getHours() + frequencyValue * i);
    } else if (frequencyUnit === "days" || frequencyUnit === "day") {
      futureDate.setDate(futureDate.getDate() + frequencyValue * i);
    } else if (frequencyUnit === "weeks" || frequencyUnit === "week") {
      futureDate.setDate(futureDate.getDate() + frequencyValue * 7 * i);
    } else if (frequencyUnit === "months" || frequencyUnit === "month") {
      futureDate.setMonth(futureDate.getMonth() + frequencyValue * i);
    } else if (frequencyUnit === "years" || frequencyUnit === "year") {
      futureDate.setFullYear(futureDate.getFullYear() + frequencyValue * i);
    }

    dates.push(futureDate.toISOString());
  }

  return dates;
}

// ========== SHOPIFY STORE CREDIT HELPERS ==========

export async function issueStoreCredit(
  admin: AdminApiContext,
  customerId: string,
  amount: number,
  currency: string,
) {
  try {
    const creditMutation = `#graphql
      mutation storeCreditAccountCredit($id: ID!, $creditInput: StoreCreditAccountCreditInput!) {
        storeCreditAccountCredit(id: $id, creditInput: $creditInput) {
          storeCreditAccountTransaction {
            amount {
              amount
              currencyCode
            }
            account {
              id
              balance {
                amount
                currencyCode
              }
            }
          }
          userErrors {
            message
            field
          }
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
    const creditResponse = await admin.graphql(creditMutation, { variables });
    const result = await creditResponse.json();

    if (
      result?.data?.storeCreditAccountCredit
        ?.storeCreditAccountTransaction
    ) {
      return {
        success: true,
        transaction: result.data.storeCreditAccountCredit.storeCreditAccountTransaction
      };
    } else {
      return {
        success: false,
        error: result?.data?.storeCreditAccountCredit?.userErrors?.[0]?.message || "Failed to issue store credit"
      };
    }
  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
}

export async function processDirectRefund(
  admin: AdminApiContext,
  orderId: string,
  amount: number,
  reason: string,
  notify: boolean = true
) {
  try {

    // Ensure orderId is in GID format
    const orderGID = orderId.startsWith('gid://') ? orderId : `gid://shopify/Order/${orderId}`;

    // Fetch original order to get payment transaction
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
            amountSet {
              shopMoney {
                amount
                currencyCode
              }
            }
          }
        }
      }
    `;

    const orderResponse = await admin.graphql(orderQuery, {
      variables: { id: orderGID }  // Fixed: parameter name should match query ($id)
    });
    const orderResult = await orderResponse.json();

    if (!orderResult.data?.order) {
      throw new Error('Order not found');
    }

    const order = orderResult.data.order;
    const orderCurrency = order.currencyCode || 'USD';


    // Find the original successful payment transaction
    // Accept either SALE (direct payment) or CAPTURE (authorized then captured)
    const originalTransaction = order.transactions?.find(
      (t: any) => (t.kind === 'SALE' || t.kind === 'CAPTURE') && t.status === 'SUCCESS'
    );

    if (!originalTransaction) {
      throw new Error('No successful payment transaction found to refund against');
    }


    const refundCurrency = originalTransaction.amountSet?.shopMoney?.currencyCode || orderCurrency;

    // Create refund
    const refundMutation = `#graphql
      mutation refundCreate($input: RefundInput!) {
        refundCreate(input: $input) {
          refund {
            id
            totalRefundedSet {
              presentmentMoney {
                amount
                currencyCode
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const refundInput = {
      orderId: orderGID,
      notify: notify,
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

    const refundResponse = await admin.graphql(refundMutation, {
      variables: { input: refundInput }
    });

    const refundResult = await refundResponse.json();

    if (refundResult.data?.refundCreate?.userErrors?.length > 0) {
      throw new Error(`Refund failed: ${refundResult.data.refundCreate.userErrors[0].message}`);
    }


    return {
      success: true,
      refund: refundResult.data?.refundCreate?.refund
    };
  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
}


/**
 * Get the next available subscription_code for a shop
 * Starts at 10001 and increments per shop (similar to subscribe_code pattern)
 */
export async function getNextSubscriptionCode(shop: string): Promise<number> {
  const result = await db
    .select({ maxCode: subscriptionDetailsTable.subscriptionCode })
    .from(subscriptionDetailsTable)
    .where(eq(subscriptionDetailsTable.shop, shop))
    .orderBy(desc(subscriptionDetailsTable.subscriptionCode))
    .limit(1);

  if (result.length === 0 || !result[0].maxCode) {
    return 10001;
  }

  // Parse the varchar to number, increment, return
  const currentMax = parseInt(result[0].maxCode, 10);
  if (isNaN(currentMax)) {
    return 10001;
  }

  return currentMax + 1;
}

/**
 * Get the next available bundle_code for bundle_details table
 * Starts at 10001 and increments per shop (similar to subscription_code pattern)
 */
export async function getNextBundleDetailsCode(shop: string): Promise<number> {
  const result = await db
    .select({ maxCode: bundleDetailsTable.bundleCode })
    .from(bundleDetailsTable)
    .where(eq(bundleDetailsTable.shop, shop))
    .orderBy(desc(bundleDetailsTable.bundleCode))
    .limit(1);

  if (result.length === 0 || !result[0].maxCode) {
    return 10001;
  }

  // Parse the varchar to number, increment, return
  const currentMax = parseInt(result[0].maxCode, 10);
  if (isNaN(currentMax)) {
    return 10001;
  }

  return currentMax + 1;
}

interface ProductIdentifierInput {
  handle?: string;
  id?: string;
}

export async function checkProduct(
  admin: AdminApiContext,
  identifier: ProductIdentifierInput,
) {
  const response = await admin.graphql(checkProductQuery, {
    variables: { identifier },
  });

  const json = await response.json();
  return json.data?.product;
}

const checkProductQuery = `#graphql
  query ($identifier: ProductIdentifierInput!) {
    product: productByIdentifier(identifier: $identifier) {
      id
      handle
      title
    }
  }
`;

// ========== SHOP-LEVEL METAFIELDS FOR DUMMY PRODUCT & VARIANT ==========

// 1. GET SHOP METAFIELD FOR DUMMY PRODUCT ID
export async function getShopDummyProductMetafield(
  admin: AdminApiContext,
) {
  const response = await admin.graphql(getShopMetafieldQuery, {
    variables: {
      key: "dummy_product_id",
      namespace: "$app:subscribed",
    },
  });

  const json = await response.json();
  return json.data?.shop?.metafield;
}

// 2. GET SHOP METAFIELD FOR DUMMY VARIANT ID
export async function getShopDummyVariantMetafield(
  admin: AdminApiContext,
) {
  const response = await admin.graphql(getShopMetafieldQuery, {
    variables: {
      key: "dummy_variant_id",
      namespace: "$app:subscribed",
    },
  });

  const json = await response.json();
  return json.data?.shop?.metafield;
}

const getShopMetafieldQuery = `#graphql
query getShopMetafield($key: String!, $namespace: String!) {
  shop {
    metafield(key: $key, namespace: $namespace) {
      id
      value
      createdAt
      updatedAt
    }
  }
}
`;

// 3. CREATE SHOP METAFIELD DEFINITION FOR DUMMY PRODUCT ID
export async function createShopDummyProductMetafieldDefinition(
  admin: AdminApiContext,
) {
  const response = await admin.graphql(createShopMetafieldDefinitionMutation, {
    variables: {
      definition: {
        key: "dummy_product_id",
        name: "Subscription Dummy Product ID",
        namespace: "$app:subscribed",
        ownerType: "SHOP",
        type: "single_line_text_field",
        description:
          "Stores the product ID of the 'Payment For' product for subscription management",
        access: {
          admin: "MERCHANT_READ", // Only your app can read/write
          storefront: "PUBLIC_READ", // Storefront can read
        },
      },
    },
  });

  const json = await response.json();
  return json.data?.metafieldDefinitionCreate?.createdDefinition;
}

// 4. CREATE SHOP METAFIELD DEFINITION FOR DUMMY VARIANT ID
export async function createShopDummyVariantMetafieldDefinition(
  admin: AdminApiContext,
) {
  const response = await admin.graphql(createShopMetafieldDefinitionMutation, {
    variables: {
      definition: {
        key: "dummy_variant_id",
        name: "Subscription Dummy Variant ID",
        namespace: "$app:subscribed",
        ownerType: "SHOP",
        type: "single_line_text_field",
        description:
          "Stores the default variant ID of the 'Payment For' product for subscription management",
        access: {
          admin: "MERCHANT_READ", // Only your app can read/write
          storefront: "PUBLIC_READ", // Storefront can read
        },
      },
    },
  });

  const json = await response.json();
  return json.data?.metafieldDefinitionCreate?.createdDefinition;
}

// DEPRECATED: Order Edits product consolidated into Payment For product
// // 4b. CREATE SHOP METAFIELD DEFINITION FOR ORDER EDITS PRODUCT ID
// export async function createShopOrderEditsProductMetafieldDefinition(
//   admin: AdminApiContext,
// ) {
//   const response = await admin.graphql(createShopMetafieldDefinitionMutation, {
//     variables: {
//       definition: {
//         key: "order_edits_product_id",
//         name: "Order Edits Product ID",
//         namespace: "$app:subscribed",
//         ownerType: "SHOP",
//         type: "single_line_text_field",
//         description:
//           "Stores the product ID of the 'Order Edits' product for subscription order modifications",
//         access: {
//           admin: "MERCHANT_READ",
//           storefront: "PUBLIC_READ",
//         },
//       },
//     },
//   });

//   const json = await response.json();
//   return json.data?.metafieldDefinitionCreate?.createdDefinition;
// }

// // 4c. CREATE SHOP METAFIELD DEFINITION FOR ORDER EDITS VARIANT ID
// export async function createShopOrderEditsVariantMetafieldDefinition(
//   admin: AdminApiContext,
// ) {
//   const response = await admin.graphql(createShopMetafieldDefinitionMutation, {
//     variables: {
//       definition: {
//         key: "order_edits_variant_id",
//         name: "Order Edits Variant ID",
//         namespace: "$app:subscribed",
//         ownerType: "SHOP",
//         type: "single_line_text_field",
//         description:
//           "Stores the default variant ID of the 'Order Edits' product for subscription order modifications",
//         access: {
//           admin: "MERCHANT_READ",
//           storefront: "PUBLIC_READ",
//         },
//       },
//     },
//   });

//   const json = await response.json();
//   return json.data?.metafieldDefinitionCreate?.createdDefinition;
// }

const createShopMetafieldDefinitionMutation = `#graphql
mutation metafieldDefinitionCreate($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) {
    createdDefinition {
      id
      key
      namespace
      name
    }
    userErrors {
      field
      message
    }
  }
}
`;

// 5. SET SHOP METAFIELD WITH DUMMY PRODUCT ID
export async function setShopDummyProductId(
  admin: AdminApiContext,
  productId: string,
) {
  const response = await admin.graphql(setShopMetafieldMutation, {
    variables: {
      metafields: [
        {
          key: "dummy_product_id",
          namespace: "$app:subscribed",
          ownerId: `gid://shopify/Shop/${await getShopId(admin)}`,
          type: "single_line_text_field",
          value: productId,
        },
      ],
    },
  });

  const json = await response.json();
  return json.data?.metafieldsSet?.metafields?.[0];
}

// 6. SET SHOP METAFIELD WITH DUMMY VARIANT ID
export async function setShopDummyVariantId(
  admin: AdminApiContext,
  variantId: string,
) {
  const response = await admin.graphql(setShopMetafieldMutation, {
    variables: {
      metafields: [
        {
          key: "dummy_variant_id",
          namespace: "$app:subscribed",
          ownerId: `gid://shopify/Shop/${await getShopId(admin)}`,
          type: "single_line_text_field",
          value: variantId,
        },
      ],
    },
  });

  const json = await response.json();
  return json.data?.metafieldsSet?.metafields?.[0];
}

const setShopMetafieldMutation = `#graphql
mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields {
      id
      key
      namespace
      value
      createdAt
      updatedAt
    }
    userErrors {
      field
      message
      code
    }
  }
}
`;

// 7. GET SHOP ID HELPER
async function getShopId(admin: AdminApiContext) {
  const response = await admin.graphql(`#graphql
    query {
      shop {
        id
      }
    }
  `);

  const json = await response.json();
  return json.data?.shop?.id?.replace("gid://shopify/Shop/", "");
}

// 8. GET DUMMY PRODUCT ID FROM SHOP METAFIELD
export async function getDummyProductId(
  admin: AdminApiContext,
): Promise<string | null> {
  try {
    const metafield = await getShopDummyProductMetafield(admin);
    return metafield?.value || null;
  } catch (error) {
    return null;
  }
}

// 9. GET DUMMY VARIANT ID FROM SHOP METAFIELD
export async function getDummyVariantId(
  admin: AdminApiContext,
): Promise<string | null> {
  try {
    const metafield = await getShopDummyVariantMetafield(admin);
    return metafield?.value || null;
  } catch (error) {
    return null;
  }
}

// 10. ENHANCED CREATE FUTURE DELIVERIES PRODUCT FUNCTION
// Update the existing function - add shop parameter and database sync
export async function createFutureDeliveriesProductWithMetafield(
  admin: AdminApiContext,
  shop: string,
) {
  // Use productSet to upsert the dummy product by handle
  // This single mutation creates OR updates the product with all properties:
  // - Product: title, handle, status, productType, vendor, description
  // - Variant: taxable: false, inventoryItem.requiresShipping: false


  const response = await admin.graphql(
    `#graphql
    mutation UpsertPaymentForProduct($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
      productSet(input: $input, identifier: $identifier, synchronous: true) {
        product {
          id
          title
          handle
          status
          variants(first: 1) {
            nodes {
              id
              title
              price
              taxable
              inventoryItem {
                id
                requiresShipping
              }
            }
          }
        }
        userErrors {
          field
          message
        }
      }
    }`,
    {
      variables: {
        identifier: {
          handle: "payment-for"
        },
        input: {
          title: "Payment For",
          handle: "payment-for",
          status: "UNLISTED",
          productType: "Subscription Management",
          vendor: "Subscription App",
          descriptionHtml: "<p>Internal product for subscription management. Do not modify or delete.</p>",
          productOptions: [
            {
              name: "Title",
              values: [{ name: "Default Title" }]
            }
          ],
          variants: [
            {
              optionValues: [
                { optionName: "Title", name: "Default Title" }
              ],
              price: 0.0,
              taxable: false,
              inventoryItem: {
                requiresShipping: false
              }
            }
          ]
        }
      }
    }
  );

  const json = await response.json();

  if (json.data?.productSet?.userErrors?.length > 0) {
    throw new Error("Failed to upsert Payment For product");
  }

  const product = json.data?.productSet?.product;
  const productId = product?.id;
  const variant = product?.variants?.nodes?.[0];
  const variantId = variant?.id;

  if (!productId || !variantId) {
    throw new Error("Payment For product created but missing IDs");
  }


  // Publish to Online Store sales channel (needed for order edits/PAYG cart links)
  try {
    const publicationsResponse = await admin.graphql(`#graphql
      query {
        publications(first: 10) {
          edges {
            node {
              id
              name
            }
          }
        }
      }
    `);

    const publicationsJson = await publicationsResponse.json();
    const onlineStorePublication = publicationsJson.data?.publications?.edges?.find(
      (edge: { node: { id: string; name: string } }) => edge.node.name === "Online Store"
    );

    if (onlineStorePublication) {
      const publishResponse = await admin.graphql(
        `#graphql
        mutation publishablePublish($id: ID!, $input: [PublicationInput!]!) {
          publishablePublish(id: $id, input: $input) {
            publishable {
              availablePublicationsCount {
                count
              }
            }
            userErrors {
              field
              message
            }
          }
        }`,
        {
          variables: {
            id: productId,
            input: [{ publicationId: onlineStorePublication.node.id }]
          }
        }
      );

      const publishJson = await publishResponse.json();

      if (publishJson.data?.publishablePublish?.userErrors?.length > 0) {
      } else {
      }
    } else {
    }
  } catch (error) {
  }

  // Store product/variant IDs in shop metafields and settings
  try {
    await setShopDummyProductId(admin, productId);
    await setShopDummyVariantId(admin, variantId);
    await syncDummyProductIdsToSettings(shop, productId, variantId);
  } catch (error) {
  }

  return {
    productId,
    variantId,
    product,
    variant,
    created: true, // productSet is idempotent - treat as created/updated
  };
}

// MIGRATION: Ensure existing Future Items products are published to Online Store
// Uses same logic as Order Edits product publication
export async function ensureFutureItemsPublished(
  admin: AdminApiContext,
  productId: string,
) {
  // Publish to Online Store sales channel (same as Order Edits)
  try {
    const publicationsResponse = await admin.graphql(`#graphql
      query {
        publications(first: 10) {
          edges {
            node {
              id
              name
            }
          }
        }
      }
    `);

    const publicationsJson = await publicationsResponse.json();
    const onlineStorePublication = publicationsJson.data?.publications?.edges?.find(
      (edge: { node: { id: string; name: string } }) => edge.node.name === "Online Store"
    );

    if (onlineStorePublication) {
      const publishResponse = await admin.graphql(
        `#graphql
        mutation publishablePublish($id: ID!, $input: [PublicationInput!]!) {
          publishablePublish(id: $id, input: $input) {
            publishable {
              availablePublicationsCount {
                count
              }
            }
            userErrors {
              field
              message
            }
          }
        }`,
        {
          variables: {
            id: productId,
            input: [{ publicationId: onlineStorePublication.node.id }]
          }
        }
      );

      const publishJson = await publishResponse.json();

      if (publishJson.data?.publishablePublish?.userErrors?.length > 0) {
      } else {
      }
    } else {
    }
  } catch (error) {
  }
}

// MIGRATION: Rename existing "Future Items" or "Future Deliveries" products to "Payment For"
export async function ensurePaymentForProductRenamed(
  admin: AdminApiContext,
  productId: string,
) {
  try {
    // First check current product title
    const queryResponse = await admin.graphql(`#graphql
      query GetProductTitle($id: ID!) {
        product(id: $id) {
          id
          title
          handle
        }
      }
    `, { variables: { id: productId } });

    const queryJson = await queryResponse.json();
    const currentTitle = queryJson.data?.product?.title;
    const currentHandle = queryJson.data?.product?.handle;

    // Check if rename is needed
    if (currentTitle === "Payment For" && currentHandle === "payment-for") {
      return;
    }

    // Only rename if it's one of our old product names
    const oldNames = ["Future Items", "Future Deliveries"];
    const oldHandles = ["future-items", "future-deliveries"];

    if (!oldNames.includes(currentTitle) && !oldHandles.includes(currentHandle)) {
      return;
    }


    // Rename the product
    const updateResponse = await admin.graphql(`#graphql
      mutation UpdateProductTitle($input: ProductInput!) {
        productUpdate(input: $input) {
          product {
            id
            title
            handle
          }
          userErrors {
            field
            message
          }
        }
      }
    `, {
      variables: {
        input: {
          id: productId,
          title: "Payment For",
          handle: "payment-for",
        }
      }
    });

    const updateJson = await updateResponse.json();

    if (updateJson.data?.productUpdate?.userErrors?.length > 0) {
    } else {
    }
  } catch (error) {
  }
}

/**
 * MIGRATION: Ensure dummy product variant has taxable: false and requiresShipping: false
 * This prevents tax and shipping being charged for internal "Payment For" line items
 */
export async function ensureDummyVariantProperties(
  admin: AdminApiContext,
) {
  try {
    // Step 1: Query current taxable and requiresShipping values by handle
    const queryResponse = await admin.graphql(`#graphql
      query GetPaymentForProduct {
        productByHandle(handle: "payment-for") {
          id
          variants(first: 1) {
            nodes {
              id
              taxable
              inventoryItem {
                id
                requiresShipping
              }
            }
          }
        }
      }
    `);

    const queryJson = await queryResponse.json();
    const product = queryJson.data?.productByHandle;

    if (!product) {
      return;
    }

    const variant = product.variants?.nodes?.[0];
    if (!variant) {
      return;
    }

    const needsTaxableUpdate = variant.taxable !== false;
    const needsShippingUpdate = variant.inventoryItem?.requiresShipping !== false;

    // Step 2: Check if already set correctly
    if (!needsTaxableUpdate && !needsShippingUpdate) {
      return;
    }


    // Step 3: Use productSet to update - idempotent upsert by handle
    const response = await admin.graphql(`#graphql
      mutation UpdatePaymentForProduct($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
        productSet(input: $input, identifier: $identifier, synchronous: true) {
          product {
            id
            variants(first: 1) {
              nodes {
                id
                taxable
                inventoryItem {
                  id
                  requiresShipping
                }
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }
    `, {
      variables: {
        identifier: { handle: "payment-for" },
        input: {
          title: "Payment For",
          handle: "payment-for",
          status: "UNLISTED",
          productType: "Subscription Management",
          vendor: "Subscription App",
          descriptionHtml: "<p>Internal product for subscription management. Do not modify or delete.</p>",
          productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
          variants: [{
            optionValues: [{ optionName: "Title", name: "Default Title" }],
            price: 0.0,
            taxable: false,
            inventoryItem: {
              requiresShipping: false
            }
          }]
        }
      }
    });

    const json = await response.json();

    if (json.data?.productSet?.userErrors?.length > 0) {
      return;
    }

    const updatedVariant = json.data?.productSet?.product?.variants?.nodes?.[0];
  } catch (error) {
  }
}

/**
 * MIGRATION: Ensure dummy product status is UNLISTED (hidden from storefront)
 * This prevents customers from seeing/purchasing the internal Payment For product
 */
export async function ensureDummyProductUnlisted(
  admin: AdminApiContext,
) {
  try {
    // Query current product status by handle
    const queryResponse = await admin.graphql(`#graphql
      query GetPaymentForProductStatus {
        productByHandle(handle: "payment-for") {
          id
          status
        }
      }
    `);

    const queryJson = await queryResponse.json();
    const product = queryJson.data?.productByHandle;

    if (!product) {
      return;
    }

    // Check if already UNLISTED
    if (product.status === "UNLISTED") {
      return;
    }


    // Update product status to UNLISTED
    const response = await admin.graphql(`#graphql
      mutation UpdateProductStatus($input: ProductInput!) {
        productUpdate(input: $input) {
          product {
            id
            status
          }
          userErrors {
            field
            message
          }
        }
      }
    `, {
      variables: {
        input: {
          id: product.id,
          status: "UNLISTED"
        }
      }
    });

    const json = await response.json();

    if (json.data?.productUpdate?.userErrors?.length > 0) {
      return;
    }

  } catch (error) {
  }
}

// ========== ORDER EDITS PRODUCT FUNCTIONS ==========
// DEPRECATED: Order Edits product consolidated into Payment For product

// // 1. GET SHOP METAFIELD FOR ORDER EDITS PRODUCT ID
// export async function getShopOrderEditsProductMetafield(
//   admin: AdminApiContext,
// ) {
//   const response = await admin.graphql(getShopMetafieldQuery, {
//     variables: {
//       key: "order_edits_product_id",
//       namespace: "$app:subscribed",
//     },
//   });

//   const json = await response.json();
//   return json.data?.shop?.metafield;
// }

// // 2. GET SHOP METAFIELD FOR ORDER EDITS VARIANT ID
// export async function getShopOrderEditsVariantMetafield(
//   admin: AdminApiContext,
// ) {
//   const response = await admin.graphql(getShopMetafieldQuery, {
//     variables: {
//       key: "order_edits_variant_id",
//       namespace: "$app:subscribed",
//     },
//   });

//   const json = await response.json();
//   return json.data?.shop?.metafield;
// }

// // 3. SET SHOP METAFIELD WITH ORDER EDITS PRODUCT ID
// export async function setShopOrderEditsProductId(
//   admin: AdminApiContext,
//   productId: string,
// ) {
//   const response = await admin.graphql(setShopMetafieldMutation, {
//     variables: {
//       metafields: [
//         {
//           key: "order_edits_product_id",
//           namespace: "$app:subscribed",
//           ownerId: `gid://shopify/Shop/${await getShopId(admin)}`,
//           type: "single_line_text_field",
//           value: productId,
//         },
//       ],
//     },
//   });

//   const json = await response.json();
//   return json.data?.metafieldsSet?.metafields?.[0];
// }

// // 4. SET SHOP METAFIELD WITH ORDER EDITS VARIANT ID
// export async function setShopOrderEditsVariantId(
//   admin: AdminApiContext,
//   variantId: string,
// ) {
//   const response = await admin.graphql(setShopMetafieldMutation, {
//     variables: {
//       metafields: [
//         {
//           key: "order_edits_variant_id",
//           namespace: "$app:subscribed",
//           ownerId: `gid://shopify/Shop/${await getShopId(admin)}`,
//           type: "single_line_text_field",
//           value: variantId,
//         },
//       ],
//     },
//   });

//   const json = await response.json();
//   return json.data?.metafieldsSet?.metafields?.[0];
// }

// // 5. GET ORDER EDITS PRODUCT ID FROM SHOP METAFIELD
// export async function getOrderEditsProductId(
//   admin: AdminApiContext,
// ): Promise<string | null> {
//   try {
//     const metafield = await getShopOrderEditsProductMetafield(admin);
//     return metafield?.value || null;
//   } catch (error) {
//     console.error("Error getting order edits product ID from shop metafield:", error);
//     return null;
//   }
// }

// // 6. GET ORDER EDITS VARIANT ID FROM SHOP METAFIELD
// export async function getOrderEditsVariantId(
//   admin: AdminApiContext,
// ): Promise<string | null> {
//   try {
//     const metafield = await getShopOrderEditsVariantMetafield(admin);
//     return metafield?.value || null;
//   } catch (error) {
//     console.error("Error getting order edits variant ID from shop metafield:", error);
//     return null;
//   }
// }

// // 7. CREATE ORDER EDITS PRODUCT WITH METAFIELD
// export async function createOrderEditsProductWithMetafield(
//   admin: AdminApiContext,
//   shop: string,
// ) {
//   // First check if we already have order edits product and variant IDs stored
//   const existingProductId = await getOrderEditsProductId(admin);
//   const existingVariantId = await getOrderEditsVariantId(admin);

//   if (existingProductId && existingVariantId) {
//     // Verify both the product and variant still exist
//     try {
//       const variantResponse = await admin.graphql(
//         `#graphql
//         query getVariantAndProduct($variantId: ID!, $productId: ID!) {
//           productVariant(id: $variantId) {
//             id
//             title
//             price
//             product {
//               id
//               title
//               handle
//               status
//             }
//           }
//           product(id: $productId) {
//             id
//             title
//             handle
//             status
//           }
//         }
//       `,
//         {
//           variables: {
//             variantId: existingVariantId,
//             productId: existingProductId,
//           },
//         },
//       );

//       const variantJson = await variantResponse.json();
//       const variant = variantJson.data?.productVariant;
//       const product = variantJson.data?.product;

//       if (variant && product && variant.product.id === product.id) {
//         console.log("✅ Using existing order edits product and variant:");
//         console.log(`   Product: ${product.title} (${product.id})`);
//         console.log(`   Variant: ${variant.id}`);

//         // Sync existing IDs to settings table for future reference
//         await syncOrderEditsProductIdsToSettings(
//           shop,
//           existingProductId,
//           existingVariantId,
//         );

//         return {
//           productId: existingProductId,
//           variantId: existingVariantId,
//           product: product,
//           variant: variant,
//           created: false,
//         };
//       }
//     } catch (error) {
//       console.warn(
//         "Existing order edits product/variant validation failed, creating new one:",
//         error,
//       );
//     }
//   }

//   // Create the order edits product (UNLISTED = not visible in storefront)
//   const response = await admin.graphql(
//     `#graphql
//     mutation {
//       productCreate(product: {
//         title: "Order Edits",
//         handle: "order-edits",
//         status: UNLISTED,
//         productType: "Subscription Management",
//         vendor: "Subscription App",
//         descriptionHtml: "<p>Internal product for subscription order edits. Do not modify or delete.</p>"
//       }) {
//         product {
//           id
//           title
//           handle
//           status
//           variants(first: 1) {
//             edges {
//               node {
//                 id
//                 title
//                 price
//               }
//             }
//           }
//         }
//         userErrors {
//           field
//           message
//         }
//       }
//     }`,
//   );

//   const json = await response.json();

//   if (json.data?.productCreate?.userErrors?.length > 0) {
//     console.error(
//       "Error creating Order Edits product:",
//       json.data.productCreate.userErrors,
//     );
//     throw new Error("Failed to create Order Edits product");
//   }

//   const product = json.data?.productCreate?.product;
//   const productId = product?.id;
//   const defaultVariant = product?.variants?.edges?.[0]?.node;
//   const variantId = defaultVariant?.id;

//   if (productId && variantId) {
//     // Set variant as non-taxable (taxable is a variant-level property)
//     try {
//       await admin.graphql(
//         `#graphql
//         mutation UpdateVariantTaxable($id: ID!) {
//           productVariantUpdate(input: {
//             id: $id,
//             taxable: false
//           }) {
//             productVariant {
//               id
//               taxable
//             }
//             userErrors {
//               field
//               message
//             }
//           }
//         }`,
//         { variables: { id: variantId } }
//       );
//       console.log("✅ Order Edits variant set as non-taxable");
//     } catch (error) {
//       console.error("Failed to set Order Edits variant as non-taxable:", error);
//     }

//     // Publish to Online Store sales channel
//     try {
//       const publicationsResponse = await admin.graphql(`#graphql
//         query {
//           publications(first: 10) {
//             edges {
//               node {
//                 id
//                 name
//               }
//             }
//           }
//         }
//       `);

//       const publicationsJson = await publicationsResponse.json();
//       const onlineStorePublication = publicationsJson.data?.publications?.edges?.find(
//         edge => edge.node.name === "Online Store"
//       );

//       if (onlineStorePublication) {
//         const publishResponse = await admin.graphql(
//           `#graphql
//           mutation publishablePublish($id: ID!, $input: [PublicationInput!]!) {
//             publishablePublish(id: $id, input: $input) {
//               publishable {
//                 availablePublicationsCount {
//                   count
//                 }
//               }
//               userErrors {
//                 field
//                 message
//               }
//             }
//           }`,
//           {
//             variables: {
//               id: productId,
//               input: [{ publicationId: onlineStorePublication.node.id }]
//             }
//           }
//         );

//         const publishJson = await publishResponse.json();

//         if (publishJson.data?.publishablePublish?.userErrors?.length > 0) {
//           console.error("❌ Failed to publish Order Edits product:", publishJson.data.publishablePublish.userErrors);
//         } else {
//           console.log("✅ Order Edits product published to Online Store");
//         }
//       } else {
//         console.error("❌ Online Store publication not found");
//       }
//     } catch (error) {
//       console.error("Failed to publish order edits product:", error);
//     }

//     // Store BOTH the product ID and variant ID in separate shop metafields
//     try {
//       await setShopOrderEditsProductId(admin, productId);
//       console.log("✅ Order Edits product ID stored in shop metafield:", productId);

//       await setShopOrderEditsVariantId(admin, variantId);
//       console.log("✅ Order Edits variant ID stored in shop metafield:", variantId);

//       // ALSO sync to settings table
//       await syncOrderEditsProductIdsToSettings(shop, productId, variantId);
//     } catch (error) {
//       console.error("Failed to store order edits IDs in shop metafields:", error);
//     }
//   }

//   return {
//     productId: productId,
//     variantId: variantId,
//     product: product,
//     variant: defaultVariant,
//     created: true,
//   };
// }

// // 8. SYNC ORDER EDITS PRODUCT IDs TO SETTINGS TABLE
// export async function syncOrderEditsProductIdsToSettings(
//   shop: string,
//   productId: string,
//   variantId: string,
// ) {
//   try {
//     await createOrUpdateShopSettings(shop, {
//       order_edits_product_id: productId,
//       order_edits_variant_id: variantId,
//     });
//     console.log(
//       `✅ Synced order edits product IDs to settings table for shop: ${shop}`,
//     );
//     console.log(`   Product ID: ${productId}`);
//     console.log(`   Variant ID: ${variantId}`);
//   } catch (error) {
//     console.error("Failed to sync order edits product IDs to settings:", error);
//     // Don't throw - we want the metafield approach to continue working
//   }
// }


export async function getNextPlanOptionCode(shop: string): Promise<number> {
  // Get the highest existing option code FOR THIS SHOP
  const result = await db
    .select({ maxCode: subscribePlanOptionTable.optionCode })
    .from(subscribePlanOptionTable)
    .innerJoin(
      subscribeTable,
      eq(subscribePlanOptionTable.subscribeId, subscribeTable.id),
    )
    .where(eq(subscribeTable.shop, shop))
    .orderBy(desc(subscribePlanOptionTable.optionCode))
    .limit(1);

  if (result.length === 0 || !result[0].maxCode) {
    // No existing codes for this shop, start from 1001
    return 1001;
  }

  // Return next sequential number for this shop
  return result[0].maxCode + 1;
}

/**
 * Get the next available subscribe_code for a shop
 * Similar to bundle_code, starts at 1001 and increments per shop
 */
export async function getNextSubscribeCode(shop: string): Promise<number> {
  const result = await db
    .select({ maxCode: subscribeTable.subscribe_code })
    .from(subscribeTable)
    .where(eq(subscribeTable.shop, shop))
    .orderBy(desc(subscribeTable.subscribe_code))
    .limit(1);

  if (result.length === 0 || !result[0].maxCode) {
    return 1001;
  }

  return result[0].maxCode + 1;
}


// ========== NEW: ENHANCED SHIPPING RATES WITH ZONES AND COUNTRIES ==========

/**
 * Enhanced GraphQL query to fetch delivery profile with zones, countries, and rates
 */
const getShippingRatesWithZonesQuery = `#graphql
  query GetShippingRatesWithZones($id: ID!) {
    deliveryProfile(id: $id) {
      id
      name
      profileLocationGroups {
        locationGroup {
          id
        }
        locationGroupZones(first: 50) {
          edges {
            node {
              zone {
                id
                name
                countries {
                  code {
                    countryCode
                  }
                  name
                  provinces {
                    code
                    name
                  }
                }
              }
              methodDefinitions(first: 20) {
                edges {
                  node {
                    id
                    name
                    description
                    rateProvider {
                      __typename
                      ... on DeliveryRateDefinition {
                        price {
                          amount
                          currencyCode
                        }
                      }
                      ... on DeliveryParticipant {
                        id
                        participantServices {
                          name
                          active
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

/**
 * Fetch delivery profile with zones organized by country
 * Returns structure: { profileId, profileName, zones: [{ zoneName, countries: [], rates: [] }] }
 */
async function getShippingRatesWithZonesForProfile(admin, profileId, activeCountryCodes = []) {
  const response = await admin.graphql(getShippingRatesWithZonesQuery, {
    variables: { id: profileId },
  });

  const json = await response.json();
  const profile = json.data?.deliveryProfile;

  // Log raw API response structure
  const locationGroups = profile?.profileLocationGroups || [];
  locationGroups.forEach((lg, lgIdx) => {
    const zoneEdges = lg.locationGroupZones?.edges || [];
    zoneEdges.forEach((ze, zeIdx) => {
      const z = ze.node?.zone;
      const rawCountries = z?.countries || [];
      const methods = ze.node?.methodDefinitions?.edges || [];
    });
  });

  if (!profile) {
    return {
      profileId,
      profileName: 'Unknown',
      zones: [],
    };
  }

  const zones = [];

  // Process each location group
  profile.profileLocationGroups?.forEach((locationGroup) => {
    locationGroup.locationGroupZones?.edges?.forEach((zoneEdge) => {
      const zoneNode = zoneEdge.node;
      const zone = zoneNode.zone;

      if (!zone) return;

      // Extract countries with provinces
      const allCountries = zone.countries?.map(c => ({
        code: c.code?.countryCode,
        name: c.name,
        provinces: c.provinces?.map(p => ({
          code: p.code,
          name: p.name,
        })) || [],
      })) || [];

      // Filter by active countries if provided
      const countries = activeCountryCodes.length > 0
        ? allCountries.filter(c => activeCountryCodes.includes(c.code))
        : allCountries;

      // Skip zones with no active countries
      if (countries.length === 0 && activeCountryCodes.length > 0) {
        return;
      }

      // Extract shipping rates
      const rates = zoneNode.methodDefinitions?.edges?.map((edge) => {
        const method = edge.node;
        const rateProvider = method.rateProvider;
        const isCarrierCalculated = rateProvider?.__typename === "DeliveryParticipant";

        return {
          id: method.id,
          name: method.name,
          description: method.description,
          price: isCarrierCalculated
            ? "Carrier Calculated"
            : rateProvider?.price
              ? `${rateProvider.price.amount} ${rateProvider.price.currencyCode}`
              : "N/A",
          priceAmount: rateProvider?.price?.amount || null,
          priceCurrency: rateProvider?.price?.currencyCode || null,
          priceType: rateProvider?.__typename || "unknown",
          isCarrierCalculated,
          rawPrice: rateProvider?.price || null,
        };
      }) || [];

      zones.push({
        zoneId: zone.id,
        zoneName: zone.name,
        countries,
        countryCodes: countries.map(c => c.code),
        rates,
      });
    });
  });


  return {
    profileId: profile.id,
    profileName: profile.name,
    zones,
  };
}

// ========== DELIVERY PROFILE MANAGEMENT ==========
// COMMENTED OUT: Delivery profile management removed from setup flow

// export async function getSubscriptionDeliveryProfile(
//   admin: AdminApiContext,
// ) {
//   const response = await admin.graphql(`#graphql
//     query {
//       deliveryProfiles(first: 50) {
//         edges {
//           node {
//             id
//             name
//             default
//           }
//         }
//       }
//     }
//   `);
//
//   const json = await response.json();
//   const profiles = json.data?.deliveryProfiles?.edges || [];
//
//   console.log(`📋 Found ${profiles.length} delivery profiles:`);
//   profiles.forEach((profile) => {
//     console.log(
//       `   - ${profile.node.name} (Default: ${profile.node.default}) - ID: ${profile.node.id}`,
//     );
//   });
//
//   const subscriptionProfile = profiles.find(
//     (edge) => edge.node.name === "Subscription Products Profile",
//   );
//
//   return subscriptionProfile?.node || null;
// }
//
// export async function getShopLocations(
//   admin: AdminApiContext,
// ) {
//   const response = await admin.graphql(`#graphql
//     query getLocations {
//       locations(first: 10) {
//         nodes {
//           id
//           name
//           address {
//             city
//             country
//           }
//         }
//       }
//     }
//   `);
//
//   const json = await response.json();
//   const locations = json.data?.locations?.nodes || [];
//
//   console.log(`🏪 Found ${locations.length} shop locations:`);
//   locations.forEach((loc) => {
//     console.log(
//       `   - ${loc.name} (${loc.address?.city}, ${loc.address?.country}) - ID: ${loc.id}`,
//     );
//   });
//
//   return locations;
// }
//
// /**
//  * Create a delivery profile WITHOUT carrier service mapping.
//  * Called by auto-setup. Carrier is mapped separately.
//  */
// export async function createDeliveryProfileWithoutCarrier(
//   admin: AdminApiContext,
//   variantIds: string[],
//   shop: string,
// ) {
//   // Get all shop locations dynamically
//   const locations = await getShopLocations(admin);
//   if (locations.length === 0) {
//     console.error("❌ No locations found for delivery profile creation");
//     return null;
//   }
//
//   // Get active country codes from settings
//   const activeCountryCodes = await getActiveCountryCodes(shop);
//   if (activeCountryCodes.length === 0) {
//     console.error("❌ No active country codes found - cannot create shipping zone");
//     return null;
//   }
//
//   const locationIds = locations.map((loc) => loc.id);
//   console.log("📍 Using location IDs:", locationIds);
//   console.log("📦 Variants to associate:", variantIds);
//
//   // Create zone WITHOUT carrier service (no methodDefinitionsToCreate)
//   const zonesToCreate = [{
//     name: "Shipping Zone",
//     countries: activeCountryCodes.map(code => ({
//       code: code,
//       includeAllProvinces: true,
//     })),
//     // NO methodDefinitionsToCreate - carrier will be added separately
//   }];
//
//   console.log(`📍 Creating 1 combined zone with ${activeCountryCodes.length} countries (no carrier)`);
//
//   const response = await admin.graphql(
//     `#graphql
//     mutation createDeliveryProfile($profile: DeliveryProfileInput!) {
//       deliveryProfileCreate(profile: $profile) {
//         profile {
//           id
//           name
//           default
//           profileLocationGroups {
//             locationGroup {
//               id
//             }
//             locationGroupZones(first: 20) {
//               edges {
//                 node {
//                   zone {
//                     id
//                     name
//                   }
//                 }
//               }
//             }
//           }
//         }
//         userErrors {
//           field
//           message
//         }
//       }
//     }
//   `,
//     {
//       variables: {
//         profile: {
//           name: "Subscription Products Profile",
//           locationGroupsToCreate: [
//             {
//               locationsToAdd: locationIds,
//               zonesToCreate: zonesToCreate,
//             },
//           ],
//           variantsToAssociate: variantIds,
//         },
//       },
//     },
//   );
//
//   const json = await response.json();
//   console.log("📥 Delivery profile (no carrier) response:", JSON.stringify(json, null, 2));
//
//   if (json.data?.deliveryProfileCreate?.userErrors?.length > 0) {
//     console.error(
//       "❌ Delivery profile creation errors:",
//       json.data.deliveryProfileCreate.userErrors,
//     );
//     return null;
//   }
//
//   console.log(
//     "✅ Delivery profile created (without carrier):",
//     json.data?.deliveryProfileCreate?.profile,
//   );
//   return json.data?.deliveryProfileCreate?.profile;
// }
//
// /**
//  * Create a delivery profile WITH carrier service mapping (original function).
//  * Used when creating profile with carrier in one step.
//  */
// export async function createSubscriptionDeliveryProfile(
//   admin: AdminApiContext,
//   carrierServiceId: string,
//   variantIds: string[],
//   shop: string,
// ) {
//   // Get all shop locations dynamically
//   const locations = await getShopLocations(admin);
//   if (locations.length === 0) {
//     console.error("❌ No locations found for delivery profile creation");
//     return null;
//   }
//
//   // Get active country codes from settings (populated by fetchAndSaveActiveMarkets)
//   const activeCountryCodes = await getActiveCountryCodes(shop);
//   if (activeCountryCodes.length === 0) {
//     console.error("❌ No active country codes found - cannot create shipping zone");
//     return null;
//   }
//
//   const locationIds = locations.map((loc) => loc.id);
//   console.log("📍 Using location IDs:", locationIds);
//   console.log("🚚 Using carrier service ID:", carrierServiceId);
//   console.log("📦 Variants to associate:", variantIds);
//
//   // Create ONE combined zone with ALL active market countries
//   const zonesToCreate = [{
//     name: "Shipping Zone",
//     countries: activeCountryCodes.map(code => ({
//       code: code,
//       includeAllProvinces: true,
//     })),
//     methodDefinitionsToCreate: [
//       {
//         name: "Subscription Shipping",
//         active: true,
//         participant: {
//           carrierServiceId: carrierServiceId,
//           adaptToNewServices: true,
//         },
//       },
//     ],
//   }];
//
//   console.log(`📍 Creating 1 combined zone with ${activeCountryCodes.length} countries`);
//   console.log(`📋 Countries: ${activeCountryCodes.join(", ")}`);
//
//   const response = await admin.graphql(
//     `#graphql
//     mutation createDeliveryProfile($profile: DeliveryProfileInput!) {
//       deliveryProfileCreate(profile: $profile) {
//         profile {
//           id
//           name
//           default
//           profileLocationGroups {
//             locationGroup {
//               id
//             }
//             locationGroupZones(first: 20) {
//               edges {
//                 node {
//                   zone {
//                     id
//                     name
//                   }
//                   methodDefinitions(first: 10) {
//                     edges {
//                       node {
//                         id
//                         name
//                         active
//                         methodConditions {
//                           field
//                           operator
//                           conditionCriteria
//                         }
//                       }
//                     }
//                   }
//                 }
//               }
//             }
//           }
//         }
//         userErrors {
//           field
//           message
//         }
//       }
//     }
//   `,
//     {
//       variables: {
//         profile: {
//           name: "Subscription Products Profile",
//           locationGroupsToCreate: [
//             {
//               locationsToAdd: locationIds,
//               zonesToCreate: zonesToCreate,
//             },
//           ],
//           variantsToAssociate: variantIds,
//         },
//       },
//     },
//   );
//
//   const json = await response.json();
//   console.log("📥 Full API response:", JSON.stringify(json, null, 2));
//
//   if (json.data?.deliveryProfileCreate?.userErrors?.length > 0) {
//     console.error(
//       "❌ Delivery profile creation errors:",
//       json.data.deliveryProfileCreate.userErrors,
//     );
//     return null;
//   }
//
//   console.log(
//     "✅ Delivery profile created:",
//     json.data?.deliveryProfileCreate?.profile,
//   );
//   return json.data?.deliveryProfileCreate?.profile;
// }
//
// export async function assignDummyProductToSubscriptionProfile(
//   admin: AdminApiContext,
//   profileId: string,
//   dummyProductId: string,
// ) {
//   const dummyVariantId = await getDummyVariantId(admin);
//   if (!dummyVariantId) {
//     console.error("❌ No dummy variant ID found");
//     return null;
//   }
//   const response = await admin.graphql(
//     `#graphql
//     mutation deliveryProfileUpdate($id: ID!, $profile: DeliveryProfileInput!) {
//       deliveryProfileUpdate(id: $id, profile: $profile) {
//         profile {
//           id
//           name
//         }
//         userErrors {
//           field
//           message
//         }
//       }
//     }
//   `,
//     {
//       variables: {
//         id: profileId,
//         profile: {
//           variantsToAssociate: [dummyVariantId],
//         },
//       },
//     },
//   );
//
//   const json = await response.json();
//
//   if (json.data?.deliveryProfileUpdate?.userErrors?.length > 0) {
//     console.error(
//       "❌ Product assignment errors:",
//       json.data.deliveryProfileUpdate.userErrors,
//     );
//     return null;
//   }
//
//   console.log("✅ Dummy product assigned to subscription profile");
//   return json.data?.deliveryProfileUpdate?.profile;
// }

async function ensureMetafieldDatabaseSync(
  admin: AdminApiContext,
  shop: string,
) {
  try {
    // Get IDs from both sources
    const [metafieldProductId, metafieldVariantId] = await Promise.all([
      getDummyProductId(admin),
      getDummyVariantId(admin),
    ]);

    const settings = await getShopSettings(shop);
    const dbProductId = settings?.dummy_product_id;
    const dbVariantId = settings?.dummy_variant_id;

    // Check if sync is needed
    const needsSync =
      metafieldProductId &&
      metafieldVariantId &&
      (!dbProductId ||
        !dbVariantId ||
        dbProductId !== metafieldProductId ||
        dbVariantId !== metafieldVariantId);

    if (needsSync) {
      await syncDummyProductIdsToSettings(
        shop,
        metafieldProductId,
        metafieldVariantId,
      );
      return {
        synced: true,
        productId: metafieldProductId,
        variantId: metafieldVariantId,
      };
    }

    return {
      synced: false,
      productId: metafieldProductId,
      variantId: metafieldVariantId,
    };
  } catch (error) {
    return { synced: false, error: error.message };
  }
}

// ========== COMPREHENSIVE SETUP FUNCTION ==========
// Enhanced version of ensureSubscriptionShippingSetup with validation

export async function ensureSubscriptionShippingSetup(
  admin: AdminApiContext,
  shop: string,
) {

  const setupResults = {
    success: false,
    cartTransform: null,
    dummyProduct: null,
    metafieldDefinitions: null,
    errors: [],
  };

  try {
    // TEMPORARILY DISABLED: Metafield definitions are now managed via shopify.app.toml
    // TODO: Remove this commented code once TOML-based definitions are confirmed working
    setupResults.metafieldDefinitions = true; // Mark as done since TOML handles it
    /*
    console.log("📋 Setting up metafield definitions...");
    try {
      const [metafield, productMetafield, variantMetafield, orderEditsProductMetafield, orderEditsVariantMetafield, purchaseOptionsMetafield] = await Promise.all([
        getMetafield(admin),
        getShopDummyProductMetafield(admin),
        getShopDummyVariantMetafield(admin),
        getShopOrderEditsProductMetafield(admin),
        getShopOrderEditsVariantMetafield(admin),
        getPurchaseOptionsMetafieldDefinition(admin),
      ]);

      const creationPromises = [];
      if (!metafield) creationPromises.push(createMetafield(admin));
      if (!productMetafield)
        creationPromises.push(createShopDummyProductMetafieldDefinition(admin));
      if (!variantMetafield)
        creationPromises.push(createShopDummyVariantMetafieldDefinition(admin));
      if (!orderEditsProductMetafield)
        creationPromises.push(createShopOrderEditsProductMetafieldDefinition(admin));
      if (!orderEditsVariantMetafield)
        creationPromises.push(createShopOrderEditsVariantMetafieldDefinition(admin));
      if (!purchaseOptionsMetafield)
        creationPromises.push(createPurchaseOptionsMetafieldDefinition(admin));

      if (creationPromises.length > 0) {
        await Promise.all(creationPromises);
        console.log("✅ Metafield definitions created");
      } else {
        console.log("✅ Metafield definitions already exist");
      }
      setupResults.metafieldDefinitions = true;
    } catch (error) {
      console.error("⚠️ Metafield setup warning:", error);
      setupResults.errors.push(`Metafield setup: ${error.message}`);
    }
    */

    // 2. ✅ ENHANCED: Dummy product with validation

    // First check if metafields exist and need database sync
    const syncResult = await ensureMetafieldDatabaseSync(admin, shop);

    if (syncResult.productId && syncResult.variantId) {
      // ✅ NEW: Validate that the products actually exist
      const productExists = await verifyDummyProductExists(
        admin,
        syncResult.productId,
        syncResult.variantId
      );

      if (productExists) {
        // Products exist and are valid
        setupResults.dummyProduct = {
          productId: syncResult.productId,
          variantId: syncResult.variantId,
          created: false,
          synced: syncResult.synced,
          validated: true, // ✅ NEW: Mark as validated
        };

        // ✅ MIGRATION: Ensure Payment For product is published, renamed, and has correct variant properties
        try {
          await ensureFutureItemsPublished(admin, syncResult.productId);
          await ensurePaymentForProductRenamed(admin, syncResult.productId);
          await ensureDummyVariantProperties(admin);
          await ensureDummyProductUnlisted(admin);
        } catch (publishError) {
        }
      } else {
        // ✅ NEW: Products were deleted - clean up and recreate
        
        // Clear invalid references
        try {
          await Promise.all([
            setShopDummyProductId(admin, ""),
            setShopDummyVariantId(admin, "")
          ]);
          await syncDummyProductIdsToSettings(shop, null, null);
        } catch (cleanupError) {
        }

        // Create new dummy product
        const dummyResult = await createFutureDeliveriesProductWithMetafield(admin, shop);
        setupResults.dummyProduct = {
          ...dummyResult,
          validated: true,
          recreated: true, // ✅ NEW: Mark as recreated
        };
      }
    } else {
      // No existing IDs - create new dummy product
      const dummyResult = await createFutureDeliveriesProductWithMetafield(admin, shop);
      setupResults.dummyProduct = {
        ...dummyResult,
        validated: true, // ✅ NEW: Newly created products are inherently validated
      };
    }

    // DEPRECATED: Order Edits product consolidated into Payment For product
    // // 2b. Order Edits product setup
    // console.log("📝 Setting up order edits product...");
    // try {
    //   const orderEditsResult = await createOrderEditsProductWithMetafield(admin, shop);
    //   setupResults.orderEditsProduct = {
    //     ...orderEditsResult,
    //     validated: true,
    //   };
    //   console.log(
    //     `✅ Order Edits product: ${orderEditsResult.created ? "created" : "verified"} (${orderEditsResult.productId})`
    //   );
    // } catch (error) {
    //   console.error("⚠️ Order Edits product setup warning:", error);
    //   setupResults.errors.push(`Order Edits product: ${error.message}`);
    // }

    // 3. Cart transform - check and auto-activate
    // (Carrier service removed - shipping now pre-calculated via draftOrderCalculate)
    const cartTransformFunction = await getCartTransformFunction(admin);
    if (!cartTransformFunction) {
      const errorMsg =
        "Cart transform function not found - run 'shopify app deploy' to deploy the function";
      setupResults.errors.push(errorMsg);
    } else {
      const cartTransformStatus = await checkCartTransformStatus(admin);
      if (cartTransformStatus.isActive) {
        setupResults.cartTransform = { id: "existing", isActive: true };
      } else {
        const activationResult = await activateCartTransform(
          admin,
          cartTransformFunction.id
        );
        if (activationResult.success) {
          setupResults.cartTransform = activationResult.cartTransform;
        } else {
          const errorMsg = `Cart transform activation failed: ${activationResult.error}`;
          setupResults.errors.push(errorMsg);
        }
      }
    }

    // ✅ ENHANCED: Determine success with validation check
    // (Carrier service removed - only dummyProduct and cartTransform needed)
    const automaticSetupComplete = !!(
      setupResults.dummyProduct &&
      setupResults.dummyProduct.validated && // ✅ Must be validated
      setupResults.cartTransform
    );

    setupResults.success = automaticSetupComplete;

    if (setupResults.success) {
      
      // ✅ NEW: Log validation summary
      if (setupResults.dummyProduct.recreated) {
      } else if (setupResults.dummyProduct.created) {
      } else {
      }
    } else {
      if (setupResults.errors.length > 0) {
      }
    }

    return setupResults;
  } catch (error) {
    return {
      ...setupResults,
      success: false,
      error: error.message,
      errors: [...setupResults.errors, error.message],
    };
  }
}

// ========== SETTINGS TABLE HELPERS ==========

export async function getShopSettings(shop: string) {
  try {
    const [settings] = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    return settings || null;
  } catch (error) {
    return null;
  }
}

export async function createOrUpdateShopSettings(
  shop: string,
  updates: Partial<typeof settingsTable.$inferInsert>,
) {
  try {
    const existingSettings = await getShopSettings(shop);

    if (existingSettings) {
      // Update existing settings
      const [updated] = await db
        .update(settingsTable)
        .set({
          ...updates,
          updatedAt: new Date(),
        })
        .where(eq(settingsTable.shop, shop))
        .returning();

      return updated;
    } else {
      // Create new settings
      const [created] = await db
        .insert(settingsTable)
        .values({
          shop,
          ...updates,
        })
        .returning();

      return created;
    }
  } catch (error) {
    throw error;
  }
}

export async function syncDummyProductIdsToSettings(
  shop: string,
  productId: string,
  variantId: string,
) {
  try {
    await createOrUpdateShopSettings(shop, {
      dummy_product_id: productId,
      dummy_variant_id: variantId,
    });
  } catch (error) {
    // Don't throw - we want the metafield approach to continue working
  }
}

// Fetch active markets (ACTIVE only) from Shopify's Markets API and normalise.
// Returns the shape stored under `shipping_sync` minus the `profiles` key.
async function fetchActiveMarkets(admin: AdminApiContext) {
  const marketsQuery = `#graphql
    query GetActiveAndPrimaryMarkets {
      markets(first: 50) {
        nodes {
          id
          name
          status
          type
          primary
          currencySettings {
            baseCurrency {
              currencyCode
            }
          }
          regions(first: 250) {
            nodes {
              ... on MarketRegionCountry {
                id
                name
                code
              }
            }
          }
        }
      }
    }
  `;

  const response = await admin.graphql(marketsQuery);
  const json = await response.json();
  const markets = json.data?.markets?.nodes || [];

  const activeMarkets = markets
    .filter((market: any) => market.status === "ACTIVE")
    .map((market: any) => ({
      id: market.id,
      name: market.name,
      status: market.status,
      type: market.type,
      primary: market.primary,
      currency: market.currencySettings?.baseCurrency?.currencyCode || "USD",
      regions: market.regions?.nodes?.map((region: any) => ({
        id: region.id,
        name: region.name,
        code: region.code,
      })) || [],
    }));

  const activeCountryCodes = new Set<string>();
  activeMarkets.forEach((market: any) => {
    market.regions.forEach((region: any) => {
      if (region.code) activeCountryCodes.add(region.code);
    });
  });

  return {
    markets: activeMarkets,
    activeCountryCodes: Array.from(activeCountryCodes),
    totalRegions: activeMarkets.reduce((sum: number, m: any) => sum + m.regions.length, 0),
  };
}

// Fetch every delivery profile with its zones + rates, unfiltered by products/countries.
// Reuses the existing profiles-list query and getShippingRatesWithZonesForProfile helper.
export async function getAllShippingProfilesWithZonesAndRates(
  admin: AdminApiContext,
) {
  const profileListResponse = await admin.graphql(`#graphql
    {
      deliveryProfiles(first: 25) {
        edges { node { id name } }
      }
    }
  `);
  const profileListJson = await profileListResponse.json();
  const profileEdges = profileListJson?.data?.deliveryProfiles?.edges || [];

  const profiles = await Promise.all(
    profileEdges.map((edge: any) =>
      getShippingRatesWithZonesForProfile(admin, edge.node.id, []),
    ),
  );

  return profiles;
}

// Refresh the cached `shipping_sync` blob: markets + delivery profiles with zones + rates.
// Fans out the two Shopify round-trips in parallel.
export async function refreshShippingSync(
  admin: AdminApiContext,
  shop: string,
) {
  try {
    const [marketsData, profiles] = await Promise.all([
      fetchActiveMarkets(admin),
      getAllShippingProfilesWithZonesAndRates(admin),
    ]);

    const payload = { ...marketsData, profiles };

    await createOrUpdateShopSettings(shop, {
      shipping_sync: payload,
      shipping_sync_fetched_at: new Date(),
    });

    return {
      success: true,
      marketsCount: marketsData.markets.length,
      profilesCount: profiles.length,
      activeCountryCodes: marketsData.activeCountryCodes,
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message,
    };
  }
}

// Get active country codes from the cached shipping_sync blob.
export async function getActiveCountryCodes(shop: string): Promise<string[]> {
  try {
    const settings = await getShopSettings(shop);
    const sync = (settings as any)?.shipping_sync;
    if (!sync) return [];
    return sync.activeCountryCodes || [];
  } catch (error) {
    return []; // Fail open - return empty array to not break shipping
  }
}

// Dedupe countries+provinces across every profile's zones from the cached
// shipping_sync blob. Used when snapshotting shipping_zones onto a plan metaobject.
function dedupeCountriesFromProfiles(profiles: any[]): Array<{
  code: string;
  name: string;
  provinces: Array<{ code: string; name: string }>;
}> {
  const countryMap = new Map<string, { code: string; name: string; provinces: Map<string, { code: string; name: string }> }>();
  for (const profile of profiles ?? []) {
    for (const zone of profile.zones ?? []) {
      for (const country of zone.countries ?? []) {
        if (!country.code) continue;
        if (!countryMap.has(country.code)) {
          countryMap.set(country.code, {
            code: country.code,
            name: country.name || country.code,
            provinces: new Map(),
          });
        }
        const entry = countryMap.get(country.code)!;
        for (const province of country.provinces ?? []) {
          if (province.code && !entry.provinces.has(province.code)) {
            entry.provinces.set(province.code, {
              code: province.code,
              name: province.name || province.code,
            });
          }
        }
      }
    }
  }
  return Array.from(countryMap.values()).map((c) => ({
    code: c.code,
    name: c.name,
    provinces: Array.from(c.provinces.values()),
  }));
}

// Resolve the effective shipping configuration for a plan at save time.
// - mode: plan's shipping_type override or shop default_mode, guarded against garbage.
// - countries: deduped from shop shipping_sync profiles, regardless of mode. Free
//   plans need this too — the widget renders a country/province form for the
//   tax estimate (draftOrderCalculate is jurisdiction-aware even when shipping
//   is $0). Without it the widget falls back to a hardcoded US-first list.
// - staticRates: shop static_rates merged with plan-level price overrides; empty unless static.
//
// This is the single source of truth for what gets written to the plan metaobject.
export function resolveEffectivePlanShipping(
  plan: { shipping_type?: string | null; shipping_static_overrides?: any } | null | undefined,
  shopConfig: { default_mode?: string; static_rates?: any[] } | null | undefined,
  shopShippingSync: { profiles?: any[] } | null | undefined,
): {
  mode: "sync" | "static" | "free";
  countries: Array<{ code: string; name: string; provinces: Array<{ code: string; name: string }> }>;
  staticRates: Array<{ id: string; name: string; price: number; conditions: any }>;
} {
  // Sync mode is removed. Any legacy "sync" (a stale plan override or shop
  // default that predates the removal) is coerced to "static" here — the single
  // point all modes are computed — so it picks up the shop static rate library
  // instead of resolving to a mode the storefront widget no longer handles.
  const shopDefault: "sync" | "static" | "free" =
    shopConfig?.default_mode === "free" ? "free" : "static";
  const planOverride = plan?.shipping_type;
  const mode: "sync" | "static" | "free" =
    planOverride === "free"
      ? "free"
      : planOverride === "static" || planOverride === "sync"
        ? "static"
        : shopDefault;

  const countries = dedupeCountriesFromProfiles(shopShippingSync?.profiles ?? []);

  const shopRates = Array.isArray(shopConfig?.static_rates) ? shopConfig.static_rates : [];
  const overrides = (plan?.shipping_static_overrides ?? {}) as Record<
    string,
    { price?: number; conditions?: any }
  >;
  const staticRates =
    mode === "static"
      ? shopRates.map((r: any) => {
          const ov = overrides[r.id];
          return {
            id: r.id,
            name: r.name,
            price: ov?.price ?? r.price,
            // Plan-level conditions (region / zip / value) fully replace the shop
            // rate's conditions when present; otherwise inherit the shop conditions.
            conditions: ov?.conditions ?? r.conditions ?? {},
          };
        })
      : [];

  return { mode, countries, staticRates };
}

// ===== BRAND SETTINGS =====
// Fetch merchant info from Shopify and save to settings table
export async function fetchAndSaveBrandSettings(
  admin: AdminApiContext,
  shop: string,
) {
  try {

    const merchantQuery = `#graphql
      query GetMerchantInfo {
        shop {
          name
          contactEmail
          myshopifyDomain
          primaryDomain {
            host
          }
          billingAddress {
            address1
            address2
            city
            provinceCode
            zip
            countryCodeV2
          }
        }
      }
    `;

    const response = await admin.graphql(merchantQuery);
    const json = await response.json();
    const shopData = json.data?.shop;

    if (!shopData) {
      throw new Error("No shop data returned from Shopify");
    }

    // Get existing brand settings to preserve user-configured values (logo, color)
    const existingSettings = await getShopSettings(shop);
    const existingBrand = (existingSettings?.brand_settings as Record<string, any>) || {};

    // Build brand settings - merge Shopify data with existing user settings
    const brandSettings = {
      // From Shopify (always update)
      merchant_name: shopData.name || shop.replace('.myshopify.com', ''),
      support_email: shopData.contactEmail || '',
      shop_domain: shopData.primaryDomain?.host || shop,
      merchant_address_line1: shopData.billingAddress?.address1 || '',
      merchant_address_line2: shopData.billingAddress?.address2 || '',
      merchant_city: shopData.billingAddress?.city || '',
      merchant_state: shopData.billingAddress?.provinceCode || '',
      merchant_postcode: shopData.billingAddress?.zip || '',
      merchant_country: shopData.billingAddress?.countryCodeV2 || '',

      // Preserve user-configured values (logo, color) - only update if not set
      brand_logo_url: existingBrand.brand_logo_url || '',
      brand_primary_color: existingBrand.brand_primary_color || '#005bd3',

      // Metadata
      fetched_at: new Date().toISOString(),
    };

    // Save to settings table
    await createOrUpdateShopSettings(shop, {
      brand_settings: brandSettings,
    });


    return {
      success: true,
      brandSettings,
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message,
    };
  }
}

// Get brand settings from database
export async function getBrandSettings(shop: string): Promise<Record<string, any>> {
  const settings = await getShopSettings(shop);
  const brand = (settings?.brand_settings as Record<string, any>) || {};
  const shopName = shop.replace('.myshopify.com', '');

  // Return with defaults for missing values
  return {
    brand_primary_color: brand.brand_primary_color || '#005bd3',
    brand_secondary_color: brand.brand_secondary_color || '#1a1a1a',
    brand_logo_url: brand.brand_logo_url || '',
    merchant_name: brand.merchant_name || shopName,
    merchant_address_line1: brand.merchant_address_line1 || '',
    merchant_address_line2: brand.merchant_address_line2 || '',
    merchant_city: brand.merchant_city || '',
    merchant_state: brand.merchant_state || '',
    merchant_postcode: brand.merchant_postcode || '',
    merchant_country: brand.merchant_country || '',
    support_email: brand.support_email || '',
    shop_name: shopName,
    shop_domain: brand.shop_domain || shop,
  };
}

// Add this to Subscribe.server.ts (uses existing infrastructure)
export async function verifyDummyProductExists(
  admin: AdminApiContext,
  productId: string,
  variantId: string,
): Promise<boolean> {
  try {
    const response = await admin.graphql(
      `#graphql
      query verifyDummyProduct($productId: ID!, $variantId: ID!) {
        product(id: $productId) {
          id
          title
          status
        }
        productVariant(id: $variantId) {
          id
          product {
            id
          }
        }
      }
    `,
      {
        variables: { productId, variantId },
      },
    );

    const json = await response.json();
    const product = json.data?.product;
    const variant = json.data?.productVariant;

    const productExists = product && product.status !== "DELETED";
    const variantExists = variant && variant.product?.id === productId;


    return productExists && variantExists;
  } catch (error) {
    return false;
  }
}

// Enhanced setup status checker using existing functions
// In Subscribe.server.ts - Update the checkSubscriptionSetupStatus function
async function clearInvalidDummyProductMetafields(
  admin: AdminApiContext,
  shop: string
) {
  try {
    
    // Clear both shop metafields
    await Promise.all([
      setShopDummyProductId(admin, ""), // Clear product ID
      setShopDummyVariantId(admin, "")  // Clear variant ID
    ]);
    
    // Also clear from database settings if that function exists
    try {
      await syncDummyProductIdsToSettings(shop, null, null);
    } catch (error) {
    }
    
  } catch (error) {
  }
}
export async function checkSubscriptionSetupStatus(
  admin: AdminApiContext,
  shop: string,
) {
  const status = {
    isComplete: false,
    automaticSetup: {
      dummyProduct: {
        completed: false,
        productId: null,
        variantId: null,
        synced: false,
        exists: false,
        cleaned: false, // ✅ ADD: Track if cleanup was performed
      },
      cartTransform: { completed: false, functionId: null, isActive: false },
    },
    nextAction: null,
  };

  try {
    // ⚡ PHASE 1: Must run first - sync database with Shopify
    const syncResult = await ensureMetafieldDatabaseSync(admin, shop);

    // ⚡ PHASE 2: Get cart transform function
    const cartTransformFunction = await getCartTransformFunction(admin);

    // ⚡ PHASE 3: Verify dummy product + check cart transform status in parallel
    const verificationPromises: Promise<any>[] = [];

    // Add product verification if we have IDs
    let productExistsPromise = null;
    if (syncResult.productId && syncResult.variantId) {
      productExistsPromise = verifyDummyProductExists(
        admin,
        syncResult.productId,
        syncResult.variantId
      );
      verificationPromises.push(productExistsPromise);
    }

    // Add cart transform status check if function exists
    let cartTransformStatusPromise = null;
    if (cartTransformFunction) {
      cartTransformStatusPromise = checkCartTransformStatus(admin);
      verificationPromises.push(cartTransformStatusPromise);
    }

    // Wait for all verifications
    const verificationResults = await Promise.all(verificationPromises);

    // Process product verification result
    let productExists = false;
    if (productExistsPromise) {
      productExists = verificationResults[0];

      if (productExists) {
        status.automaticSetup.dummyProduct.completed = true;
        status.automaticSetup.dummyProduct.productId = syncResult.productId;
        status.automaticSetup.dummyProduct.variantId = syncResult.variantId;
        status.automaticSetup.dummyProduct.synced = true;
        status.automaticSetup.dummyProduct.exists = true;

        // ✅ MIGRATION: Ensure Payment For product is published, renamed, and has correct variant properties
        try {
          await ensureFutureItemsPublished(admin, syncResult.productId);
          await ensurePaymentForProductRenamed(admin, syncResult.productId);
          await ensureDummyVariantProperties(admin);
          await ensureDummyProductUnlisted(admin);
        } catch (publishError) {
        }
      } else {
        await clearInvalidDummyProductMetafields(admin, shop);
        status.automaticSetup.dummyProduct.completed = false;
        status.automaticSetup.dummyProduct.exists = false;
        status.automaticSetup.dummyProduct.cleaned = true;
      }

      if (syncResult.synced) {
      }
    }

    // Process cart transform status result
    if (cartTransformFunction) {
      const cartTransformStatus = cartTransformStatusPromise ? verificationResults[productExistsPromise ? 1 : 0] : null;

      if (cartTransformStatus?.isActive) {
        status.automaticSetup.cartTransform.completed = true;
        status.automaticSetup.cartTransform.functionId = cartTransformFunction.id;
        status.automaticSetup.cartTransform.isActive = true;
      } else {
        const activationResult = await activateCartTransform(admin, cartTransformFunction.id);

        if (activationResult.success) {
          status.automaticSetup.cartTransform.completed = true;
          status.automaticSetup.cartTransform.functionId = cartTransformFunction.id;
          status.automaticSetup.cartTransform.isActive = true;
        } else {
          status.automaticSetup.cartTransform.functionId = cartTransformFunction.id;
          status.automaticSetup.cartTransform.isActive = false;
        }
      }
    }

    // Determine completion - only dummyProduct and cartTransform needed
    // (Carrier service removed - shipping now pre-calculated via draftOrderCalculate)
    status.isComplete =
      status.automaticSetup.dummyProduct.completed &&
      status.automaticSetup.dummyProduct.exists &&
      status.automaticSetup.cartTransform.completed;

    if (!status.isComplete) {
      status.nextAction = "run_auto_setup";
    }

    return status;
  } catch (error) {
    return status;
  }
}

// Add these functions to Subscribe.server.ts

export async function getCartTransformFunction(
  admin: AdminApiContext,
) {
  const response = await admin.graphql(`#graphql
    query GetShopifyFunctions {
      shopifyFunctions(first: 25) {
        nodes {
          app {
            apiKey
            title
          }
          apiType
          title
          id
        }
      }
    }
  `);

  const json = await response.json();
  const functions = json.data?.shopifyFunctions?.nodes || [];

  functions.forEach((func, index) => {
  });

  // Find our app's cart transform function using API key instead of title
  const cartTransformFunction = functions.find(
    (func) =>
      func.app?.apiKey === process.env.SHOPIFY_API_KEY &&
      func.apiType === "cart_transform",
  );

  if (cartTransformFunction) {
  } else {
  }

  return cartTransformFunction;
}

export async function activateCartTransform(
  admin: AdminApiContext,
  functionId: string,
) {
  try {

    const response = await admin.graphql(
      `#graphql
      mutation cartTransformCreate($functionId: String!) {
        cartTransformCreate(functionId: $functionId) {
          cartTransform {
            id
            functionId
          }
          userErrors {
            field
            message
          }
        }
      }
    `,
      {
        variables: { functionId: functionId }, // ✅ FIX: Explicitly pass as functionId: functionId
      },
    );

    const json = await response.json();


    if (json.data?.cartTransformCreate?.userErrors?.length > 0) {
      return {
        success: false,
        errors: json.data.cartTransformCreate.userErrors,
      };
    }

    const cartTransform = json.data?.cartTransformCreate?.cartTransform;
    if (!cartTransform) {
      return {
        success: false,
        error: "No cart transform returned in response",
      };
    }


    return {
      success: true,
      cartTransform,
    };
  } catch (error) {

    return {
      success: false,
      error: error.message || "Failed to activate cart transform",
    };
  }
}
export async function checkCartTransformStatus(
  admin: AdminApiContext,
) {
  try {
    const response = await admin.graphql(`#graphql
      query getCartTransforms {
        cartTransforms(first: 10) {
          nodes {
            id
            functionId
          }
        }
      }
    `);

    const json = await response.json();
    const cartTransforms = json.data?.cartTransforms?.nodes || [];


    return {
      isActive: cartTransforms.length > 0,
      cartTransforms,
      count: cartTransforms.length,
    };
  } catch (error) {
    return {
      isActive: false,
      cartTransforms: [],
      count: 0,
      error: error.message,
    };
  }
}

// ========== CUSTOMER MANAGEMENT FUNCTIONS ==========

/**
 * Creates or updates a customer record using Shopify Customer ID as primary key
 * Updates subscription count automatically
 */
export async function createOrUpdateCustomer(customerData: {
  shopify_customer_id: string;
  shop: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
}) {
  try {

    // Use upsert to handle race conditions (INSERT ... ON CONFLICT DO UPDATE)
    const [customer] = await db
      .insert(customerTable)
      .values({
        shopify_customer_id: customerData.shopify_customer_id,
        shop: customerData.shop,
        first_name: customerData.first_name,
        last_name: customerData.last_name,
        email: customerData.email,
        phone: customerData.phone,
        number_of_subscriptions: 1,
      })
      .onConflictDoUpdate({
        target: customerTable.shopify_customer_id,
        set: {
          shop: sql.raw(`COALESCE(EXCLUDED.shop, customers.shop)`),
          first_name: sql.raw(`COALESCE(EXCLUDED.first_name, customers.first_name)`),
          last_name: sql.raw(`COALESCE(EXCLUDED.last_name, customers.last_name)`),
          email: sql.raw(`COALESCE(EXCLUDED.email, customers.email)`),
          phone: sql.raw(`COALESCE(EXCLUDED.phone, customers.phone)`),
          number_of_subscriptions: sql.raw(`customers.number_of_subscriptions + 1`),
          updated_at: sql.raw(`NOW()`),
        }
      })
      .returning();


    return customer;
  } catch (error) {
    throw error;
  }
}

/**
 * Gets customer details by Shopify customer ID
 */
export async function getCustomerByShopifyId(shopify_customer_id: string) {
  try {
    const [customer] = await db
      .select()
      .from(customerTable)
      .where(eq(customerTable.shopify_customer_id, shopify_customer_id))
      .limit(1);

    return customer || null;
  } catch (error) {
    return null;
  }
}

/**
 * Gets all customers for a shop with their subscription counts
 */
export async function getShopCustomers(shop: string, limit: number = 50, offset: number = 0) {
  try {
    const customers = await db
      .select()
      .from(customerTable)
      .where(eq(customerTable.shop, shop))
      .limit(limit)
      .offset(offset)
      .orderBy(customerTable.created_at);

    return customers;
  } catch (error) {
    return [];
  }
}

/**
 * Extracts shipping address from Shopify order payload
 * Falls back to billing address if shipping address not available (prepaid orders)
 */
export function extractShippingAddressFromOrder(orderPayload: any) {
  // Try shipping address first, fall back to billing address for prepaid orders
  const shippingAddress = orderPayload.shipping_address;
  const billingAddress = orderPayload.billing_address;

  // Use shipping address if available, otherwise use billing address
  const address = shippingAddress || billingAddress;

  if (!address) {
    return {
      shipping_address_line1: null,
      shipping_address_line2: null,
      shipping_city: null,
      shipping_state: null,
      shipping_postal_code: null,
      shipping_country: null,
      shipping_phone: null,
    };
  }

  if (!shippingAddress && billingAddress) {
  }

  return {
    shipping_address_line1: address.address1 || null,
    shipping_address_line2: address.address2 || null,
    shipping_city: address.city || null,
    shipping_state: address.province_code || null,
    shipping_postal_code: address.zip || null,
    shipping_country: address.country_code || null,
    shipping_phone: address.phone || null,
  };
}

/**
 * Extracts customer data from Shopify order payload
 */
export function extractCustomerDataFromOrder(orderPayload: any, shop: string) {
  const customer = orderPayload.customer;


  if (!customer) {
    return null;
  }

  const billing = orderPayload.billing_address;
  const shipping = orderPayload.shipping_address;

  // Contact can land in different fields depending on checkout config, and because
  // our products are non-shippable there's often no shipping address. Take the first
  // present, in priority order, so the canonical customers row gets fully populated.
  const email = customer.email || orderPayload.email || orderPayload.contact_email || null;
  const phone =
    customer.phone || orderPayload.phone || billing?.phone || shipping?.phone || null;

  const extractedData = {
    shopify_customer_id: customer.id?.toString(), // Use Shopify customer ID as primary key
    shop: shop,
    first_name: customer.first_name || null,
    last_name: customer.last_name || null,
    email,
    phone,
  };


  return extractedData;
}

/**
 * Combined function to process customer and shipping data during subscription creation
 * Use this in your webhook processing
 */
export async function processCustomerAndShipping(orderPayload: any, shop: string) {
  try {
    // Extract customer data
    const customerData = extractCustomerDataFromOrder(orderPayload, shop);
    if (!customerData || !customerData.shopify_customer_id) {
      throw new Error("No valid customer data found in order");
    }

    // Create or update customer record
    const customer = await createOrUpdateCustomer(customerData);

    // Extract shipping address
    const shippingAddress = extractShippingAddressFromOrder(orderPayload);


    return {
      customer,
      shippingAddress,
      shopify_customer_id: customer.shopify_customer_id, // For linking to subscription_details
    };
  } catch (error) {
    throw error;
  }
}

// ========== MAGIC LINK FUNCTIONS ==========

/**
 * Send magic link using Supabase
 */
export async function sendCustomerMagicLink(
  email: string, 
  shop: string, 
  shopify_customer_id?: string,
  isProxy?: boolean
) {
  try {

    // Rate limiting check
    if (shopify_customer_id) {
      const customer = await getCustomerByShopifyId(shopify_customer_id);
      if (customer?.last_magic_link_sent) {
        const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
        if (customer.last_magic_link_sent > oneMinuteAgo) {
          return {
            success: false,
            error: "Please wait a minute before requesting another magic link"
          };
        }
      }
    }

    // Send magic link via Supabase
    const { data, error } = await supabase.auth.signInWithOtp({
      email: email,
      options: {
        emailRedirectTo: `${process.env.SHOPIFY_APP_URL}/customer/auth/callback?shop=${shop}&customer_id=${shopify_customer_id || ''}${isProxy ? '&proxy=true' : ''}`,
        data: {
          shop: shop,
          shopify_customer_id: shopify_customer_id || null,
        }
      },
    });

    if (error) {
      return { success: false, error: error.message };
    }

    // Update customer stats
    if (shopify_customer_id) {
      await db.update(customerTable)
        .set({
          last_magic_link_sent: new Date(),
          magic_link_requests_count: sql`${customerTable.magic_link_requests_count} + 1`,
          updated_at: new Date(),
        })
        .where(eq(customerTable.shopify_customer_id, shopify_customer_id));
    }

    return { 
      success: true, 
      message: "Magic link sent! Check your email." 
    };

  } catch (error) {
    return { 
      success: false, 
      error: "Failed to send magic link. Please try again." 
    };
  }
}

/**
 * Handle Supabase authentication and link to your customer system
 */
export async function handleSupabaseAuth(
  supabaseUser: any, 
  shop: string, 
  shopify_customer_id?: string
) {
  try {

    // Find existing customer
    let customer = null;
    
    if (shopify_customer_id && shopify_customer_id !== '') {
      customer = await getCustomerByShopifyId(shopify_customer_id);
    }
    
    if (!customer) {
      // Find by email and shop
      const customers = await db.select()
        .from(customerTable)
        .where(and(
          eq(customerTable.email, supabaseUser.email),
          eq(customerTable.shop, shop)
        ))
        .limit(1);
      customer = customers[0];
    }

    if (!customer) {
      // Create new customer using your existing function
      const guestCustomerId = shopify_customer_id || `guest_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      customer = await createOrUpdateCustomer({
        shopify_customer_id: guestCustomerId,
        shop: shop,
        email: supabaseUser.email,
        first_name: supabaseUser.user_metadata?.firstName || 
                   supabaseUser.email.split('@')[0],
        last_name: supabaseUser.user_metadata?.lastName || 'Customer',
      });
    }

    // Link Supabase user to customer and update login stats
    await db.update(customerTable)
      .set({
        supabase_user_id: supabaseUser.id,
        last_login_at: new Date(),
        is_authenticated: true,
        updated_at: new Date(),
      })
      .where(eq(customerTable.shopify_customer_id, customer.shopify_customer_id));

    return { success: true, customer, supabaseUser };

  } catch (error) {
    return { success: false, error: "Authentication failed" };
  }
}

// Add this function to your Subscribe.server.ts
export async function getCustomerSubscriptions(shopify_customer_id: string, shop: string) {
  try {

    const subscriptions = await db
      .select({
        id: subscriptionDetailsTable.id,
        subscriptionCode: subscriptionDetailsTable.subscriptionCode,
        planId: subscriptionDetailsTable.planId,
        plan_option_code: subscriptionDetailsTable.plan_option_code,
        customer: subscriptionDetailsTable.customer,
        customerEmail: subscriptionDetailsTable.customerEmail,
        details: subscriptionDetailsTable.details,
        planStatus: subscriptionDetailsTable.planStatus,
        parent_order_id: subscriptionDetailsTable.parent_order_id,
        // Get plan info
        planTitle: subscribeTable.title,
        planActive: subscribeTable.active,
        // Get plan option info (frequency and freebies)
        planFreq: subscribePlanOptionTable.planFreq,
        planOptionTitle: subscribePlanOptionTable.title,
        freebies: subscribePlanOptionTable.freebies,
        // Get shipping address
        shipping_address_line1: subscriptionDetailsTable.shipping_address_line1,
        shipping_city: subscriptionDetailsTable.shipping_city,
        shipping_state: subscriptionDetailsTable.shipping_state,
        shipping_postal_code: subscriptionDetailsTable.shipping_postal_code,
        shipping_country: subscriptionDetailsTable.shipping_country,
        // Get cancellation info
        cancellation_requested_at: subscriptionDetailsTable.cancellation_requested_at,
        cancellation_reason: subscriptionDetailsTable.cancellation_reason,
      })
      .from(subscriptionDetailsTable)
      .leftJoin(subscribeTable, eq(subscriptionDetailsTable.planId, subscribeTable.id))
      .leftJoin(subscribePlanOptionTable, and(
        eq(subscriptionDetailsTable.planId, subscribePlanOptionTable.subscribeId),
        eq(subscriptionDetailsTable.plan_option_code, subscribePlanOptionTable.optionCode)
      ))
      .where(
        and(
          eq(subscriptionDetailsTable.shopify_customer_id, shopify_customer_id),
          eq(subscriptionDetailsTable.shop, shop)
        )
      )
      .orderBy(desc(subscriptionDetailsTable.id));

    // Fetch product details from Shopify using GraphQL (including images, variants, pricing)
    const productDataMap = {};
    try {
      // Collect all unique variant IDs from subscription details
      const uniqueVariantIds = new Set();

      subscriptions.forEach(sub => {
        try {
          const details = JSON.parse(sub.details || "[]");
          details.forEach(order => {
            if (order && order.variantId) {
              uniqueVariantIds.add(order.variantId);
            }
          });
        } catch (error) {
        }
      });

      const variantIds = Array.from(uniqueVariantIds);

      if (variantIds.length > 0) {
        // Create authenticated GraphQL client
        const { admin } = await unauthenticated.admin(shop);

        const variantQueries = variantIds.map((variantId, index) => `
          variant${index}: productVariant(id: "${variantId}") {
            id
            title
            price
            compareAtPrice
            selectedOptions {
              name
              value
            }
            product {
              id
              title
              featuredImage {
                url
                altText
              }
            }
          }
        `).join('\n');

        const query = `query GetVariantDetails {
          ${variantQueries}
        }`;

        const response = await admin.graphql(query);
        const data = await response.json();

        // Build product data map with full details
        variantIds.forEach((variantId, index) => {
          const variantData = data.data?.[`variant${index}`];
          if (variantData) {
            productDataMap[variantId] = {
              title: variantData.product?.title || "Product Not Found",
              variantTitle: variantData.title,
              image: variantData.product?.featuredImage?.url || null,
              imageAlt: variantData.product?.featuredImage?.altText || "",
              price: variantData.price || "0",
              compareAtPrice: variantData.compareAtPrice || null,
              selectedOptions: variantData.selectedOptions || []
            };
          }
        });
      }
    } catch (error) {
    }

    // Parse and enhance subscription details
    const enhancedSubscriptions = subscriptions.map(sub => {
      let orderStats = { completed: 0, scheduled: 0, total: 0, nextDelivery: null };

      let productTitle = sub.planTitle || 'Subscription Plan'; // fallback to plan title
      let productData = null;

      try {
        const details = JSON.parse(sub.details || "[]");
        orderStats.total = details.length;
        orderStats.completed = details.filter(order => order && order.status === 1).length;
        orderStats.scheduled = details.filter(order => order && order.status === 0).length;

        // Find next scheduled delivery
        const nextOrder = details
          .filter(order => order && order.status === 0)
          .sort((a, b) => new Date(a.datetime) - new Date(b.datetime))[0];

        if (nextOrder) {
          orderStats.nextDelivery = nextOrder.datetime;
        }

        // Get full product data from the first order's variant ID
        // ✅ NEW: Use details[1] instead of [0] (1-indexed array)
        if (details.length > 1 && details[1]?.variantId) {
          const firstVariantId = details[1].variantId;
          if (productDataMap[firstVariantId]) {
            productData = productDataMap[firstVariantId];
            productTitle = productData.title;
          }
        }
      } catch (error) {
      }

      // Parse frequency from planFreq
      let frequencyText = 'N/A';
      if (sub.planFreq) {
        try {
          const planFreqData = typeof sub.planFreq === 'string' ? JSON.parse(sub.planFreq) : sub.planFreq;
          const freq = planFreqData.freq || planFreqData.frequency || planFreqData.value || 1;
          const unit = (planFreqData.unit || planFreqData.freq_unit || 'month').toLowerCase();

          // Format frequency text
          const unitSingular = unit.replace(/s$/, ''); // Remove 's' if plural
          frequencyText = `Delivers every ${freq} ${freq === 1 ? unitSingular : unit}`;
        } catch (error) {
        }
      }

      // Parse freebies data
      let freebiesData = [];
      if (sub.freebies) {
        try {
          freebiesData = typeof sub.freebies === 'string' ? JSON.parse(sub.freebies) : sub.freebies;
          freebiesData = Array.isArray(freebiesData) ? freebiesData : [];
        } catch (error) {
          freebiesData = [];
        }
      }

      return {
        ...sub,
        orderStats,
        formattedAddress: formatShippingAddress(sub),
        // Use fetched product data
        productTitle: productTitle,
        productImage: productData?.image || null,
        productImageAlt: productData?.imageAlt || "",
        productVariantTitle: productData?.variantTitle || "",
        productPrice: productData?.price || null,
        productCompareAtPrice: productData?.compareAtPrice || null,
        productSelectedOptions: productData?.selectedOptions || [],
        // Frequency text
        frequencyText: frequencyText,
        // Freebies
        freebiesData: freebiesData
      };
    });

    return enhancedSubscriptions;

  } catch (error) {
    return [];
  }
}

// Helper function for formatting address
function formatShippingAddress(subscription: any): string {
  const parts = [
    subscription.shipping_address_line1,
    subscription.shipping_address_line2,
    subscription.shipping_city,
    subscription.shipping_state,
    subscription.shipping_postal_code,
    subscription.shipping_country,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(', ') : 'No address provided';
}


// ========== VARIANT METAFIELD MANAGEMENT HELPERS ==========
// Add these functions to your existing Subscribe.server.ts file

/**
 * Fetch variant metafield data for subscription widget
 */
export async function getVariantSubscriptionData(
  admin: AdminApiContext,
  variantId: string
) {
  try {
    const response = await admin.graphql(`#graphql
      query getVariantSubscriptionData($variantId: ID!) {
        productVariant(id: $variantId) {
          id
          title
          price
          compareAtPrice
          sku
          product {
            id
            title
            handle
          }
          metafields(namespace: "$app:subscribed") {
            key
            value
            type
          }
        }
      }
    `, {
      variables: {
        variantId: `gid://shopify/ProductVariant/${variantId}`
      }
    });

    const json = await response.json();
    
    if (json.errors) {
      return null;
    }

    const variant = json.data?.productVariant;
    if (!variant) return null;

    // Find plans_config metafield
    const plansConfigMetafield = variant.metafields.find(
      (metafield: any) => metafield.key === "plans_config"
    );

    let plansConfig = null;
    if (plansConfigMetafield && plansConfigMetafield.value) {
      try {
        plansConfig = normalizeMetafield(JSON.parse(plansConfigMetafield.value));
      } catch (error) {
      }
    }

    return {
      variant: {
        id: variant.id.replace("gid://shopify/ProductVariant/", ""),
        title: variant.title,
        price: parseFloat(variant.price),
        compareAtPrice: variant.compareAtPrice ? parseFloat(variant.compareAtPrice) : null,
        sku: variant.sku,
        product: {
          id: variant.product.id.replace("gid://shopify/Product/", ""),
          title: variant.product.title,
          handle: variant.product.handle
        }
      },
      plansConfig
    };
  } catch (error) {
    return null;
  }
}

/**
 * Check if variant has active subscription
 */
export async function hasActiveSubscription(
  admin: AdminApiContext,
  variantId: string
): Promise<boolean> {
  try {
    const data = await getVariantSubscriptionData(admin, variantId);
    return data?.plansConfig?.active === true;
  } catch (error) {
    return false;
  }
}

/**
 * Batch update variant metafields for multiple variants
 */
export async function batchUpdateVariantMetafields(
  admin: AdminApiContext,
  updates: Array<{
    variantId: string;
    plansConfig: any;
  }>
) {
  try {
    const allMetafields = updates.map(update => ({
      key: "plans_config",
      namespace: "$app:subscribed",
      ownerId: update.variantId,
      type: "json",
      value: JSON.stringify(update.plansConfig)
    }));

    // Shopify limits metafieldsSet to 25 metafields per call
    const BATCH_SIZE = 25;
    const allResults: any[] = [];

    for (let i = 0; i < allMetafields.length; i += BATCH_SIZE) {
      const metafields = allMetafields.slice(i, i + BATCH_SIZE);
      const response = await admin.graphql(`#graphql
        mutation MetafieldsSet($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields {
              id
              key
              namespace
              value
            }
            userErrors {
              field
              message
              code
            }
          }
        }
      `, {
        variables: { metafields }
      });

      const json = await response.json();

      if (json.data?.metafieldsSet?.userErrors?.length > 0) {
      }

      allResults.push(...(json.data?.metafieldsSet?.metafields || []));
    }

    return allResults;
  } catch (error) {
    throw error;
  }
}

/**
 * Mark setup as complete
 */
export async function markSetupComplete(shop: string) {
  try {
    await createOrUpdateShopSettings(shop, {
      setup_completed_at: new Date(),
      setup_errors: null,
    });
  } catch (error) {
  }
}

// Get individual subscription by ID for customer details page
export async function getSubscriptionById(subscriptionId: string) {
  try {
    
    const subscription = await db
      .select({
        // Subscription details fields (all exist in schema)
        id: subscriptionDetailsTable.id,
        subscriptionCode: subscriptionDetailsTable.subscriptionCode,
        planId: subscriptionDetailsTable.planId,
        customer: subscriptionDetailsTable.customer,
        customerEmail: subscriptionDetailsTable.customerEmail,
        shopifyId: subscriptionDetailsTable.shopify_customer_id,
        shop: subscriptionDetailsTable.shop,
        details: subscriptionDetailsTable.details,
        planStatus: subscriptionDetailsTable.planStatus,
        parent_order_id: subscriptionDetailsTable.parent_order_id,
        // Plan info from subscribeTable
        productTitle: subscribeTable.title,
        planType: subscribeTable.plan_type,
        planActive: subscribeTable.active,
        createdAt: subscribeTable.createdAt, // Use subscribeTable createdAt
        // Shipping address fields (all exist)
        shipping_address_line1: subscriptionDetailsTable.shipping_address_line1,
        shipping_city: subscriptionDetailsTable.shipping_city,
        shipping_state: subscriptionDetailsTable.shipping_state,
        shipping_postal_code: subscriptionDetailsTable.shipping_postal_code,
        shipping_country: subscriptionDetailsTable.shipping_country,
      })
      .from(subscriptionDetailsTable)
      .leftJoin(subscribeTable, eq(subscriptionDetailsTable.planId, subscribeTable.id))
      .where(eq(subscriptionDetailsTable.id, parseInt(subscriptionId)))
      .limit(1);

    if (subscription.length === 0) {
      return null;
    }

    const sub = subscription[0];
    
    // Parse and enhance subscription details
    let orderStats = { completed: 0, scheduled: 0, pending: 0, total: 0, nextDelivery: null };
    let price = 0;
    let quantity = 1;
    
    try {
      const details = JSON.parse(sub.details || "[]");
      // ✅ NEW: Exclude timeline[0] (null) from counts
      orderStats.total = details.length > 0 ? details.length - 1 : 0; // Subtract 1 for null at index 0
      orderStats.completed = details.filter((order, index) => index !== 0 && order?.status === 1).length;
      orderStats.scheduled = details.filter((order, index) => index !== 0 && order?.status === 0).length;
      orderStats.pending = details.filter((order, index) => index !== 0 && (order?.status === 2 || order?.status === 3)).length;
      
      // Extract price and quantity from first order in timeline
      // ✅ NEW: Use details[1] instead of [0] (1-indexed array)
      if (details.length > 1 && details[1]?.price) {
        price = parseFloat(details[1].price);
        quantity = parseInt(details[1].quantity) || 1;
      }
      
      // Find next scheduled delivery
      const nextOrder = details
        .filter(order => order.status === 0)
        .sort((a, b) => new Date(a.datetime) - new Date(b.datetime))[0];
      
      if (nextOrder) {
        orderStats.nextDelivery = nextOrder.datetime;
      }
    } catch (error) {
    }

    // Format address
    const addressParts = [
      sub.shipping_address_line1,
      sub.shipping_city,
      sub.shipping_state,
      sub.shipping_postal_code,
      sub.shipping_country
    ].filter(Boolean);
    
    const formattedAddress = addressParts.length > 0 
      ? addressParts.join(', ')
      : 'No address provided';

    return {
      ...sub,
      price,
      quantity,
      orderStats,
      formattedAddress,
    };

  } catch (error) {
    throw error;
  }
}

// Get subscription orders/timeline for customer details page
export async function getSubscriptionOrders(subscriptionId: string) {
  try {
    
    // Get the subscription details to parse the timeline
    const subscription = await db
      .select({
        details: subscriptionDetailsTable.details,
      })
      .from(subscriptionDetailsTable)
      .where(eq(subscriptionDetailsTable.id, parseInt(subscriptionId)))
      .limit(1);

    if (subscription.length === 0) {
      return [];
    }

    // Parse the subscription timeline/orders
    const orders = [];
    try {
      const details = JSON.parse(subscription[0].details || "[]");
      
      details.forEach((order, index) => {
        orders.push({
          id: `${subscriptionId}-${index}`,
          subscriptionId: subscriptionId,
          orderNumber: order.order_id || `${subscriptionId}-${index + 1}`,
          scheduledDate: order.datetime,
          status: order.status === 1 ? 'completed' : 
                 order.status === 0 ? 'pending' :
                 order.status === 2 ? 'processing' :
                 order.status === 3 ? 'shipped' : 'unknown',
          totalPrice: order.totalAmount || (order.price * (order.quantity || 1)) || null,
          shopifyOrderId: order.shopify_order_id || null,
          trackingNumber: order.tracking_number || null,
          createdAt: order.datetime,
        });
      });
      
      // Sort by scheduled date (most recent first)
      orders.sort((a, b) => new Date(b.scheduledDate) - new Date(a.scheduledDate));
      
    } catch (error) {
    }

    return orders;

  } catch (error) {
    throw error;
  }
}

// ========== GET PLAN OPTION (for both subscriptions and bundles) ==========

// ==========================================
// SHARED PLAN ACTIONS (used by app.subscribe.$id, app.purchase-options)
// ==========================================

type ActionResult = { success: true; message: string } | { success: false; error: string };

/**
 * Soft-delete a subscription plan: strip all Shopify-side artifacts (SPG, variant
 * metafields, purchase_options references, theme metaobject) then mark the plan
 * row with `deletedAt`. Child config tables (subscribeProductTable,
 * subscribePlanOptionTable) and customer rows (subscriptionDetailsTable) are
 * left intact so existing customer contracts can still resolve their plan on
 * recurring billing.
 */
export async function softDeletePlan(
  planId: number,
  shop: string,
  admin: AdminApiContext
): Promise<ActionResult> {
  // Prefetch plan + child rows in parallel
  const [planResults, productsToDelete, optionsToDelete] = await Promise.all([
    db.select().from(subscribeTable).where(eq(subscribeTable.id, planId)).limit(1),
    db.select().from(subscribeProductTable).where(eq(subscribeProductTable.subscribeId, planId)),
    db.select({ optionCode: subscribePlanOptionTable.optionCode }).from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.subscribeId, planId)),
  ]);
  const planToDelete = planResults[0];
  if (!planToDelete) return { success: false, error: "Plan not found" };
  const optionCodes = optionsToDelete.map(o => o.optionCode);

  // Sync cleanup: SPG, metafields, metaobject — all must succeed or delete fails
  try {
    if (planToDelete.shopify_selling_plan_group_id) {
      await deleteSellingPlanGroup(admin.graphql, planToDelete.shopify_selling_plan_group_id);
    }

    // Batch remove subscription from variant metafields
    const variantIds = productsToDelete.map(p => p.productVariantId);
    const existingMetafields = await batchGetVariantMetafields(admin, variantIds);

    const updates: Array<{ variantId: string; plansConfig: any }> = [];
    for (const product of productsToDelete) {
      const existing = existingMetafields.get(product.productVariantId) || null;
      const updatedMetafield = removeSubscriptionFromMetafield(existing, planToDelete.subscribe_code);
      updates.push({ variantId: product.productVariantId, plansConfig: updatedMetafield || null });
    }
    if (updates.length > 0) {
      await batchUpdateVariantMetafields(admin, updates);
    }

    // Remove metaobject references from purchase_options
    const subscribeMetaobject = await getSubscribeMetaobject(admin, shop, planId);
    const metaobjectId = subscribeMetaobject?._metaobject_id;
    if (metaobjectId) {
      await Promise.all(
        productsToDelete.map(product =>
          removeVariantPurchaseOption(admin, product.productVariantId, metaobjectId).catch(() => {})
        )
      );
    }

    // Remove metaobject for theme blocks
    await removeSubscribeMetaobject(admin, shop, planId, optionCodes);
  } catch (error) {
    return {
      success: false,
      error: `Delete failed: ${error instanceof Error ? error.message : "Shopify sync error"}`,
    };
  }

  // Soft-delete the parent row. Child config tables and customer rows are untouched.
  await db.update(subscribeTable)
    .set({ deletedAt: new Date() })
    .where(eq(subscribeTable.id, planId));

  return { success: true, message: "Plan deleted successfully" };
}

/**
 * Pause or resume a subscription plan. Updates `subscribeTable.active` and
 * cascades the customer-facing `subscriptionDetailsTable.planStatus`, then
 * batch-syncs variant metafields and the theme metaobject so the storefront
 * widget reflects the new state.
 */
export async function setPlanActive(
  planId: number,
  shop: string,
  admin: AdminApiContext,
  isActive: boolean
): Promise<ActionResult> {
  await db.update(subscribeTable)
    .set({ active: isActive })
    .where(eq(subscribeTable.id, planId));
  await db.update(subscriptionDetailsTable)
    .set({ planStatus: isActive ? "active" : "paused" })
    .where(eq(subscriptionDetailsTable.planId, planId));

  // Fetch latest data for metafield update — parallel
  const [planRowResults, options, products] = await Promise.all([
    db.select().from(subscribeTable).where(eq(subscribeTable.id, planId)).limit(1),
    db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.subscribeId, planId)),
    db.select().from(subscribeProductTable).where(eq(subscribeProductTable.subscribeId, planId)),
  ]);
  const [planRow] = planRowResults;
  if (!planRow) return { success: false, error: "Plan not found" };

  // Sync metafields + metaobject — all must succeed or pause/resume fails
  try {
    // Batch metafield update
    const variantIds = products.map(p => p.productVariantId);
    const existingMetafields = await batchGetVariantMetafields(admin, variantIds);

    const updates: Array<{ variantId: string; plansConfig: any }> = [];
    for (const product of products) {
      const existing = existingMetafields.get(product.productVariantId) || null;
      const metafieldResult = createVariantSpecificMetafieldJson(planRow, options, products, product.productVariantId);
      if (metafieldResult?.subscriptionData) {
        const merged = mergeSubscriptionWithExistingMetafield(metafieldResult.subscriptionData, planRow.subscribe_code, existing);
        updates.push({ variantId: product.productVariantId, plansConfig: merged });
      }
    }
    if (updates.length > 0) {
      await batchUpdateVariantMetafields(admin, updates);
    }

    // Metaobject sync
    const subscribeForMetaobject = {
      id: planId,
      subscribe_code: planRow.subscribe_code,
      title: planRow.title,
      internal_title: planRow.internal_title,
      active: isActive,
      shopify_selling_plan_group_id: planRow.shopify_selling_plan_group_id,
      shipping_type: (planRow as any).shipping_type,
      shipping_countries: (planRow as any).shipping_countries,
      products: products.map((p, idx) => ({
        productVariantId: p.productVariantId,
        serialNumber: p.serialNumber || idx + 1,
      })),
      options: options.map(opt => ({
        optionCode: opt.optionCode,
        title: opt.title,
        planFreq: opt.planFreq,
        planDuration: opt.planDuration,
        plan_type: opt.plan_type,
        discountType: (opt as any).discountType,
        discountValue: (opt as any).discountValue,
        tagString: (opt as any).tagString,
        tagColor: (opt as any).tagColor,
        subtype: opt.subtype,
        freebies: opt.freebies,
        image: opt.image,
      })),
    };

    await syncSubscribeToMetaobject(admin, shop, subscribeForMetaobject);
  } catch (error) {
    return {
      success: false,
      error: `${isActive ? 'Resume' : 'Pause'} failed: ${error instanceof Error ? error.message : "Shopify sync error"}`,
    };
  }

  return {
    success: true,
    message: `Plan ${isActive ? 'resumed' : 'paused'} successfully`,
  };
}
