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
} from "@shopify/polaris";
import { authenticate, unauthenticated } from "../shopify.server";
import { db } from "../db.server";
import { bundleTable, shopLandingPagesTable } from "../../drizzle/schema";
import { and, eq, ne } from "drizzle-orm";
import {
  getLandingTemplate,
  getOrCreateShopLandingPageForTemplateProduct,
  updateShopLandingPage,
} from "../services/landing-pages.server";
import { mergeComponentSettings } from "../services/portal-templates.server";
import { syncLandingPageToMetaobjects } from "../services/landing-metaobject.server";

// Landing page URL segment. Shopify handle convention: lowercase, digits, dashes.
// No leading/trailing/consecutive dashes. 1-80 chars (Shopify's own cap).
const HANDLE_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validateHandle(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value) return { ok: false, error: "Handle can't be empty." };
  if (value.length > 80) return { ok: false, error: "Handle must be 80 characters or fewer." };
  if (!HANDLE_REGEX.test(value)) {
    return {
      ok: false,
      error: "Handle may only contain lowercase letters, numbers, and single dashes between segments.",
    };
  }
  return { ok: true, value };
}

// Deterministic stringify for dirty detection (jsonb key reorder safe)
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

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);

  const id = parseInt(params.id ?? "");
  if (!id || Number.isNaN(id)) throw new Response("Not found", { status: 404 });

  const bundleCode = params.bundleCode ?? "";
  if (!bundleCode) throw new Response("Missing bundle code", { status: 400 });

  const template = await getLandingTemplate(id);
  if (!template) throw new Response("Template not found", { status: 404 });

  // Fetch bundle from DB — also read the flash-sale flag so we can reject
  // flash-sale-flagged bundles from the regular bundle-landing customizer.
  let bundle: { title: string; bundle_code: number; bundle_type: string } = {
    title: `Bundle ${bundleCode}`,
    bundle_code: parseInt(bundleCode),
    bundle_type: "fixed",
  };
  try {
    const [row] = await db
      .select({
        title: bundleTable.title,
        bundle_code: bundleTable.bundle_code,
        bundle_type: bundleTable.bundle_type,
        is_flash_sale_bundle: bundleTable.is_flash_sale_bundle,
      })
      .from(bundleTable)
      .where(and(eq(bundleTable.shop, session.shop), eq(bundleTable.bundle_code, parseInt(bundleCode))))
      .limit(1);
    if (row) {
      if (row.is_flash_sale_bundle) {
        throw new Response(
          "This bundle is configured for flash sales only. Use the flash-sale landing customizer instead.",
          { status: 404 },
        );
      }
      bundle = { title: row.title, bundle_code: row.bundle_code!, bundle_type: row.bundle_type };
    }
  } catch (e) {
    if (e instanceof Response) throw e;
    console.warn("[bundle editor] bundle fetch failed:", e);
  }

  const itemGid = `bundle:${bundleCode}`;
  // Default handle for first-time creation. After that, the merchant can override
  // via the UI — we only seed, never force-reset.
  const defaultHandle = `bundle-${bundleCode}`;

  const page = await getOrCreateShopLandingPageForTemplateProduct(
    session.shop, id, itemGid, defaultHandle,
  );

  const initialSettings = mergeComponentSettings(
    template.default_settings || {},
    page.custom_settings || null,
  );

  return json({ template, page, bundle, initialSettings });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const id = parseInt(params.id ?? "");
  if (!id || Number.isNaN(id)) return json({ success: false, error: "Bad id" }, { status: 400 });

  const bundleCode = params.bundleCode ?? "";
  if (!bundleCode) return json({ success: false, error: "Missing bundle code" }, { status: 400 });

  const template = await getLandingTemplate(id);
  if (!template) return json({ success: false, error: "Template not found" }, { status: 404 });

  const itemGid = `bundle:${bundleCode}`;
  const page = await getOrCreateShopLandingPageForTemplateProduct(session.shop, id, itemGid);

  const form = await request.formData();
  const actionName = String(form.get("action") || "");

  if (actionName === "toggle_active") {
    console.log('[LANDING-SYNC] route:bundle:toggle_active:enter', JSON.stringify({
      sessionShop: session.shop ?? null,
      sessionId: (session as any).id ?? null,
      pageId: page.id,
      pageShop: page.shop,
      itemGid,
      bundleCode,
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
      console.log('[LANDING-SYNC] route:bundle:toggle_active:admin-resolved', JSON.stringify({
        targetShop: session.shop ?? null,
      }));
      await syncLandingPageToMetaobjects(admin, session.shop, template.template_key, itemGid, settings, settings);
      console.log('[LANDING-SYNC] route:bundle:toggle_active:done');
      return json({ success: true });
    } catch (e: any) {
      console.error("[bundle editor toggle_active] failed:", e);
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

  // Optional handle update. Blank/missing means "don't change".
  const rawHandle = String(form.get("handle") || "").trim();
  let handleToWrite: string | undefined;
  if (rawHandle && rawHandle !== (page.product_handle ?? "")) {
    const v = validateHandle(rawHandle);
    if (!v.ok) return json({ success: false, error: v.error }, { status: 400 });
    // Shop-scoped uniqueness check (excluding this page's own row).
    const clash = await db
      .select({ id: shopLandingPagesTable.id })
      .from(shopLandingPagesTable)
      .where(
        and(
          eq(shopLandingPagesTable.shop, session.shop),
          eq(shopLandingPagesTable.product_handle, v.value),
          ne(shopLandingPagesTable.id, page.id),
        ),
      )
      .limit(1);
    if (clash.length > 0) {
      return json(
        { success: false, error: `Handle "${v.value}" is already used by another landing page.` },
        { status: 400 },
      );
    }
    handleToWrite = v.value;
  }

  try {
    await updateShopLandingPage(page.id, {
      custom_settings: merged,
      ...(handleToWrite !== undefined ? { product_handle: handleToWrite } : {}),
    });

    const { admin } = await unauthenticated.admin(session.shop);
    await syncLandingPageToMetaobjects(
      admin, session.shop, template.template_key, itemGid,
      page.custom_settings || {}, merged,
    );

    return json({ success: true });
  } catch (e: any) {
    console.error("[bundle editor save] failed:", e);
    return json({ success: false, error: e?.message || String(e) }, { status: 500 });
  }
}

export default function BundleEditorPage() {
  const { template, page, bundle, initialSettings } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();

  const [settings, setSettings] = useState<any>(initialSettings);
  const initialHandle = page.product_handle ?? "";
  const [handle, setHandle] = useState<string>(initialHandle);

  const [activeTab, setActiveTab] = useState(0);
  const editorTabs = [
    { id: "content", content: "Content", panelID: "content-panel" },
    { id: "design", content: "Design", panelID: "design-panel" },
  ];

  const initialJson = useMemo(() => stableStringify(initialSettings), [initialSettings]);
  const currentJson = useMemo(() => stableStringify(settings), [settings]);
  const settingsChanged = currentJson !== initialJson;
  const handleChanged = handle.trim().toLowerCase() !== initialHandle;
  const hasChanges = settingsChanged || handleChanged;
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

  const handleSave = () => {
    const fd = new FormData();
    fd.append("action", "save");
    fd.append("settings", JSON.stringify(settings));
    if (handleChanged) fd.append("handle", handle.trim().toLowerCase());
    fetcher.submit(fd, { method: "post" });
  };

  const handleDiscard = () => {
    setSettings(JSON.parse(JSON.stringify(initialSettings)));
    setHandle(initialHandle);
  };

  const handleToggleActive = () => {
    const fd = new FormData();
    fd.append("action", "toggle_active");
    fetcher.submit(fd, { method: "post" });
  };

  return (
    <Page
      title={bundle.title}
      subtitle={`Customize ${template.name}`}
      backAction={{
        content: "Pick bundle",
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
          transition: "opacity 120ms",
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
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Page Description</Text>
                <TextField
                  label="Headline"
                  value={settings?.hero?.headline ?? ""}
                  onChange={(v) =>
                    setSettings((prev: any) => ({
                      ...prev,
                      hero: { ...(prev?.hero ?? {}), headline: v },
                    }))
                  }
                  autoComplete="off"
                  helpText="Main heading shown on the bundle page."
                />
                <TextField
                  label="Subheadline"
                  value={settings?.hero?.subheadline ?? ""}
                  onChange={(v) =>
                    setSettings((prev: any) => ({
                      ...prev,
                      hero: { ...(prev?.hero ?? {}), subheadline: v },
                    }))
                  }
                  autoComplete="off"
                  multiline={2}
                  helpText="Short description shown below the headline."
                />
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingMd">Bundle</Text>
                <Text as="p"><b>Title:</b> {bundle.title}</Text>
                <Text as="p"><b>Type:</b> {bundle.bundle_type === "mix_and_match" ? "BYOB (Mix & Match)" : "Fixed"}</Text>
                <Text as="p"><b>Code:</b> {bundle.bundle_code}</Text>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Landing Page</Text>
                <TextField
                  label="Page handle"
                  value={handle}
                  onChange={(v) => setHandle(v)}
                  autoComplete="off"
                  prefix="/lp/"
                  helpText="Lowercase letters, numbers, and single dashes. This becomes the URL segment for your landing page."
                  placeholder={`bundle-${bundle.bundle_code}`}
                />
                <Text as="p" tone="subdued" variant="bodySm">
                  Storefront URL (once active): /apps/stackback-portal/lp/{template?.template_key}/{(handle.trim() || page.product_handle || page.slug)}
                </Text>
                <Text as="p" tone="subdued" variant="bodySm">
                  <b>ID:</b> {page.id}
                </Text>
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
                  label="Variant selector style"
                  options={[
                    { label: "Text chip", value: "chip" },
                    { label: "Dropdown", value: "dropdown" },
                  ]}
                  value={settings?.components?.variantSelector ?? "dropdown"}
                  onChange={(v) => setSettings((prev: any) => ({
                    ...prev,
                    components: { ...(prev?.components ?? {}), variantSelector: v },
                  }))}
                  helpText="How product variant options render on each product card."
                />
                <Select
                  label="Product card image ratio"
                  options={[
                    { label: "Square (1:1)", value: "square" },
                    { label: "Landscape (4:3)", value: "landscape" },
                  ]}
                  value={settings?.components?.productCardStyle ?? "square"}
                  onChange={(v) => setSettings((prev: any) => ({
                    ...prev,
                    components: { ...(prev?.components ?? {}), productCardStyle: v },
                  }))}
                  helpText="Square maximises visibility; landscape fits more cards above the fold."
                />
                <Select
                  label="CTA button style"
                  options={[
                    { label: "Solid", value: "solid" },
                    { label: "Outline", value: "outline" },
                  ]}
                  value={settings?.components?.ctaButton ?? "solid"}
                  onChange={(v) => setSettings((prev: any) => ({
                    ...prev,
                    components: { ...(prev?.components ?? {}), ctaButton: v },
                  }))}
                  helpText="Applies to the mobile CTA bar and desktop sidebar CTA."
                />
                <Select
                  label="Discount badge style"
                  options={[
                    { label: "Filled", value: "filled" },
                    { label: "Pill outline", value: "pill-outline" },
                    { label: "Minimal (text only)", value: "minimal" },
                  ]}
                  value={settings?.components?.discountBadge ?? "filled"}
                  onChange={(v) => setSettings((prev: any) => ({
                    ...prev,
                    components: { ...(prev?.components ?? {}), discountBadge: v },
                  }))}
                  helpText="Applies to product card discount badges and schedule card OFF badges."
                />
                <Select
                  label="Selected card state"
                  options={[
                    { label: "Border + fill", value: "border-and-fill" },
                    { label: "Border only", value: "border-only" },
                  ]}
                  value={settings?.components?.selectedCardState ?? "border-and-fill"}
                  onChange={(v) => setSettings((prev: any) => ({
                    ...prev,
                    components: { ...(prev?.components ?? {}), selectedCardState: v },
                  }))}
                  helpText="How selected product cards, purchase-mode cards, and schedule cards highlight."
                />
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">Incentive Colors</Text>
                <Text as="p" tone="subdued" variant="bodySm">
                  Drives tier progress, BXGY gift theming, and shipping gate colors on the bundle page.
                </Text>
                {[
                  {
                    title: "Tier progress",
                    help: "Progress bar fill, unlocked tier celebrations, '% off applied' labels. Defaults match the savings color for unified green progress + savings.",
                    keys: [
                      { key: "tier", label: "Tier", def: "#16a34a" },
                      { key: "tierSubtle", label: "Tier subtle (bg)", def: "#f0fdf4" },
                      { key: "tierBorder", label: "Tier border", def: "#bbf7d0" },
                    ],
                  },
                  {
                    title: "Gift (BXGY + rewards)",
                    help: "FREE badges on BXGY get-items, subscriber reward pill + gift trigger badges.",
                    keys: [
                      { key: "gift", label: "Gift", def: "#b45309" },
                      { key: "giftSubtle", label: "Gift subtle (bg)", def: "#fffbeb" },
                      { key: "giftBorder", label: "Gift border", def: "#fde68a" },
                    ],
                  },
                  {
                    title: "Warning (shipping gate)",
                    help: "'Required' badges, 'Add location to proceed' CTAs, amber rows in the pricing breakdown.",
                    keys: [
                      { key: "warning", label: "Warning", def: "#d97706" },
                      { key: "warningSubtle", label: "Warning subtle (bg)", def: "#fef3c7" },
                      { key: "warningBorder", label: "Warning border", def: "#fde68a" },
                    ],
                  },
                ].map(({ title, help, keys }) => (
                  <BlockStack key={title} gap="200">
                    <Text as="h3" variant="headingSm">{title}</Text>
                    <Text as="p" tone="subdued" variant="bodySm">{help}</Text>
                    {keys.map(({ key, label, def }) => (
                      <InlineStack key={key} gap="200" blockAlign="center">
                        <div style={{ width: 200 }}>
                          <Text as="span">{label}</Text>
                        </div>
                        <input
                          type="color"
                          value={settings?.incentives?.[key] ?? def}
                          onChange={(e) => setSettings((prev: any) => ({
                            ...prev,
                            incentives: { ...(prev?.incentives ?? {}), [key]: e.target.value },
                          }))}
                          style={{ width: 48, height: 32, border: "1px solid #ddd", borderRadius: 4, cursor: "pointer" }}
                        />
                        <Text as="span" tone="subdued" variant="bodySm">
                          {settings?.incentives?.[key] ?? def}
                        </Text>
                      </InlineStack>
                    ))}
                  </BlockStack>
                ))}
              </BlockStack>
            </Card>
          </BlockStack>
        )}
      </BlockStack>
      </div>
    </Page>
  );
}
