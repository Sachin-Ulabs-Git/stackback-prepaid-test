import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Page,
  Card,
  BlockStack,
  Text,
  Badge,
  Banner,
  IndexTable,
  Button,
} from "@shopify/polaris";
import { authenticate, unauthenticated } from "../shopify.server";
import { getLandingTemplate, listShopLandingPages } from "../services/landing-pages.server";
import { fetchSubscriptionProducts, fetchActiveBundles } from "../services/portal-products.server";

const TYPE_LABELS: Record<string, string> = {
  single_product_subscription: "Single product subscription",
  bundle_builder: "Bundle builder",
  flash_sale: "Flash sale",
};

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);

  const id = parseInt(params.id ?? "");
  if (!id || Number.isNaN(id)) throw new Response("Not found", { status: 404 });

  const template = await getLandingTemplate(id);
  if (!template) throw new Response("Template not found", { status: 404 });

  let items: Array<{ id: string; title: string; subtitle: string; status: "active" | "inactive" | "not_created" }> = [];

  if (template.type === "single_product_subscription") {
    const { admin } = await unauthenticated.admin(session.shop);
    const variantRows = await fetchSubscriptionProducts(admin, session.shop);
    const landingPages = await listShopLandingPages(session.shop);
    const statusMap = new Map<string, boolean>();
    for (const lp of landingPages) {
      if (lp.template_id === template.id && lp.product_gid) {
        statusMap.set(lp.product_gid, lp.is_active);
      }
    }
    const seen = new Set<string>();
    for (const v of variantRows) {
      if (seen.has(v.productId)) continue;
      seen.add(v.productId);
      const hasRow = statusMap.has(v.productId);
      items.push({
        id: v.productId,
        title: v.title,
        subtitle: v.handle,
        status: hasRow ? (statusMap.get(v.productId) ? "active" : "inactive") : "not_created",
      });
    }
  }

  if (template.type === "bundle_builder") {
    const { admin } = await unauthenticated.admin(session.shop);
    const bundles = await fetchActiveBundles(session.shop, admin);
    const landingPages = await listShopLandingPages(session.shop);
    const statusMap = new Map<string, boolean>();
    for (const lp of landingPages) {
      if (lp.template_id === template.id && lp.product_gid) {
        statusMap.set(lp.product_gid, lp.is_active);
      }
    }
    for (const b of bundles) {
      const gid = `bundle:${b.bundle_code}`;
      const hasRow = statusMap.has(gid);
      items.push({
        id: gid,
        title: b.title,
        subtitle: `${b.bundle_type === "mix_and_match" ? "BYOB" : "Fixed"} · Code: ${b.bundle_code}`,
        status: hasRow ? (statusMap.get(gid) ? "active" : "inactive") : "not_created",
      });
    }
  }

  // Flash-sale template lists existing sales (one shop_landing_pages row each).
  // A separate "+ New flash sale" button creates a fresh editor.
  if (template.type === "flash_sale") {
    const landingPages = await listShopLandingPages(session.shop);
    for (const lp of landingPages) {
      if (lp.template_id !== template.id) continue;
      const settings = (lp.custom_settings ?? {}) as Record<string, any>;
      const saleName = settings?.hero?.name || lp.title || "Untitled sale";
      const windowCount = Array.isArray(settings?.windows?.items) ? settings.windows.items.length : 0;
      items.push({
        id: String(lp.id),
        title: saleName,
        subtitle: `${windowCount} window${windowCount === 1 ? "" : "s"} · ${lp.product_handle || lp.slug}`,
        status: lp.is_active ? "active" : "inactive",
      });
    }
  }

  return json({ template, items });
}

export default function LandingCustomizePickerPage() {
  const { template, items } = useLoaderData<typeof loader>();
  const isSupported =
    template.type === "single_product_subscription" ||
    template.type === "bundle_builder" ||
    template.type === "flash_sale";
  const isFlashSale = template.type === "flash_sale";

  const emptyMessage = template.type === "bundle_builder"
    ? "No active bundles yet."
    : template.type === "flash_sale"
    ? "No flash sales created yet."
    : "No products with subscription plans yet.";

  return (
    <Page
      title={template.name}
      subtitle={isFlashSale ? "Manage flash sales" : "Pick an item to customize"}
      backAction={{ content: "Templates", url: "/app/landing-pages/templates" }}
      titleMetadata={template.type ? <Badge>{TYPE_LABELS[template.type] ?? template.type}</Badge> : undefined}
      primaryAction={
        isFlashSale
          ? {
              content: "New flash sale",
              url: `/app/landing-pages/customize/${template.id}/flash-sale/new`,
            }
          : undefined
      }
    >
      <BlockStack gap="400">
        {!isSupported && (
          <Banner tone="info">
            <p>Not implemented yet for type <code>{template.type}</code>.</p>
          </Banner>
        )}

        {isSupported && (
          <Card padding="0">
            {items.length === 0 ? (
              <div style={{ padding: 24 }}>
                <Text as="p" tone="subdued">{emptyMessage}</Text>
              </div>
            ) : (
              <IndexTable
                resourceName={{ singular: "item", plural: "items" }}
                itemCount={items.length}
                selectable={false}
                headings={[{ title: "Name" }, { title: "Details" }, { title: "Status" }, { title: "" }]}
              >
                {items.map((item, index) => (
                  <IndexTable.Row id={item.id} key={item.id} position={index}>
                    <IndexTable.Cell>
                      <Text as="span" fontWeight="medium">{item.title}</Text>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <Text as="span" tone="subdued">{item.subtitle}</Text>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      {item.status === "active" && <Badge tone="success">Active</Badge>}
                      {item.status === "inactive" && <Badge>Inactive</Badge>}
                      {item.status === "not_created" && <Badge tone="attention">Not set up</Badge>}
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <Button
                        size="slim"
                        url={
                          template.type === "bundle_builder"
                            ? `/app/landing-pages/customize/${template.id}/bundle/${item.id.replace("bundle:", "")}`
                            : template.type === "flash_sale"
                            ? `/app/landing-pages/customize/${template.id}/flash-sale/${item.id}`
                            : `/app/landing-pages/customize/${template.id}/product/${encodeURIComponent(item.id)}`
                        }
                      >
                        {template.type === "flash_sale" ? "Edit" : "Customize"}
                      </Button>
                    </IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
            )}
          </Card>
        )}
      </BlockStack>
    </Page>
  );
}
