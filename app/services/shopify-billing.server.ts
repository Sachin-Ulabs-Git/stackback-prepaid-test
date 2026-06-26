// Shopify Billing API Integration Service

import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { subscriptionUsageTable } from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { PRICING_TIERS, PricingTier } from "../config/billing";

// ========== SHOPIFY BILLING TYPES ==========

interface ShopifyAppSubscription {
  id: string;
  name: string;
  status: "ACTIVE" | "CANCELLED" | "DECLINED" | "EXPIRED" | "FROZEN" | "PENDING";
  currentPeriodEnd: string;
  test: boolean;
  createdAt: string;
  lineItems: ShopifySubscriptionLineItem[];
}

interface ShopifySubscriptionLineItem {
  id: string;
  plan: {
    pricingDetails: {
      price: {
        amount: string;
        currencyCode: string;
      };
      interval: "EVERY_30_DAYS" | "ANNUAL";
    };
  };
  usageRecords?: {
    edges: Array<{
      node: {
        id: string;
        description: string;
        price: {
          amount: string;
          currencyCode: string;
        };
        createdAt: string;
      };
    }>;
  };
}

interface BillingResult {
  success: boolean;
  confirmationUrl?: string;
  subscriptionId?: string;
  error?: string;
}

// ========== SUBSCRIPTION CREATION ==========

/**
 * Create a Shopify App Subscription for a specific tier
 */
export async function createShopifySubscription(
  shop: string,
  tierKey: string,
  returnUrl: string,
  test: boolean = false,
  admin?: any
): Promise<BillingResult> {
  try {
    if (!admin) {
      throw new Error('Admin context required for subscription creation');
    }
    const tier = PRICING_TIERS[tierKey];
    
    if (!tier) {
      throw new Error(`Invalid tier: ${tierKey}`);
    }

    // Skip billing for development stores
    if (tierKey === 'DEVELOPMENT') {
      console.log(`🆓 Development store detected - providing free plan for ${shop}`);
      return {
        success: true,
        subscriptionId: 'dev-store-free',
      };
    }

    const mutation = `
      mutation appSubscriptionCreate($name: String!, $returnUrl: URL!, $lineItems: [AppSubscriptionLineItemInput!]!, $test: Boolean) {
        appSubscriptionCreate(name: $name, returnUrl: $returnUrl, lineItems: $lineItems, test: $test) {
          appSubscription {
            id
            name
            status
            createdAt
            currentPeriodEnd
            test
          }
          confirmationUrl
          userErrors {
            field
            message
          }
        }
      }
    `;

    const variables = {
      name: `${tier.name} Plan - Subscription Manager`,
      returnUrl,
      test,
      lineItems: [
        {
          plan: {
            appUsagePricingDetails: {
              cappedAmount: {
                amount: tier.price,
                currencyCode: "USD"
              },
              terms: `${tier.limit} subscriptions included, then $${tier.overageRate} per additional subscription`
            }
          }
        }
      ]
    };

    const response = await admin.graphql(mutation, { variables });
    const data = response.body?.data?.appSubscriptionCreate;

    if (data?.userErrors?.length > 0) {
      throw new Error(`Subscription creation failed: ${data.userErrors.map((e: any) => e.message).join(', ')}`);
    }

    // Update local database with Shopify subscription ID
    await updateLocalSubscriptionRecord(shop, data.appSubscription.id, tierKey);

    return {
      success: true,
      confirmationUrl: data.confirmationUrl,
      subscriptionId: data.appSubscription.id,
    };

  } catch (error) {
    console.error(`❌ Error creating Shopify subscription for ${shop}:`, error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

/**
 * Create TEST usage-based subscription for app review verification
 */
export async function createTestSubscription(
  shop: string,
  tierKey: string,
  returnUrl: string,
  admin?: any
): Promise<BillingResult> {
  console.log(`🧪 Creating TEST subscription for ${shop} - ${tierKey}`);
  
  // Always use test: true for app review verification
  return createUsageBasedSubscription(shop, tierKey, returnUrl, true, admin);
}

/**
 * Create usage-based subscription with capped amount
 */
export async function createUsageBasedSubscription(
  shop: string,
  tierKey: string,
  returnUrl: string,
  test: boolean = false,
  admin?: any
): Promise<BillingResult> {
  try {
    if (!admin) {
      throw new Error('Admin context required for subscription creation');
    }
    const tier = PRICING_TIERS[tierKey];
    
    if (!tier) {
      throw new Error(`Invalid tier: ${tierKey}`);
    }

    // Skip billing for development stores
    if (tierKey === 'DEVELOPMENT') {
      console.log(`🆓 Development store detected - providing free plan for ${shop}`);
      return {
        success: true,
        subscriptionId: 'dev-store-free',
      };
    }

    const mutation = `
      mutation appSubscriptionCreate($name: String!, $returnUrl: URL!, $lineItems: [AppSubscriptionLineItemInput!]!, $test: Boolean) {
        appSubscriptionCreate(name: $name, returnUrl: $returnUrl, lineItems: $lineItems, test: $test) {
          appSubscription {
            id
            name
            status
            createdAt
            currentPeriodEnd
            test
            lineItems {
              id
              plan {
                pricingDetails {
                  ... on AppUsagePricing {
                    cappedAmount {
                      amount
                      currencyCode
                    }
                    terms
                  }
                }
              }
            }
          }
          confirmationUrl
          userErrors {
            field
            message
          }
        }
      }
    `;

    const variables = {
      name: `${tier.name} Plan - Usage Based`,
      returnUrl,
      test,
      lineItems: [
        {
          plan: {
            appUsagePricingDetails: {
              cappedAmount: {
                amount: tier.price,
                currencyCode: "USD"
              },
              terms: `${tier.limit} subscriptions included, then $${tier.overageRate} per additional subscription (max $${tier.price}/month)`
            }
          }
        }
      ]
    };

    const response = await admin.graphql(mutation, { variables });
    
    // Parse the response properly for newer Shopify clients
    const responseBody = await response.json();
    
    // Check if the GraphQL request itself failed
    if (responseBody?.errors) {
      throw new Error(`GraphQL errors: ${responseBody.errors.map((e: any) => e.message).join(', ')}`);
    }
    
    const data = responseBody?.data?.appSubscriptionCreate;
    
    if (!data) {
      throw new Error('Mutation returned no data - likely a GraphQL syntax error');
    }

    if (data.userErrors?.length > 0) {
      throw new Error(`Usage subscription creation failed: ${data.userErrors.map((e: any) => e.message).join(', ')}`);
    }

    // Store subscription line item ID for usage records - find the usage pricing line item
    const usageLineItem = data.appSubscription.lineItems.find(
      (item: any) => item.plan.pricingDetails.__typename === 'AppUsagePricing'
    );
    const lineItemId = usageLineItem?.id;
    await updateLocalSubscriptionRecord(shop, data.appSubscription.id, tierKey, lineItemId);

    return {
      success: true,
      confirmationUrl: data.confirmationUrl,
      subscriptionId: data.appSubscription.id,
    };

  } catch (error) {
    console.error(`❌ Error creating usage-based subscription for ${shop}:`, error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

// ========== USAGE RECORDS ==========

/**
 * Create test usage record for billing API verification during app review
 */
export async function createTestUsageRecord(
  shop: string,
  subscriptionLineItemId: string,
  description: string = "Test billing verification",
  amount: number = 0.01,
  admin?: any
): Promise<BillingResult> {
  console.log(`🧪 Creating TEST usage record for ${shop} - $${amount}`);
  
  return createUsageRecord(
    shop,
    subscriptionLineItemId,
    `[TEST] ${description}`,
    amount,
    `test-${shop}-${Date.now()}`,
    admin
  );
}

/**
 * Create usage record for overage billing
 */
export async function createUsageRecord(
  shop: string,
  subscriptionLineItemId: string,
  description: string,
  amount: number,
  idempotencyKey?: string,
  admin?: any
): Promise<BillingResult> {
  try {
    if (!admin) {
      throw new Error('Admin context required for usage record creation');
    }

    const mutation = `
      mutation appUsageRecordCreate($subscriptionLineItemId: ID!, $description: String!, $price: MoneyInput!, $idempotencyKey: String) {
        appUsageRecordCreate(
          subscriptionLineItemId: $subscriptionLineItemId,
          description: $description,
          price: $price,
          idempotencyKey: $idempotencyKey
        ) {
          appUsageRecord {
            id
            description
            price {
              amount
              currencyCode
            }
            createdAt
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const variables = {
      subscriptionLineItemId,
      description,
      price: {
        amount: amount.toString(),
        currencyCode: "USD"
      },
      idempotencyKey: idempotencyKey || `${shop}-${Date.now()}-${Math.random()}`
    };

    const response = await admin.graphql(mutation, { variables });
    const data = response.body?.data?.appUsageRecordCreate;

    if (data?.userErrors?.length > 0) {
      throw new Error(`Usage record creation failed: ${data.userErrors.map((e: any) => e.message).join(', ')}`);
    }

    console.log(`✅ Created usage record: ${description} - $${amount} for ${shop}`);

    return {
      success: true,
      subscriptionId: data.appUsageRecord.id,
    };

  } catch (error) {
    console.error(`❌ Error creating usage record for ${shop}:`, error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

// ========== SUBSCRIPTION MANAGEMENT ==========

/**
 * Get current active subscription for a shop
 */
export async function getCurrentSubscription(shop: string, admin?: any): Promise<ShopifyAppSubscription | null> {
  try {
    // If admin is not provided, we need to get it through session
    if (!admin) {
      console.warn(`⚠️ getCurrentSubscription called without admin context for ${shop}`);
      return null;
    }

    const query = `
      query appSubscriptions($first: Int!) {
        currentAppInstallation {
          allSubscriptions(first: $first) {
            edges {
              node {
                id
                name
                status
                createdAt
                currentPeriodEnd
                test
                lineItems {
                  id
                  plan {
                    pricingDetails {
                      ... on AppUsagePricing {
                        cappedAmount {
                          amount
                          currencyCode
                        }
                        terms
                      }
                      ... on AppRecurringPricing {
                        price {
                          amount
                          currencyCode
                        }
                        interval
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

    const response = await admin.graphql(query, { variables: { first: 1 } });
    const subscriptions = response.body?.data?.currentAppInstallation?.allSubscriptions?.edges;

    if (subscriptions && subscriptions.length > 0) {
      // Filter for active subscriptions
      const activeSubscription = subscriptions.find((sub: any) => sub.node.status === 'ACTIVE');
      return activeSubscription ? activeSubscription.node as ShopifyAppSubscription : null;
    }

    return null;

  } catch (error) {
    console.error(`❌ Error fetching current subscription for ${shop}:`, error);
    return null;
  }
}

/**
 * Cancel current subscription
 */
export async function cancelSubscription(shop: string, subscriptionId: string, admin?: any): Promise<BillingResult> {
  try {
    if (!admin) {
      throw new Error('Admin context required for subscription cancellation');
    }

    const mutation = `
      mutation appSubscriptionCancel($id: ID!) {
        appSubscriptionCancel(id: $id) {
          appSubscription {
            id
            status
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const response = await admin.graphql(mutation, { variables: { id: subscriptionId } });
    const data = response.body?.data?.appSubscriptionCancel;

    if (data?.userErrors?.length > 0) {
      throw new Error(`Subscription cancellation failed: ${data.userErrors.map((e: any) => e.message).join(', ')}`);
    }

    // Update local database
    await updateLocalSubscriptionStatus(shop, 'CANCELLED');

    return {
      success: true,
      subscriptionId: data.appSubscription.id,
    };

  } catch (error) {
    console.error(`❌ Error cancelling subscription for ${shop}:`, error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

// ========== DATABASE HELPERS ==========

/**
 * Update local subscription record with Shopify data
 */
async function updateLocalSubscriptionRecord(
  shop: string,
  shopifySubscriptionId: string,
  tierKey: string,
  lineItemId?: string
): Promise<void> {
  const currentMonth = new Date().toISOString().slice(0, 7) + '-01';
  const isDevelopmentStore = tierKey === 'DEVELOPMENT';
  
  try {
    await db.insert(subscriptionUsageTable)
      .values({
        shop,
        month: currentMonth,
        current_tier: tierKey,
        shopify_subscription_id: shopifySubscriptionId,
        subscription_line_item_id: lineItemId,
        subscription_count: 0,
        base_charge: PRICING_TIERS[tierKey].price.toString(),
        overage_charges: "0.00",
        total_billed: PRICING_TIERS[tierKey].price.toString(),
        is_development_store: isDevelopmentStore,
      });
  } catch (error) {
    // If insert fails due to duplicate, update instead
    await db.update(subscriptionUsageTable)
      .set({
        current_tier: tierKey,
        shopify_subscription_id: shopifySubscriptionId,
        subscription_line_item_id: lineItemId,
        is_development_store: isDevelopmentStore,
        base_charge: PRICING_TIERS[tierKey].price.toString(),
        updated_at: new Date(),
      })
      .where(and(
        eq(subscriptionUsageTable.shop, shop),
        eq(subscriptionUsageTable.month, currentMonth)
      ));
  }
}

/**
 * Update local subscription status
 */
async function updateLocalSubscriptionStatus(shop: string, status: string): Promise<void> {
  const currentMonth = new Date().toISOString().slice(0, 7) + '-01';
  
  // You might want to add a status field to the schema
  console.log(`📊 Subscription status updated: ${shop} - ${status}`);
}