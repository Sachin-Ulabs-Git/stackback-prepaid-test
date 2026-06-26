// app/routes/app.subscribe-order.create.tsx
import { useState, useEffect } from "react";
import { json, redirect } from "@remix-run/node";
import {
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
  useNavigate,
} from "@remix-run/react";
import { authenticate } from "../shopify.server";
import {
  Card,
  Button,
  Page,
  Text,
  Select,
  BlockStack,
  InlineStack,
  TextField,
  Banner,
  InlineGrid,
  Box,
  Spinner,
  Link,
} from "@shopify/polaris";
import { getPlans } from "../models/Subscribe.server";

// ========== LOADER ==========
export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request);
  
  // Get all active subscription plans
  const plans = await getPlans(session.shop, admin.graphql);
  const activePlans = plans.filter(plan => plan.active);
  
  return json({ 
    plans: activePlans,
    shop: session.shop
  });
}

// ========== ACTION ==========
export async function action({ request }) {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const action = formData.get("action");

  if (action === "create_cart") {
    const planId = formData.get("planId");
    const selectedVariants = JSON.parse(formData.get("selectedVariants") || "[]");
    
    if (!planId || selectedVariants.length === 0) {
      return json({
        success: false,
        error: "Please select a plan and at least one product variant."
      });
    }

    // try {
    //   // Create cart permalink using internal API
    //   const cartResponse = await fetch(`${process.env.SHOPIFY_APP_URL}/api/create-cart-permalink`, {
    //     method: "POST",
    //     headers: {
    //       "Content-Type": "application/json",
    //     },
    //     body: JSON.stringify({
    //       shop: session.shop,
    //       planId: planId,
    //       selectedVariants: selectedVariants,
    //     }),
    //   });

    //   const cartResult = await cartResponse.json();
      
    //   if (cartResult.success) {
    //     return json({
    //       success: true,
    //       checkoutUrl: cartResult.checkoutUrl,
    //       cartId: cartResult.cartId
    //     });
    //   } else {
    //     return json({
    //       success: false,
    //       error: cartResult.error || "Failed to create cart"
    //     });
    //   }
    // } catch (error) {
    //   console.error("Error creating cart:", error);
    //   return json({
    //     success: false,
    //     error: "Failed to create checkout link. Please try again."
    //   });
    // }
    
    // Temporarily disabled - cart creation functionality commented out
    return json({
      success: false,
      error: "Cart creation temporarily disabled"
    });
  }

  return json({ success: false, error: "Invalid action" });
}

// ========== REACT COMPONENT ==========
export default function CreateSubscription() {
  const { plans, shop } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const navigate = useNavigate();

  const [selectedPlan, setSelectedPlan] = useState("");
  const [selectedVariants, setSelectedVariants] = useState([]);
  const [isCreating, setIsCreating] = useState(false);

  const isLoading = navigation.state === "submitting";

  // Get selected plan details
  const planDetails = plans.find(p => p.id === parseInt(selectedPlan));

  // Handle plan selection
  function handlePlanChange(value) {
    setSelectedPlan(value);
    setSelectedVariants([]); // Reset variants when plan changes
  }

  // Handle variant quantity change
  function handleVariantQuantityChange(productId, variantId, quantity) {
    setSelectedVariants(prev => {
      const existing = prev.find(v => v.variantId === variantId);
      if (existing) {
        if (quantity === 0) {
          return prev.filter(v => v.variantId !== variantId);
        }
        return prev.map(v => 
          v.variantId === variantId 
            ? { ...v, quantity: parseInt(quantity) || 1 }
            : v
        );
      } else if (quantity > 0) {
        const product = planDetails.products.find(p => p.productId === productId);
        return [...prev, {
          productId,
          variantId,
          quantity: parseInt(quantity) || 1,
          productTitle: product?.productTitle || "Unknown Product"
        }];
      }
      return prev;
    });
  }

  // Handle form submission
  function handleCreateCart() {
    if (!selectedPlan || selectedVariants.length === 0) return;

    submit(
      {
        action: "create_cart",
        planId: selectedPlan,
        selectedVariants: JSON.stringify(selectedVariants),
      },
      { method: "post" }
    );
  }

  // Effect to handle successful cart creation
  useEffect(() => {
    if (actionData?.success && actionData?.checkoutUrl) {
      setIsCreating(false);
    }
  }, [actionData]);

  const planOptions = [
    { label: "Select a subscription plan...", value: "" },
    ...plans.map(plan => ({
      label: `${plan.title} (${plan.products.length} products)`,
      value: plan.id.toString()
    }))
  ];

  return (
    <Page
      title="Create Manual Subscription"
      subtitle="Generate a checkout link for customers to purchase a subscription"
      backAction={{
        content: "Back to Subscriptions",
        onAction: () => navigate("/app/subscribe-order")
      }}
    >
      <BlockStack gap="500">
        {/* Instructions Banner */}
        <Banner title="How to create a manual subscription">
          <Text as="p">
            1. Select a subscription plan from the dropdown below
            <br />
            2. Choose which products and quantities to include
            <br />
            3. Click "Generate Checkout Link" to create a custom cart
            <br />
            4. Share the checkout link with your customer
          </Text>
        </Banner>

        {/* Plan Selection */}
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              Step 1: Select Subscription Plan
            </Text>
            <Select
              label="Subscription Plan"
              options={planOptions}
              value={selectedPlan}
              onChange={handlePlanChange}
              placeholder="Choose a plan..."
            />
            
            {planDetails && (
              <Box padding="300" background="bg-surface-secondary" borderRadius="200">
                <BlockStack gap="200">
                  <InlineStack align="space-between">
                    <Text variant="bodyMd" fontWeight="semibold">
                      {planDetails.title}
                    </Text>
                    <Text variant="bodySm" color="subdued">
                      {planDetails.options.length} plan options
                    </Text>
                  </InlineStack>
                  {planDetails.internal_title && (
                    <Text variant="bodySm" color="subdued">
                      Internal: {planDetails.internal_title}
                    </Text>
                  )}
                  
                  {/* Show plan options */}
                  <BlockStack gap="100">
                    <Text variant="bodyMd" fontWeight="medium">Available Options:</Text>
                    {planDetails.options.map((option, idx) => (
                      <Text key={idx} variant="bodySm">
                        • {option.title} - Every {option.planFreq.value} {option.planFreq.unit}
                        {option.discount && ` (${option.discount.type === 'percentage' ? option.discount.value + '%' : '₹' + option.discount.value} off)`}
                      </Text>
                    ))}
                  </BlockStack>
                </BlockStack>
              </Box>
            )}
          </BlockStack>
        </Card>

        {/* Product Selection */}
        {planDetails && (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Step 2: Select Products & Quantities
              </Text>
              <Text variant="bodySm" color="subdued">
                Choose which products to include in this subscription order
              </Text>

              <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                {planDetails.products.map((product) => (
                  <Box
                    key={product.productId}
                    padding="400"
                    background="bg-surface"
                    borderRadius="300"
                    borderColor="border"
                    borderWidth="025"
                  >
                    <BlockStack gap="300">
                      <InlineStack gap="300" blockAlign="start">
                        {product.productImage && (
                          <img
                            src={product.productImage}
                            alt={product.productAlt || ""}
                            width={60}
                            height={60}
                            style={{
                              borderRadius: 8,
                              objectFit: "cover",
                              background: "#f0f0f0"
                            }}
                          />
                        )}
                        <BlockStack gap="100">
                          <Text variant="bodyMd" fontWeight="semibold">
                            {product.productTitle || `Product ${product.productId}`}
                          </Text>
                          {product.productDeleted && (
                            <Text variant="bodySm" color="critical">
                              ⚠️ Product deleted in Shopify
                            </Text>
                          )}
                        </BlockStack>
                      </InlineStack>

                      <TextField
                        label="Quantity"
                        type="number"
                        min="0"
                        max="10"
                        value={
                          selectedVariants.find(v => v.variantId === product.productVariantId)?.quantity || 0
                        }
                        onChange={(value) =>
                          handleVariantQuantityChange(
                            product.productId,
                            product.productVariantId,
                            parseInt(value) || 0
                          )
                        }
                        autoComplete="off"
                        helpText="Set to 0 to exclude from cart"
                      />
                    </BlockStack>
                  </Box>
                ))}
              </InlineGrid>
            </BlockStack>
          </Card>
        )}

        {/* Selected Items Summary */}
        {selectedVariants.length > 0 && (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Step 3: Review Selected Items
              </Text>
              <Box
                padding="300"
                background="bg-surface-success-subdued"
                borderRadius="200"
              >
                <BlockStack gap="200">
                  <Text variant="bodyMd" fontWeight="semibold">
                    Cart Preview ({selectedVariants.length} items):
                  </Text>
                  {selectedVariants.map((variant, idx) => (
                    <Text key={idx} variant="bodySm">
                      • {variant.quantity}× {variant.productTitle}
                    </Text>
                  ))}
                </BlockStack>
              </Box>
            </BlockStack>
          </Card>
        )}

        {/* Action Buttons */}
        <Card>
          <InlineStack align="space-between" gap="300">
            <Button
              variant="secondary"
              onClick={() => navigate("/app/subscribe-order")}
            >
              Cancel
            </Button>
            
            <Button
              primary
              onClick={handleCreateCart}
              loading={isLoading}
              disabled={!selectedPlan || selectedVariants.length === 0 || isLoading}
            >
              {isLoading ? "Creating Cart..." : "Generate Checkout Link"}
            </Button>
          </InlineStack>
        </Card>

        {/* Results */}
        {actionData?.success && actionData?.checkoutUrl && (
          <Card>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd" color="success">
                ✅ Checkout Link Created Successfully!
              </Text>
              
              <Box
                padding="400"
                background="bg-surface-success-subdued"
                borderRadius="300"
              >
                <BlockStack gap="300">
                  <Text variant="bodyMd" fontWeight="semibold">
                    Share this link with your customer:
                  </Text>
                  
                  <Box
                    padding="300"
                    background="bg-surface"
                    borderRadius="200"
                    borderColor="border"
                    borderWidth="025"
                  >
                    <Text variant="bodySm" color="subdued" breakWord>
                      {actionData.checkoutUrl}
                    </Text>
                  </Box>
                  
                  <InlineStack gap="200">
                    <Button
                      onClick={() => navigator.clipboard.writeText(actionData.checkoutUrl)}
                      variant="secondary"
                    >
                      Copy Link
                    </Button>
                    
                    <Button
                      url={actionData.checkoutUrl}
                      external
                      variant="primary"
                    >
                      Open Checkout
                    </Button>
                  </InlineStack>
                  
                  <Text variant="bodySm" color="subdued">
                    💡 Tip: This link includes all subscription metadata and will create the subscription when the customer completes checkout.
                  </Text>
                </BlockStack>
              </Box>
            </BlockStack>
          </Card>
        )}

        {/* Error Display */}
        {actionData?.success === false && (
          <Banner title="Error Creating Checkout Link" tone="critical">
            <Text as="p">{actionData.error}</Text>
          </Banner>
        )}
      </BlockStack>
    </Page>
  );
}