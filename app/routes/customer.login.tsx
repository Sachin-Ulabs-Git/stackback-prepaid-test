// Create file: app/routes/customer.login.tsx

import { useState } from "react";
import { json } from "@remix-run/node";
import { useActionData, useLoaderData, useNavigation, Form } from "@remix-run/react";
import {
  Page,
  Card,
  Button,
  TextField,
  BlockStack,
  Text,
  Banner,
  Box,
} from "@shopify/polaris";
import { sendCustomerMagicLink, getCustomerByShopifyId } from "../models/Subscribe.server";
import { testSupabaseConnection } from "../lib/supabase.server";

export async function action({ request }) {
  const formData = await request.formData();
  const action = formData.get("action");
  
  if (action === "send_magic_link") {
    const email = formData.get("email") as string;
    const shop = formData.get("shop") as string;
    const shopify_customer_id = formData.get("shopify_customer_id") as string;
    
    if (!email || !shop) {
      return json({
        success: false,
        error: "Email and shop are required"
      });
    }

    // Test Supabase connection first
    const connectionOk = await testSupabaseConnection();
    if (!connectionOk) {
      return json({
        success: false,
        error: "Authentication service is currently unavailable. Please try again later."
      });
    }

    // Send magic link
    const result = await sendCustomerMagicLink(
      email, 
      shop, 
      shopify_customer_id || undefined
    );
    
    return json(result);
  }
  
  return json({ success: false, error: "Invalid action" });
}

export async function loader({ request }) {
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop") || "";
  const email = url.searchParams.get("email") || "";
  const customer_id = url.searchParams.get("customer_id") || "";
  const isProxy = url.searchParams.get("proxy") === "true";
  
  // Pre-fill customer data if ID provided
  let customer = null;
  if (customer_id) {
    try {
      customer = await getCustomerByShopifyId(customer_id);
    } catch (error) {
      console.error("Error fetching customer:", error);
    }
  }
  
  return json({ 
    shop, 
    email: customer?.email || email,
    customer_id: customer?.shopify_customer_id || customer_id,
    customer_name: customer ? `${customer.first_name} ${customer.last_name}`.trim() : "",
    isProxy
  });
}

export default function CustomerLoginPage() {
  const { shop, email: initialEmail, customer_id, customer_name, isProxy } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const [email, setEmail] = useState(initialEmail);
  const isLoading = navigation.state === "submitting";

  return (
    <Page title={isProxy ? "Stackback Portal" : "Customer Portal"} narrowWidth>
      <Box paddingBlock="800">
        <Card>
          <BlockStack gap="500">
            <Box textAlign="center">
              <Text as="h1" variant="headingLg">
                🔗 Secure Login
              </Text>
              {customer_name && (
                <Text variant="bodyMd" tone="subdued">
                  Welcome back, {customer_name}!
                </Text>
              )}
            </Box>
            
            <Text variant="bodyMd" alignment="center" tone="subdued">
              Enter your email to receive a secure login link for your subscription dashboard
            </Text>

            {actionData?.success === false && (
              <Banner title="Unable to Send Login Link" tone="critical">
                {actionData.error}
              </Banner>
            )}

            {actionData?.success === true && (
              <Banner title="Magic Link Sent! 📧" tone="success">
                <BlockStack gap="300">
                  <Text as="p">
                    <strong>Check your email inbox</strong> for a secure login link.
                  </Text>
                  <Text as="p" tone="subdued">
                    • The link will expire in 1 hour for security<br/>
                    • Each link works only once<br/>
                    • Check your spam folder if you don't see it<br/>
                    • Click the link to be automatically signed in
                  </Text>
                </BlockStack>
              </Banner>
            )}

            <Form method="post">
              <BlockStack gap="400">
                <TextField
                  label="Email Address"
                  type="email"
                  value={email}
                  onChange={setEmail}
                  placeholder="your.email@example.com"
                  autoComplete="email"
                  helpText="We'll send a secure login link to this email"
                  required
                />

                <input type="hidden" name="action" value="send_magic_link" />
                <input type="hidden" name="email" value={email} />
                <input type="hidden" name="shop" value={shop} />
                <input type="hidden" name="shopify_customer_id" value={customer_id} />

                <Button
                  submit
                  primary
                  loading={isLoading}
                  disabled={!email || isLoading}
                  size="large"
                >
                  {isLoading ? "Sending Magic Link..." : "Send Magic Link"}
                </Button>
              </BlockStack>
            </Form>

            <Box paddingBlockStart="400" borderColor="border" borderBlockStartWidth="025">
              <BlockStack gap="200">
                <Text variant="headingSm" alignment="center">
                  🔒 Powered by Supabase
                </Text>
                <Text variant="bodySm" alignment="center" tone="subdued">
                  • Enterprise-grade security & reliability<br/>
                  • No passwords to remember or manage<br/>
                  • Each link is unique and expires automatically<br/>
                  • Access your subscription details securely
                </Text>
              </BlockStack>
            </Box>

            {shop && (
              <Text variant="bodySm" alignment="center" tone="subdued">
                Accessing subscriptions for: <strong>{shop}</strong>
              </Text>
            )}
          </BlockStack>
        </Card>
      </Box>
    </Page>
  );
}