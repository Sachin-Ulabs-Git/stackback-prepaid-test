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
  Select,
} from "@shopify/polaris";
import { eq } from "drizzle-orm";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { bundleTable, settingsTable } from "../../drizzle/schema";
import { getBundle } from "../models/Bundle.server";
import { resolveEffectivePlanShipping } from "../models/Subscribe.server";
import { syncBundleDummyProduct } from "../services/custom-checkout/bundle-sync.server";
import { listPublications, getProductChannelIds, setProductChannels } from "../services/custom-checkout/channels.server";
import { getShippingProduct, shippingRateKey, enrichRatesWithPersistedVariants } from "../services/custom-checkout/shipping.server";
import { detectAdapterDrift } from "../services/custom-checkout/drift.server";
import { previewBundleDiscount, syncBundleDiscount, deleteBundleDiscount } from "../services/custom-checkout/bundle-discount.server";
import {
  previewSubscriptionDiscount,
  syncSubscriptionDiscount,
  deleteSubscriptionDiscount,
} from "../services/custom-checkout/bundle-subscription-discount.server";
import {
  syncBundleToMetaobject,
  type BundleForMetaobject,
} from "../services/bundle-metaobject.server";

const SOURCE_VARIANTS_QUERY = `#graphql
  query BundleAdaptVariants($ids: [ID!]!) {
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
  query BundleAdaptDummyVariants($id: ID!) {
    product(id: $id) {
      variants(first: 250) { nodes { id price } }
    }
  }`;

// ========== LOADER ==========
export async function loader({ request, params }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const bundleId = Number(params.id);

  const bundle = await getBundle(bundleId, shop);
  if (!bundle || bundle.deletedAt) {
    throw new Response("Not found", { status: 404 });
  }

  const memberRows = (bundle.products ?? []) as any[];

  // Live title + natural price for each member variant.
  const ids = memberRows.map((m) => m.productVariantId).filter(Boolean) as string[];
  const liveByVariant = new Map<string, any>();
  if (ids.length > 0) {
    const res = await admin.graphql(SOURCE_VARIANTS_QUERY, { variables: { ids } });
    const data = await res.json();
    for (const n of (data?.data?.nodes ?? [])) {
      if (!n?.id) continue;
      liveByVariant.set(n.id, {
        variantId: n.id,
        productTitle: n.product?.title ?? "(unknown product)",
        variantTitle: n.title ?? "",
        price: n.price ?? "0",
        imageUrl: n.image?.url ?? n.product?.featuredImage?.url ?? null,
        imageAlt: n.image?.altText ?? n.product?.featuredImage?.altText ?? "",
      });
    }
  }

  const members = memberRows.map((m) => {
    const live = liveByVariant.get(m.productVariantId);
    return {
      memberId: m.id,
      variantId: m.productVariantId,
      quantity: m.quantity,
      dummyVariantId: m.dummy_variant_id ?? null,
      productTitle: live?.productTitle ?? "(unknown product)",
      variantTitle: live?.variantTitle ?? "",
      price: live?.price ?? "0",
      imageUrl: live?.imageUrl ?? null,
      imageAlt: live?.imageAlt ?? "",
    };
  });

  const memberLabel = (m: any) =>
    `${m.productTitle}${m.variantTitle && m.variantTitle !== "Default Title" ? ` — ${m.variantTitle}` : ""}`;

  // Read the dummy product's current variant prices (for drift detection + confirmation).
  const dummyVariantPrice = new Map<string, string>();
  if (bundle.dummy_product_id) {
    const res = await admin.graphql(DUMMY_VARIANTS_QUERY, { variables: { id: bundle.dummy_product_id } });
    const data = await res.json();
    for (const n of (data?.data?.product?.variants?.nodes ?? [])) {
      if (n?.id) dummyVariantPrice.set(n.id, n.price ?? "0");
    }
  }

  // Confirmation payload.
  let dummyProduct: any = null;
  if (bundle.dummy_product_id) {
    const variants = members
      .filter((m) => m.dummyVariantId)
      .map((m) => ({
        name: memberLabel(m),
        price: dummyVariantPrice.get(m.dummyVariantId as string) ?? m.price,
        variantId: m.dummyVariantId,
      }));
    dummyProduct = {
      productId: bundle.dummy_product_id,
      adminId: String(bundle.dummy_product_id).split("/").pop(),
      productName: bundle.title,
      variants,
    };
  }

  // Sales channels — only once the product exists.
  let channels: { id: string; name: string; published: boolean }[] = [];
  if (bundle.dummy_product_id) {
    const [allPubs, publishedIds] = await Promise.all([
      listPublications(admin),
      getProductChannelIds(admin, bundle.dummy_product_id),
    ]);
    const publishedSet = new Set(publishedIds);
    channels = allPubs.map((p) => ({ id: p.id, name: p.name, published: publishedSet.has(p.id) }));
  }

  // Shipping picture (same helpers as single-product).
  const [settingsRow] = await db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
  const shopRules = (settingsRow?.shipping_rules as any) ?? {};
  const shopSync = (settingsRow?.shipping_sync as any) ?? null;
  const shopDefaultMode = shopRules?.default_mode ?? "static";
  const shopRateById = new Map<string, any>(
    (Array.isArray(shopRules?.static_rates) ? shopRules.static_rates : []).map((r: any) => [r.id, r]),
  );
  const eff = resolveEffectivePlanShipping(bundle as any, shopRules, shopSync);
  const shippingTypeLabel = bundle.shipping_type == null ? "inherit" : "override";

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

  // Bundle discount: what detection would create + any already-created code +
  // form defaults (seeded from existing record or fallbacks).
  const existingDiscount = (bundle.dummy_discount ?? null) as any;
  const discountCfg = (bundle.bundle_config ?? {}) as any;
  const discountDefaultName = `SB-BUNDLE-${bundle.bundle_code}`;
  const usableTiers = (Array.isArray(discountCfg.tiers) ? discountCfg.tiers : [])
    .filter((t: any) => Number(t?.discount_value ?? 0) > 0);
  const createdTierRecords = existingDiscount?.type === "tiered" ? (existingDiscount.tiers ?? []) : [];
  const discount = {
    preview: previewBundleDiscount(bundle, members),
    created: existingDiscount,
    defaults: {
      name: existingDiscount?.title ?? existingDiscount?.code ?? discountDefaultName,
      method: (existingDiscount?.method ?? "code") as "code" | "automatic",
    },
    // Per-tier rows for the editable code UI (BYOB/tiered). Codes seed from any
    // existing created record (by position) → else a unique index-based default.
    tiers: usableTiers.map((t: any, i: number) => ({
      min_quantity: Number(t.min_quantity ?? 0),
      discount_type: t.discount_type ?? "percentage",
      discount_value: Number(t.discount_value ?? 0),
      defaultCode: createdTierRecords[i]?.code ?? `${discountDefaultName}-T${i + 1}`,
    })),
  };

  // Subscription discounts — per plan option. Filter to options that either have
  // a discount configured OR already have a created record (so the merchant can
  // delete a stale one).
  console.log("[CC-ADAPT][sub-discounts] bundle", bundleId, "raw options:",
    JSON.stringify(((bundle.options ?? []) as any[]).map((o) => ({
      optionCode: o.optionCode,
      discount: o.discount,
      dummy_discount: o.dummy_discount ?? null,
      preview: previewSubscriptionDiscount(o, bundle),
    })), null, 2));

  const subscriptionDiscounts = ((bundle.options ?? []) as any[])
    .map((o) => {
      const preview = previewSubscriptionDiscount(o, bundle);
      const existing = (o.dummy_discount ?? null) as any;
      const hasExisting = !!existing && (existing.id || existing.type === "tiered");
      if (!preview.supported && !hasExisting) return null;
      return {
        optionCode: o.optionCode,
        optionTitle: o.title ?? `Option ${o.optionCode}`,
        planFreq: o.planFreq,
        planDuration: o.planDuration,
        planType: o.plan_type,
        subtype: o.subtype,
        preview,
        created: existing,
        defaults: {
          name:
            existing?.title ??
            existing?.code ??
            `SB-BUNDLE-${bundle.bundle_code}-OPT-${o.optionCode}`,
          method: (existing?.method ?? "code") as "code" | "automatic",
        },
      };
    })
    .filter(Boolean);

  // Drift: members (add/remove/price) + shipping static rates (add/remove/change) +
  // plan options (add/removal). Shared with the single-product adapt route.
  const { syncState, changes } = detectAdapterDrift({
    built: !!bundle.dummy_product_id,
    variants: members.map((m) => ({
      label: memberLabel(m),
      dummyVariantId: m.dummyVariantId ?? null,
      livePrice: m.price,
    })),
    dummyVariantPrice,
    shippingMode: eff.mode,
    effStaticRates: eff.staticRates,
    dummyShippingVariants: (bundle as any).dummy_shipping_variants,
    options: ((bundle.options ?? []) as any[]).map((o) => {
      const ex = (o.dummy_discount ?? null) as any;
      return {
        label: o.title ?? `Option ${o.optionCode}`,
        supported: previewSubscriptionDiscount(o, bundle).supported,
        created: !!ex && (ex.id || ex.type === "tiered"),
      };
    }),
  });

  return json({
    bundle: { id: bundle.id, title: bundle.title, bundleCode: bundle.bundle_code, bundleType: bundle.bundle_type },
    customCheckoutActive: (bundle as any).custom_checkout_active ?? true,
    members,
    dummyProduct,
    channels,
    syncState,
    changes,
    discount,
    subscriptionDiscounts,
    shipping: {
      typeLabel: shippingTypeLabel,
      mode: eff.mode === "static" || eff.mode === "free" || eff.mode === "sync" ? eff.mode : shopDefaultMode,
      rates: shippingRates,
      status: shippingStatus,
    },
  });
}

// Best-effort: rebuild the bundle metaobject payload from the freshly-loaded
// bundle row + shop settings and push it. Called after each custom-checkout
// adapt action so dummy_product_id / dummy_discount / per-member dummy_variant_id
// / per-option dummy_discount stay in sync without requiring a bundle re-save.
async function pushBundleToMetaobject(admin: any, shop: string, bundleId: number) {
  try {
    const bundle = await getBundle(bundleId, shop);
    if (!bundle || !bundle.bundle_code) return;
    const [settingsRow] = await db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1);
    const shopRules = (settingsRow?.shipping_rules as any) ?? {};
    const shopSync = (settingsRow?.shipping_sync as any) ?? null;
    const eff = resolveEffectivePlanShipping(bundle as any, shopRules, shopSync);

    const payload: BundleForMetaobject = {
      id: bundle.id,
      title: bundle.title,
      internal_title: bundle.internal_title,
      bundle_type: bundle.bundle_type,
      bundle_code: bundle.bundle_code,
      bundle_config: bundle.bundle_config as any,
      active: bundle.active,
      show_on_pdp: bundle.show_on_pdp,
      is_flash_sale_bundle: (bundle as any).is_flash_sale_bundle === true,
      shopify_selling_plan_group_id: bundle.shopify_selling_plan_group_id,
      shipping_type: eff.mode,
      shipping_countries: eff.countries,
      // Carry the shared shipping product's variantId per rate (persisted at build) so the
      // storefront can add the shipping line. Shared helper with the single-product path.
      shipping_static_rates: enrichRatesWithPersistedVariants(eff.staticRates, (bundle as any).dummy_shipping_variants) as any,
      products: ((bundle.products ?? []) as any[]).map((p) => ({
        productId: p.productId,
        productVariantId: p.productVariantId,
        quantity: p.quantity,
        required: p.required,
        group: p.group,
        display_only: p.display_only === true,
        dummy_variant_id: p.dummy_variant_id ?? null,
      })),
      options: ((bundle.options ?? []) as any[]).map((o) => ({
        optionCode: o.optionCode,
        title: o.title,
        planFreq: o.planFreq,
        planDuration: o.planDuration,
        discount: o.discount,
        plan_type: o.plan_type,
        subtype: o.subtype,
        subtype_config: o.subtype_config,
        tag: o.tag,
        freebies: o.freebies,
        image: o.image,
        dummy_discount: o.dummy_discount ?? null,
      })),
      dummy_product_id: bundle.dummy_product_id ?? null,
      dummy_discount: bundle.dummy_discount ?? null,
      custom_checkout_active: (bundle as any).custom_checkout_active ?? true,
    };

    await syncBundleToMetaobject(admin, shop, payload);
  } catch (e) {
    console.error("[metaobject] bundle re-sync after adapt action failed:", e);
    // non-fatal — admin action still succeeded.
  }
}

// ========== ACTION ==========
export async function action({ request, params }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const bundleId = Number(params.id);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "build");

  if (intent === "channels") {
    const [bundle] = await db
      .select()
      .from(bundleTable)
      .where(eq(bundleTable.id, bundleId))
      .limit(1);
    if (!bundle || bundle.shop !== shop || !bundle.dummy_product_id) {
      return json({ intent: "channels", ok: false, userErrors: [{ message: "Build the product first." }] });
    }
    const channelIds = formData.getAll("channelIds").map(String);
    const result = await setProductChannels(admin, bundle.dummy_product_id, channelIds);
    return json({ intent: "channels", ...result });
  }

  if (intent === "discount") {
    const name = String(formData.get("name") || "");
    const method = String(formData.get("method") || "code") === "automatic" ? "automatic" : "code";
    const tierCodesRaw = String(formData.get("tierCodes") || "");
    let tierCodes: string[] | undefined;
    try {
      const parsed = JSON.parse(tierCodesRaw);
      if (Array.isArray(parsed)) tierCodes = parsed.map((c) => String(c));
    } catch { /* no per-tier codes submitted */ }
    const result = await syncBundleDiscount(admin, shop, bundleId, { name, method, tierCodes });
    if (result.ok) await pushBundleToMetaobject(admin, shop, bundleId);
    return json({ intent: "discount", ...result });
  }

  if (intent === "discount_delete") {
    const result = await deleteBundleDiscount(admin, shop, bundleId);
    if (result.ok) await pushBundleToMetaobject(admin, shop, bundleId);
    return json({ intent: "discount_delete", ...result });
  }

  if (intent === "subscription_discount") {
    const optionCode = Number(formData.get("optionCode"));
    const name = String(formData.get("name") || "");
    const method = String(formData.get("method") || "code") === "automatic" ? "automatic" : "code";
    const result = await syncSubscriptionDiscount(admin, shop, bundleId, optionCode, { name, method });
    if (result.ok) await pushBundleToMetaobject(admin, shop, bundleId);
    return json({ intent: "subscription_discount", ...result });
  }

  if (intent === "subscription_discount_delete") {
    const optionCode = Number(formData.get("optionCode"));
    const result = await deleteSubscriptionDiscount(admin, shop, bundleId, optionCode);
    if (result.ok) await pushBundleToMetaobject(admin, shop, bundleId);
    return json({ intent: "subscription_discount_delete", ...result });
  }

  if (intent === "toggle_active") {
    const active = String(formData.get("active")) === "true";
    await db.update(bundleTable).set({ custom_checkout_active: active }).where(eq(bundleTable.id, bundleId));
    await pushBundleToMetaobject(admin, shop, bundleId);
    return json({ intent: "toggle_active", ok: true, active });
  }

  const result = await syncBundleDummyProduct(admin, shop, bundleId);
  if (result.ok) await pushBundleToMetaobject(admin, shop, bundleId);
  return json({ intent: "build", ...result });
}

// ========== COMPONENT ==========
export default function CustomCheckoutBundleAdaptDetail() {
  const { bundle, customCheckoutActive, members, dummyProduct, channels, syncState, changes, discount, subscriptionDiscounts, shipping } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<any>();
  const activeFetcher = useFetcher<any>();
  const isActive = activeFetcher.formData
    ? activeFetcher.formData.get("active") === "true"
    : customCheckoutActive;
  const toggleActive = () => {
    const fd = new FormData();
    fd.append("intent", "toggle_active");
    fd.append("active", String(!isActive));
    activeFetcher.submit(fd, { method: "post" });
  };
  const channelsFetcher = useFetcher<any>();
  const discountFetcher = useFetcher<any>();
  const subFetcher = useFetcher<any>();

  const shippingBlocked = shipping.status === "sync_blocked" || shipping.status === "needs_product";
  const canBuild = members.length > 0 && !shippingBlocked;
  const variantCount = members.length;
  const isBuilding = fetcher.state !== "idle";
  const result = fetcher.data;

  const isBuilt = syncState !== "not_built";
  const buildLabel = isBuilding
    ? (isBuilt ? "Re-syncing…" : "Creating…")
    : (isBuilt ? `Re-sync (${variantCount} variants)` : `Create custom checkout product (${variantCount} variants)`);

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
    selectedChannels.forEach((id) => fd.append("channelIds", id));
    channelsFetcher.submit(fd, { method: "post" });
  };

  const publishedIds = channels.filter((c: any) => c.published).map((c: any) => c.id);
  const publishedSet = new Set(publishedIds);
  const selectedSet = new Set(selectedChannels);
  const channelsDirty =
    selectedChannels.length !== publishedIds.length ||
    selectedChannels.some((id) => !publishedSet.has(id)) ||
    publishedIds.some((id) => !selectedSet.has(id));

  const handleDiscardChannels = () => setSelectedChannels(publishedIds);

  const isDiscounting = discountFetcher.state !== "idle";
  const discountResult = discountFetcher.data;
  const isTiered = discount.preview.type === "tiered";
  const [discountName, setDiscountName] = useState<string>(discount.defaults.name);
  const [discountMethod, setDiscountMethod] = useState<"code" | "automatic">(discount.defaults.method);
  // Per-tier codes (BYOB/tiered) — positional, aligned to discount.tiers.
  const [tierCodes, setTierCodes] = useState<string[]>(
    (discount.tiers ?? []).map((t: any) => t.defaultCode),
  );
  const setTierCode = (i: number, code: string) =>
    setTierCodes((prev) => prev.map((c, idx) => (idx === i ? code : c)));
  const trimmedTierCodes = tierCodes.map((c) => c.trim());
  const tierCodesEmpty = trimmedTierCodes.some((c) => !c);
  const tierCodesDuplicate =
    new Set(trimmedTierCodes.map((c) => c.toLowerCase())).size !== trimmedTierCodes.length;
  const tierCodesInvalid = isTiered && (tierCodesEmpty || tierCodesDuplicate);
  const handleCreateDiscount = () => {
    const fd = new FormData();
    fd.append("intent", "discount");
    fd.append("name", discountName);
    fd.append("method", discountMethod);
    if (isTiered) fd.append("tierCodes", JSON.stringify(trimmedTierCodes));
    discountFetcher.submit(fd, { method: "post" });
  };
  const handleDeleteDiscount = () => {
    const fd = new FormData();
    fd.append("intent", "discount_delete");
    discountFetcher.submit(fd, { method: "post" });
  };

  // Per-option subscription discount forms.
  const [subscriptionForms, setSubscriptionForms] = useState<
    Record<string, { name: string; method: "code" | "automatic" }>
  >(() =>
    Object.fromEntries(
      (subscriptionDiscounts as any[]).map((s) => [
        String(s.optionCode),
        { name: s.defaults.name, method: s.defaults.method },
      ]),
    ),
  );
  const setSubName = (optionCode: number, name: string) =>
    setSubscriptionForms((prev) => ({
      ...prev,
      [String(optionCode)]: { ...(prev[String(optionCode)] ?? { method: "code" }), name },
    }));
  const subSubmittingCode = subFetcher.formData?.get("optionCode")?.toString();
  const isSubSubmittingFor = (optionCode: number) =>
    subFetcher.state !== "idle" && String(subSubmittingCode) === String(optionCode);
  const subResult = subFetcher.data;
  const handleCreateSub = (optionCode: number) => {
    const f = subscriptionForms[String(optionCode)];
    const fd = new FormData();
    fd.append("intent", "subscription_discount");
    fd.append("optionCode", String(optionCode));
    fd.append("name", f?.name ?? "");
    fd.append("method", f?.method ?? "code");
    subFetcher.submit(fd, { method: "post" });
  };
  const handleDeleteSub = (optionCode: number) => {
    const fd = new FormData();
    fd.append("intent", "subscription_discount_delete");
    fd.append("optionCode", String(optionCode));
    subFetcher.submit(fd, { method: "post" });
  };

  return (
    <Page
      title={bundle.title}
      subtitle={`Bundle · ${bundle.bundleType} · full-price dummy variants`}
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
                Custom checkout is OFF — the storefront uses the normal checkout flow for this bundle.
                The dummy product and discounts stay built; re-enable any time.
              </Banner>
            )}
          </BlockStack>
        </Card>
        {syncState === "out_of_sync" && (
          <Banner tone="warning" title="This bundle changed since the product was last built">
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
        {members.length === 0 ? (
          <EmptyState
            heading="Nothing to adapt yet"
            action={{ content: "Edit bundle", url: `/app/bundles/${bundle.id}` }}
            image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
          >
            <p>Add products to this bundle first.</p>
          </EmptyState>
        ) : (
          <BlockStack gap="500">
            {/* ===== Members ===== */}
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">Members ({members.length})</Text>
              <Text as="p" tone="subdued" variant="bodySm">
                Each member becomes one dummy variant at its natural price. Bundle and subscription
                discounts are applied separately, not baked into these prices.
              </Text>
              <BlockStack gap="200">
                {members.map((item: any) => (
                  <InlineStack key={item.memberId} align="space-between" blockAlign="center" gap="300">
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
                  <p>Custom checkout can't pre-price live carrier rates. Set this bundle's shipping to static or free to adapt it.</p>
                </Banner>
              )}
              {shipping.status === "needs_product" && (
                <Banner tone="warning" title="Shipping not set up for custom checkout">
                  <p>The custom-checkout shipping product is missing or doesn't cover this bundle's rates. Build it in Settings, then come back and build.</p>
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
                  Not built yet — click "Create custom checkout product" above.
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

            <Divider />

            {/* ===== Bundle discount ===== */}
            <BlockStack gap="300">
              <InlineStack gap="200" blockAlign="center">
                <Text as="h2" variant="headingSm">Bundle discount</Text>
                <Badge tone={discount.preview.supported ? "info" : undefined}>{discount.preview.label}</Badge>
                {discount.created && <Badge tone="success">Created</Badge>}
              </InlineStack>

              <Text as="p" variant="bodyMd">
                Pricing type: <Text as="span" fontWeight="bold">{discount.preview.type}</Text>
                {" → "}
                <Text as="span" fontWeight="bold">{discount.preview.mechanism}</Text>
              </Text>
              <Text as="p" tone="subdued" variant="bodySm">{discount.preview.summary}</Text>

              {discountResult?.intent === "discount" && discountResult.ok && (
                <Banner tone="success">
                  {discountResult.type === "tiered"
                    ? `Tier codes created for "${discountResult.title}".`
                    : discountResult.method === "automatic"
                      ? `Automatic discount "${discountResult.title}" created.`
                      : `Discount code ${discountResult.code} created.`}
                </Banner>
              )}
              {discountResult?.intent === "discount_delete" && discountResult.ok && (
                <Banner tone="success">Discount removed.</Banner>
              )}
              {discountResult && discountResult.ok === false && (
                <Banner tone="critical">
                  {(discountResult.userErrors ?? []).map((e: any) => e.message).join(", ") || "Discount action failed."}
                </Banner>
              )}

              {!dummyProduct ? (
                <Text as="p" tone="subdued">Build the custom checkout product first to create a discount.</Text>
              ) : !discount.preview.supported ? null : (
                <BlockStack gap="300">
                  <TextField
                    label="Discount name"
                    autoComplete="off"
                    value={discountName}
                    onChange={setDiscountName}
                    helpText={
                      discountMethod === "code"
                        ? "Used as both the discount code and its title."
                        : "Used as the automatic discount title (no customer-facing code)."
                    }
                  />
                  {/* Tiered is code-only (one code per tier); no method selector. */}
                  {!isTiered && (
                    <Select
                      label="Method"
                      options={[
                        { label: "Discount code", value: "code" },
                        { label: "Automatic discount", value: "automatic" },
                      ]}
                      value={discountMethod}
                      onChange={(v) => setDiscountMethod(v as "code" | "automatic")}
                    />
                  )}

                  {isTiered ? (
                    // ===== Tiered: one editable CODE discount per quantity tier =====
                    (discount.tiers ?? []).length === 0 ? (
                      <Text as="p" tone="subdued">No tiers with a discount configured.</Text>
                    ) : (
                      <BlockStack gap="300">
                        <Text as="span" variant="bodyMd" fontWeight="bold">Tier codes</Text>
                        {(discount.tiers ?? []).map((t: any, i: number) => (
                          <InlineStack key={i} gap="300" blockAlign="center" wrap={false}>
                            <Badge>{`≥ ${t.min_quantity} items`}</Badge>
                            <Text as="span" tone="subdued" variant="bodySm">
                              {t.discount_type === "amount"
                                ? `${t.discount_value} off`
                                : `${t.discount_value}% off`}
                            </Text>
                            <Box minWidth="260px">
                              <TextField
                                label={`Tier ${i + 1} code`}
                                labelHidden
                                autoComplete="off"
                                value={tierCodes[i] ?? ""}
                                onChange={(v) => setTierCode(i, v)}
                              />
                            </Box>
                          </InlineStack>
                        ))}
                        {tierCodesInvalid && (
                          <Text as="p" tone="critical" variant="bodySm">
                            {tierCodesEmpty
                              ? "Every tier needs a discount code."
                              : "Tier discount codes must be unique."}
                          </Text>
                        )}
                        <InlineStack gap="200">
                          <Button
                            variant={discount.created?.type === "tiered" ? undefined : "primary"}
                            onClick={handleCreateDiscount}
                            loading={isDiscounting}
                            disabled={isDiscounting || !discountName.trim() || tierCodesInvalid}
                          >
                            {discount.created?.type === "tiered" ? "Recreate tier codes" : "Create tier codes"}
                          </Button>
                          {discount.created?.type === "tiered" && (
                            <Button
                              tone="critical"
                              onClick={handleDeleteDiscount}
                              loading={isDiscounting}
                              disabled={isDiscounting}
                            >
                              Delete all
                            </Button>
                          )}
                        </InlineStack>
                      </BlockStack>
                    )
                  ) : discount.created ? (
                    <BlockStack gap="200">
                      <InlineStack gap="300" blockAlign="center">
                        <Text as="span" variant="bodyMd">
                          Title:{" "}
                          <Text as="span" fontWeight="bold">
                            {discount.created.title ?? discount.created.code}
                          </Text>
                        </Text>
                        {discount.created.method === "automatic" ? (
                          <Badge tone="info">Automatic</Badge>
                        ) : (
                          <Badge>Code</Badge>
                        )}
                        {discount.created.code && (
                          <Text as="span" variant="bodyMd">
                            Code: <Text as="span" fontWeight="bold">{discount.created.code}</Text>
                          </Text>
                        )}
                      </InlineStack>
                      <InlineStack gap="200">
                        <Button
                          onClick={handleCreateDiscount}
                          loading={isDiscounting}
                          disabled={isDiscounting || !discountName.trim()}
                        >
                          Recreate
                        </Button>
                        <Button
                          tone="critical"
                          onClick={handleDeleteDiscount}
                          loading={isDiscounting}
                          disabled={isDiscounting}
                        >
                          Delete
                        </Button>
                      </InlineStack>
                    </BlockStack>
                  ) : (
                    <InlineStack>
                      <Button
                        variant="primary"
                        onClick={handleCreateDiscount}
                        loading={isDiscounting}
                        disabled={isDiscounting || !discountName.trim()}
                      >
                        Create discount
                      </Button>
                    </InlineStack>
                  )}
                </BlockStack>
              )}
            </BlockStack>

            <Divider />

            {/* ===== Subscription discounts (per plan option) ===== */}
            <BlockStack gap="300">
              <Text as="h2" variant="headingSm">Subscription discounts</Text>
              <Text as="p" tone="subdued" variant="bodySm">
                One code per plan option that BAKES IN the bundle discount — custom checkout can't
                stack two product discounts on one line, so the cart pushes this single combined
                code when the subscription is selected (the standalone bundle code is for one-time).
              </Text>
              {discount.preview.type === "buy_x_get_y" && (
                <Banner tone="warning">
                  Subscription discounts can't be adapted for Buy X Get Y bundles — a % discount
                  doesn't stack with the Buy X Get Y discount in the cart. Don't create one here;
                  remove any existing per-option discount below.
                </Banner>
              )}

              {!dummyProduct ? (
                <Text as="p" tone="subdued">Build the custom checkout product first to create discounts.</Text>
              ) : (subscriptionDiscounts as any[]).length === 0 ? (
                <Text as="p" tone="subdued">No plan options have a discount configured.</Text>
              ) : (
                <BlockStack gap="400">
                  {(subscriptionDiscounts as any[]).map((s) => {
                    const form =
                      subscriptionForms[String(s.optionCode)] ?? s.defaults;
                    const submittingThis = isSubSubmittingFor(s.optionCode);
                    const showsResult =
                      subResult && Number(subResult.optionCode) === Number(s.optionCode);
                    return (
                      <Box
                        key={s.optionCode}
                        background="bg-surface-secondary"
                        padding="400"
                        borderRadius="200"
                      >
                        <BlockStack gap="300">
                          <InlineStack gap="200" blockAlign="center">
                            <Text as="span" variant="bodyMd" fontWeight="bold">
                              {s.optionTitle}
                            </Text>
                            <Badge tone={s.preview.supported ? "info" : undefined}>
                              {s.preview.label}
                            </Badge>
                            {s.created && <Badge tone="success">Created</Badge>}
                          </InlineStack>
                          <Text as="p" tone="subdued" variant="bodySm">
                            {s.preview.summary}
                          </Text>

                          {showsResult && subResult.ok && subResult.intent === "subscription_discount" && (
                            <Banner tone="success">
                              {subResult.type === "tiered"
                                ? `Combined tier codes created for "${subResult.title}".`
                                : `Combined discount code ${subResult.code} created.`}
                            </Banner>
                          )}
                          {showsResult && subResult.ok && subResult.intent === "subscription_discount_delete" && (
                            <Banner tone="success">Discount removed.</Banner>
                          )}
                          {showsResult && subResult.ok === false && (
                            <Banner tone="critical">
                              {(subResult.userErrors ?? []).map((e: any) => e.message).join(", ") ||
                                "Discount action failed."}
                            </Banner>
                          )}

                          {!s.preview.supported ? (
                            s.created ? (
                              <BlockStack gap="200">
                                <Text as="p" tone="critical" variant="bodySm">
                                  This discount can't be adapted for this bundle — remove it.
                                </Text>
                                {s.created.type === "tiered" ? (
                                  <Text as="span" variant="bodyMd">
                                    Tier codes:{" "}
                                    <Text as="span" fontWeight="bold">
                                      {(s.created.tiers ?? []).map((t: any) => t.code).join(", ")}
                                    </Text>
                                  </Text>
                                ) : s.created.code ? (
                                  <Text as="span" variant="bodyMd">
                                    Code: <Text as="span" fontWeight="bold">{s.created.code}</Text>
                                  </Text>
                                ) : null}
                                <InlineStack>
                                  <Button
                                    tone="critical"
                                    onClick={() => handleDeleteSub(s.optionCode)}
                                    loading={submittingThis}
                                    disabled={submittingThis}
                                  >
                                    Delete
                                  </Button>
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
                                helpText={
                                  s.preview.type === "tiered"
                                    ? "Base name for the per-tier combined codes (one code per tier)."
                                    : "Used as both the combined discount code and its title."
                                }
                              />
                              {/* Combined sub discounts are code-only (an automatic per-option
                                  discount would apply to every cart) — no method selector. */}

                              {s.created ? (
                                <BlockStack gap="200">
                                  {s.created.type === "tiered" ? (
                                    <BlockStack gap="100">
                                      <Text as="span" variant="bodyMd" fontWeight="bold">Combined tier codes</Text>
                                      {(s.created.tiers ?? []).map((t: any) => (
                                        <InlineStack key={t.code} gap="300" blockAlign="center">
                                          <Badge>{`≥ ${t.min_quantity} items`}</Badge>
                                          <Text as="span" variant="bodyMd">
                                            Code: <Text as="span" fontWeight="bold">{t.code}</Text>
                                          </Text>
                                          <Text as="span" tone="subdued" variant="bodySm">{`${t.value}% off`}</Text>
                                        </InlineStack>
                                      ))}
                                    </BlockStack>
                                  ) : (
                                    <InlineStack gap="300" blockAlign="center">
                                      <Text as="span" variant="bodyMd">
                                        Title:{" "}
                                        <Text as="span" fontWeight="bold">
                                          {s.created.title ?? s.created.code}
                                        </Text>
                                      </Text>
                                      <Badge>Code</Badge>
                                      {s.created.code && (
                                        <Text as="span" variant="bodyMd">
                                          Code:{" "}
                                          <Text as="span" fontWeight="bold">
                                            {s.created.code}
                                          </Text>
                                        </Text>
                                      )}
                                      {typeof s.created.value === "number" && (
                                        <Text as="span" tone="subdued" variant="bodySm">
                                          {s.created.type === "amount" ? `${s.created.value} off` : `${s.created.value}% off`}
                                        </Text>
                                      )}
                                    </InlineStack>
                                  )}
                                  <InlineStack gap="200">
                                    <Button
                                      onClick={() => handleCreateSub(s.optionCode)}
                                      loading={submittingThis}
                                      disabled={submittingThis || !form.name?.trim()}
                                    >
                                      Recreate
                                    </Button>
                                    <Button
                                      tone="critical"
                                      onClick={() => handleDeleteSub(s.optionCode)}
                                      loading={submittingThis}
                                      disabled={submittingThis}
                                    >
                                      Delete
                                    </Button>
                                  </InlineStack>
                                </BlockStack>
                              ) : (
                                <InlineStack>
                                  <Button
                                    variant="primary"
                                    onClick={() => handleCreateSub(s.optionCode)}
                                    loading={submittingThis}
                                    disabled={submittingThis || !form.name?.trim()}
                                  >
                                    Create discount
                                  </Button>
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
          </BlockStack>
        )}
        </Card>
      </BlockStack>
    </Page>
  );
}
