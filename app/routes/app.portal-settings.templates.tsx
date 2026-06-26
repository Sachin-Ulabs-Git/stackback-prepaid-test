import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import {
  Page,
  BlockStack,
  InlineGrid,
  Card,
  Text,
  Button,
  Badge,
  InlineStack,
  Banner,
} from "@shopify/polaris";
import { getPortalTemplates, getShopPortalSettings, updateShopPortalSettings, getPortalTemplate } from "../services/portal-templates.server";
import {
  createMetaobjectDefinition,
  upsertTemplateSettingsMetaobject,
  getTemplateConfig,
} from "../services/portal-metaobject.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);

  // Get all available templates
  const templates = await getPortalTemplates();

  // Get shop's current portal settings (pass admin to create metaobject for new shops)
  const shopSettings = await getShopPortalSettings(session.shop, admin);

  return json({
    shop: session.shop,
    templates,
    activeTemplateId: shopSettings.active_template_id,
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const action = formData.get("action");

  if (action === "activate") {
    const templateId = parseInt(formData.get("templateId") as string);

    // Get the template to find its key
    const template = await getPortalTemplate(templateId);
    if (!template) {
      return json({ success: false, error: "Template not found" });
    }

    // Update DB with active template
    await updateShopPortalSettings(session.shop, {
      active_template_id: templateId,
    });

    // Create metaobject definition and instance for this template
    const templateKey = template.template_key;
    const templateConfig = getTemplateConfig(templateKey);

    if (templateConfig) {
      try {
        // Ensure definition exists
        await createMetaobjectDefinition(admin, templateKey);

        // Create instance with default settings
        await upsertTemplateSettingsMetaobject(
          admin,
          session.shop,
          templateKey,
          templateConfig.defaults
        );
        console.log(`✅ Created metaobject instance for ${session.shop} (${templateKey})`);
      } catch (error) {
        console.warn(`⚠️ Failed to create metaobject:`, error);
        // Don't fail - DB is updated, metaobject can be synced later
      }
    }

    return json({ success: true, message: "Template activated successfully!" });
  }

  return json({ success: false, error: "Invalid action" });
}

export default function TemplatesPage() {
  const { templates, activeTemplateId } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  const handleActivateTemplate = (templateId: number) => {
    const formData = new FormData();
    formData.append("action", "activate");
    formData.append("templateId", templateId.toString());
    fetcher.submit(formData, { method: "post" });
  };

  return (
    <Page
      title="Portal Templates"
      subtitle="Select and customize your customer portal template"
      backAction={{ content: "Settings", url: "/app" }}
    >
      <BlockStack gap="400">
        {/* Success message */}
        {fetcher.data?.success && (
          <Banner tone="success" onDismiss={() => {}}>
            <Text as="p">{fetcher.data.message}</Text>
          </Banner>
        )}

        {/* Info banner */}
        <Banner tone="info">
          <Text as="p">
            Choose a template for your customer portal. You can customize colors, fonts, and layout after selecting a template.
          </Text>
        </Banner>

        {/* Templates grid */}
        <InlineGrid columns={{ xs: 1, sm: 2, md: 3 }} gap="400">
          {templates.map((template) => {
            const isActive = template.id === activeTemplateId;
            const isLoading = fetcher.state === "submitting";

            return (
              <Card key={template.id}>
                <BlockStack gap="300">
                  {/* Template preview image */}
                  <div
                    style={{
                      width: "100%",
                      height: "200px",
                      background: template.preview_image
                        ? `url(${template.preview_image})`
                        : "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                      borderRadius: "8px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "white",
                      fontSize: "18px",
                      fontWeight: "bold",
                    }}
                  >
                    {!template.preview_image && template.name}
                  </div>

                  {/* Template info */}
                  <InlineStack align="space-between" blockAlign="center">
                    <Text as="h3" variant="headingMd" fontWeight="semibold">
                      {template.name}
                    </Text>
                    {isActive && <Badge tone="success">Active</Badge>}
                    {template.is_system && <Badge>System</Badge>}
                  </InlineStack>

                  {template.description && (
                    <Text as="p" tone="subdued">
                      {template.description}
                    </Text>
                  )}

                  {/* Actions */}
                  <InlineStack gap="200">
                    {!isActive && (
                      <Button
                        variant="primary"
                        onClick={() => handleActivateTemplate(template.id)}
                        loading={isLoading}
                        disabled={isLoading}
                      >
                        Activate
                      </Button>
                    )}
                    {isActive && (
                      <Button
                        variant="primary"
                        url="/app/portal-settings/customize"
                      >
                        Customize
                      </Button>
                    )}
                  </InlineStack>
                </BlockStack>
              </Card>
            );
          })}
        </InlineGrid>
      </BlockStack>
    </Page>
  );
}
