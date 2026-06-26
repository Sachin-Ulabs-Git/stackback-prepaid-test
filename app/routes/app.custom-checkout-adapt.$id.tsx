import { json } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { useState } from "react";
import {
  Page,
  Card,
  Thumbnail,
  Text,
  Badge,
  Banner,
  Button,
  Box,
  ChoiceList,
  EmptyState,
  InlineStack,
  BlockStack,
  Divider,
  TextField,
} from "@shopify/polaris";
import { and, eq } from "drizzle-orm";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { subscribeTable, subscribeProductTable, subscribePlanOptionTable, settingsTable } from "../../drizzle/schema";
import { getFrequencyText } from "../portal/utils/format";
import { resolveEffectivePlanShipping } from "../models/Subscribe.server";
import { syncDummyProduct } from "../services/custom-checkout/sync.server";
import { listPublications, getProductChannelIds, setProductChannels } from "../services/custom-checkout/channels.server";
import { getShippingProduct, shippingRateKey } from "../services/custom-checkout/shipping.server";
import {
  syncSubscriptionDiscount,
  deleteSubscriptionDiscount,
  previewSubscriptionDiscount,
} from "../services/custom-checkout/subscribe-subscription-discount.server";
import { syncDummyVariantsToMetaobject } from "../services/subscribe-metaobject.server";
import { detectAdapterDrift } from "../services/custom-checkout/drift.server";

const SOURCE_VARIANTS_QUERY = `#graphql
  query CustomCheckoutAdaptVariants($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on ProductVariant {
        id
        title
        price
        image { url altText }
        product { title featuredImage { url altText } }
      }
    }
  }`;

const DUMMY_VARIANTS_QUERY = `#graphql
  query CustomCheckoutAdaptDummyVariants($id: ID!) {
    product(id: $id) { variants(first: 250) { nodes { id price } } }
  }`;

// ========== LOADER ==========
export async function loader({ request, params }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const planId = Number(params.id);

  const [plan] = await db
    .select()
    .from(subscribeTable)
    .where(and(eq(subscribeTable.id, planId), eq(subscribeTable.shop, shop)))
    .limit(1);

  if (!plan || plan.deletedAt) {
    throw new Response("Not found", { status: 404 });
  }

  const [sourceRows, optionRows] = await Promise.all([
    db.select().from(subscribeProductTable).where(eq(subscribeProductTable.subscribeId, planId)),
    db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.subscribeId, planId)),
  ]);

  const ids = sourceRows.map(r => r.productVariantId).filter(Boolean) as string[];
  let products: any[] = [];
  if (ids.length > 0) {
    const res = await admin.graphql(SOURCE_VARIANTS_QUERY, { variables: { ids } });
    const data = await res.json();
    products = (data?.data?.nodes ?? [])
      .filter((n: any) => n && n.id)
      .map((n: any) => ({
        variantId: n.id,
        productTitle: n.product?.title ?? "(unknown product)",
        variantTitle: n.title ?? "",
        price: n.price ?? "0",
        imageUrl: n.image?.url ?? n.product?.featuredImage?.url ?? null,
        imageAlt: n.image?.altText ?? n.product?.featuredImage?.altText ?? "",
      }));
  }

  const options = optionRows.map(o => ({
    optionCode: o.optionCode,
    title: o.title,
    planFreq: o.planFreq,
    planDuration: o.planDuration,
    discount: o.discount,
  }));

  // Shared: live source price + a stable label per source variant, and the dummy
  // product's current variant prices (one full-price variant per source variant).
  const liveByVariant = new Map<string, any>(products.map((p: any) => [p.variantId, p]));
  const labelFor = (variantId: string) => {
    const p = liveByVariant.get(variantId);
    if (!p) return variantId;
    return `${p.productTitle}${p.variantTitle && p.variantTitle !== "Default Title" ? ` — ${p.variantTitle}` : ""}`;
  };

  const dummyVariantPrice = new Map<string, string>();
  if (plan.dummy_product_id) {
    const res = await admin.graphql(DUMMY_VARIANTS_QUERY, { variables: { id: plan.dummy_product_id } });
    const data = await res.json();
    for (const n of (data?.data?.product?.variants?.nodes ?? [])) {
      if (n?.id) dummyVariantPrice.set(n.id, n.price ?? "0");
    }
  }

  // Confirmation payload — one full-price dummy variant per source row.
  let dummyProduct: any = null;
  if (plan.dummy_product_id) {
    const variants = sourceRows
      .filter((r) => r.dummy_variant_id)
      .map((r) => ({
        name: labelFor(r.productVariantId),
        price: dummyVariantPrice.get(r.dummy_variant_id as string) ?? liveByVariant.get(r.productVariantId)?.price ?? "0",
        variantId: r.dummy_variant_id,
      }));
    dummyProduct = {
      productId: plan.dummy_product_id,
      adminId: String(plan.dummy_product_id).split("/").pop(),
      productName: plan.title,
      variants,
    };
  }

  // Sales channels — only meaningful once the product exists.
  let channels: { id: string; name: string; published: boolean }[] = [];
  if (plan.dummy_product_id) {
    const [allPubs, publishedIds] = await Promise.all([
      listPublications(admin),
      getProductChannelIds(admin, plan.dummy_product_id),
    ]);
    const publishedSet = new Set(publishedIds);
    channels = allPubs.map(p => ({ id: p.id, name: p.name, published: publishedSet.has(p.id) }));
  }

  // Shipping picture: type (inherit/override) + mode + effective rates + whether
  // the shared shipping product exists & covers this plan's rates.
  const [settingsRow] = await db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
  const shopRules = (settingsRow?.shipping_rules as any) ?? {};
  const shopSync = (settingsRow?.shipping_sync as any) ?? null;
  const shopDefaultMode = shopRules?.default_mode ?? "static";
  const shopRateById = new Map<string, any>(
    (Array.isArray(shopRules?.static_rates) ? shopRules.static_rates : []).map((r: any) => [r.id, r]),
  );
  const eff = resolveEffectivePlanShipping(plan as any, shopRules, shopSync);
  const shippingTypeLabel = plan.shipping_type == null ? "inherit" : "override";

  const shippingRates = eff.mode === "static"
    ? eff.staticRates.map((r: any) => ({
        id: r.id,
        name: r.name,
        price: r.price,
        overridden: shopRateById.get(r.id) ? Number(shopRateById.get(r.id).price) !== Number(r.price) : false,
      }))
    : [];

  let shippingStatus: "ok" | "free" | "sync_blocked" | "needs_product" = "ok";
  if (eff.mode === "sync") {
    shippingStatus = "sync_blocked";
  } else if (eff.mode === "free") {
    shippingStatus = "free";
  } else if (eff.mode === "static") {
    const ship = await getShippingProduct(admin);
    const covered = eff.staticRates.every((r: any) => !!ship.variantByRateKey[shippingRateKey(r.name, r.price)]);
    shippingStatus = ship.exists && covered ? "ok" : "needs_product";
  }

  // Per-option subscription discounts (full-price model): a creatable row per option
  // with a percentage discount, plus any already-created record (so it can be deleted).
  const subscriptionDiscounts = optionRows
    .map((o) => {
      const preview = previewSubscriptionDiscount(o);
      const existing = (o.dummy_discount ?? null) as any;
      if (!preview.supported && !existing?.id) return null;
      return {
        optionCode: o.optionCode,
        optionTitle: o.title ?? `Option ${o.optionCode}`,
        preview,
        created: existing,
        defaults: {
          name: existing?.title ?? existing?.code ?? `SB-SUB-${plan.subscribe_code}-OPT-${o.optionCode}`,
        },
      };
    })
    .filter(Boolean);

  // Drift: variants (add/remove/price) + shipping static rates (add/remove/change) +
  // plan options (add/removal). Shared with the bundle adapt route.
  const { syncState, changes } = detectAdapterDrift({
    built: !!plan.dummy_product_id,
    variants: sourceRows.map((r) => ({
      label: labelFor(r.productVariantId),
      dummyVariantId: r.dummy_variant_id ?? null,
      livePrice: liveByVariant.get(r.productVariantId)?.price,
    })),
    dummyVariantPrice,
    shippingMode: eff.mode,
    effStaticRates: eff.staticRates,
    dummyShippingVariants: (plan as any).dummy_shipping_variants,
    options: optionRows.map((o) => ({
      label: o.title ?? `Option ${o.optionCode}`,
      supported: previewSubscriptionDiscount(o).supported,
      created: !!(o.dummy_discount as any)?.id,
    })),
  });

  return json({
    plan: { id: plan.id, title: plan.title, subscribeCode: plan.subscribe_code },
    customCheckoutActive: (plan as any).custom_checkout_active ?? true,
    products,
    options,
    subscriptionDiscounts,
    dummyProduct,
    channels,
    syncState,
    changes,
    shipping: {
      typeLabel: shippingTypeLabel,
      mode: eff.mode === "static" || eff.mode === "free" || eff.mode === "sync" ? eff.mode : shopDefaultMode,
      rates: shippingRates,
      status: shippingStatus,
    },
  });
}

// ========== ACTION ==========
export async function action({ request, params }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const planId = Number(params.id);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "build");

  // Publish/unpublish the dummy product to the selected sales channels.
  if (intent === "channels") {
    const [plan] = await db
      .select()
      .from(subscribeTable)
      .where(and(eq(subscribeTable.id, planId), eq(subscribeTable.shop, shop)))
      .limit(1);
    if (!plan?.dummy_product_id) {
      return json({ intent: "channels", ok: false, userErrors: [{ message: "Build the product first." }] });
    }
    const channelIds = formData.getAll("channelIds").map(String);
    const result = await setProductChannels(admin, plan.dummy_product_id, channelIds);
    return json({ intent: "channels", ...result });
  }

  if (intent === "subscription_discount") {
    const optionCode = Number(formData.get("optionCode"));
    const name = String(formData.get("name") || "");
    const result = await syncSubscriptionDiscount(admin, shop, planId, optionCode, { name });
    if (result.ok) await syncDummyVariantsToMetaobject(admin, shop, planId);
    return json({ intent: "subscription_discount", ...result });
  }

  if (intent === "subscription_discount_delete") {
    const optionCode = Number(formData.get("optionCode"));
    const result = await deleteSubscriptionDiscount(admin, shop, planId, optionCode);
    if (result.ok) await syncDummyVariantsToMetaobject(admin, shop, planId);
    return json({ intent: "subscription_discount_delete", ...result });
  }

  if (intent === "toggle_active") {
    const active = String(formData.get("active")) === "true";
    await db.update(subscribeTable).set({ custom_checkout_active: active }).where(eq(subscribeTable.id, planId));
    await syncDummyVariantsToMetaobject(admin, shop, planId);
    return json({ intent: "toggle_active", ok: true, active });
  }

  // Default: build (or idempotently re-build) the dummy product.
  const result = await syncDummyProduct(admin, shop, planId);
  return json({ intent: "build", ...result });
}

// ========== HELPERS ==========
function discountLabel(discount: any): string {
  const d = typeof discount === "string" ? safeParse(discount) : discount;
  if (!d || !d.value || Number(d.value) <= 0) return "No discount";
  if (d.type === "percentage") return `${d.value}% off`;
  if (d.type === "amount") return `${d.value} off`;
  return "No discount";
}
function safeParse(v: string): any {
  try { return JSON.parse(v); } catch { return null; }
}

// ========== COMPONENT ==========
export default function CustomCheckoutAdaptDetail() {
  const { plan, customCheckoutActive, products, options, subscriptionDiscounts, dummyProduct, channels, syncState, changes, shipping } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<any>();
  const channelsFetcher = useFetcher<any>();
  const activeFetcher = useFetcher<any>();
  // Optimistic: reflect the in-flight toggle immediately.
  const isActive = activeFetcher.formData
    ? activeFetcher.formData.get("active") === "true"
    : customCheckoutActive;
  const toggleActive = () => {
    const fd = new FormData();
    fd.append("intent", "toggle_active");
    fd.append("active", String(!isActive));
    activeFetcher.submit(fd, { method: "post" });
  };
  const subFetcher = useFetcher<any>();
  const subResult = subFetcher.data;
  const [subscriptionForms, setSubscriptionForms] = useState<Record<string, { name: string }>>(
    () => Object.fromEntries((subscriptionDiscounts as any[]).map((s) => [String(s.optionCode), { name: s.defaults.name }])),
  );
  const setSubName = (optionCode: number, name: string) =>
    setSubscriptionForms((prev) => ({ ...prev, [String(optionCode)]: { name } }));
  const handleCreateSub = (optionCode: number) => {
    const fd = new FormData();
    fd.append("intent", "subscription_discount");
    fd.append("optionCode", String(optionCode));
    fd.append("name", subscriptionForms[String(optionCode)]?.name ?? "");
    subFetcher.submit(fd, { method: "post" });
  };
  const handleDeleteSub = (optionCode: number) => {
    const fd = new FormData();
    fd.append("intent", "subscription_discount_delete");
    fd.append("optionCode", String(optionCode));
    subFetcher.submit(fd, { method: "post" });
  };
  const isSubSubmittingFor = (optionCode: number) =>
    subFetcher.state !== "idle" && String(subFetcher.formData?.get("optionCode")) === String(optionCode);

  const hasContent = products.length > 0 || options.length > 0;
  // Shipping gates the build: sync can't be baked; static needs the shipping product first.
  const shippingBlocked = shipping.status === "sync_blocked" || shipping.status === "needs_product";
  const canBuild = products.length > 0 && options.length > 0 && !shippingBlocked;
  const variantCount = products.length;
  const isBuilding = fetcher.state !== "idle";
  const result = fetcher.data;

  const isBuilt = syncState !== "not_built";
  const buildLabel = isBuilding
    ? (isBuilt ? "Re-syncing…" : "Creating…")
    : (isBuilt ? `Re-sync (${variantCount} variants)` : `Create custom checkout product (${variantCount} variants)`);

  // Channel picker selection, seeded from the live published state.
  const [selectedChannels, setSelectedChannels] = useState<string[]>(
    () => channels.filter((c: any) => c.published).map((c: any) => c.id),
  );
  const isSavingChannels = channelsFetcher.state !== "idle";
  const channelsResult = channelsFetcher.data;

  const handleBuild = () => {
    fetcher.submit({ intent: "build" }, { method: "post" });
  };

  const handleSaveChannels = () => {
    const fd = new FormData();
    fd.append("intent", "channels");
    selectedChannels.forEach(id => fd.append("channelIds", id));
    channelsFetcher.submit(fd, { method: "post" });
  };

  // Block-wise dirty state for the channels block: selection vs saved (published).
  const publishedIds = channels.filter((c: any) => c.published).map((c: any) => c.id);
  const publishedSet = new Set(publishedIds);
  const selectedSet = new Set(selectedChannels);
  const channelsDirty =
    selectedChannels.length !== publishedIds.length ||
    selectedChannels.some(id => !publishedSet.has(id)) ||
    publishedIds.some(id => !selectedSet.has(id));

  const handleDiscardChannels = () => setSelectedChannels(publishedIds);

  return (
    <Page
      title={plan.title}
      subtitle="Variants and plan options in this subscription"
      backAction={{ content: "Custom Checkout Adapt", url: "/app/custom-checkout-adapt" }}
      primaryAction={{
        content: buildLabel,
        onAction: handleBuild,
        loading: isBuilding,
        disabled: !canBuild || isBuilding,
      }}
    >
      <BlockStack gap="400">
        <Card>
          <BlockStack gap="200">
            <InlineStack align="space-between" blockAlign="center">
              <InlineStack gap="200" blockAlign="center">
                <Text as="h2" variant="headingSm">Custom checkout</Text>
                <Badge tone={isActive ? "success" : undefined}>{isActive ? "Active" : "Inactive"}</Badge>
              </InlineStack>
              <Button
                onClick={toggleActive}
                loading={activeFetcher.state !== "idle"}
                tone={isActive ? "critical" : undefined}
                variant={isActive ? undefined : "primary"}
              >
                {isActive ? "Disable custom checkout" : "Enable custom checkout"}
              </Button>
            </InlineStack>
            {!isActive && (
              <Banner tone="info">
                Custom checkout is OFF — the storefront uses the normal checkout flow for this plan.
                The dummy product and discounts stay built; re-enable any time.
              </Banner>
            )}
          </BlockStack>
        </Card>
        {syncState === "out_of_sync" && (
          <Banner tone="warning" title="This plan changed since the product was last built">
            <p>Re-sync to update the custom checkout product.</p>
            {changes.length > 0 && (
              <ul style={{ margin: "4px 0 0 16px" }}>
                {changes.map((c: string, i: number) => <li key={i}>{c}</li>)}
              </ul>
            )}
          </Banner>
        )}
        {result && !result.ok && (
          <Banner tone="critical" title="Build failed">
            {(result.userErrors ?? []).length > 0
              ? <ul style={{ margin: "4px 0 0 16px" }}>
                  {result.userErrors.map((e: any, i: number) => <li key={i}>{e.message}</li>)}
                </ul>
              : <p>Could not build the product.</p>}
          </Banner>
        )}
        <Card>
        {!hasContent ? (
          <EmptyState
            heading="Nothing to adapt yet"
            action={{ content: "Edit plan", url: `/app/subscribe/${plan.id}` }}
            image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
          >
            <p>Add product variants and plan options to this subscription first.</p>
          </EmptyState>
        ) : (
          <BlockStack gap="500">
            {/* ===== Variants ===== */}
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">Variants ({products.length})</Text>
              {products.length === 0 ? (
                <Text as="p" tone="subdued">No product variants on this plan.</Text>
              ) : (
                <BlockStack gap="200">
                  {products.map((item: any) => (
                    <InlineStack key={item.variantId} align="space-between" blockAlign="center" gap="300">
                      <InlineStack gap="300" blockAlign="center">
                        <Thumbnail
                          source={item.imageUrl || ""}
                          alt={item.imageAlt || item.productTitle}
                          size="small"
                        />
                        <BlockStack gap="050">
                          <Text as="span" variant="bodyMd" fontWeight="bold">{item.productTitle}</Text>
                          {item.variantTitle && item.variantTitle !== "Default Title" && (
                            <Text as="span" tone="subdued" variant="bodySm">{item.variantTitle}</Text>
                          )}
                        </BlockStack>
                      </InlineStack>
                      <Text as="span" variant="bodyMd">{item.price}</Text>
                    </InlineStack>
                  ))}
                </BlockStack>
              )}
            </BlockStack>

            <Divider />

            {/* ===== Plan options ===== */}
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">Plan options ({options.length})</Text>
              {options.length === 0 ? (
                <Text as="p" tone="subdued">No plan options on this plan.</Text>
              ) : (
                <BlockStack gap="200">
                  {options.map((opt: any) => (
                    <InlineStack key={opt.optionCode} align="space-between" blockAlign="center" gap="300">
                      <BlockStack gap="050">
                        <Text as="span" variant="bodyMd" fontWeight="bold">{opt.title || `Option ${opt.optionCode}`}</Text>
                        <Text as="span" tone="subdued" variant="bodySm">
                          {[getFrequencyText(opt.planFreq), opt.planDuration ? `${opt.planDuration} deliveries` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                      </BlockStack>
                      <Badge tone={discountLabel(opt.discount) === "No discount" ? undefined : "success"}>
                        {discountLabel(opt.discount)}
                      </Badge>
                    </InlineStack>
                  ))}
                </BlockStack>
              )}
            </BlockStack>

            <Divider />

            {/* ===== Subscription discounts (per plan option) ===== */}
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">Subscription discounts</Text>
              <Text as="p" tone="subdued" variant="bodySm">
                One discount code per plan option (full-price dummy model). The cart pushes the
                selected option's code at add time.
              </Text>
              {!dummyProduct ? (
                <Text as="p" tone="subdued">Build the custom checkout product first to create discounts.</Text>
              ) : (subscriptionDiscounts as any[]).length === 0 ? (
                <Text as="p" tone="subdued">No plan options have a percentage discount configured.</Text>
              ) : (
                <BlockStack gap="400">
                  {(subscriptionDiscounts as any[]).map((s) => {
                    const form = subscriptionForms[String(s.optionCode)] ?? s.defaults;
                    const submittingThis = isSubSubmittingFor(s.optionCode);
                    const showsResult = subResult && Number(subResult.optionCode) === Number(s.optionCode);
                    return (
                      <Box key={s.optionCode} background="bg-surface-secondary" padding="400" borderRadius="200">
                        <BlockStack gap="300">
                          <InlineStack gap="200" blockAlign="center">
                            <Text as="span" variant="bodyMd" fontWeight="bold">{s.optionTitle}</Text>
                            <Badge tone={s.preview.supported ? "info" : undefined}>{s.preview.label}</Badge>
                            {s.created && <Badge tone="success">Created</Badge>}
                          </InlineStack>
                          <Text as="p" tone="subdued" variant="bodySm">{s.preview.summary}</Text>

                          {showsResult && subResult.ok && subResult.intent === "subscription_discount" && (
                            <Banner tone="success">Discount code {subResult.code} created.</Banner>
                          )}
                          {showsResult && subResult.ok && subResult.intent === "subscription_discount_delete" && (
                            <Banner tone="success">Discount removed.</Banner>
                          )}
                          {showsResult && subResult.ok === false && (
                            <Banner tone="critical">
                              {(subResult.userErrors ?? []).map((e: any) => e.message).join(", ") || "Discount action failed."}
                            </Banner>
                          )}

                          {!s.preview.supported ? (
                            s.created ? (
                              <BlockStack gap="200">
                                <Text as="p" tone="critical" variant="bodySm">This option no longer has a discount — remove it.</Text>
                                {s.created.code && (
                                  <Text as="span" variant="bodyMd">Code: <Text as="span" fontWeight="bold">{s.created.code}</Text></Text>
                                )}
                                <InlineStack>
                                  <Button tone="critical" onClick={() => handleDeleteSub(s.optionCode)} loading={submittingThis} disabled={submittingThis}>Delete</Button>
                                </InlineStack>
                              </BlockStack>
                            ) : null
                          ) : (
                            <BlockStack gap="300">
                              <TextField
                                label="Discount name"
                                autoComplete="off"
                                value={form.name}
                                onChange={(v) => setSubName(s.optionCode, v)}
                                helpText="Used as both the discount code and its title."
                              />
                              {s.created ? (
                                <BlockStack gap="200">
                                  <InlineStack gap="300" blockAlign="center">
                                    <Badge>Code</Badge>
                                    {s.created.code && (
                                      <Text as="span" variant="bodyMd">Code: <Text as="span" fontWeight="bold">{s.created.code}</Text></Text>
                                    )}
                                    {typeof s.created.value === "number" && (
                                      <Text as="span" tone="subdued" variant="bodySm">{s.created.value}% off</Text>
                                    )}
                                  </InlineStack>
                                  <InlineStack gap="200">
                                    <Button onClick={() => handleCreateSub(s.optionCode)} loading={submittingThis} disabled={submittingThis || !form.name?.trim()}>Recreate</Button>
                                    <Button tone="critical" onClick={() => handleDeleteSub(s.optionCode)} loading={submittingThis} disabled={submittingThis}>Delete</Button>
                                  </InlineStack>
                                </BlockStack>
                              ) : (
                                <InlineStack>
                                  <Button variant="primary" onClick={() => handleCreateSub(s.optionCode)} loading={submittingThis} disabled={submittingThis || !form.name?.trim()}>Create discount</Button>
                                </InlineStack>
                              )}
                            </BlockStack>
                          )}
                        </BlockStack>
                      </Box>
                    );
                  })}
                </BlockStack>
              )}
            </BlockStack>

            <Divider />

            {/* ===== Shipping ===== */}
            <BlockStack gap="300">
              <InlineStack gap="200" blockAlign="center">
                <Text as="h2" variant="headingSm">Shipping</Text>
                <Badge tone={shipping.typeLabel === "override" ? "info" : undefined}>
                  {`${shipping.typeLabel} · ${shipping.mode}`}
                </Badge>
              </InlineStack>

              {shipping.status === "sync_blocked" && (
                <Banner tone="critical" title="Live (sync) shipping isn't supported">
                  <p>Custom checkout can't pre-price live carrier rates. Set this plan's shipping to static or free to adapt it.</p>
                </Banner>
              )}
              {shipping.status === "needs_product" && (
                <Banner tone="warning" title="Shipping not set up for custom checkout">
                  <p>The custom-checkout shipping product is missing or doesn't cover this plan's rates. Build it in Settings, then come back and build.</p>
                  <div style={{ marginTop: 8 }}>
                    <Button url="/app/settings">Configure shipping in Settings</Button>
                  </div>
                </Banner>
              )}
              {shipping.status === "free" && (
                <Text as="p" tone="subdued">Free shipping — no shipping line is added.</Text>
              )}

              {shipping.rates.length > 0 && (
                <BlockStack gap="200">
                  {shipping.rates.map((r: any) => (
                    <InlineStack key={r.id} align="space-between" blockAlign="center" gap="300">
                      <InlineStack gap="200" blockAlign="center">
                        <Text as="span" variant="bodyMd">{r.name}</Text>
                        {r.overridden && <Badge tone="info">Overridden</Badge>}
                      </InlineStack>
                      <Text as="span" variant="bodyMd" tone="subdued">{Number(r.price).toFixed(2)}</Text>
                    </InlineStack>
                  ))}
                </BlockStack>
              )}
            </BlockStack>

            <Divider />

            {/* ===== Confirmation: built custom-checkout product ===== */}
            <BlockStack gap="300">
              <InlineStack gap="200" blockAlign="center">
                <Text as="h2" variant="headingSm">Custom checkout product</Text>
                {syncState === "in_sync" && <Badge tone="success">Up to date</Badge>}
                {syncState === "out_of_sync" && <Badge tone="warning">Out of date</Badge>}
              </InlineStack>
              {dummyProduct ? (
                <Box background="bg-surface-secondary" padding="400" borderRadius="200">
                  <BlockStack gap="300">
                    <InlineStack align="space-between" blockAlign="center">
                      <BlockStack gap="050">
                        <Text as="span" variant="bodyMd" fontWeight="bold">{dummyProduct.productName}</Text>
                        <Text as="span" tone="subdued" variant="bodySm">
                          {dummyProduct.variants.length} variant(s)
                        </Text>
                      </BlockStack>
                      <Button url={`shopify:admin/products/${dummyProduct.adminId}`}>
                        Open product
                      </Button>
                    </InlineStack>
                    <BlockStack gap="100">
                      {dummyProduct.variants.map((v: any) => (
                        <InlineStack key={v.variantId} align="space-between" gap="300">
                          <Text as="span" variant="bodySm">{v.name}</Text>
                          <Text as="span" variant="bodySm" tone="subdued">{v.price}</Text>
                        </InlineStack>
                      ))}
                    </BlockStack>
                  </BlockStack>
                </Box>
              ) : (
                <Text as="p" tone="subdued">
                  Not built yet — click "Build custom checkout product" above.
                </Text>
              )}
            </BlockStack>

            <Divider />

            {/* ===== Sales channels ===== */}
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">Sales channels</Text>
              {!dummyProduct ? (
                <Text as="p" tone="subdued">Build the product first to choose channels.</Text>
              ) : (
                <>
                  {channelsResult?.intent === "channels" && channelsResult.ok && (
                    <Banner tone="success">Sales channels updated.</Banner>
                  )}
                  {channelsResult?.intent === "channels" && !channelsResult.ok && (
                    <Banner tone="critical">
                      {(channelsResult.userErrors ?? []).map((e: any) => e.message).join(", ") || "Failed to update channels."}
                    </Banner>
                  )}
                  <ChoiceList
                    allowMultiple
                    title="Publish the custom checkout product on"
                    titleHidden
                    choices={channels.map((c: any) => ({ label: c.name, value: c.id }))}
                    selected={selectedChannels}
                    onChange={setSelectedChannels}
                  />
                  {channelsDirty ? (
                    <InlineStack gap="200">
                      <Button
                        variant="primary"
                        onClick={handleSaveChannels}
                        loading={isSavingChannels}
                        disabled={isSavingChannels}
                      >
                        Save channels
                      </Button>
                      <Button onClick={handleDiscardChannels} disabled={isSavingChannels}>
                        Discard
                      </Button>
                    </InlineStack>
                  ) : (
                    <Text as="p" tone="subdued" variant="bodySm">All changes saved.</Text>
                  )}
                </>
              )}
            </BlockStack>
          </BlockStack>
        )}
        </Card>
      </BlockStack>
    </Page>
  );
}
