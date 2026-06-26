import { Link } from "@remix-run/react";
import { Page, Card, Text, BlockStack, Badge } from "@shopify/polaris";
import { INTEGRATION_CATEGORIES, type ToolDef } from "../components/integrations/catalog";

function ToolCard({ tool }: { tool: ToolDef }) {
  const live = tool.status === "live";
  const inner = (
    <div
      style={{
        border: "1px solid #e1e3e5",
        borderRadius: 8,
        padding: 16,
        height: "100%",
        background: "#fff",
        opacity: live ? 1 : 0.6,
        cursor: live ? "pointer" : "default",
      }}
    >
      <BlockStack gap="100">
        <Text as="span" variant="bodyMd" fontWeight="semibold">
          {tool.label}
        </Text>
        {live ? <Badge tone="success">Available</Badge> : <Badge tone="info">Coming soon</Badge>}
      </BlockStack>
    </div>
  );

  return live && tool.to ? (
    <Link to={tool.to} style={{ textDecoration: "none", color: "inherit" }}>
      {inner}
    </Link>
  ) : (
    inner
  );
}

export default function IntegrationsHub() {
  return (
    <Page title="Integrations">
      <BlockStack gap="500">
        {INTEGRATION_CATEGORIES.map((cat) => (
          <Card key={cat.category}>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                {cat.label}
              </Text>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
                  gap: 12,
                }}
              >
                {cat.tools.map((tool) => (
                  <ToolCard key={tool.slug} tool={tool} />
                ))}
              </div>
            </BlockStack>
          </Card>
        ))}
      </BlockStack>
    </Page>
  );
}
