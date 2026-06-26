import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { Page, Card, InlineGrid, BlockStack, InlineStack, Text, Badge, Button } from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { getWidgetTemplates, listShopWidgets } from "../services/widgets.server";
import { WIDGET_CATEGORIES } from "../constants/widget-categories";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const [templates, shopWidgets] = await Promise.all([getWidgetTemplates(), listShopWidgets(session.shop)]);

  const byTemplateId = new Map(shopWidgets.map((w) => [w.template_id, w]));

  // Group seeded widgets by category, in registry order. Only categories with ≥1 widget appear.
  const groups = WIDGET_CATEGORIES.map((c) => ({
    key: c.key,
    label: c.label,
    widgets: templates
      .filter((t) => t.category === c.key)
      .map((t) => {
        const sw = byTemplateId.get(t.id);
        return {
          template_key: t.template_key,
          name: t.name,
          description: t.description,
          status: !sw ? "not_configured" : sw.is_active ? "active" : "inactive",
        };
      }),
  })).filter((g) => g.widgets.length > 0);

  return json({ groups });
}

export default function WidgetsPage() {
  const { groups } = useLoaderData<typeof loader>();
  return (
    <Page title="Widgets" subtitle="Purchase widgets by selling format">
      <BlockStack gap="600">
        {groups.length === 0 && (
          <Card>
            <Text as="p" tone="subdued">No widgets seeded yet. Run <code>npm run seed:widget-templates</code>.</Text>
          </Card>
        )}
        {groups.map((g) => (
          <BlockStack key={g.key} gap="300">
            <Text as="h2" variant="headingMd">{g.label}</Text>
            <InlineGrid gap="400" columns={{ xs: 1, sm: 2, md: 3 }}>
              {g.widgets.map((w) => (
                <Card key={w.template_key}>
                  <BlockStack gap="300">
                    <InlineStack gap="200" align="space-between" blockAlign="center">
                      <Text as="h3" variant="headingMd">{w.name}</Text>
                      {w.status === "active" && <Badge tone="success">Active</Badge>}
                      {w.status === "inactive" && <Badge>Inactive</Badge>}
                      {w.status === "not_configured" && <Badge tone="attention">Not set up</Badge>}
                    </InlineStack>
                    {w.description && <Text as="p" tone="subdued" variant="bodySm">{w.description}</Text>}
                    <InlineStack align="end">
                      <Button url={`/app/widgets/${w.template_key}`}>Configure</Button>
                    </InlineStack>
                  </BlockStack>
                </Card>
              ))}
            </InlineGrid>
          </BlockStack>
        ))}
      </BlockStack>
    </Page>
  );
}
