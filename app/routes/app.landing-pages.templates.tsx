import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { useMemo, useState } from "react";
import {
  Page,
  Card,
  InlineGrid,
  BlockStack,
  Text,
  Badge,
  InlineStack,
  Button,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { getLandingTemplates } from "../services/landing-pages.server";

const TYPE_LABELS: Record<string, string> = {
  single_product_subscription: "Single product subscription",
  bundle_builder: "Bundle builder",
};

function labelForType(type: string | null | undefined): string {
  if (!type) return "Untyped";
  return TYPE_LABELS[type] ?? type;
}

export async function loader({ request }: LoaderFunctionArgs) {
  await authenticate.admin(request);
  const templates = await getLandingTemplates();
  return json({ templates });
}

export default function LandingTemplatesPage() {
  const { templates } = useLoaderData<typeof loader>();
  const [activeType, setActiveType] = useState<string | null>(null); // null = All

  const types = useMemo(() => {
    const set = new Set<string>();
    for (const t of templates) if (t.type) set.add(t.type);
    return Array.from(set);
  }, [templates]);

  const filtered = activeType
    ? templates.filter((t) => t.type === activeType)
    : templates;

  return (
    <Page title="Landing Pages" subtitle="Available templates">
      <BlockStack gap="400">
        {types.length > 0 && (
          <InlineStack gap="200" wrap>
            <Button
              pressed={activeType === null}
              onClick={() => setActiveType(null)}
            >
              All
            </Button>
            {types.map((type) => (
              <Button
                key={type}
                pressed={activeType === type}
                onClick={() => setActiveType(type)}
              >
                {labelForType(type)}
              </Button>
            ))}
          </InlineStack>
        )}

        {filtered.length === 0 ? (
          <Card>
            <BlockStack gap="200">
              <Text as="h2" variant="headingMd">No templates</Text>
              <Text as="p" tone="subdued">
                {templates.length === 0
                  ? <>Run <code>npm run seed:landing-templates</code> to seed the global templates.</>
                  : "No templates match the selected type."}
              </Text>
            </BlockStack>
          </Card>
        ) : (
          <InlineGrid gap="400" columns={{ xs: 1, sm: 2, md: 3 }}>
            {filtered.map((t) => (
              <Card key={t.id}>
                <BlockStack gap="300">
                  <InlineStack gap="200" align="space-between" blockAlign="center">
                    <Text as="h3" variant="headingMd">{t.name}</Text>
                    {t.type && <Badge>{labelForType(t.type)}</Badge>}
                  </InlineStack>
                  {t.description && (
                    <Text as="p" tone="subdued">{t.description}</Text>
                  )}
                  <Text as="p" tone="subdued" variant="bodySm">
                    Key: <code>{t.template_key}</code>
                  </Text>
                  <InlineStack align="end">
                    <Button url={`/app/landing-pages/customize/${t.id}`}>Customize</Button>
                  </InlineStack>
                </BlockStack>
              </Card>
            ))}
          </InlineGrid>
        )}
      </BlockStack>
    </Page>
  );
}
