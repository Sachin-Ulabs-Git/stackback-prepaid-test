import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useNavigate, useActionData, useSubmit } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  FormLayout,
  TextField,
  Button,
  BlockStack,
  Text,
  Banner,
} from "@shopify/polaris";
import { useState, useEffect } from "react";
import { authenticate } from "../shopify.server";
import { getTemplateById } from "../services/email-templates.server";
import { sendTestEmail } from "../services/email-ses.server";
import { DEFAULT_TEMPLATE_VARIABLES } from "../constants/email-templates-v2";
import { getBrandSettings } from "../models/Subscribe.server";

/**
 * Build preview variables by merging sample data with actual shop data
 */
function buildPreviewVariables(
  templateType: string,
  brandSettings: Record<string, any>
): Record<string, any> {
  const sampleVariables = DEFAULT_TEMPLATE_VARIABLES[templateType as keyof typeof DEFAULT_TEMPLATE_VARIABLES] || {};

  return {
    ...sampleVariables,
    // Brand settings (actual shop data)
    brand_logo_url: brandSettings.brand_logo_url || sampleVariables.brand_logo_url,
    brand_primary_color: brandSettings.brand_primary_color || sampleVariables.brand_primary_color,
    brand_secondary_color: brandSettings.brand_secondary_color || "#1a1a1a",
    // Shop info
    shop_name: brandSettings.merchant_name || brandSettings.shop_name || sampleVariables.shop_name,
    shop_domain: brandSettings.shop_domain || sampleVariables.shop_domain,
    // Merchant info
    merchant_name: brandSettings.merchant_name || sampleVariables.merchant_name,
    merchant_address_line1: brandSettings.merchant_address_line1 || sampleVariables.merchant_address_line1,
    merchant_address_line2: brandSettings.merchant_address_line2 || sampleVariables.merchant_address_line2,
    merchant_city: brandSettings.merchant_city || sampleVariables.merchant_city,
    merchant_state: brandSettings.merchant_state || sampleVariables.merchant_state,
    merchant_postcode: brandSettings.merchant_postcode || sampleVariables.merchant_postcode,
    merchant_country: brandSettings.merchant_country || sampleVariables.merchant_country,
    support_email: brandSettings.support_email || sampleVariables.support_email,
  };
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const { shop } = session;
  const { id } = params;

  const template = await getTemplateById(parseInt(id!));

  if (!template) {
    throw new Response("Template not found", { status: 404 });
  }

  // Get actual brand settings from database
  const brandSettings = await getBrandSettings(shop);
  const previewVariables = buildPreviewVariables(template.template_type, brandSettings);

  return json({
    template,
    shop: session.shop,
    defaultEmail: session.email || "",
    previewVariables,
  });
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const { shop } = session;
  const formData = await request.formData();

  const recipientEmail = formData.get("recipientEmail") as string;
  const template = await getTemplateById(parseInt(params.id!));

  if (!template) {
    return json({ success: false, error: "Template not found" });
  }

  // Get actual brand settings and build preview variables
  const brandSettings = await getBrandSettings(shop);
  const previewVariables = buildPreviewVariables(template.template_type, brandSettings);

  const result = await sendTestEmail({
    shop: session.shop,
    templateId: template.id,
    recipientEmail,
    sampleVariables: previewVariables,
  });

  return json(result);
};

export default function EmailTemplateTest() {
  const { template, defaultEmail, previewVariables } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigate = useNavigate();
  const submit = useSubmit();

  const [recipientEmail, setRecipientEmail] = useState(defaultEmail);
  const [isSending, setIsSending] = useState(false);

  // Reset loading state when action completes
  useEffect(() => {
    if (actionData) {
      console.log('🧪 Action data received:', actionData);
      setIsSending(false);
    }
  }, [actionData]);

  const handleSendTest = () => {
    console.log('🧪 Send test email clicked:', { recipientEmail });

    if (!recipientEmail) {
      alert("Please enter a recipient email address");
      return;
    }

    setIsSending(true);
    const formData = new FormData();
    formData.append("recipientEmail", recipientEmail);
    console.log('🧪 Submitting test email form');
    submit(formData, { method: "post" });
  };

  return (
    <Page
      title={`Test Email: ${template.name}`}
      backAction={{ onAction: () => navigate(`/app/email-template/${template.id}`) }}
    >
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            {actionData?.success && (
              <Banner tone="success">
                <Text as="p">
                  Test email sent successfully! Message ID: {actionData.messageId}
                </Text>
              </Banner>
            )}

            {actionData?.error && (
              <Banner tone="critical">
                <Text as="p">
                  Failed to send test email: {actionData.error}
                </Text>
              </Banner>
            )}

            <Card>
              <BlockStack gap="400">
                <Text as="p" variant="bodyMd">
                  Send a test email to verify your template looks correct. The email will be sent with sample data.
                </Text>

                <FormLayout>
                  <TextField
                    label="Recipient Email"
                    type="email"
                    value={recipientEmail}
                    onChange={setRecipientEmail}
                    autoComplete="email"
                    placeholder="your-email@example.com"
                  />

                  <Button
                    primary
                    onClick={handleSendTest}
                    loading={isSending}
                  >
                    Send Test Email
                  </Button>
                </FormLayout>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>

        <Layout.Section variant="oneThird">
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Preview Data
              </Text>
              <Text as="p" variant="bodyMd">
                The test email will use your actual shop data:
              </Text>
              <BlockStack gap="100">
                {Object.entries(previewVariables || {}).map(([key, value]) => (
                  <Text key={key} as="p" variant="bodySm">
                    <strong>{key}:</strong> {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                  </Text>
                ))}
              </BlockStack>
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
