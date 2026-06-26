import { useState } from "react";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import {
  Page,
  Card,
  DataTable,
  Badge,
  Button,
  EmptyState,
  Tabs,
} from "@shopify/polaris";
import { eq } from "drizzle-orm";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { settingsTable } from "../../drizzle/schema";
import { getPlans, resolveEffectivePlanShipping } from "../models/Subscribe.server";
import { getBundles } from "../models/Bundle.server";
import { detectStructuralDrift } from "../services/custom-checkout/drift.server";
import { previewSubscriptionDiscount as previewSubDiscount } from "../services/custom-checkout/subscribe-subscription-discount.server";
import { previewSubscriptionDiscount as previewBundleSubDiscount } from "../services/custom-checkout/bundle-subscription-discount.server";

// Per-row custom-checkout status shown on the list. Purely DB-derived (no Shopify
// calls): "not_built" → never adapted; "off" → adapted but the on/off switch is off;
// "needs_resync" → adapted & on but the plan/bundle changed structurally since the last
// build; "live" → adapted, on, and in sync. A pure source-price change is NOT visible
// here (it needs live Shopify prices) and still surfaces on the detail page.
type CustomCheckoutStatus = "not_built" | "off" | "needs_resync" | "live";

// ========== LOADER ==========
// Lists single-product subscriptions (subscribeTable) and bundles (bundleTable) so the
// merchant can pick one to configure for custom checkout. DB-only: one settings read,
// then pure helpers per row — no per-row Shopify round-trips.
export async function loader({ request }) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const [plans, bundles, settingsRow] = await Promise.all([
    getPlans(shop),
    getBundles(shop),
    db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1).then((r) => r[0]),
  ]);

  const shopRules = (settingsRow?.shipping_rules as any) ?? {};
  const shopSync = (settingsRow?.shipping_sync as any) ?? null;

  // Shared: collapse the DB-only signals (built? on? structurally drifted?) into one status.
  function statusFor(
    row: any,
    products: any[],
    options: any[],
    isOptionSupported: (o: any) => boolean,
  ): CustomCheckoutStatus {
    if (!row.dummy_product_id) return "not_built";
    if (row.custom_checkout_active === false) return "off";
    const eff = resolveEffectivePlanShipping(row, shopRules, shopSync);
    const { syncState } = detectStructuralDrift({
      built: true,
      variants: (products ?? []).map((p: any) => ({
        label: p.productVariantId,
        dummyVariantId: p.dummy_variant_id ?? null,
      })),
      shippingMode: eff.mode,
      effStaticRates: eff.staticRates,
      dummyShippingVariants: row.dummy_shipping_variants,
      options: (options ?? []).map((o: any) => ({
        label: o.title ?? `Option ${o.optionCode}`,
        supported: isOptionSupported(o),
        created: !!(o.dummy_discount as any)?.id,
      })),
    });
    return syncState === "out_of_sync" ? "needs_resync" : "live";
  }

  const planList = plans
    .filter((p: any) => !p.deletedAt)
    .map((p: any) => ({
      id: p.id,
      title: p.title,
      subscribeCode: p.subscribe_code,
      active: p.active,
      productCount: p.products?.length ?? 0,
      optionCount: p.options?.length ?? 0,
      customCheckout: statusFor(p, p.products, p.options, (o) => previewSubDiscount(o).supported),
    }));

  const bundleList = bundles
    .filter((b: any) => !b.deletedAt)
    .map((b: any) => ({
      id: b.id,
      title: b.title,
      bundleCode: b.bundle_code,
      active: b.active,
      memberCount: b.products?.length ?? 0,
      customCheckout: statusFor(b, b.products, b.options, (o) => previewBundleSubDiscount(o, b).supported),
    }));

  return json({ plans: planList, bundles: bundleList });
}

// ========== COMPONENT ==========
export default function CustomCheckoutAdaptList() {
  const { plans, bundles } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const [tab, setTab] = useState(0);

  const tabs = [
    { id: "subscriptions", content: "Subscriptions" },
    { id: "bundles", content: "Bundles" },
  ];

  return (
    <Page
      title="Custom Checkout Adapt"
      subtitle="Set up subscriptions and bundles to sell through a custom storefront checkout."
    >
      <Card padding="0">
        <Tabs tabs={tabs} selected={tab} onSelect={setTab}>
          {tab === 0 ? (
            <SubscriptionsPanel plans={plans} navigate={navigate} />
          ) : (
            <BundlesPanel bundles={bundles} navigate={navigate} />
          )}
        </Tabs>
      </Card>
    </Page>
  );
}

// Custom-checkout status badge — the same four states the loader emits.
function CustomCheckoutBadge({ status }: { status: CustomCheckoutStatus }) {
  switch (status) {
    case "live":
      return <Badge tone="success">Live</Badge>;
    case "needs_resync":
      return <Badge tone="warning">Needs re-sync</Badge>;
    case "off":
      return <Badge tone="info">Off</Badge>;
    default:
      return <Badge>Not set up</Badge>;
  }
}

function SubscriptionsPanel({ plans, navigate }: { plans: any[]; navigate: (to: string) => void }) {
  if (plans.length === 0) {
    return (
      <EmptyState
        heading="No single-product subscriptions yet"
        action={{ content: "Manage Purchase Options", url: "/app/purchase-options" }}
        image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
      >
        <p>Create a single-product subscription first, then come back to set it up for custom checkout.</p>
      </EmptyState>
    );
  }

  const rows = plans.map((p: any) => [
    String(p.subscribeCode ?? "—"),
    p.title,
    String(p.productCount),
    String(p.optionCount),
    p.active ? <Badge tone="success">Active</Badge> : <Badge tone="warning">Paused</Badge>,
    <CustomCheckoutBadge key={`cc-${p.id}`} status={p.customCheckout} />,
    <Button key={`configure-${p.id}`} onClick={() => navigate(`/app/custom-checkout-adapt/${p.id}`)}>
      Configure
    </Button>,
  ]);

  return (
    <DataTable
      columnContentTypes={["text", "text", "numeric", "numeric", "text", "text", "text"]}
      headings={["Code", "Title", "Products", "Options", "Status", "Custom checkout", "Action"]}
      rows={rows}
    />
  );
}

function BundlesPanel({ bundles, navigate }: { bundles: any[]; navigate: (to: string) => void }) {
  if (bundles.length === 0) {
    return (
      <EmptyState
        heading="No bundles yet"
        action={{ content: "Manage Bundles", url: "/app/bundles" }}
        image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
      >
        <p>Create a bundle first, then come back to set it up for custom checkout.</p>
      </EmptyState>
    );
  }

  const rows = bundles.map((b: any) => [
    String(b.bundleCode ?? "—"),
    b.title,
    String(b.memberCount),
    b.active ? <Badge tone="success">Active</Badge> : <Badge tone="warning">Paused</Badge>,
    <CustomCheckoutBadge key={`cc-bundle-${b.id}`} status={b.customCheckout} />,
    <Button key={`configure-bundle-${b.id}`} onClick={() => navigate(`/app/custom-checkout-adapt/bundle/${b.id}`)}>
      Configure
    </Button>,
  ]);

  return (
    <DataTable
      columnContentTypes={["text", "text", "numeric", "text", "text", "text"]}
      headings={["Code", "Title", "Products", "Status", "Custom checkout", "Action"]}
      rows={rows}
    />
  );
}
