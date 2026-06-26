import type { AdminApiContext } from "@shopify/shopify-app-remix/server";

// Types for Shopify Subscription APIs
interface SellingPlanInput {
  name: string;
  category: string;
  options: string;
  position: number;
  billingPolicy: {
    recurring: {
      interval: string;
      intervalCount: number;
    };
  };
  deliveryPolicy: {
    recurring: {
      interval: string;
      intervalCount: number;
      preAnchorBehavior: string;
      cutoff: number;
      intent: string;
    };
  };
  pricingPolicies?: Array<{
    fixed: {
      adjustmentType: string;
      adjustmentValue: {
        percentage?: number;
        fixedAmount?: {
          amount: string;
          currencyCode: string;
        };
      };
    };
  }>;
}

interface SellingPlanGroupInput {
  name: string;
  merchantCode: string;
  appId?: string;
  description?: string;
  options?: string[];
  position?: number;
  sellingPlansToCreate: SellingPlanInput[];
}

/**
 * Creates a selling plan group with prepaid subscription model
 * For fixed duration plans only
 */
export async function createSellingPlanGroup(
  admin: AdminApiContext['graphql'],
  planData: {
    id: number;
    title: string;
    internal_title?: string;
    options: Array<{
      title: string;
      optionCode: string;
      planFreq: { value: number; unit: string };
      planDuration: number;
      discount?: { type: string; value: number };
    }>;
    isAdminDisplay?: boolean;
  },
  shopCurrency: string = 'USD'
) {
  // Create selling plans for each option
  const sellingPlans: SellingPlanInput[] = planData.options.map((option, index) => {
    
    // For admin display plans (non-API), create dummy plans with no effect
    if (planData.isAdminDisplay) {
      return {
        name: `${planData.title} - ${option.title}`,
        category: 'SUBSCRIPTION',
        options: [`Every ${option.planFreq.value} ${option.planFreq.unit}`, `${option.planDuration} deliveries (${option.optionCode})`], // Unique options per plan
        position: index + 1,
        // Fixed billing policy with no effect - charge 100% at checkout, no remaining balance
        billingPolicy: {
          fixed: {
            checkoutCharge: {
              type: 'PERCENTAGE',
              value: { percentage: 100 }
            },
            remainingBalanceChargeTrigger: 'NO_REMAINING_BALANCE'
          }
        },
        // Fixed delivery policy with unknown trigger (no effect)
        deliveryPolicy: {
          fixed: {
            fulfillmentTrigger: 'UNKNOWN'
          }
        },
        // No price adjustment
        pricingPolicies: [{
          fixed: {
            adjustmentType: 'PERCENTAGE',
            adjustmentValue: { percentage: 0 }
          }
        }]
      };
    }
    
    // For API plans, create proper recurring subscription plans
    const intervalUnit = mapIntervalUnit(option.planFreq.unit);
    
    // Create pricing policies based on discount
    const pricingPolicies = [];
    if (option.discount && option.discount.type !== 'none' && option.discount.value > 0) {
      if (option.discount.type === 'percentage') {
        pricingPolicies.push({
          fixed: {
            adjustmentType: 'PERCENTAGE',
            adjustmentValue: {
              percentage: option.discount.value
            }
          }
        });
      } else if (option.discount.type === 'amount') {
        pricingPolicies.push({
          fixed: {
            adjustmentType: 'FIXED_AMOUNT',
            adjustmentValue: {
              fixedAmount: {
                amount: option.discount.value.toString(),
                currencyCode: shopCurrency
              }
            }
          }
        });
      }
    }
    
    return {
      name: `Every ${option.planFreq.value} ${option.planFreq.unit}${option.planFreq.value > 1 ? 's' : ''} for ${option.planDuration} deliveries`,
      category: 'SUBSCRIPTION',
      options: [`${option.planFreq.value} ${option.planFreq.unit}`, `${option.planDuration} ${option.planFreq.unit} (${option.optionCode})`],
      position: index + 1,
      // Billing policy - bill for entire prepaid duration
      billingPolicy: {
        recurring: {
          interval: intervalUnit,
          intervalCount: option.planFreq.value * option.planDuration // Total billing period
        }
      },
      // Delivery policy - deliver at frequency intervals
      deliveryPolicy: {
        recurring: {
          interval: intervalUnit,
          intervalCount: option.planFreq.value,
          preAnchorBehavior: 'ASAP',
          cutoff: 0,
          intent: 'FULFILLMENT_BEGIN'
        }
      },
      pricingPolicies: pricingPolicies.length > 0 ? pricingPolicies : undefined
    };
  });

  const generateGroupName = () => planData.title;
  const generateDescription = () => planData.internal_title || planData.title;

  const sellingPlanGroupInput: SellingPlanGroupInput = {
    name: generateGroupName(),
    merchantCode: planData.title, // Use plain title for both admin and API plans
    appId: process.env.SHOPIFY_API_KEY!,
    description: generateDescription(),
    options: planData.isAdminDisplay ? ["Display Type", "Admin Setting"] : ["Delivery interval", "Total duration"], // Different options for admin display vs real plans
    position: planData.id,
    sellingPlansToCreate: sellingPlans
  };

  console.log('[SPG] createSellingPlanGroup input:', JSON.stringify({
    isAdminDisplay: planData.isAdminDisplay,
    planId: planData.id,
    planTitle: planData.title,
    optionCount: sellingPlans.length,
    groupName: sellingPlanGroupInput.name,
    merchantCode: sellingPlanGroupInput.merchantCode,
    groupOptions: sellingPlanGroupInput.options,
    sellingPlans: sellingPlans.map((p: any) => ({
      name: p.name,
      options: p.options,
      position: p.position,
      billingPolicy: p.billingPolicy,
      deliveryPolicy: p.deliveryPolicy,
      pricingPolicies: p.pricingPolicies,
    })),
  }, null, 2));

  try {
    const mutation = `
      mutation sellingPlanGroupCreate($input: SellingPlanGroupInput!) {
        sellingPlanGroupCreate(input: $input) {
          sellingPlanGroup {
            id
            name
            merchantCode
            description
            appId
            sellingPlans(first: 10) {
              nodes {
                id
                name
                category
                billingPolicy {
                  ... on SellingPlanFixedBillingPolicy {
                    checkoutCharge {
                      type
                      value {
                        ... on MoneyV2 {
                          amount
                          currencyCode
                        }
                        ... on SellingPlanCheckoutChargePercentageValue {
                          percentage
                        }
                      }
                    }
                    remainingBalanceChargeTrigger
                  }
                }
                deliveryPolicy {
                  ... on SellingPlanRecurringDeliveryPolicy {
                    interval
                    intervalCount
                    anchors {
                      type
                      day
                      cutoffDay
                    }
                    cutoff
                    intent
                    preAnchorBehavior
                  }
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
    `;

    const response = await admin(mutation, {
      variables: {
        input: sellingPlanGroupInput
      }
    });

    const data = await response.json();
    
    if (data.data?.sellingPlanGroupCreate?.userErrors?.length > 0) {
      console.log('[SPG] createSellingPlanGroup userErrors:', JSON.stringify(data.data.sellingPlanGroupCreate.userErrors, null, 2));
      throw new Error(`Shopify API errors: ${JSON.stringify(data.data.sellingPlanGroupCreate.userErrors)}`);
    }

    const sellingPlanGroup = data.data?.sellingPlanGroupCreate?.sellingPlanGroup;

    if (!sellingPlanGroup) {
      throw new Error('Failed to create selling plan group - no data returned');
    }

    console.log('[SPG] createSellingPlanGroup result:', JSON.stringify({
      success: true,
      sellingPlanGroupId: sellingPlanGroup.id,
      name: sellingPlanGroup.name,
      sellingPlanCount: sellingPlanGroup.sellingPlans.nodes.length,
      sellingPlanIds: sellingPlanGroup.sellingPlans.nodes.map((n: any) => ({ id: n.id, name: n.name })),
    }, null, 2));

    return {
      success: true,
      sellingPlanGroupId: sellingPlanGroup.id,
      sellingPlanGroup,
      sellingPlans: sellingPlanGroup.sellingPlans.nodes.map((plan, index) => ({
        ...plan,
        originalOptionIndex: index // Track which option this selling plan corresponds to
      }))
    };

  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Associates products with a selling plan group
 */
export async function associateProductsWithSellingPlanGroup(
  admin: AdminApiContext['graphql'],
  sellingPlanGroupId: string,
  productVariantIds: string[]
) {
  try {
    const mutation = `
      mutation sellingPlanGroupAddProductVariants($id: ID!, $productVariantIds: [ID!]!) {
        sellingPlanGroupAddProductVariants(id: $id, productVariantIds: $productVariantIds) {
          sellingPlanGroup {
            id
            productVariants(first: 50) {
              nodes {
                id
                displayName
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

    const response = await admin(mutation, {
      variables: {
        id: sellingPlanGroupId,
        productVariantIds
      }
    });

    const data = await response.json();
    
    if (data.data?.sellingPlanGroupAddProductVariants?.userErrors?.length > 0) {
      throw new Error(`Shopify API errors: ${JSON.stringify(data.data.sellingPlanGroupAddProductVariants.userErrors)}`);
    }

    return {
      success: true,
      sellingPlanGroup: data.data?.sellingPlanGroupAddProductVariants?.sellingPlanGroup
    };

  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
}


/**
 * Deletes a selling plan group
 */
export async function deleteSellingPlanGroup(
  admin: AdminApiContext['graphql'],
  sellingPlanGroupId: string
) {
  console.log('[SPG] deleteSellingPlanGroup input:', sellingPlanGroupId);

  try {
    const mutation = `
      mutation sellingPlanGroupDelete($id: ID!) {
        sellingPlanGroupDelete(id: $id) {
          deletedSellingPlanGroupId
          userErrors {
            field
            message
          }
        }
      }
    `;

    const response = await admin(mutation, {
      variables: {
        id: sellingPlanGroupId
      }
    });

    const data = await response.json();
    
    if (data.data?.sellingPlanGroupDelete?.userErrors?.length > 0) {
      console.log('[SPG] deleteSellingPlanGroup userErrors:', JSON.stringify(data.data.sellingPlanGroupDelete.userErrors, null, 2));
      throw new Error(`Shopify API errors: ${JSON.stringify(data.data.sellingPlanGroupDelete.userErrors)}`);
    }

    console.log('[SPG] deleteSellingPlanGroup result:', JSON.stringify({
      success: true,
      deletedSellingPlanGroupId: data.data?.sellingPlanGroupDelete?.deletedSellingPlanGroupId,
    }, null, 2));

    return {
      success: true,
      deletedSellingPlanGroupId: data.data?.sellingPlanGroupDelete?.deletedSellingPlanGroupId
    };

  } catch (error) {
    console.log('[SPG] deleteSellingPlanGroup error:', error.message);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Maps internal frequency units to Shopify interval units
 */
function mapIntervalUnit(unit: string): string {
  switch (unit.toLowerCase()) {
    case 'mins':
    case 'minutes':
      return 'MINUTE';
    case 'days':
      return 'DAY';
    case 'weeks':
      return 'WEEK';
    case 'months':
      return 'MONTH';
    case 'years':
      return 'YEAR';
    default:
      return 'MONTH'; // Default fallback
  }
}

/**
 * Gets existing selling plan groups for the app
 */
export async function getSellingPlanGroups(admin: AdminApiContext['graphql']) {
  try {
    const query = `
      query getSellingPlanGroups {
        sellingPlanGroups(first: 50) {
          nodes {
            id
            name
            merchantCode
            description
            appId
            sellingPlans(first: 10) {
              nodes {
                id
                name
                billingPolicy {
                  intervalCount
                  interval
                  maxCycles
                  minCycles
                }
                deliveryPolicy {
                  intervalCount
                  interval
                }
              }
            }
            productVariants(first: 50) {
              nodes {
                id
                displayName
              }
            }
          }
        }
      }
    `;

    const response = await admin(query);
    const data = await response.json();
    
    return {
      success: true,
      sellingPlanGroups: data.data?.sellingPlanGroups?.nodes || []
    };

  } catch (error) {
    return {
      success: false,
      error: error.message,
      sellingPlanGroups: []
    };
  }
}

/**
 * Gets the category of a selling plan group
 */
export async function getSellingPlanGroupCategory(
  admin: AdminApiContext['graphql'],
  sellingPlanGroupId: string
) {
  try {
    const query = `
      query GetSellingPlanGroupCategory($id: ID!) {
        sellingPlanGroup(id: $id) {
          id
          name
          sellingPlans(first: 1) {
            edges {
              node {
                id
                category
              }
            }
          }
        }
      }
    `;

    const response = await admin(query, {
      variables: {
        id: sellingPlanGroupId
      }
    });

    const data = await response.json();

    if (data.data?.sellingPlanGroup?.sellingPlans?.edges?.length > 0) {
      const category = data.data.sellingPlanGroup.sellingPlans.edges[0].node.category;
      return {
        success: true,
        category
      };
    } else {
      return {
        success: false,
        error: 'No selling plans found in group'
      };
    }

  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
}