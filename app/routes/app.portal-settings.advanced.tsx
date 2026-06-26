import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import {
  Page,
  BlockStack,
  Card,
  Text,
  Button,
  InlineStack,
  Banner,
  TextField,
  Checkbox,
  Divider,
} from "@shopify/polaris";
import { useState } from "react";
import { getShopPortalSettings, updateShopPortalSettings } from "../services/portal-templates.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);

  // Get shop's portal settings (pass admin to create metaobject for new shops)
  const shopSettings = await getShopPortalSettings(session.shop, admin);

  return json({
    shop: session.shop,
    customCSS: shopSettings.custom_css || "",
    customDomain: shopSettings.custom_domain || "",
    isEnabled: shopSettings.is_enabled !== false, // default true
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const action = formData.get("action");

  if (action === "save") {
    const customCSS = formData.get("customCSS") as string;
    const customDomain = formData.get("customDomain") as string;
    const isEnabled = formData.get("isEnabled") === "true";

    await updateShopPortalSettings(session.shop, {
      custom_css: customCSS || null,
      custom_domain: customDomain || null,
      is_enabled: isEnabled,
    });

    return json({ success: true, message: "Advanced settings saved successfully!" });
  }

  if (action === "clear") {
    await updateShopPortalSettings(session.shop, {
      custom_css: null,
      custom_domain: null,
    });

    return json({ success: true, message: "Custom CSS and domain cleared!" });
  }

  return json({ success: false, error: "Invalid action" });
}

export default function AdvancedSettingsPage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  // Local state
  const [customCSS, setCustomCSS] = useState(data.customCSS);
  const [customDomain, setCustomDomain] = useState(data.customDomain);
  const [isEnabled, setIsEnabled] = useState(data.isEnabled);

  const handleSave = () => {
    const formData = new FormData();
    formData.append("action", "save");
    formData.append("customCSS", customCSS);
    formData.append("customDomain", customDomain);
    formData.append("isEnabled", isEnabled.toString());
    fetcher.submit(formData, { method: "post" });
  };

  const handleClear = () => {
    if (confirm("Are you sure you want to clear all custom CSS and domain settings?")) {
      const formData = new FormData();
      formData.append("action", "clear");
      fetcher.submit(formData, { method: "post" });

      // Reset local state
      setCustomCSS("");
      setCustomDomain("");
    }
  };

  const isLoading = fetcher.state === "submitting";

  return (
    <Page
      title="Advanced Settings"
      subtitle="Custom CSS and domain configuration"
      backAction={{ content: "Templates", url: "/app/portal-settings/templates" }}
    >
      <BlockStack gap="400">
        {/* Success/Error messages */}
        {fetcher.data?.success && (
          <Banner tone="success">
            <Text as="p">{fetcher.data.message}</Text>
          </Banner>
        )}
        {fetcher.data?.error && (
          <Banner tone="critical">
            <Text as="p">{fetcher.data.error}</Text>
          </Banner>
        )}

        {/* Info banner */}
        <Banner tone="info">
          <Text as="p">
            Advanced settings allow you to add custom CSS and configure a custom domain for your customer portal.
            Use these features if you need more control beyond the template customization options.
          </Text>
        </Banner>

      {/* Portal Enable/Disable */}
      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd" fontWeight="semibold">
            Portal Status
          </Text>
          <Divider />
          <Checkbox
            label="Enable customer portal"
            checked={isEnabled}
            onChange={setIsEnabled}
            helpText="When disabled, customers won't be able to access the portal"
          />
        </BlockStack>
      </Card>

      {/* Custom Domain */}
      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd" fontWeight="semibold">
            Custom Domain
          </Text>
          <Divider />
          <TextField
            label="Custom Domain (Optional)"
            value={customDomain}
            onChange={setCustomDomain}
            placeholder="portal.yourdomain.com"
            helpText="Configure a custom domain for your customer portal. Leave empty to use the default Shopify app proxy URL."
            autoComplete="off"
          />
          <Banner tone="warning">
            <Text as="p">
              <strong>Note:</strong> After adding a custom domain, you'll need to configure DNS settings
              to point to your Shopify store. Contact support for DNS configuration help.
            </Text>
          </Banner>
        </BlockStack>
      </Card>

      {/* Custom CSS */}
      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd" fontWeight="semibold">
            Custom CSS
          </Text>
          <Divider />
          <Text as="p" tone="subdued">
            Add custom CSS to override template styles or add completely custom styles.
            This CSS will be applied after the template CSS.
          </Text>
          <div>
            <textarea
              value={customCSS}
              onChange={(e) => setCustomCSS(e.target.value)}
              placeholder={`/* Add your custom CSS here */\n\n.welcome-banner-container {\n  /* your styles */\n}\n\n.subscription-card {\n  /* your styles */\n}`}
              style={{
                width: "100%",
                minHeight: "400px",
                fontFamily: "monospace",
                fontSize: "14px",
                padding: "12px",
                border: "1px solid #ddd",
                borderRadius: "8px",
                backgroundColor: "#f9fafb",
                resize: "vertical",
              }}
            />
          </div>
          <Banner tone="warning">
            <Text as="p">
              <strong>Warning:</strong> Custom CSS can break your portal layout if not used carefully.
              Always test changes in the Customize tab's preview before saving.
            </Text>
          </Banner>
        </BlockStack>
      </Card>

      {/* CSS Class Reference */}
      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd" fontWeight="semibold">
            Available CSS Classes
          </Text>
          <Divider />
          <Text as="p" tone="subdued">
            Common CSS classes you can target in your custom CSS:
          </Text>
          <div
            style={{
              backgroundColor: "#f9fafb",
              padding: "16px",
              borderRadius: "8px",
              fontFamily: "monospace",
              fontSize: "13px",
            }}
          >
            <Text as="p" fontWeight="medium">Layout:</Text>
            <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
              <li>.page-width - Main container</li>
              <li>.nav-sidebar - Navigation sidebar</li>
              <li>.nav-link - Navigation links</li>
            </ul>

            <Text as="p" fontWeight="medium">Welcome Banner:</Text>
            <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
              <li>.welcome-banner-container - Banner wrapper</li>
              <li>.welcome-banner-heading - Main heading</li>
              <li>.welcome-banner-description - Description text</li>
            </ul>

            <Text as="p" fontWeight="medium">Subscription Cards:</Text>
            <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
              <li>.subscription-card - Individual subscription card</li>
              <li>.product-card - Product within subscription</li>
              <li>.view-details-btn - View details button</li>
              <li>.badge-active / .badge-paused / .badge-cancelled - Status badges</li>
            </ul>

            <Text as="p" fontWeight="medium">Order Timeline:</Text>
            <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
              <li>.order-timeline - Timeline container</li>
              <li>.order-timeline-item - Individual timeline item</li>
              <li>.order-status-badge - Order status badge</li>
            </ul>
          </div>
        </BlockStack>
      </Card>

      {/* Action Buttons */}
      <InlineStack gap="200">
        <Button
          variant="primary"
          onClick={handleSave}
          loading={isLoading && fetcher.formData?.get("action") === "save"}
        >
          Save Advanced Settings
        </Button>
        <Button
          onClick={handleClear}
          loading={isLoading && fetcher.formData?.get("action") === "clear"}
          tone="critical"
        >
          Clear Custom CSS & Domain
        </Button>
      </InlineStack>

      {/* Preview Link */}
      <Banner>
        <Text as="p">
          <strong>Tip:</strong> After saving custom CSS, go to the Customize tab to preview your changes
          in the live preview window before making them public.
        </Text>
      </Banner>
      </BlockStack>
    </Page>
  );
}
