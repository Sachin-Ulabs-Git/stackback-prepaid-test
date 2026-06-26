// app/routes/customer.auth.callback.tsx
import { useState, useEffect } from "react";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { Page, Card, BlockStack, Text, Spinner, Banner, Button } from "@shopify/polaris";

export async function loader({ request }) {
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop");
  const customer_id = url.searchParams.get("customer_id");
  const isProxy = url.searchParams.get("proxy") === "true";
  
  // Just return the query parameters, hash will be handled client-side
  return json({ 
    shop: shop || "",
    customer_id: customer_id || "",
    isProxy
  });
}

export default function AuthCallbackPage() {
  const { shop, customer_id, isProxy } = useLoaderData();
  const [status, setStatus] = useState("processing");
  const [error, setError] = useState("");

  useEffect(() => {
    handleAuthentication();
  }, []);

  const handleAuthentication = async () => {
    try {
      // Get hash parameters from browser
      const hashParams = new URLSearchParams(window.location.hash.substring(1));
      const accessToken = hashParams.get('access_token');
      const tokenType = hashParams.get('token_type');
      const type = hashParams.get('type');

      console.log("🔍 Hash parameters:", { 
        hasAccessToken: !!accessToken, 
        tokenType, 
        type 
      });

      if (!accessToken) {
        setStatus("error");
        setError("No access token found in URL. Please request a new magic link.");
        return;
      }

      // Process authentication on server
      const response = await fetch('/customer/auth/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          access_token: accessToken,
          shop: shop,
          customer_id: customer_id || null
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();

      if (result.success) {
        console.log("✅ Authentication successful, redirecting...");
        
        if (isProxy) {
          // Option 1: Redirect to Shopify customer login first, then to portal
          // This establishes a Shopify customer session so logged_in_customer_id works
          // We need to force customer login to establish the session
          const returnUrl = encodeURIComponent(`https://${shop}/apps/stackback-portal`);
          const shopifyLoginUrl = `https://${shop}/account/login?return_url=${returnUrl}`;
          console.log("🔗 Redirecting to Shopify login:", shopifyLoginUrl);
          window.location.href = shopifyLoginUrl;
        } else {
          // Regular app dashboard
          window.location.replace('/customer/dashboard');
        }
      } else {
        setStatus("error");
        setError(result.error || "Authentication failed");
      }

    } catch (error) {
      console.error("❌ Authentication error:", error);
      setStatus("error");
      setError("Something went wrong during authentication. Please try again.");
    }
  };

  if (status === "error") {
    return (
      <Page title="Authentication Error" narrowWidth>
        <Card>
          <BlockStack gap="400">
            <Banner title="Authentication Failed" tone="critical">
              {error}
            </Banner>
            
            <Text as="p" alignment="center">
              <Button
                url={`/customer/login${shop ? `?shop=${shop}` : ''}${isProxy ? '&proxy=true' : ''}`}
                primary
              >
                Request New Magic Link
              </Button>
            </Text>
          </BlockStack>
        </Card>
      </Page>
    );
  }

  return (
    <Page title="Signing You In" narrowWidth>
      <Card>
        <BlockStack gap="400" align="center">
          <Spinner size="large" />
          <Text as="h2" variant="headingMd" alignment="center">
            Authenticating with Supabase...
          </Text>
          <Text variant="bodyMd" alignment="center" tone="subdued">
            Please wait while we process your secure login.
          </Text>
        </BlockStack>
      </Card>
    </Page>
  );
}