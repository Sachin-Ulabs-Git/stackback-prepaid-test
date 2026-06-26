import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Page,
  Card,
  Banner,
  BlockStack,
  Text,
  InlineStack,
  Badge,
  Divider,
  Link,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";

export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request);
  
  // Check subscription eligibility for this shop
  let subscriptionEligible = null;
  let shopDetails = null;
  try {
    console.log(`🔍 REVIEWER-INFO: Testing subscription eligibility for ${session.shop}`);
    
    const response = await admin.graphql(`
      query {
        shop {
          features {
            eligibleForSubscriptions
          }
          plan {
            displayName
            partnerDevelopment
          }
          myshopifyDomain
          primaryDomain {
            host
          }
        }
      }
    `);
    
    const data = await response.json();
    console.log(`📊 REVIEWER-INFO: Full GraphQL response:`, JSON.stringify(data, null, 2));
    
    subscriptionEligible = data.data?.shop?.features?.eligibleForSubscriptions;
    shopDetails = data.data?.shop;
    
    console.log(`✅ REVIEWER-INFO: Subscription eligibility for ${session.shop}: ${subscriptionEligible}`);
    console.log(`🏪 REVIEWER-INFO: Shop plan: ${shopDetails?.plan?.displayName}, isDev: ${shopDetails?.plan?.partnerDevelopment}`);
    
  } catch (error) {
    console.error("❌ REVIEWER-INFO: Error checking subscription eligibility:", error);
  }
  
  return json({
    shop: session.shop,
    subscriptionEligible,
    shopDetails,
  });
}

export default function ReviewerInfoPage() {
  const { shop, subscriptionEligible, shopDetails } = useLoaderData();

  return (
    <Page
      title="For Shopify App Reviewers"
    >
      <BlockStack gap="500">
        {/* Header Banner */}
        <Banner tone="info">
          <BlockStack gap="200">
            <Text variant="headingMd">👋 Welcome, Shopify App Review Team!</Text>
          </BlockStack>
        </Banner>

        {/* Dawn Theme Issue */}
        <Card>
          <BlockStack gap="400">
            <Text variant="headingMd">⚠️ Important: Dawn Theme Conflict</Text>
            <Text variant="bodyMd">
              We have identified an issue in Dawn theme that gets generated with test-data, where there is a theme native selling plan widget, which conflicts with subscription apps widget. If you run into the same problem see this screencast to remove relevant code from the theme: 
            </Text>
            <div style={{ 
              background: "#f6f6f7", 
              padding: "12px", 
              borderRadius: "6px",
              fontFamily: "Monaco, Consolas, monospace",
              fontSize: "14px",
              userSelect: "all",
              cursor: "text"
            }}>
              https://www.loom.com/share/19e0957b4abf4895bec4f29919a5a75f?sid=f50c0e3b-2c67-4a20-95ad-6aa15c0586d0
            </div>
            <Text variant="bodyMd" tone="subdued">
              This issue doesn't arise in any other theme.
            </Text>
          </BlockStack>
        </Card>

        {/* Cart Transform Extension Delay */}
        <Card>
          <BlockStack gap="400">
            <Text variant="headingMd">⏱️ Cart Transform Extension Setup Delay</Text>
            <Text variant="bodyMd">
              For all plans with "Freebies" or "Customer Picks Duration" we use cart transform extension, it takes 15 mins from the time you click on "Run Auto Setup" on first setup screen for Shopify servers to compile and distribute this extension such that it affects shop's storefront. For those 15 mins ADD TO CART won't add the subscription to cart, please keep that in mind.
            </Text>
          </BlockStack>
        </Card>

        {/* Shipping Profile Zones */}
        <Card>
          <BlockStack gap="400">
            <Text variant="headingMd">🚚 Shipping Profile Zone Configuration</Text>
            <Text variant="bodyMd">
              When setting up Custom shipping profile ensure you add all the zones that are activated in general profile or at least the Zone you are testing for, otherwise you will run into "Product not available in your zone" on checkout.
            </Text>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}