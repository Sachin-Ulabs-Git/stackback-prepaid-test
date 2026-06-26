import { json, redirect } from "@remix-run/node";
import { useLoaderData, useNavigate, useFetcher } from "@remix-run/react";
import {
  Page,
  Card,
  Banner,
  BlockStack,
  Text,
  InlineGrid,
  Button,
  Badge,
  InlineStack,
  DataTable,
} from "@shopify/polaris";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import {
  PRICING_TIERS,
  TIER_TO_PLAN,
  MONTHLY_STARTER_PLAN,
  MONTHLY_GROWTH_PLAN,
  MONTHLY_PROFESSIONAL_PLAN,
  MONTHLY_ENTERPRISE_PLAN,
  BILLING_TEST_MODE,
  FREE_TRIAL_DAYS
} from "../config/billing";
import { checkIfDevelopmentStore } from "../utils/billing";
import { getActiveSubscription, hasActiveBilling } from "../utils/subscription-billing";
import { useState, useEffect } from "react";

// ========== LOADER ==========
export async function loader({ request }) {
  const { billing, session } = await authenticate.admin(request);

  // Check if this is a development store
  const isDevelopmentStore = await checkIfDevelopmentStore(session.shop);
  console.log(`[BILLING] Billing page: ${session.shop} is ${isDevelopmentStore ? 'development' : 'production'} store`);
  
  // Check for active subscription in our database
  let hasActivePayment = false;
  let currentPlan = null;
  let activeSubscription = null;
  
  try {
    // Check our database for active subscription
    activeSubscription = await getActiveSubscription(session.shop);
    if (activeSubscription && activeSubscription.subscription_status === "ACTIVE") {
      hasActivePayment = true;
      currentPlan = activeSubscription.plan_name;
      console.log(`[BILLING] Active subscription found: ${currentPlan} for ${session.shop}`);
    }
    
    // Note: No longer checking legacy billing API - using only our subscription system
  } catch (error) {
    console.log("Billing check failed (expected for new installs):", error);
    // This is expected for shops without billing setup yet
  }
  
  return json({
    shop: session.shop,
    isDevelopmentStore,
    hasActivePayment,
    currentPlan,
    shouldRedirect: false, // Never auto-redirect from billing page
    billingTestMode: BILLING_TEST_MODE, // For UAT testing on dev stores
  });
}

// ========== ACTION ==========
export async function action({ request }) {
  const { billing, session, admin } = await authenticate.admin(request);

  // 🚦 PILOT: billing is disabled. Block any attempt to create a Shopify charge,
  // even via a stray/direct POST. No subscription can be created during the pilot.
  return json({ error: "Billing is disabled during the pilot." }, { status: 400 });

  const formData = await request.formData();
  const selectedPlan = formData.get("selectedPlan");

  let plan;
  switch (selectedPlan) {
    case "STARTER":
      plan = MONTHLY_STARTER_PLAN;
      break;
    case "GROWTH":  
      plan = MONTHLY_GROWTH_PLAN;
      break;
    case "PROFESSIONAL":
      plan = MONTHLY_PROFESSIONAL_PLAN;
      break;
    case "ENTERPRISE":
      plan = MONTHLY_ENTERPRISE_PLAN;
      break;
    default:
      return json({ error: "Invalid plan selected" }, { status: 400 });
  }
  
  try {
    const tier = PRICING_TIERS[selectedPlan];
    console.log(`[BILLING] Creating Shopify subscription for ${session.shop} with plan: ${selectedPlan}`);
    console.log(`[BILLING] Test mode: ${BILLING_TEST_MODE ? 'ENABLED (test charges)' : 'DISABLED (real charges)'}`);

    // Create subscription via direct GraphQL mutation
    // Uses COMBINED billing: recurring base charge + usage-based overage
    // Includes 7-day free trial for new subscribers
    const mutation = `
      mutation appSubscriptionCreate($name: String!, $returnUrl: URL!, $test: Boolean, $trialDays: Int, $lineItems: [AppSubscriptionLineItemInput!]!) {
        appSubscriptionCreate(name: $name, returnUrl: $returnUrl, test: $test, trialDays: $trialDays, lineItems: $lineItems) {
          confirmationUrl
          appSubscription {
            id
            status
            lineItems {
              id
              plan {
                pricingDetails {
                  __typename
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

    const returnUrl = `https://admin.shopify.com/store/${session.shop.replace('.myshopify.com', '')}/apps/${process.env.SHOPIFY_APP_HANDLE}`;

    const variables = {
      name: `${tier.name} Plan Subscription`,
      returnUrl,
      test: BILLING_TEST_MODE, // Use env toggle for test/production mode
      trialDays: FREE_TRIAL_DAYS, // Free trial period
      lineItems: [
        // Line Item 1: Recurring base charge
        {
          plan: {
            appRecurringPricingDetails: {
              price: {
                amount: plan.amount.toString(),
                currencyCode: plan.currencyCode
              },
              interval: plan.interval
            }
          }
        },
        // Line Item 2: Usage-based overage charge
        {
          plan: {
            appUsagePricingDetails: {
              cappedAmount: {
                amount: tier.cappedAmount.toString(),
                currencyCode: "USD"
              },
              terms: `$${tier.overageRate} per subscription over ${tier.limit} included (max $${tier.cappedAmount}/month)`
            }
          }
        }
      ]
    };

    const response = await admin.graphql(mutation, { variables });
    const responseBody = await response.json();
    
    if (responseBody.errors) {
      throw new Error(`GraphQL errors: ${responseBody.errors.map(e => e.message).join(', ')}`);
    }

    const data = responseBody.data?.appSubscriptionCreate;
    
    if (data?.userErrors?.length > 0) {
      throw new Error(`Subscription creation failed: ${data.userErrors.map(e => e.message).join(', ')}`);
    }

    console.log(`[OK] Shopify subscription created successfully`);
    console.log(`[BILLING] Confirmation URL: ${data.confirmationUrl}`);
    console.log(`[BILLING] Subscription ID: ${data.appSubscription.id} (Status: ${data.appSubscription.status})`);

    // Extract usage line item ID for overage billing
    const lineItems = data.appSubscription.lineItems || [];
    const usageLineItem = lineItems.find((item: any) =>
      item.plan?.pricingDetails?.__typename === 'AppUsagePricing'
    );
    console.log(`[BILLING] Usage Line Item ID: ${usageLineItem?.id || 'N/A'}`);

    // DO NOT save to database yet - wait for webhook confirmation when user approves
    // The webhook will handle database updates when subscription becomes ACTIVE

    return json({
      success: true,
      confirmationUrl: data.confirmationUrl,
      plan: selectedPlan,
      subscriptionId: data.appSubscription.id,
      usageLineItemId: usageLineItem?.id || null,
      status: data.appSubscription.status
    });
    
  } catch (error) {
    console.error("Subscription creation failed:", error);
    return json({ error: `Failed to create subscription: ${error.message}` }, { status: 500 });
  }
}

// ========== PLAN CARD COMPONENT ==========
function PlanCard({ tierKey, tier, isSelected, onSelect, isPopular = false, isActive = false }) {
  return (
    <div
      onClick={() => onSelect(tierKey)}
      className={isSelected ? "plan-card-selected" : ""}
      style={{ cursor: "pointer" }}
    >
      <style>{`
        .plan-card-selected .Polaris-ShadowBevel {
          outline: 2px solid #52f490;
          outline-offset: -2px;
          border-radius: 12px;
        }
      `}</style>
      <Card>
        <BlockStack gap="400">
          <InlineStack gap="200" align="start" blockAlign="center">
            <Text variant="headingLg" as="h3">{tier.name}</Text>
            {isPopular && <Badge tone="success">Most Popular</Badge>}
          </InlineStack>

          <Text variant="headingLg" as="p">
            ${tier.price}
            <Text as="span" variant="bodySm" tone="subdued">/month</Text>
          </Text>

          <BlockStack gap="300">
            <Text variant="bodyMd" tone="subdued">
              Up to {tier.limit} subscriptions
            </Text>
            <Text variant="bodyMd" tone="subdued">
              ${tier.overageRate} per additional subscription
            </Text>
            <Text variant="bodyMd" tone="subdued">
              {tier.description}
            </Text>
          </BlockStack>

          {isActive || isSelected ? (
            <Banner tone="success">
              <Text as="p" fontWeight="semibold">
                {isActive ? "Setup Complete!" : "Ready to activate"}
              </Text>
            </Banner>
          ) : (
            <Banner tone="info">
              <Text as="p" fontWeight="semibold">Click to select this plan</Text>
            </Banner>
          )}
        </BlockStack>
      </Card>
    </div>
  );
}

// ========== MAIN COMPONENT ==========
export default function BillingPage() {
  const { shop, isDevelopmentStore, hasActivePayment, currentPlan, shouldRedirect, billingTestMode } = useLoaderData();
  const navigate = useNavigate();
  const fetcher = useFetcher();
  const app = useAppBridge();
  // 🚦 PILOT: everyone is on the Free Pilot plan; it stays selected (paid plans are disabled).
  const [selectedPlan, setSelectedPlan] = useState("FREE_PILOT");

  // Handle billing confirmation redirect  
  useEffect(() => {
    if (fetcher.data && fetcher.data.success && fetcher.data.confirmationUrl) {
      console.log(`[BILLING] Navigating to confirmation URL`);
      
      // Use window.parent to navigate the parent Shopify admin frame
      // This avoids X-Frame-Options error while preserving Shopify context
      try {
        if (window.parent && window.parent !== window) {
          // We're in an iframe, navigate the parent window
          window.parent.location.href = fetcher.data.confirmationUrl;
        } else {
          // Fallback for non-iframe context
          window.location.href = fetcher.data.confirmationUrl;
        }
      } catch (error) {
        console.error('Redirect failed:', error);
        // Final fallback - open in new tab if cross-origin restrictions apply
        window.open(fetcher.data.confirmationUrl, '_blank');
      }
    }
  }, [fetcher.data]);

  // Handle redirect when billing is already active
  useEffect(() => {
    if (shouldRedirect && hasActivePayment) {
      navigate("/app");
    }
  }, [shouldRedirect, hasActivePayment, navigate]);

  // Show special UI for development stores (unless in UAT test mode)
  if (isDevelopmentStore && !billingTestMode) {
    return (
      <Page 
        title="Billing Information"
        primaryAction={{
          content: "Back to Dashboard",
          onAction: () => navigate("/app"),
        }}
      >
        <BlockStack gap="500">
          <Banner tone="success">
            <BlockStack gap="200">
              <Text variant="headingMd">Development Store - Free Access</Text>
              <Text>
                This is a development store, so you have free access to all subscription features.
                No billing setup is required!
              </Text>
            </BlockStack>
          </Banner>

          {/* Plan Preview - Show what production stores would see */}
          <Card>
            <BlockStack gap="300">
              <Text variant="headingMd">Production Store Pricing (Preview)</Text>
              <Text variant="bodyMd" tone="subdued">
                This is what production stores would see when setting up billing:
              </Text>

              <InlineGrid columns="4" gap="300">
                {['STARTER', 'GROWTH', 'PROFESSIONAL', 'ENTERPRISE'].map((tierKey) => {
                  const tier = PRICING_TIERS[tierKey];
                  return (
                    <Card key={tierKey}>
                      <BlockStack gap="200">
                        <InlineStack gap="200" align="start" blockAlign="center">
                          <Text variant="headingMd">{tier.name}</Text>
                          {(tierKey === 'STARTER' || tierKey === 'ENTERPRISE') && (
                            <Badge tone="success">Most Popular</Badge>
                          )}
                        </InlineStack>
                        <Text variant="headingLg">${tier.price}<Text as="span" variant="bodySm" tone="subdued">/month</Text></Text>
                        <Text variant="bodyMd" tone="subdued">Up to {tier.limit} subscriptions</Text>
                        <Text variant="bodyMd" tone="subdued">${tier.overageRate} per additional subscription</Text>
                      </BlockStack>
                    </Card>
                  );
                })}
              </InlineGrid>
            </BlockStack>
          </Card>

          {/* Plan Comparison */}
          <Card>
            <BlockStack gap="300">
              <Text variant="headingMd">Plan Comparison</Text>
              <DataTable
                columnContentTypes={["text", "text", "text", "text", "text"]}
                headings={["Feature", "Starter", "Growth", "Professional", "Enterprise"]}
                rows={[
                  ["Monthly Subscriptions", "10", "40", "150", "250"],
                  ["Overage Rate", "$8", "$6", "$5", "$5"],
                  ["Support", "Email", "Priority", "Priority", "Dedicated"],
                ]}
              />
            </BlockStack>
          </Card>
        </BlockStack>
      </Page>
    );
  }

  const pilotTier = PRICING_TIERS["FREE_PILOT"];

  return (
    <Page
      title="Your Plan"
      primaryAction={{
        content: "Back to Dashboard",
        onAction: () => navigate("/app"),
      }}
    >
      <BlockStack gap="500">
        {/* UAT Test Mode Banner for dev stores */}
        {isDevelopmentStore && billingTestMode && (
          <Banner tone="info">
            <BlockStack gap="200">
              <Text variant="headingMd">UAT Test Mode</Text>
              <Text>
                This is a development store running in test mode. Billing subscriptions created here will be test charges,
                not real payments. Perfect for testing your billing flow!
              </Text>
            </BlockStack>
          </Banner>
        )}

        {/* Pilot Banner */}
        <Banner tone="success">
          <BlockStack gap="200">
            <Text variant="headingMd">You're on the Free Pilot plan</Text>
            <Text>
              All features are included with no charges during the pilot. There's nothing to set up — you're good to go.
            </Text>
          </BlockStack>
        </Banner>

        {/* Free Pilot Plan — prominent, auto-selected */}
        <div className="free-pilot-selected">
          <style>{`
            .free-pilot-selected .Polaris-ShadowBevel {
              outline: 2px solid #52f490;
              outline-offset: -2px;
              border-radius: 12px;
            }
          `}</style>
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <InlineStack gap="200" align="start" blockAlign="center">
                  <Text variant="headingLg" as="h3">{pilotTier.name}</Text>
                  <Badge tone="success">Your plan</Badge>
                </InlineStack>
                <Text variant="headingLg" as="p">
                  $0<Text as="span" variant="bodySm" tone="subdued">/month during pilot</Text>
                </Text>
              </InlineStack>

              <BlockStack gap="200">
                <Text variant="bodyMd">✓ Access to all StackBack features unlocked</Text>
                <Text variant="bodyMd">✓ No per-subscription surcharges</Text>
                <Text variant="bodyMd">✓ No monthly fee — completely free during the pilot</Text>
              </BlockStack>

              <InlineStack>
                <Button disabled>Included — no setup needed</Button>
              </InlineStack>
            </BlockStack>
          </Card>
        </div>

        {/* Paid plans — visible but disabled during the pilot */}
        <BlockStack gap="300">
          <Text variant="headingLg">Plans after the pilot</Text>
          <Text variant="bodyMd" tone="subdued">
            These plans become available once the pilot ends. They're locked for now — no action needed.
          </Text>

          <InlineGrid columns="4" gap="300">
            {['STARTER', 'GROWTH', 'PROFESSIONAL', 'ENTERPRISE'].map((tierKey) => {
              const tier = PRICING_TIERS[tierKey];
              return (
                <div key={tierKey} style={{ opacity: 0.55, cursor: "not-allowed" }}>
                  <Card>
                    <BlockStack gap="200">
                      <InlineStack gap="200" align="start" blockAlign="center">
                        <Text variant="headingMd">{tier.name}</Text>
                        <Badge tone="info">Available after pilot</Badge>
                      </InlineStack>
                      <Text variant="headingLg">${tier.price}<Text as="span" variant="bodySm" tone="subdued">/month</Text></Text>
                      <Text variant="bodyMd" tone="subdued">Up to {tier.limit} subscriptions</Text>
                      <Text variant="bodyMd" tone="subdued">${tier.overageRate} per additional subscription</Text>
                    </BlockStack>
                  </Card>
                </div>
              );
            })}
          </InlineGrid>
        </BlockStack>

        {/* Plan Comparison */}
        <Card>
          <BlockStack gap="300">
            <Text variant="headingMd">Plan Comparison</Text>
            <DataTable
              columnContentTypes={["text", "text", "text", "text", "text"]}
              headings={["Feature", "Starter", "Growth", "Professional", "Enterprise"]}
              rows={[
                ["Monthly Subscriptions", "10", "40", "150", "250"],
                ["Overage Rate", "$8", "$6", "$5", "$5"],
                ["Support", "Email", "Priority", "Priority", "Dedicated"],
              ]}
            />
          </BlockStack>
        </Card>

      </BlockStack>
    </Page>
  );
}