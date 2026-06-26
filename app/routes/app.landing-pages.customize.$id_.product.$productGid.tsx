import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { useEffect, useMemo, useState } from "react";
import {
  Page,
  Card,
  BlockStack,
  InlineStack,
  Text,
  Badge,
  Banner,
  Button,
  TextField,
  Select,
  Tabs,
  Icon,
} from "@shopify/polaris";
import { ChevronUpIcon, ChevronDownIcon } from "@shopify/polaris-icons";
import { authenticate, unauthenticated } from "../shopify.server";
import {
  getLandingTemplate,
  getOrCreateShopLandingPageForTemplateProduct,
  updateShopLandingPage,
} from "../services/landing-pages.server";
import { mergeComponentSettings } from "../services/portal-templates.server";
import { syncLandingPageToMetaobjects } from "../services/landing-metaobject.server";
import { ImageUploadModal, type ImageUploadResult } from "../components/ImageUploadModal";

const TYPE_LABELS: Record<string, string> = {
  single_product_subscription: "Single product subscription",
  bundle_builder: "Bundle builder",
};

// Deterministic stringify — sorts object keys deeply so local (client-order)
// and DB-roundtripped (jsonb-reordered) representations produce identical JSON.
function stableStringify(v: any): string {
  return JSON.stringify(v, (_key, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.keys(value)
        .sort()
        .reduce<Record<string, any>>((acc, k) => {
          acc[k] = value[k];
          return acc;
        }, {});
    }
    return value;
  });
}

type BannerKey = "banner_one" | "banner_two";
type BannerField = "desktop_banner" | "mobile_banner";

interface ImageValue {
  url: string;
  fileId?: string;
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);

  const id = parseInt(params.id ?? "");
  if (!id || Number.isNaN(id)) throw new Response("Not found", { status: 404 });

  const productGid = decodeURIComponent(params.productGid ?? "");
  if (!productGid.startsWith("gid://shopify/Product/")) {
    throw new Response("Invalid product id", { status: 400 });
  }

  const template = await getLandingTemplate(id);
  if (!template) throw new Response("Template not found", { status: 404 });

  let product: { id: string; title: string; handle: string } = {
    id: productGid,
    title: productGid,
    handle: "",
  };
  try {
    const { admin } = await unauthenticated.admin(session.shop);
    const res = await admin.graphql(
      `query getProduct($id: ID!) {
        product(id: $id) { id title handle }
      }`,
      { variables: { id: productGid } },
    );
    const data = await res.json();
    if (data?.data?.product) product = data.data.product;
  } catch (e) {
    console.warn("[customize editor] product fetch failed:", e);
  }

  const page = await getOrCreateShopLandingPageForTemplateProduct(
    session.shop,
    id,
    productGid,
    product.handle || undefined,
  );

  // Backfill product_handle if missing or changed
  if (product.handle && page.product_handle !== product.handle) {
    await updateShopLandingPage(page.id, { product_handle: product.handle });
    page.product_handle = product.handle;
  }

  const initialSettings = mergeComponentSettings(
    template.default_settings || {},
    page.custom_settings || null,
  );

  return json({ template, page, product, initialSettings });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const id = parseInt(params.id ?? "");
  if (!id || Number.isNaN(id)) return json({ success: false, error: "Bad id" }, { status: 400 });

  const productGid = decodeURIComponent(params.productGid ?? "");
  if (!productGid.startsWith("gid://shopify/Product/")) {
    return json({ success: false, error: "Bad product id" }, { status: 400 });
  }

  const template = await getLandingTemplate(id);
  if (!template) return json({ success: false, error: "Template not found" }, { status: 404 });

  const page = await getOrCreateShopLandingPageForTemplateProduct(session.shop, id, productGid);

  const form = await request.formData();
  const actionName = String(form.get("action") || "");

  if (actionName === "toggle_active") {
    console.log('[LANDING-SYNC] route:product:toggle_active:enter', JSON.stringify({
      sessionShop: session.shop ?? null,
      sessionId: (session as any).id ?? null,
      pageId: page.id,
      pageShop: page.shop,
      productGid,
      templateKey: template.template_key,
      currentIsActive: page.is_active,
      willBeActive: !page.is_active,
      direction: !page.is_active ? "activate" : "deactivate",
      settingsKeys: Object.keys(page.custom_settings || {}),
    }));
    try {
      await updateShopLandingPage(page.id, { is_active: !page.is_active });
      const settings = page.custom_settings || {};
      const { admin } = await unauthenticated.admin(session.shop);
      console.log('[LANDING-SYNC] route:product:toggle_active:admin-resolved', JSON.stringify({
        targetShop: session.shop ?? null,
      }));
      await syncLandingPageToMetaobjects(admin, session.shop, template.template_key, productGid, settings, settings);
      console.log('[LANDING-SYNC] route:product:toggle_active:done');
      return json({ success: true });
    } catch (e: any) {
      console.error("[customize toggle_active] failed:", e);
      return json({ success: false, error: e?.message || String(e) }, { status: 500 });
    }
  }

  if (actionName !== "save") {
    return json({ success: false, error: "Unknown action" }, { status: 400 });
  }

  const settingsJson = String(form.get("settings") || "{}");
  let incoming: Record<string, any>;
  try {
    incoming = JSON.parse(settingsJson);
  } catch {
    return json({ success: false, error: "Invalid settings JSON" }, { status: 400 });
  }

  const merged = mergeComponentSettings(page.custom_settings || {}, incoming);

  try {
    // Strict save: DB first, then metaobject sync. Either failing fails the whole save.
    await updateShopLandingPage(page.id, { custom_settings: merged });

    const { admin } = await unauthenticated.admin(session.shop);
    await syncLandingPageToMetaobjects(
      admin,
      session.shop,
      template.template_key,
      productGid,
      page.custom_settings || {},
      merged,
    );

    return json({ success: true });
  } catch (e: any) {
    console.error("[customize save] failed:", e);
    return json(
      { success: false, error: e?.message || String(e) },
      { status: 500 },
    );
  }
}

function BannerCard({
  bannerKey,
  title,
  value,
  onPickImage,
  onRemoveImage,
}: {
  bannerKey: BannerKey;
  title: string;
  value: { desktop_banner: ImageValue | null; mobile_banner: ImageValue | null };
  onPickImage: (banner: BannerKey, field: BannerField) => void;
  onRemoveImage: (banner: BannerKey, field: BannerField) => void;
}) {
  const renderSlot = (field: BannerField, label: string) => {
    const img = value?.[field] ?? null;
    return (
      <BlockStack gap="200">
        <Text as="p" fontWeight="medium">{label}</Text>
        {img ? (
          <BlockStack gap="200">
            <img
              src={img.url}
              alt={label}
              style={{
                width: 240,
                height: 150,
                objectFit: "cover",
                borderRadius: 8,
                border: "1px solid #e5e7eb",
              }}
            />
            <InlineStack gap="200">
              <Button size="slim" onClick={() => onPickImage(bannerKey, field)}>Replace</Button>
              <Button size="slim" tone="critical" onClick={() => onRemoveImage(bannerKey, field)}>Remove</Button>
            </InlineStack>
          </BlockStack>
        ) : (
          <Button onClick={() => onPickImage(bannerKey, field)}>Upload image</Button>
        )}
      </BlockStack>
    );
  };

  return (
    <Card>
      <BlockStack gap="300">
        <Text as="h2" variant="headingMd">{title}</Text>
        <InlineStack gap="600" wrap>
          {renderSlot("desktop_banner", "Desktop")}
          {renderSlot("mobile_banner", "Mobile")}
        </InlineStack>
      </BlockStack>
    </Card>
  );
}

interface ListItem {
  order?: number;
  [key: string]: any;
}

function ItemListCard({
  title,
  description,
  items,
  fields,
  imageField,
  onImageUpload,
  onChange,
}: {
  title: string;
  description?: string;
  items: ListItem[];
  fields: [string, string];
  imageField?: string;
  onImageUpload?: (sortedIdx: number) => void;
  onChange: (items: ListItem[]) => void;
}) {
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  const sorted = [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const updateItem = (sortedIdx: number, key: string, value: any) => {
    const target = sorted[sortedIdx];
    const sourceIdx = items.indexOf(target);
    if (sourceIdx < 0) return;
    const next = [...items];
    next[sourceIdx] = { ...next[sourceIdx], [key]: value };
    onChange(next);
  };

  const removeItem = (sortedIdx: number) => {
    const target = sorted[sortedIdx];
    const sourceIdx = items.indexOf(target);
    if (sourceIdx < 0) return;
    const next = items.filter((_, i) => i !== sourceIdx);
    onChange(next);
  };

  const swap = (sortedIdxA: number, sortedIdxB: number) => {
    if (sortedIdxA === sortedIdxB) return;
    const newSorted = [...sorted];
    [newSorted[sortedIdxA], newSorted[sortedIdxB]] = [newSorted[sortedIdxB], newSorted[sortedIdxA]];
    // Re-normalize order 1..n so swaps always change JSON — also fixes stale items
    // that were added before order existed or share the same order value.
    const next = newSorted.map((item, i) => ({ ...item, order: i + 1 }));
    onChange(next);
  };

  const addItem = () => {
    const maxOrder = items.reduce((m, it) => Math.max(m, it.order ?? 0), 0);
    const blank: ListItem = { [fields[0]]: "", [fields[1]]: "", ...(imageField ? { [imageField]: null } : {}), order: maxOrder + 1 };
    onChange([...items, blank]);
    const newSortedIdx = sorted.length; // new item goes to the end after sort
    setExpanded((prev) => ({ ...prev, [newSortedIdx]: true }));
  };

  const toggleExpand = (idx: number) => {
    setExpanded((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <Card>
      <BlockStack gap="300">
        <Text as="h2" variant="headingMd">{title}</Text>
        {description && <Text as="p" tone="subdued">{description}</Text>}

        {sorted.length === 0 && (
          <Text as="p" tone="subdued">No items yet.</Text>
        )}

        {sorted.map((item, idx) => {
          const isOpen = expanded[idx] ?? false;
          const headerText = item[fields[0]] || "(untitled)";
          return (
            <Card key={idx} padding="0">
              <div
                onClick={() => toggleExpand(idx)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "12px 16px",
                  cursor: "pointer",
                  background: isOpen ? "#f9fafb" : "transparent",
                }}
              >
                <InlineStack gap="200" blockAlign="center">
                  <Icon source={isOpen ? ChevronUpIcon : ChevronDownIcon} tone="subdued" />
                  {imageField && item[imageField]?.url && (
                    <img src={item[imageField].url} alt="" style={{ width: 24, height: 24, objectFit: "contain", borderRadius: 4 }} />
                  )}
                  <Text as="span" fontWeight="semibold">{headerText}</Text>
                </InlineStack>
                <InlineStack gap="100">
                  <Button
                    size="slim"
                    disabled={idx === 0}
                    onClick={(e) => { (e as any).stopPropagation?.(); swap(idx, idx - 1); }}
                    accessibilityLabel="Move up"
                  >
                    ↑
                  </Button>
                  <Button
                    size="slim"
                    disabled={idx === sorted.length - 1}
                    onClick={(e) => { (e as any).stopPropagation?.(); swap(idx, idx + 1); }}
                    accessibilityLabel="Move down"
                  >
                    ↓
                  </Button>
                  <Button
                    size="slim"
                    tone="critical"
                    variant="plain"
                    onClick={(e) => { (e as any).stopPropagation?.(); removeItem(idx); }}
                  >
                    Remove
                  </Button>
                </InlineStack>
              </div>

              {isOpen && (
                <div style={{ padding: "12px 16px", borderTop: "1px solid #e5e7eb" }}>
                  <BlockStack gap="300">
                    {imageField && (
                      <BlockStack gap="200">
                        <Text as="p" fontWeight="medium">Icon</Text>
                        {item[imageField]?.url ? (
                          <InlineStack gap="200" blockAlign="center">
                            <img src={item[imageField].url} alt="" style={{ width: 48, height: 48, objectFit: "contain", borderRadius: 6, border: "1px solid #e5e7eb" }} />
                            <Button size="slim" onClick={() => onImageUpload?.(idx)}>Replace</Button>
                            <Button size="slim" tone="critical" onClick={() => updateItem(idx, imageField, null)}>Remove</Button>
                          </InlineStack>
                        ) : (
                          <Button onClick={() => onImageUpload?.(idx)}>Upload icon</Button>
                        )}
                      </BlockStack>
                    )}
                    <TextField
                      label={fields[0]}
                      value={item[fields[0]] ?? ""}
                      onChange={(v) => updateItem(idx, fields[0], v)}
                      autoComplete="off"
                    />
                    <TextField
                      label={fields[1]}
                      value={item[fields[1]] ?? ""}
                      onChange={(v) => updateItem(idx, fields[1], v)}
                      autoComplete="off"
                      multiline={4}
                    />
                  </BlockStack>
                </div>
              )}
            </Card>
          );
        })}

        <InlineStack align="start">
          <Button onClick={addItem}>Add</Button>
        </InlineStack>
      </BlockStack>
    </Card>
  );
}

export default function LandingCustomizeEditorPage() {
  const { template, page, product, initialSettings } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();

  const [settings, setSettings] = useState<any>(initialSettings);

  const [activeTab, setActiveTab] = useState(0);
  const editorTabs = [
    { id: "content", content: "Content", panelID: "content-panel" },
    { id: "design", content: "Design", panelID: "design-panel" },
  ];

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<{ banner: BannerKey; field: BannerField } | null>(null);
  const [benefitImageIdx, setBenefitImageIdx] = useState<number | null>(null);

  // Compare against loader's current initialSettings (not a mount-time snapshot).
  // Remix auto-revalidates after every action, so initialSettings stays in sync
  // with the DB, avoiding key-order drift that broke stale-ref comparisons.
  const initialJson = useMemo(() => stableStringify(initialSettings), [initialSettings]);
  const currentJson = useMemo(() => stableStringify(settings), [settings]);
  const hasChanges = currentJson !== initialJson;
  const isLoading = fetcher.state !== "idle";

  useEffect(() => {
    const sb = (globalThis as any).shopify?.saveBar;
    if (!sb) return;
    if (hasChanges) sb.show("landing-save-bar");
    else sb.hide("landing-save-bar");
  }, [hasChanges]);

  useEffect(() => {
    if (fetcher.data?.success && fetcher.state === "idle") {
      const sb = (globalThis as any).shopify?.saveBar;
      sb?.hide("landing-save-bar");
    }
  }, [fetcher.data?.success, fetcher.state]);

  const handlePickImage = (banner: BannerKey, field: BannerField) => {
    setPickerTarget({ banner, field });
    setPickerOpen(true);
  };

  const handleRemoveImage = (banner: BannerKey, field: BannerField) => {
    setSettings((prev: any) => ({
      ...prev,
      banners: {
        ...(prev?.banners ?? {}),
        [banner]: {
          ...((prev?.banners?.[banner]) ?? {}),
          [field]: null,
        },
      },
    }));
  };

  const handleImageUploaded = (result: ImageUploadResult) => {
    // Benefit icon upload
    if (benefitImageIdx !== null) {
      const benefitItems = settings?.benefits?.items ?? [];
      const sorted = [...benefitItems].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));
      const target = sorted[benefitImageIdx];
      const sourceIdx = benefitItems.indexOf(target);
      if (sourceIdx >= 0) {
        const next = [...benefitItems];
        next[sourceIdx] = { ...next[sourceIdx], icon: { url: result.url, fileId: result.fileId } };
        setSettings((prev: any) => ({
          ...prev,
          benefits: { ...(prev?.benefits ?? {}), items: next },
        }));
      }
      setBenefitImageIdx(null);
      setPickerOpen(false);
      return;
    }

    // Banner upload
    if (!pickerTarget) return;
    const { banner, field } = pickerTarget;
    setSettings((prev: any) => ({
      ...prev,
      banners: {
        ...(prev?.banners ?? {}),
        [banner]: {
          ...((prev?.banners?.[banner]) ?? {}),
          [field]: { url: result.url, fileId: result.fileId },
        },
      },
    }));
    setPickerOpen(false);
    setPickerTarget(null);
  };

  const handleSave = () => {
    const fd = new FormData();
    fd.append("action", "save");
    fd.append("settings", JSON.stringify(settings));
    fetcher.submit(fd, { method: "post" });
  };

  const handleDiscard = () => {
    setSettings(JSON.parse(JSON.stringify(initialSettings)));
  };

  const handleToggleActive = () => {
    const fd = new FormData();
    fd.append("action", "toggle_active");
    fetcher.submit(fd, { method: "post" });
  };

  const banners = settings?.banners ?? {
    banner_one: { desktop_banner: null, mobile_banner: null },
    banner_two: { desktop_banner: null, mobile_banner: null },
  };

  return (
    <Page
      title={product.title}
      subtitle={`Customize ${template.name}`}
      backAction={{
        content: "Pick product",
        url: `/app/landing-pages/customize/${template.id}`,
      }}
      titleMetadata={
        <Badge tone={page.is_active ? "success" : undefined}>
          {page.is_active ? "Active" : "Inactive"}
        </Badge>
      }
      secondaryActions={[
        {
          content: page.is_active ? "Deactivate" : "Activate",
          onAction: handleToggleActive,
          loading: isLoading && fetcher.formData?.get("action") === "toggle_active",
        },
      ]}
    >
      {/* @ts-expect-error — App Bridge web component */}
      <ui-save-bar id="landing-save-bar">
        <button variant="primary" onClick={handleSave} disabled={isLoading}>
          {isLoading ? "Saving..." : "Save"}
        </button>
        <button onClick={handleDiscard} disabled={isLoading}>Discard</button>
      {/* @ts-expect-error */}
      </ui-save-bar>

      <div
        aria-busy={isLoading}
        style={{
          pointerEvents: isLoading ? "none" : "auto",
          opacity: isLoading ? 0.6 : 1,
          transition: "opacity 120ms ease",
        }}
      >
      <BlockStack gap="400">
        {fetcher.data && "success" in fetcher.data && !fetcher.data.success && (fetcher.data as any).error && (
          <Banner tone="critical" title="Save failed">
            <p>{(fetcher.data as any).error}</p>
          </Banner>
        )}

        <Tabs tabs={editorTabs} selected={activeTab} onSelect={setActiveTab} />

        {/* ==================== CONTENT TAB ==================== */}
        {activeTab === 0 && (
          <BlockStack gap="400">
            <BannerCard
              bannerKey="banner_one"
              title="Banner 1"
              value={banners.banner_one}
              onPickImage={handlePickImage}
              onRemoveImage={handleRemoveImage}
            />
            <BannerCard
              bannerKey="banner_two"
              title="Banner 2"
              value={banners.banner_two}
              onPickImage={handlePickImage}
              onRemoveImage={handleRemoveImage}
            />

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Product Description</Text>
                <TextField
                  label="Tagline"
                  value={settings?.hero?.subheadline ?? ""}
                  onChange={(v) =>
                    setSettings((prev: any) => ({
                      ...prev,
                      hero: { ...(prev?.hero ?? {}), subheadline: v },
                    }))
                  }
                  autoComplete="off"
                  multiline={2}
                  helpText="Short description shown below the product title on the landing page."
                />
              </BlockStack>
            </Card>

            <ItemListCard
              title="Product Details"
              description="Sections shown on the page (e.g. Ingredients, How to use)."
              items={settings?.product_details?.items ?? []}
              fields={["title", "content"]}
              onChange={(items) =>
                setSettings((prev: any) => ({
                  ...prev,
                  product_details: { ...(prev?.product_details ?? {}), items },
                }))
              }
            />

            <ItemListCard
              title="FAQ"
              description="Frequently asked questions."
              items={settings?.faq?.items ?? []}
              fields={["question", "answer"]}
              onChange={(items) =>
                setSettings((prev: any) => ({
                  ...prev,
                  faq: { ...(prev?.faq ?? {}), items },
                }))
              }
            />

            <ItemListCard
              title="Why Subscribe"
              description="Benefit cards shown below the product configurator."
              items={settings?.benefits?.items ?? []}
              fields={["title", "description"]}
              imageField="icon"
              onImageUpload={(itemIdx) => {
                setBenefitImageIdx(itemIdx);
                setPickerOpen(true);
              }}
              onChange={(items) =>
                setSettings((prev: any) => ({
                  ...prev,
                  benefits: { ...(prev?.benefits ?? {}), items },
                }))
              }
            />

            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingMd">Product</Text>
                <Text as="p"><b>Title:</b> {product.title}</Text>
                <Text as="p"><b>Handle:</b> {product.handle}</Text>
                <Text as="p" tone="subdued" variant="bodySm">GID: <code>{product.id}</code></Text>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingMd">Template</Text>
                {template.description && <Text as="p" tone="subdued">{template.description}</Text>}
                <Text as="p" tone="subdued" variant="bodySm">Key: <code>{template.template_key}</code></Text>
                {template.type && (
                  <Text as="p" tone="subdued" variant="bodySm">
                    Type: {TYPE_LABELS[template.type] ?? template.type}
                  </Text>
                )}
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingMd">Storefront URL</Text>
                <Text as="p" variant="bodySm">
                  <code>/apps/stackback-portal/lp/{template?.template_key}/{page.product_handle || page.slug}</code>
                </Text>
                <Button
                  url={`https://${page.shop}/apps/stackback-portal/lp/${template?.template_key}/${page.product_handle || page.slug}`}
                  target="_blank"
                >
                  Visit landing page
                </Button>
              </BlockStack>
            </Card>
          </BlockStack>
        )}

        {/* ==================== DESIGN TAB ==================== */}
        {activeTab === 1 && (
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Component Presets</Text>
                <Select
                  label="Plan card density"
                  options={[
                    { label: "Compact", value: "compact" },
                    { label: "Comfortable", value: "comfortable" },
                  ]}
                  value={settings?.components?.planCardLayout ?? "compact"}
                  onChange={(v) => setSettings((prev: any) => ({
                    ...prev,
                    components: { ...(prev?.components ?? {}), planCardLayout: v },
                  }))}
                  helpText="Controls padding and text density on schedule cards."
                />
                <Select
                  label="Variant selector style"
                  options={[
                    { label: "Image chip", value: "image-chip" },
                    { label: "Text chip", value: "chip" },
                    { label: "Dropdown", value: "dropdown" },
                  ]}
                  value={settings?.components?.variantSelector ?? "image-chip"}
                  onChange={(v) => setSettings((prev: any) => ({
                    ...prev,
                    components: { ...(prev?.components ?? {}), variantSelector: v },
                  }))}
                  helpText="How variant options (Flavor, Size) render."
                />
                <Select
                  label="Pricing summary position (desktop)"
                  options={[
                    { label: "Floating card", value: "floating-card" },
                    { label: "Inline", value: "inline" },
                  ]}
                  value={settings?.components?.pricingSummaryPosition ?? "floating-card"}
                  onChange={(v) => setSettings((prev: any) => ({
                    ...prev,
                    components: { ...(prev?.components ?? {}), pricingSummaryPosition: v },
                  }))}
                  helpText="Where the pricing breakdown renders on desktop."
                />
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Alerts & Rewards Colors</Text>
                {[
                  { key: "reward", label: "Reward", def: "#b45309" },
                  { key: "rewardSubtle", label: "Reward subtle (bg)", def: "#fffbeb" },
                  { key: "rewardBorder", label: "Reward border", def: "#fde68a" },
                  { key: "warning", label: "Warning", def: "#d97706" },
                  { key: "warningSubtle", label: "Warning subtle (bg)", def: "#fef3c7" },
                  { key: "warningBorder", label: "Warning border", def: "#fde68a" },
                  { key: "tagPopular", label: "Popular tag", def: "#2563eb" },
                  { key: "tagFlexible", label: "Flexible tag", def: "#7c3aed" },
                ].map(({ key, label, def }) => (
                  <InlineStack key={key} gap="200" blockAlign="center">
                    <div style={{ width: 200 }}>
                      <Text as="span">{label}</Text>
                    </div>
                    <input
                      type="color"
                      value={settings?.alerts?.[key] ?? def}
                      onChange={(e) => setSettings((prev: any) => ({
                        ...prev,
                        alerts: { ...(prev?.alerts ?? {}), [key]: e.target.value },
                      }))}
                      style={{ width: 48, height: 32, border: "1px solid #ddd", borderRadius: 4, cursor: "pointer" }}
                    />
                    <Text as="span" tone="subdued" variant="bodySm">
                      {settings?.alerts?.[key] ?? def}
                    </Text>
                  </InlineStack>
                ))}
              </BlockStack>
            </Card>
          </BlockStack>
        )}
      </BlockStack>
      </div>

      <ImageUploadModal
        open={pickerOpen}
        onClose={() => { setPickerOpen(false); setPickerTarget(null); }}
        onImageUploaded={handleImageUploaded}
        title={pickerTarget ? `Upload ${pickerTarget.field === "desktop_banner" ? "desktop" : "mobile"} image` : "Upload image"}
      />
    </Page>
  );
}
