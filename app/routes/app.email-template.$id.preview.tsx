import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  BlockStack,
  Text,
  Divider,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { getTemplateById } from "../services/email-templates.server";
import { previewTemplate } from "../services/email-ses.server";
import { DEFAULT_TEMPLATE_VARIABLES } from "../constants/email-templates-v2";
import { getBrandSettings } from "../models/Subscribe.server";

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

  // Get sample variables for this template type
  const sampleVariables = DEFAULT_TEMPLATE_VARIABLES[template.template_type as keyof typeof DEFAULT_TEMPLATE_VARIABLES] || {};

  // Merge: sample data as base, then override with actual shop data
  const previewVariables = {
    ...sampleVariables,
    // Brand settings (actual shop data)
    brand_logo_url: brandSettings.brand_logo_url || sampleVariables.brand_logo_url,
    brand_primary_color: brandSettings.brand_primary_color || sampleVariables.brand_primary_color,
    brand_secondary_color: brandSettings.brand_secondary_color || "#1a1a1a",
    // Shop info
    shop_name: brandSettings.merchant_name || brandSettings.shop_name || sampleVariables.shop_name,
    shop_domain: brandSettings.shop_domain || shop,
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

  // Generate preview
  const preview = await previewTemplate({
    templateId: template.id,
    shop,
    sampleVariables: previewVariables,
  });

  return json({
    template,
    preview: preview.success ? preview.preview : null,
    error: preview.success ? null : preview.error,
  });
};

export default function EmailTemplatePreview() {
  const { template, preview, error } = useLoaderData<typeof loader>();
  const navigate = useNavigate();

  return (
    <Page
      title={`Preview: ${template.name}`}
      backAction={{ onAction: () => navigate("/app/email-template") }}
      primaryAction={{
        content: "Edit Template",
        onAction: () => navigate(`/app/email-template/${template.id}`),
      }}
    >
      <Layout>
        {error && (
          <Layout.Section>
            <Card>
              <Text as="p" tone="critical">
                Error generating preview: {error}
              </Text>
            </Card>
          </Layout.Section>
        )}

        {preview && (
          <>
            <Layout.Section>
              <Card>
                <BlockStack gap="400">
                  <div>
                    <Text as="h2" variant="headingMd">
                      Subject Line
                    </Text>
                    <Text as="p" variant="bodyLg">
                      {preview.subject}
                    </Text>
                  </div>

                  <Divider />

                  <div>
                    <Text as="h2" variant="headingMd">
                      HTML Preview
                    </Text>
                    <div
                      style={{
                        border: "1px solid #e0e0e0",
                        borderRadius: "8px",
                        padding: "20px",
                        marginTop: "10px",
                        backgroundColor: "#fff",
                      }}
                      dangerouslySetInnerHTML={{ __html: preview.html }}
                    />
                  </div>
                </BlockStack>
              </Card>
            </Layout.Section>

            <Layout.Section>
              <Card>
                <BlockStack gap="300">
                  <Text as="h2" variant="headingMd">
                    Plain Text Version
                  </Text>
                  <div
                    style={{
                      whiteSpace: "pre-wrap",
                      fontFamily: "monospace",
                      backgroundColor: "#f5f5f5",
                      padding: "15px",
                      borderRadius: "4px",
                    }}
                  >
                    {preview.text}
                  </div>
                </BlockStack>
              </Card>
            </Layout.Section>
          </>
        )}
      </Layout>
    </Page>
  );
}
