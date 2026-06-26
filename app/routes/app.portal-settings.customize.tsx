import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { authenticate } from "../shopify.server";
import crypto from "crypto";
import {
  BlockStack,
  Card,
  Text,
  Button,
  Banner,
  TextField,
  Select,
  Checkbox,
  Divider,
  Tabs,
  Page,
  Collapsible,
  Icon,
} from "@shopify/polaris";
import { ChevronDownIcon, ChevronUpIcon } from "@shopify/polaris-icons";
import { ImageUploadModal, type ImageUploadResult } from "../components/ImageUploadModal";
import { useState, useEffect, useCallback, useRef } from "react";
import { getShopPortalSettings, updateShopPortalSettings, getPortalTemplate } from "../services/portal-templates.server";
import {
  syncSettingsToMetaobject,
  flattenComponentSettings,
  getTemplateConfig,
} from "../services/portal-metaobject.server";
import {
  syncBannerSlidesToMetaobjects,
  upsertFlashSaleBannerMetaobject,
  deleteFlashSaleBannerMetaobject,
} from "../services/portal-banner-slide.server";
import { db } from "../db.server";
import { shopLandingPagesTable, landingTemplatesTable } from "../../drizzle/schema";
import { and, eq } from "drizzle-orm";

/**
 * Color picker input that listens to BOTH React's synthetic onChange (DOM
 * `input` event — fires for HEX/RGB text entry inside the picker dialog) AND
 * a native `change` listener via ref (fires when the gradient picker closes,
 * which Chrome does NOT route through `input`). Without the native listener,
 * dragging the gradient and closing the dialog silently drops the pick.
 */
function ColorPickerInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (newValue: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  // Stable ref to the latest onChange so the native listener never goes stale
  // without forcing a re-attach on every render.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handler = () => onChangeRef.current(el.value);
    el.addEventListener("change", handler);
    return () => el.removeEventListener("change", handler);
  }, []);

  return (
    <input
      ref={ref}
      type="color"
      value={value || "#000000"}
      onChange={(e) => onChange(e.target.value)}
      style={{
        width: "100px",
        height: "40px",
        border: "1px solid #ddd",
        borderRadius: "4px",
        cursor: "pointer",
      }}
    />
  );
}

/**
 * Recursively merge `source` into `target`. Plain objects merge key-by-key;
 * arrays and primitives are replaced wholesale (so removing a banner slide
 * actually removes it). Returns a new object — no mutation.
 */
function deepMerge<T = any>(target: any, source: any): T {
  if (source === undefined || source === null) return target;
  if (typeof source !== "object" || Array.isArray(source)) return source;
  if (typeof target !== "object" || target === null || Array.isArray(target)) return source;
  const result: Record<string, any> = { ...target };
  for (const key of Object.keys(source)) {
    result[key] = deepMerge(result[key], source[key]);
  }
  return result as T;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);

  // Get shop's portal settings (pass admin to create metaobject for new shops)
  const shopSettings = await getShopPortalSettings(session.shop, admin);

  // Get active template
  let template = null;
  if (shopSettings.active_template_id) {
    template = await getPortalTemplate(shopSettings.active_template_id);
  }

  if (!template) {
    return json({
      error: "No active template. Please select a template first.",
    });
  }

  // Deep-merge default settings with custom settings for each component so that
  // partial saves don't clobber whole nested subtrees (e.g. theme.surfaces).
  const currentSettings = {
    global: deepMerge(template.global_default_settings, shopSettings.custom_settings?.global),
    shop: deepMerge(template.shop_default_settings, shopSettings.custom_settings?.shop),
    widget: deepMerge(template.widget_default_settings, shopSettings.custom_settings?.widget),
  };

  // Fetch all bundles for the shop (for bundle reference dropdown)
  let bundles: Array<{ id: string; title: string }> = [];
  try {
    const bundlesResponse = await admin.graphql(`
      query getBundles {
        metaobjects(type: "$app:bundle", first: 100) {
          nodes {
            id
            handle
            fields {
              key
              value
            }
          }
        }
      }
    `);
    const bundlesData = (await bundlesResponse.json()) as {
      data?: {
        metaobjects?: {
          nodes: Array<{
            id: string;
            handle: string;
            fields: Array<{ key: string; value: string }>;
          }>;
        };
      };
    };

    if (bundlesData.data?.metaobjects?.nodes) {
      bundles = bundlesData.data.metaobjects.nodes.map((node) => {
        const titleField = node.fields.find((f) => f.key === "title");
        return {
          id: node.id,
          title: titleField?.value || node.handle,
        };
      });
    }
  } catch (error) {
    console.warn("Failed to fetch bundles:", error);
  }

  // Flash-sale landing pages for the flash_sale_reference picker dropdown.
  let flashSales: Array<{ id: number; handle: string; title: string; isActive: boolean }> = [];
  try {
    const rows = await db
      .select({
        id: shopLandingPagesTable.id,
        slug: shopLandingPagesTable.slug,
        product_handle: shopLandingPagesTable.product_handle,
        title: shopLandingPagesTable.title,
        is_active: shopLandingPagesTable.is_active,
        custom_settings: shopLandingPagesTable.custom_settings,
      })
      .from(shopLandingPagesTable)
      .innerJoin(
        landingTemplatesTable,
        eq(shopLandingPagesTable.template_id, landingTemplatesTable.id),
      )
      .where(
        and(
          eq(shopLandingPagesTable.shop, session.shop),
          eq(landingTemplatesTable.template_key, "flash-sale"),
        ),
      );
    flashSales = rows.map((r) => {
      const settings = (r.custom_settings ?? {}) as Record<string, any>;
      const saleName = settings?.hero?.name || r.title || r.slug;
      return {
        id: r.id,
        handle: r.product_handle || r.slug,
        title: saleName,
        isActive: r.is_active,
      };
    });
  } catch (error) {
    console.warn("Failed to fetch flash sales for picker:", error);
  }

  return json({
    shop: session.shop,
    template,
    currentSettings,
    settingsSchema: {
      global: template.global_settings_schema,
      shop: template.shop_settings_schema,
      widget: template.widget_settings_schema,
    },
    bundles,
    flashSales,
    customCSS: shopSettings.custom_css || "",
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const action = formData.get("action");

  if (action === "save") {
    const settingsJson = formData.get("settings") as string;
    const settings = JSON.parse(settingsJson);
    const customCSSValue = formData.get("customCSS") as string;

    console.log(`[WIDGET-DEBUG] Raw settings.widget from form:`, JSON.stringify(settings.widget, null, 2));

    // Get previous settings to know how many banner slides existed before
    const previousShopSettings = await getShopPortalSettings(session.shop);
    const previousSlideCount = previousShopSettings.custom_settings?.shop?.banner_slides?.length || 0;

    // Sync banner slides to metaobjects FIRST (before saving to DB)
    const bannerSlides = settings.shop?.banner_slides || [];
    let bannerSlideGids: string[] = [];

    if (bannerSlides.length > 0 || previousSlideCount > 0) {
      try {
        const slideResult = await syncBannerSlidesToMetaobjects(
          admin,
          session.shop,
          bannerSlides,
          previousSlideCount
        );
        if (slideResult.success) {
          bannerSlideGids = slideResult.slideIds;
          console.log(`[OK] Synced ${bannerSlideGids.length} banner slides to metaobjects`);
        }
      } catch (error) {
        console.warn(`[WARN] Failed to sync banner slides to metaobjects:`, error);
      }
    }

    // Save to database (source of truth). Deep-merge over the existing row so a
    // partial form post never clobbers keys we didn't touch.
    const mergedCustomSettings = deepMerge(
      previousShopSettings.custom_settings || {},
      settings
    );
    console.log(`[WIDGET-DEBUG] Saving custom_settings.widget to DB:`, JSON.stringify(mergedCustomSettings.widget, null, 2));
    await updateShopPortalSettings(session.shop, {
      custom_settings: mergedCustomSettings,
      custom_css: customCSSValue || null,
    });

    // Sync to metaobject (one-way: DB → Metaobject)
    // Get the template key to determine which metaobject to update
    const shopSettings = await getShopPortalSettings(session.shop);
    const template = shopSettings.active_template_id
      ? await getPortalTemplate(shopSettings.active_template_id)
      : null;

    if (template) {
      const templateKey = template.template_key;

      // Flatten component settings for metaobject
      const flatSettings = flattenComponentSettings(settings);

      // Replace banner_slides with metaobject GIDs for the portal metaobject
      if (bannerSlideGids.length > 0) {
        flatSettings.banner_slides = bannerSlideGids;
      } else {
        // Remove banner_slides if empty (don't send empty array)
        delete flatSettings.banner_slides;
      }

      // Flash-sale banner: single slide metaobject reusing $app:portal_banner_slide.
      // Banner content is preserved across clears of linked_flash_sale — we only
      // delete the child metaobject when the desktop image itself is missing.
      const fsb = (settings.shop?.flash_sale_banner || null) as
        | {
            linked_flash_sale?: any;
            title?: string;
            subtitle?: string;
            desktop_banner?: { url?: string; fileId?: string } | null;
            mobile_banner?: { url?: string; fileId?: string } | null;
            cta_text?: string;
            cta_link?: string;
          }
        | null;
      const hasFlashBannerImage = !!fsb?.desktop_banner?.fileId;
      if (hasFlashBannerImage) {
        try {
          const fsbResult = await upsertFlashSaleBannerMetaobject(admin, session.shop, {
            title: fsb!.title,
            subtitle: fsb!.subtitle,
            desktop_banner: fsb!.desktop_banner || null,
            mobile_banner: fsb!.mobile_banner || null,
            cta_text: fsb!.cta_text,
            cta_link: fsb!.cta_link,
          });
          if (fsbResult.success && fsbResult.id) {
            flatSettings.flash_sale_banner = fsbResult.id;
          } else {
            delete flatSettings.flash_sale_banner;
          }
        } catch (error) {
          console.warn(`[WARN] Failed to sync flash-sale banner metaobject:`, error);
          delete flatSettings.flash_sale_banner;
        }
      } else {
        // No desktop image → child metaobject is irrelevant; delete if one exists.
        try {
          await deleteFlashSaleBannerMetaobject(admin, session.shop);
        } catch {
          // Best-effort; ignore if it didn't exist.
        }
        delete flatSettings.flash_sale_banner;
      }

      console.log(`[DEBUG] Flat settings for metaobject sync:`, JSON.stringify(flatSettings, null, 2));

      // Try to sync to metaobject (best-effort, don't fail if this fails)
      try {
        await syncSettingsToMetaobject(admin, session.shop, templateKey, flatSettings);
        console.log(`[OK] Synced settings to metaobject for ${session.shop}`);
      } catch (error) {
        console.warn(`[WARN] Failed to sync settings to metaobject:`, error);
        // Don't fail the save operation if metaobject sync fails
      }
    }

    return json({ success: true, message: "Settings saved successfully!" });
  }

  if (action === "reset") {
    await updateShopPortalSettings(session.shop, {
      custom_settings: null,
      custom_css: null,
    });

    // Get template defaults and sync to metaobject
    const shopSettings = await getShopPortalSettings(session.shop);
    const template = shopSettings.active_template_id
      ? await getPortalTemplate(shopSettings.active_template_id)
      : null;

    if (template) {
      const templateKey = template.template_key;
      const templateConfig = getTemplateConfig(templateKey);

      if (templateConfig) {
        try {
          await syncSettingsToMetaobject(admin, session.shop, templateKey, templateConfig.defaults);
          console.log(`[OK] Reset metaobject to defaults for ${session.shop}`);
        } catch (error) {
          console.warn(`[WARN] Failed to reset metaobject:`, error);
        }
      }
    }

    return json({ success: true, message: "Settings reset to template defaults!" });
  }

  if (action === "generatePreviewUrl") {
    // Generate signed preview URL
    const timestamp = Date.now().toString();
    const signature = crypto
      .createHmac("sha256", process.env.SHOPIFY_API_SECRET!)
      .update(`${session.shop}:preview:${timestamp}`)
      .digest("hex");

    const previewUrl = `https://${session.shop}/apps/stackback-portal/preview?ts=${timestamp}&sig=${signature}`;

    return json({ success: true, previewUrl });
  }

  return json({ success: false, error: "Invalid action" });
}

export default function CustomizePage() {
  const data = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  // Safely extract data with fallbacks for hook initialization
  const hasError = 'error' in data && !!data.error;
  const template = hasError ? null : (data as any).template;
  const currentSettings = hasError
    ? { global: {}, shop: {}, widget: {} }
    : (data as any).currentSettings;
  const settingsSchema = hasError
    ? { global: {}, shop: {}, widget: {} }
    : (data as any).settingsSchema;
  const bundles = hasError ? [] : (data as any).bundles;
  const flashSales: Array<{ id: number; handle: string; title: string; isActive: boolean }> =
    hasError ? [] : ((data as any).flashSales || []);
  const initialCustomCSS = hasError ? "" : ((data as any).customCSS || "");

  // ALL hooks before any conditional returns (React Rules of Hooks)
  const [settings, setSettings] = useState(currentSettings);
  const [selectedTab, setSelectedTab] = useState(0);
  const [customCSS, setCustomCSS] = useState(initialCustomCSS);
  const initialSettingsRef = useRef(JSON.stringify(currentSettings));
  const initialCustomCSSRef = useRef(initialCustomCSS);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [currentImageField, setCurrentImageField] = useState<{ component: string; key: string } | null>(null);
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});
  const [bannerSlideUpload, setBannerSlideUpload] = useState<{
    slideIndex: number;
    field: "desktop_banner" | "mobile_banner";
  } | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);

  // Shared toggle for collapsible items
  const toggleExpanded = (itemKey: string) => {
    setExpandedItems(prev => ({ ...prev, [itemKey]: !prev[itemKey] }));
  };

  // Check if settings have changed
  const hasChanges = JSON.stringify(settings) !== initialSettingsRef.current || customCSS !== initialCustomCSSRef.current;

  // Show/hide save bar based on changes
  useEffect(() => {
    if (typeof shopify !== 'undefined' && shopify.saveBar) {
      if (hasChanges) {
        shopify.saveBar.show('settings-save-bar');
      } else {
        shopify.saveBar.hide('settings-save-bar');
      }
    }
  }, [hasChanges]);

  // Hide save bar after successful save
  useEffect(() => {
    if (fetcher.data?.success && fetcher.state === "idle") {
      if (typeof shopify !== 'undefined' && shopify.saveBar) {
        shopify.saveBar.hide('settings-save-bar');
      }
    }
  }, [fetcher.data?.success, fetcher.state]);

  // Early return AFTER all hooks
  if (hasError) {
    return (
      <Banner tone="warning">
        <Text as="p">{(data as any).error}</Text>
      </Banner>
    );
  }


  // Handle setting changes - supports deep dot-paths like "widget_settings.theme.colors.primary"
  const handleSettingChange = (category: string, path: string, value: any) => {
    setSettings((prev: any) => {
      const updated = JSON.parse(JSON.stringify(prev[category] || {}));
      const parts = path.split(".");
      let cursor = updated;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!cursor[parts[i]] || typeof cursor[parts[i]] !== "object") cursor[parts[i]] = {};
        cursor = cursor[parts[i]];
      }
      cursor[parts[parts.length - 1]] = value;
      return { ...prev, [category]: updated };
    });
  };

  // Handle opening image upload modal
  const handleOpenImageUpload = (componentName: string, fieldKey: string) => {
    setCurrentImageField({ component: componentName, key: fieldKey });
    setUploadModalOpen(true);
  };

  // Handle image uploaded callback - stores both URL and fileId
  const handleImageUploaded = (result: ImageUploadResult) => {
    // Handle banner slide image uploads
    if (bannerSlideUpload) {
      const { slideIndex, field } = bannerSlideUpload;
      const slides = [...(settings.shop?.banner_slides || [])];
      slides[slideIndex] = {
        ...slides[slideIndex],
        [field]: { url: result.url, fileId: result.fileId },
      };
      handleSettingChange("shop", "banner_slides", slides);
      setBannerSlideUpload(null);
      return;
    }

    if (currentImageField) {
      const imageData = { url: result.url, fileId: result.fileId };

      // Check if this is for an image array (key ends with __array)
      if (currentImageField.key.endsWith("__array")) {
        const actualKey = currentImageField.key.replace("__array", "");
        const componentSettings = settings[currentImageField.component as keyof typeof settings] || {};
        const currentImages = Array.isArray(componentSettings[actualKey]) ? componentSettings[actualKey] : [];
        handleSettingChange(currentImageField.component, actualKey, [...currentImages, imageData]);
      } else {
        // Single image field
        handleSettingChange(currentImageField.component, currentImageField.key, imageData);
      }
    }
    setCurrentImageField(null);
  };

  const handleSave = () => {
    const formData = new FormData();
    formData.append("action", "save");
    formData.append("settings", JSON.stringify(settings));
    formData.append("customCSS", customCSS);
    fetcher.submit(formData, { method: "post" });
    // Update refs immediately so hasChanges becomes false
    initialSettingsRef.current = JSON.stringify(settings);
    initialCustomCSSRef.current = customCSS;
  };

  // Discard changes - reset to initial settings (called from save bar)
  const handleDiscard = () => {
    setSettings(JSON.parse(initialSettingsRef.current));
    setCustomCSS(initialCustomCSSRef.current);
  };

  // Reset to template defaults
  const handleResetToDefaults = () => {
    const formData = new FormData();
    formData.append("action", "reset");
    fetcher.submit(formData, { method: "post" });

    // Reset local state to template defaults
    const defaultSettings = {
      global: template.global_default_settings,
      shop: template.shop_default_settings,
      widget: template.widget_default_settings,
    };
    setSettings(defaultSettings);
    initialSettingsRef.current = JSON.stringify(defaultSettings);
    setCustomCSS("");
    initialCustomCSSRef.current = "";
  };

  const handlePreview = () => {
    const formData = new FormData();
    formData.append("action", "generatePreviewUrl");
    fetcher.submit(formData, { method: "post" });
  };

  // When preview URL is generated, open it in new tab
  useEffect(() => {
    if (fetcher.data?.previewUrl) {
      window.open(fetcher.data.previewUrl, '_blank');
    }
  }, [fetcher.data]);

  const isLoading = fetcher.state === "submitting";

  // Tabs configuration
  const tabs = [
    { id: "global", content: "Global", panelID: "global-panel" },
    { id: "shop", content: "Shop", panelID: "shop-panel" },
    { id: "widget", content: "Widget", panelID: "widget-panel" },
    { id: "advanced", content: "Advanced", panelID: "advanced-panel" },
  ];

  const handleTabChange = useCallback((selectedTabIndex: number) => {
    setSelectedTab(selectedTabIndex);
  }, []);

  // Helper function to render a single field
  const renderField = (
    componentName: string,
    key: string,
    fieldSchema: any,
    value: any,
    parentKey?: string
  ) => {
    const fieldKey = parentKey ? `${parentKey}.${key}` : key;
    const fullPath = parentKey ? `${parentKey}.${key}` : key;

    // Nested object — recurse
    if (fieldSchema.type === "object" && fieldSchema.properties) {
      const nestedValue = value || {};
      return (
        <Card key={fieldKey}>
          <BlockStack gap="300">
            <Text as="h3" variant="headingSm" fontWeight="semibold">
              {fieldSchema.title || key}
            </Text>
            {fieldSchema.description && (
              <Text as="p" tone="subdued" variant="bodySm">{fieldSchema.description}</Text>
            )}
            <Divider />
            {Object.entries(fieldSchema.properties).map(([nk, ns]: [string, any]) => {
              const nv = nestedValue?.[nk] ?? (ns as any).default;
              return renderField(componentName, nk, ns, nv, fullPath);
            })}
          </BlockStack>
        </Card>
      );
    }

    // Color picker
    if (fieldSchema.format === "color") {
      return (
        <div key={fieldKey}>
          <Text as="p" fontWeight="medium">
            {fieldSchema.title || key}
          </Text>
          {fieldSchema.description && (
            <Text as="p" tone="subdued" variant="bodySm">
              {fieldSchema.description}
            </Text>
          )}
          <div style={{ marginTop: "8px" }}>
            <ColorPickerInput
              value={value || "#000000"}
              onChange={(newValue) => handleSettingChange(componentName, fullPath, newValue)}
            />
          </div>
        </div>
      );
    }

    // Select/Dropdown
    if (fieldSchema.enum) {
      return (
        <Select
          key={fieldKey}
          label={fieldSchema.title || key}
          options={fieldSchema.enum.map((opt: string) => ({ label: opt, value: opt }))}
          value={value || fieldSchema.default}
          onChange={(newValue) =>
            handleSettingChange(componentName, fullPath, newValue)
          }
          helpText={fieldSchema.description}
        />
      );
    }

    // Integer (number input)
    if (fieldSchema.type === "integer") {
      return (
        <TextField
          key={fieldKey}
          label={fieldSchema.title || key}
          type="number"
          value={String(value ?? fieldSchema.default ?? 0)}
          onChange={(newValue) => handleSettingChange(componentName, fullPath, Number(newValue))}
          autoComplete="off"
          helpText={fieldSchema.description}
        />
      );
    }

    // Checkbox
    if (fieldSchema.type === "boolean") {
      return (
        <Checkbox
          key={fieldKey}
          label={fieldSchema.title || key}
          checked={value ?? fieldSchema.default ?? false}
          onChange={(newValue) =>
            handleSettingChange(componentName, fullPath, newValue)
          }
          helpText={fieldSchema.description}
        />
      );
    }

    // Image field with file picker (no URL text field)
    if (fieldSchema.type === "string" && fieldSchema.format === "uri") {
      // Handle both string (legacy) and object { url, fileId } formats
      const imageUrl = typeof value === "object" ? value?.url : value;

      return (
        <BlockStack key={fieldKey} gap="200">
          <Text as="p" fontWeight="medium">
            {fieldSchema.title || key}
          </Text>
          {fieldSchema.description && (
            <Text as="p" tone="subdued" variant="bodySm">
              {fieldSchema.description}
            </Text>
          )}
          {imageUrl ? (
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <img
                src={imageUrl}
                alt="Preview"
                style={{ maxWidth: "150px", maxHeight: "80px", objectFit: "contain", border: "1px solid #e5e7eb", borderRadius: "4px", padding: "8px" }}
              />
              <Button onClick={() => handleOpenImageUpload(componentName, fullPath)}>
                Change Image
              </Button>
              <Button tone="critical" variant="plain" onClick={() => handleSettingChange(componentName, fullPath, null)}>
                Remove
              </Button>
            </div>
          ) : (
            <Button onClick={() => handleOpenImageUpload(componentName, fullPath)}>
              Upload Image
            </Button>
          )}
        </BlockStack>
      );
    }

    // Collection reference picker using Shopify Resource Picker
    if (fieldSchema.type === "collection_reference") {
      // Value can be: { id, title } object or just a GID string
      const collectionData = typeof value === "object" ? value : value ? { id: value, title: null } : null;

      const handleSelectCollection = async () => {
        try {
          const selection = await window.shopify.resourcePicker({
            type: "collection",
            action: "select",
            multiple: false,
          });

          if (selection && selection.length > 0) {
            const selected = selection[0];
            const collectionValue = {
              id: selected.id,
              title: selected.title,
            };
            handleSettingChange(componentName, fullPath, collectionValue);
          }
        } catch (error) {
          console.error("Collection picker error:", error);
          setPickerError("Failed to open collection picker. Please try again.");
        }
      };

      const handleClearCollection = () => {
        handleSettingChange(componentName, fullPath, null);
      };

      return (
        <BlockStack key={fieldKey} gap="200">
          <Text as="p" fontWeight="medium">
            {fieldSchema.title || key}
          </Text>
          {fieldSchema.description && (
            <Text as="p" tone="subdued" variant="bodySm">
              {fieldSchema.description}
            </Text>
          )}
          {collectionData?.id ? (
            <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "12px", background: "#f9fafb", borderRadius: "8px", border: "1px solid #e5e7eb" }}>
              <div style={{ flex: 1 }}>
                <Text as="p" fontWeight="semibold">
                  {collectionData.title || "Collection Selected"}
                </Text>
              </div>
              <Button onClick={handleSelectCollection}>Change</Button>
              <Button tone="critical" variant="plain" onClick={handleClearCollection}>Remove</Button>
            </div>
          ) : (
            <Button onClick={handleSelectCollection}>
              Select Collection
            </Button>
          )}
        </BlockStack>
      );
    }

    // Product reference picker using Shopify Resource Picker
    if (fieldSchema.type === "product_reference") {
      // Value can be: { id, title, image } object or just a GID string
      const productData = typeof value === "object" ? value : value ? { id: value, title: null, image: null } : null;

      const handleSelectProduct = async () => {
        try {
          const selection = await window.shopify.resourcePicker({
            type: "product",
            action: "select",
            multiple: false,
          });

          if (selection && selection.length > 0) {
            const selected = selection[0];
            const productValue = {
              id: selected.id,
              title: selected.title,
              image: selected.images?.[0]?.originalSrc || selected.images?.[0]?.src || null,
            };
            handleSettingChange(componentName, fullPath, productValue);
          }
        } catch (error) {
          console.error("Product picker error:", error);
          setPickerError("Failed to open product picker. Please try again.");
        }
      };

      const handleClearProduct = () => {
        handleSettingChange(componentName, fullPath, null);
      };

      return (
        <BlockStack key={fieldKey} gap="200">
          <Text as="p" fontWeight="medium">
            {fieldSchema.title || key}
          </Text>
          {fieldSchema.description && (
            <Text as="p" tone="subdued" variant="bodySm">
              {fieldSchema.description}
            </Text>
          )}
          {productData?.id ? (
            <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "12px", background: "#f9fafb", borderRadius: "8px", border: "1px solid #e5e7eb" }}>
              {productData.image && (
                <img
                  src={productData.image}
                  alt={productData.title || "Product"}
                  style={{ width: "48px", height: "48px", objectFit: "cover", borderRadius: "4px", border: "1px solid #e5e7eb" }}
                />
              )}
              <div style={{ flex: 1 }}>
                <Text as="p" fontWeight="semibold">
                  {productData.title || "Product Selected"}
                </Text>
              </div>
              <Button onClick={handleSelectProduct}>Change</Button>
              <Button tone="critical" variant="plain" onClick={handleClearProduct}>Remove</Button>
            </div>
          ) : (
            <Button onClick={handleSelectProduct}>
              Select Product
            </Button>
          )}
        </BlockStack>
      );
    }

    // Bundle reference picker using custom dropdown (Shopify resource picker doesn't support metaobjects)
    // Flash-sale reference picker — dropdown of this shop's flash-sale landing
    // pages. Stores { id, handle, title, isActive } so bootstrap + CTA derivation
    // can resolve without another DB lookup.
    if (fieldSchema.type === "flash_sale_reference") {
      const current = typeof value === "object" && value ? value : null;

      const options = [
        { label: "Select a flash sale", value: "" },
        ...flashSales.map((fs) => ({
          label: fs.isActive ? fs.title : `${fs.title} (inactive)`,
          value: String(fs.id),
        })),
      ];

      const handleFlashSaleChange = (selectedId: string) => {
        if (!selectedId) {
          handleSettingChange(componentName, fullPath, null);
          return;
        }
        const picked = flashSales.find((fs) => String(fs.id) === selectedId);
        if (!picked) return;
        handleSettingChange(componentName, fullPath, {
          id: picked.id,
          handle: picked.handle,
          title: picked.title,
          isActive: picked.isActive,
        });
      };

      return (
        <BlockStack key={fieldKey} gap="200">
          <Select
            label={fieldSchema.title || key}
            options={options}
            value={current ? String(current.id) : ""}
            onChange={handleFlashSaleChange}
            helpText={
              flashSales.length === 0
                ? "No flash sales set up yet. Create one in Landing Pages → Flash Sale first."
                : fieldSchema.description || "Pick the flash sale this banner links to. Timer + CTA URL derive from it."
            }
          />
          {current && !current.isActive && (
            <Text as="p" tone="critical" variant="bodySm">
              This flash sale is currently inactive — the banner won't show on the storefront until it's activated.
            </Text>
          )}
        </BlockStack>
      );
    }

    if (fieldSchema.type === "bundle_reference") {
      // Value can be: { id, title } object or just a GID string
      const bundleData = typeof value === "object" ? value : value ? { id: value, title: null } : null;

      const handleBundleChange = (selectedId: string) => {
        if (!selectedId) {
          handleSettingChange(componentName, fullPath, null);
        } else {
          const selectedBundle = bundles?.find((b: { id: string; title: string }) => b.id === selectedId);
          handleSettingChange(componentName, fullPath, {
            id: selectedId,
            title: selectedBundle?.title || null,
          });
        }
      };

      const bundleOptions = [
        { label: "Select a bundle", value: "" },
        ...(bundles || []).map((b: { id: string; title: string }) => ({
          label: b.title,
          value: b.id,
        })),
      ];

      return (
        <BlockStack key={fieldKey} gap="200">
          <Select
            label={fieldSchema.title || key}
            options={bundleOptions}
            value={bundleData?.id || ""}
            onChange={handleBundleChange}
            helpText={fieldSchema.description}
          />
        </BlockStack>
      );
    }

    // Text field
    if (fieldSchema.type === "string") {
      return (
        <TextField
          key={fieldKey}
          label={fieldSchema.title || key}
          value={value || fieldSchema.default || ""}
          onChange={(newValue) =>
            handleSettingChange(componentName, fullPath, newValue)
          }
          autoComplete="off"
          helpText={fieldSchema.description}
          multiline={fieldSchema.format === "textarea"}
        />
      );
    }

    // Image list (promo banners)
    if (fieldSchema.type === "array" && fieldSchema.format === "image-list") {
      const images = Array.isArray(value) ? value : [];
      return (
        <BlockStack key={fieldKey} gap="300">
          <Text as="p" fontWeight="medium">{fieldSchema.title || key}</Text>
          {fieldSchema.description && (
            <Text as="p" tone="subdued" variant="bodySm">{fieldSchema.description}</Text>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
            {images.map((img: any, idx: number) => {
              const imgUrl = typeof img === "object" ? img?.url : img;
              return imgUrl ? (
                <div key={idx} style={{ position: "relative" }}>
                  <img
                    src={imgUrl}
                    alt={`Banner ${idx + 1}`}
                    style={{ width: "120px", height: "80px", objectFit: "cover", borderRadius: "4px", border: "1px solid #e5e7eb" }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const newImages = images.filter((_: any, i: number) => i !== idx);
                      handleSettingChange(componentName, fullPath, newImages);
                    }}
                    style={{ position: "absolute", top: "-8px", right: "-8px", background: "#ef4444", color: "white", border: "none", borderRadius: "50%", width: "20px", height: "20px", cursor: "pointer", fontSize: "12px" }}
                  >
                    ×
                  </button>
                </div>
              ) : null;
            })}
          </div>
          <Button
            onClick={() => {
              setCurrentImageField({ component: componentName, key: `${key}__array` });
              setUploadModalOpen(true);
            }}
          >
            Add Banner Image
          </Button>
        </BlockStack>
      );
    }

    // Banner slides (special array with image uploads per item)
    if (fieldSchema.type === "array" && fieldSchema.format === "banner-slides") {
      const slides = Array.isArray(value) ? value : [];

      const updateSlide = (idx: number, field: string, newValue: any) => {
        const newSlides = [...slides];
        newSlides[idx] = { ...newSlides[idx], [field]: newValue };
        handleSettingChange(componentName, key, newSlides);
      };

      const removeSlide = (idx: number) => {
        const newSlides = slides.filter((_: any, i: number) => i !== idx);
        handleSettingChange(componentName, key, newSlides);
      };

      const addSlide = () => {
        const newSlides = [...slides, { title: "", subtitle: "", desktop_banner: null, mobile_banner: null, cta_text: "", cta_link: "" }];
        handleSettingChange(componentName, key, newSlides);
        // Auto-expand new slide
        setExpandedItems(prev => ({ ...prev, [`${fieldKey}-${slides.length}`]: true }));
      };

      const openImageUpload = (slideIndex: number, field: "desktop_banner" | "mobile_banner") => {
        setBannerSlideUpload({ slideIndex, field });
        setUploadModalOpen(true);
      };

      return (
        <BlockStack key={fieldKey} gap="300">
          <Text as="p" fontWeight="medium">{fieldSchema.title || key}</Text>
          {fieldSchema.description && (
            <Text as="p" tone="subdued" variant="bodySm">{fieldSchema.description}</Text>
          )}

          {slides.map((slide: any, idx: number) => {
            const itemKey = `${fieldKey}-${idx}`;
            const isExpanded = expandedItems[itemKey] ?? false;
            const slideTitle = slide.title || `Slide ${idx + 1}`;

            return (
              <Card key={idx} padding="0">
                {/* Collapsible header */}
                <div
                  onClick={() => toggleExpanded(itemKey)}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "12px 16px",
                    cursor: "pointer",
                    background: isExpanded ? "#f9fafb" : "transparent",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Icon source={isExpanded ? ChevronUpIcon : ChevronDownIcon} tone="subdued" />
                    <Text as="p" fontWeight="semibold">{slideTitle}</Text>
                    {slide.desktop_banner?.url && (
                      <img
                        src={slide.desktop_banner.url}
                        alt=""
                        style={{ height: "24px", borderRadius: "4px" }}
                      />
                    )}
                  </div>
                  <Button
                    tone="critical"
                    variant="plain"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeSlide(idx);
                    }}
                  >
                    Remove
                  </Button>
                </div>

                <Collapsible open={isExpanded} id={itemKey}>
                  <div style={{ padding: "0 16px 16px" }}>
                    <Divider />
                    <BlockStack gap="400">
                      {/* Title field */}
                      <TextField
                        label="Title (optional)"
                        value={slide.title || ""}
                        onChange={(v) => updateSlide(idx, "title", v)}
                        autoComplete="off"
                        helpText="Main heading displayed on the slide"
                      />

                      {/* Subtitle field */}
                      <TextField
                        label="Subtitle (optional)"
                        value={slide.subtitle || ""}
                        onChange={(v) => updateSlide(idx, "subtitle", v)}
                        autoComplete="off"
                        helpText="Secondary text displayed below the title"
                      />

                      {/* Desktop Banner */}
                      <BlockStack gap="200">
                        <Text as="p" fontWeight="medium">Desktop Banner *</Text>
                        <Text as="p" tone="subdued" variant="bodySm">Recommended: 1920x600px</Text>
                        {slide.desktop_banner?.url ? (
                          <div style={{ position: "relative", width: "fit-content" }}>
                            <img
                              src={slide.desktop_banner.url}
                              alt=""
                              style={{ maxWidth: "300px", maxHeight: "100px", objectFit: "cover", borderRadius: "8px", border: "1px solid #e5e7eb" }}
                            />
                            <button
                              type="button"
                              onClick={() => updateSlide(idx, "desktop_banner", null)}
                              style={{
                                position: "absolute",
                                top: "-8px",
                                right: "-8px",
                                background: "#ef4444",
                                color: "white",
                                border: "none",
                                borderRadius: "50%",
                                width: "20px",
                                height: "20px",
                                cursor: "pointer",
                                fontSize: "12px",
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ) : (
                          <Button onClick={() => openImageUpload(idx, "desktop_banner")}>
                            Upload Desktop Banner
                          </Button>
                        )}
                      </BlockStack>

                      {/* Mobile Banner */}
                      <BlockStack gap="200">
                        <Text as="p" fontWeight="medium">Mobile Banner (optional)</Text>
                        <Text as="p" tone="subdued" variant="bodySm">Recommended: 800x600px. Falls back to desktop if not set.</Text>
                        {slide.mobile_banner?.url ? (
                          <div style={{ position: "relative", width: "fit-content" }}>
                            <img
                              src={slide.mobile_banner.url}
                              alt=""
                              style={{ maxWidth: "150px", maxHeight: "100px", objectFit: "cover", borderRadius: "8px", border: "1px solid #e5e7eb" }}
                            />
                            <button
                              type="button"
                              onClick={() => updateSlide(idx, "mobile_banner", null)}
                              style={{
                                position: "absolute",
                                top: "-8px",
                                right: "-8px",
                                background: "#ef4444",
                                color: "white",
                                border: "none",
                                borderRadius: "50%",
                                width: "20px",
                                height: "20px",
                                cursor: "pointer",
                                fontSize: "12px",
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ) : (
                          <Button onClick={() => openImageUpload(idx, "mobile_banner")}>
                            Upload Mobile Banner
                          </Button>
                        )}
                      </BlockStack>

                      {/* CTA Button */}
                      <Divider />
                      <Text as="p" fontWeight="medium">Call to Action (optional)</Text>
                      <TextField
                        label="CTA Button Text"
                        value={slide.cta_text || ""}
                        onChange={(v) => updateSlide(idx, "cta_text", v)}
                        autoComplete="off"
                        placeholder="e.g., Shop Now, Learn More"
                      />
                      <TextField
                        label="CTA Button Link"
                        value={slide.cta_link || ""}
                        onChange={(v) => updateSlide(idx, "cta_link", v)}
                        autoComplete="off"
                        placeholder="https://example.com/page"
                        helpText="URL will open in a new tab when clicked"
                      />
                    </BlockStack>
                  </div>
                </Collapsible>
              </Card>
            );
          })}

          <Button onClick={addSlide}>Add Banner Slide</Button>
        </BlockStack>
      );
    }

    // Array of objects (discount codes) - collapsible items
    if (fieldSchema.type === "array" && fieldSchema.items?.type === "object") {
      const items = Array.isArray(value) ? value : [];
      const itemProperties = fieldSchema.items?.properties || {};

      return (
        <BlockStack key={fieldKey} gap="300">
          <Text as="p" fontWeight="medium">{fieldSchema.title || key}</Text>
          {fieldSchema.description && (
            <Text as="p" tone="subdued" variant="bodySm">{fieldSchema.description}</Text>
          )}
          {items.map((item: any, idx: number) => {
            const itemKey = `${fieldKey}-${idx}`;
            const isExpanded = expandedItems[itemKey] ?? false;
            const itemTitle = item.name || item.title || `Item ${idx + 1}`;

            return (
              <Card key={idx} padding="0">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "12px 16px",
                    cursor: "pointer",
                    background: isExpanded ? "#f9fafb" : "transparent",
                  }}
                  onClick={() => toggleExpanded(itemKey)}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Icon source={isExpanded ? ChevronUpIcon : ChevronDownIcon} tone="subdued" />
                    <Text as="p" fontWeight="semibold">{itemTitle}</Text>
                    {item.discount_code && (
                      <span style={{ fontSize: "12px", color: "#6b7280", background: "#f3f4f6", padding: "2px 8px", borderRadius: "4px" }}>
                        {item.discount_code}
                      </span>
                    )}
                  </div>
                  <Button
                    tone="critical"
                    variant="plain"
                    onClick={(e) => {
                      e.stopPropagation();
                      const newItems = items.filter((_: any, i: number) => i !== idx);
                      handleSettingChange(componentName, fullPath, newItems);
                    }}
                  >
                    Remove
                  </Button>
                </div>
                <Collapsible open={isExpanded} id={itemKey}>
                  <div style={{ padding: "0 16px 16px 16px" }}>
                    <Divider />
                    <BlockStack gap="200">
                      {Object.entries(itemProperties).map(([propKey, propSchema]: [string, any]) => (
                        <TextField
                          key={propKey}
                          label={propSchema.title || propKey}
                          value={item[propKey] || ""}
                          onChange={(newValue) => {
                            const newItems = [...items];
                            newItems[idx] = { ...newItems[idx], [propKey]: newValue };
                            handleSettingChange(componentName, fullPath, newItems);
                          }}
                          autoComplete="off"
                        />
                      ))}
                    </BlockStack>
                  </div>
                </Collapsible>
              </Card>
            );
          })}
          <Button
            onClick={() => {
              const newItem: Record<string, string> = {};
              Object.keys(itemProperties).forEach((propKey) => {
                newItem[propKey] = "";
              });
              const newItems = [...items, newItem];
              // Auto-expand newly added item
              const newItemKey = `${fieldKey}-${items.length}`;
              setExpandedItems(prev => ({ ...prev, [newItemKey]: true }));
              handleSettingChange(componentName, fullPath, newItems);
            }}
          >
            Add {fieldSchema.title || key}
          </Button>
        </BlockStack>
      );
    }

    // Simple array field (for product IDs, etc.)
    if (fieldSchema.type === "array") {
      return (
        <TextField
          key={fieldKey}
          label={fieldSchema.title || key}
          value={Array.isArray(value) ? value.join(", ") : ""}
          onChange={(newValue) => {
            const arrayValue = newValue.split(",").map((v) => v.trim()).filter(Boolean);
            handleSettingChange(componentName, fullPath, arrayValue);
          }}
          autoComplete="off"
          helpText={fieldSchema.description || "Comma-separated values"}
        />
      );
    }

    return null;
  };

  // Explicit field ordering for each component (JSON doesn't preserve order)
  const FIELD_ORDER: Record<string, string[]> = {
    global: ["fonts", "colors", "announcement_bar", "header_logo", "classic_login", "nav_visibility", "cta_visibility"],
    shop: ["flash_sale_banner", "special_discount_code", "promo_banner", "banner_slides", "trending_now", "show_build_bundle_banner"],
    widget: ["widget_settings"],
  };

  // Helper function to render settings fields for a component
  const renderSettingsFields = (componentName: string) => {
    const schema = settingsSchema[componentName as keyof typeof settingsSchema];
    const componentSettings = settings[componentName as keyof typeof settings];

    if (!schema?.properties) {
      return (
        <Text as="p" tone="subdued">
          No settings available for this component.
        </Text>
      );
    }

    // Use explicit field order if defined, otherwise fall back to schema order
    const fieldOrder = FIELD_ORDER[componentName];
    const orderedKeys = fieldOrder && fieldOrder.length > 0
      ? fieldOrder.filter(key => key in schema.properties)
      : Object.keys(schema.properties);

    return orderedKeys.map((key) => {
      const fieldSchema = schema.properties[key];
      const value = componentSettings?.[key] ?? fieldSchema.default;

      // Handle nested object fields (like fonts, colors, announcement_bar)
      if (fieldSchema.type === "object" && fieldSchema.properties) {
        const nestedValue = componentSettings?.[key] || {};
        return (
          <Card key={key}>
            <BlockStack gap="300">
              <Text as="h3" variant="headingSm" fontWeight="semibold">
                {fieldSchema.title || key}
              </Text>
              {fieldSchema.description && (
                <Text as="p" tone="subdued" variant="bodySm">
                  {fieldSchema.description}
                </Text>
              )}
              <Divider />
              {Object.entries(fieldSchema.properties).map(([nestedKey, nestedSchema]: [string, any]) => {
                const nestedFieldValue = nestedValue?.[nestedKey] ?? nestedSchema.default;
                return renderField(componentName, nestedKey, nestedSchema, nestedFieldValue, key);
              })}
            </BlockStack>
          </Card>
        );
      }

      // Render flat field
      return renderField(componentName, key, fieldSchema, value);
    });
  };

  // Render Advanced tab content (Custom CSS)
  const renderAdvancedTab = () => (
    <BlockStack gap="400">
      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd" fontWeight="semibold">
            Custom CSS
          </Text>
          <Divider />
          <Text as="p" tone="subdued">
            Add custom CSS to override template styles. This CSS will be applied after the template CSS.
          </Text>
          <div>
            <textarea
              value={customCSS}
              onChange={(e) => setCustomCSS(e.target.value)}
              placeholder={`/* Add your custom CSS here */\n\n.welcome-banner-container {\n  /* your styles */\n}\n\n.subscription-card {\n  /* your styles */\n}`}
              style={{
                width: "100%",
                minHeight: "400px",
                fontFamily: "monospace",
                fontSize: "14px",
                padding: "12px",
                border: "1px solid #ddd",
                borderRadius: "8px",
                backgroundColor: "#f9fafb",
                resize: "vertical",
              }}
            />
          </div>
          <Banner tone="warning">
            <Text as="p">
              <strong>Warning:</strong> Custom CSS can break your portal layout if not used carefully.
              Test your changes in the preview before saving.
            </Text>
          </Banner>
        </BlockStack>
      </Card>

      {/* CSS Class Reference */}
      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd" fontWeight="semibold">
            Available CSS Classes
          </Text>
          <Divider />
          <Text as="p" tone="subdued">
            Common CSS classes you can target in your custom CSS:
          </Text>
          <div
            style={{
              backgroundColor: "#f9fafb",
              padding: "16px",
              borderRadius: "8px",
              fontFamily: "monospace",
              fontSize: "13px",
            }}
          >
            <Text as="p" fontWeight="medium">Layout:</Text>
            <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
              <li>.portal-container - Main container</li>
              <li>.portal-main-content - Main content area</li>
              <li>.portal-3col-layout - 3-column grid layout</li>
            </ul>

            <Text as="p" fontWeight="medium">Header &amp; Footer:</Text>
            <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
              <li>.portal-header - Header wrapper</li>
              <li>.portal-header-content - Header inner content</li>
              <li>.portal-header-left / .portal-header-center / .portal-header-right - Header sections</li>
              <li>.portal-header-link - Header navigation links</li>
              <li>.portal-header-btn - Header buttons</li>
              <li>.portal-footer - Footer wrapper</li>
              <li>.portal-announcement-bar - Announcement bar</li>
            </ul>

            <Text as="p" fontWeight="medium">Sidebar &amp; Content:</Text>
            <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
              <li>.portal-sidebar-left / .portal-sidebar-right - Sidebars</li>
              <li>.portal-sidebar-menu - Sidebar navigation menu</li>
              <li>.portal-menu-item - Navigation menu items</li>
              <li>.portal-content-center - Center content area</li>
              <li>.portal-welcome-banner - Welcome banner</li>
              <li>.portal-welcome-title - Welcome heading</li>
              <li>.portal-discount-card - Right sidebar discount card</li>
            </ul>

            <Text as="p" fontWeight="medium">Details Page:</Text>
            <ul style={{ margin: "8px 0", paddingLeft: "20px" }}>
              <li>.portal-details - Details page wrapper</li>
              <li>.portal-back-link - Back to dashboard link</li>
              <li>.portal-customer-section - Customer details section</li>
            </ul>
          </div>
        </BlockStack>
      </Card>
    </BlockStack>
  );

  return (
    <Page
      title="Customize Portal"
      backAction={{ content: "Templates", url: "/app/portal-settings/templates" }}
      primaryAction={{
        content: "Preview Portal",
        onAction: handlePreview,
        loading: isLoading && fetcher.formData?.get("action") === "generatePreviewUrl",
      }}
      secondaryActions={[
        {
          content: "Reset to Defaults",
          onAction: handleResetToDefaults,
          loading: isLoading && fetcher.formData?.get("action") === "reset",
        },
      ]}
    >
      {/* Save Bar - shown when there are unsaved changes */}
      <ui-save-bar id="settings-save-bar">
        <button variant="primary" onClick={handleSave} disabled={isLoading}>
          {isLoading ? "Saving..." : "Save"}
        </button>
        <button onClick={handleDiscard}>Discard</button>
      </ui-save-bar>

      <BlockStack gap="400">
        {/* Success/Error messages */}
        {fetcher.data?.success && (
          <Banner tone="success">
            <Text as="p">{fetcher.data.message}</Text>
          </Banner>
        )}
        {fetcher.data?.error && (
          <Banner tone="critical">
            <Text as="p">{fetcher.data.error}</Text>
          </Banner>
        )}
        {pickerError && (
          <Banner tone="critical" onDismiss={() => setPickerError(null)}>
            <Text as="p">{pickerError}</Text>
          </Banner>
        )}

        {/* Tabbed Settings */}
        <Card>
          <Tabs tabs={tabs} selected={selectedTab} onSelect={handleTabChange}>
            <div style={{ padding: "20px 0" }}>
              <BlockStack gap="300">
                {tabs[selectedTab].id === "advanced"
                  ? renderAdvancedTab()
                  : renderSettingsFields(tabs[selectedTab].id)}
              </BlockStack>
            </div>
          </Tabs>
        </Card>
      </BlockStack>

      {/* Image Upload Modal */}
      <ImageUploadModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onImageUploaded={handleImageUploaded}
        title="Upload Portal Image"
      />
    </Page>
  );
}
