// app/routes/app.settings.tsx
import { json } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import {
  Page,
  Card,
  FormLayout,
  TextField,
  Select,
  Banner,
  Text,
  BlockStack,
  InlineStack,
  Button,
  Badge,
  Divider,
  Tabs,
  ChoiceList,
  Spinner,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { settingsTable, shopPortalSettingsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { useState, useEffect, useRef, useCallback, useMemo, useReducer } from "react";
import { ImageUploadModal } from "../components/ImageUploadModal";
import { ShippingSyncPanel } from "../components/settings/ShippingSyncPanel";
import { StaticRatesSection } from "../components/settings/StaticRatesSection";
import { syncBrandSettings } from "../utils/sync-brand-settings.server";
import { deriveCountriesFromShippingSync } from "../components/settings/shipping-countries";

const DEFAULT_TIMING_CONFIGS = {
  time_to_delivery: { measure: 7, unit: "days" },
  payg_reminder: { measure: 1, unit: "days" },
  pause_check: { measure: 48, unit: "hours" },
  reminder_interval: { measure: 24, unit: "hours" },
};

function defaultSettings(shop: string) {
  return {
    shop,
    order_placement_mode: "individual",
    order_placement_time: "09:00:00",
    order_placement_timezone: "Asia/Kolkata",
    cancellation_policy: "",
    timing_configs: DEFAULT_TIMING_CONFIGS,
  };
}

const DEFAULT_BRAND_SETTINGS = {
  logo: null,
  primaryColor: "#005bd3",
  secondaryColor: "#1a1a1a",
};

// ==========================================
// LOADER FUNCTION
// ==========================================
export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  try {
    const shopQuery = `#graphql
      query {
        shop {
          currencyCode
        }
      }
    `;
    const shopResponse = await admin.graphql(shopQuery);
    const shopData = await shopResponse.json();
    const shopCurrency = shopData.data?.shop?.currencyCode || "USD";

    const [[existingSettings], [portalSettingsRow]] = await Promise.all([
      db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1),
      db.select().from(shopPortalSettingsTable).where(eq(shopPortalSettingsTable.shop, shop)).limit(1),
    ]);

    const portalCustomSettings = (portalSettingsRow?.custom_settings || {}) as Record<string, any>;
    const portalColors = portalCustomSettings?.global?.colors || {};
    const portalLogo = portalCustomSettings?.global?.header_logo || null;

    const settings = existingSettings || defaultSettings(shop);

    const brandSettings = {
      logo: portalLogo,
      primaryColor: portalColors?.primary_brand_color || DEFAULT_BRAND_SETTINGS.primaryColor,
      secondaryColor: portalColors?.secondary_color || DEFAULT_BRAND_SETTINGS.secondaryColor,
    };

    // Custom-checkout shipping product status (for the "Adapt for custom checkout" panel).
    let ccShipping = { exists: false, variantCount: 0 };
    try {
      const { getShippingProduct } = await import("../services/custom-checkout/shipping.server");
      const ship = await getShippingProduct(admin);
      ccShipping = { exists: ship.exists, variantCount: Object.keys(ship.variantByRateKey).length };
    } catch { /* non-fatal — panel shows "not built" */ }

    return json({
      settings,
      brandSettings,
      shopCurrency,
      ccShipping,
      success: true,
    });
  } catch (error) {
    console.error("[ERROR] Error loading settings:", error);
    return json({
      settings: defaultSettings(shop),
      brandSettings: DEFAULT_BRAND_SETTINGS,
      shopCurrency: "USD",
      error: error.message,
    });
  }
}

// ==========================================
// ACTION FUNCTION
// ==========================================
export async function action({ request }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const actionType = formData.get("actionType") as string;

  // RESYNC ALL METAOBJECTS
  if (actionType === "resyncMetaobjects") {
    try {
      const { resyncAllMetaobjects } = await import("../services/metaobject-resync.server");
      const resyncResult = await resyncAllMetaobjects(admin, shop);
      return json({
        success: resyncResult.success,
        kind: "resync",
        message: resyncResult.success
          ? `Resync complete in ${resyncResult.duration}ms: ${resyncResult.subscribePlans.synced} plans, ${resyncResult.bundles.synced} bundles, ${resyncResult.bannerSlides.synced} slides synced. Orphans deleted: ${Object.values(resyncResult.orphansDeleted).reduce((a, b) => a + b, 0)}`
          : `Resync completed with errors: ${resyncResult.portal.error || ""} ${resyncResult.subscribePlans.errors.join(", ")} ${resyncResult.bundles.errors.join(", ")}`,
        resyncResult,
      });
    } catch (error: any) {
      console.error("[ERROR] Metaobject resync failed:", error);
      return json({ success: false, kind: "resync", error: error.message }, { status: 500 });
    }
  }

  // RECOVERY RESYNC — rotates metaobject_install_id then runs the full resync.
  // Use this when an upsert returns UNDEFINED_OBJECT_TYPE because Shopify is
  // routing to an unreachable orphan instance left behind by a definition
  // drop+restore. Rotation moves all writes to fresh handles; step 6's
  // orphan cleanup picks up the now-stale old-handle instances of types
  // that ARE still reachable (subscribe / bundle / portal / banner). The
  // unreachable landing ghosts remain inert forever.
  if (actionType === "resyncMetaobjectsRotate") {
    try {
      const { resyncAllMetaobjects } = await import("../services/metaobject-resync.server");
      const resyncResult = await resyncAllMetaobjects(admin, shop, { rotateInstallId: true });
      return json({
        success: resyncResult.success,
        kind: "resyncRotate",
        message: resyncResult.success
          ? `Recovery resync complete in ${resyncResult.duration}ms (installId rotated): ${resyncResult.subscribePlans.synced} plans, ${resyncResult.bundles.synced} bundles, ${resyncResult.bannerSlides.synced} slides re-created at fresh handles. Orphans deleted: ${Object.values(resyncResult.orphansDeleted).reduce((a, b) => a + b, 0)}`
          : `Recovery resync completed with errors: ${resyncResult.portal.error || ""} ${resyncResult.subscribePlans.errors.join(", ")} ${resyncResult.bundles.errors.join(", ")}`,
        resyncResult,
      });
    } catch (error: any) {
      console.error("[ERROR] Recovery metaobject resync failed:", error);
      return json({ success: false, kind: "resyncRotate", error: error.message }, { status: 500 });
    }
  }

  // SHIPPING-ONLY RESYNC (inheriting plans/bundles only, override rows skipped)
  if (actionType === "resyncShipping") {
    try {
      const { resyncShippingOnly } = await import("../services/metaobject-resync.server");
      const result = await resyncShippingOnly(admin, shop);
      return json({
        success: result.success,
        kind: "resyncShipping",
        message: result.success
          ? `Shipping resync complete in ${result.duration}ms: ${result.subscribePlans.synced} plan(s), ${result.bundles.synced} bundle(s) updated. Plans with explicit shipping overrides were not touched.`
          : `Shipping resync completed with errors: ${result.subscribePlans.errors.concat(result.bundles.errors).join("; ")}`,
        result,
      });
    } catch (error: any) {
      console.error("[ERROR] Shipping-only resync failed:", error);
      return json({ success: false, kind: "resyncShipping", error: error.message }, { status: 500 });
    }
  }

  // ADAPT SHIPPING FOR CUSTOM CHECKOUT — build/update the shared shipping
  // product (sb-cc-shipping) with a variant per distinct (rate, price) across
  // all plans' effective static rates. Prerequisite for adapting static plans.
  if (actionType === "adapt_shipping_for_custom_checkout") {
    try {
      const { syncShippingProduct } = await import("../services/custom-checkout/shipping.server");
      const result = await syncShippingProduct(admin, shop);
      return json({
        success: result.ok,
        kind: "adaptShipping",
        message: result.ok
          ? `Custom-checkout shipping product ready with ${Object.keys(result.variantByRateKey).length} rate variant(s).`
          : `Failed to adapt shipping: ${result.error ?? "unknown error"}`,
        productId: result.productId,
      });
    } catch (error: any) {
      console.error("[ERROR] Adapt shipping for custom checkout failed:", error);
      return json({ success: false, kind: "adaptShipping", error: error.message }, { status: 500 });
    }
  }

  // REFRESH SHIPPING SYNC (markets + delivery profiles)
  if (actionType === "refreshShippingSync") {
    try {
      const { refreshShippingSync } = await import("../models/Subscribe.server");
      const result = await refreshShippingSync(admin, shop);
      if (!result.success) {
        return json(
          { success: false, kind: "refresh", error: result.error ?? "Failed to refresh shipping sync" },
          { status: 500 },
        );
      }
      return json({
        success: true,
        kind: "refresh",
        message: `Shipping sync refreshed — ${result.marketsCount} market(s), ${result.profilesCount} profile(s), ${result.activeCountryCodes.length} countries`,
      });
    } catch (error: any) {
      console.error("[ERROR] Refresh shipping sync failed:", error);
      return json({ success: false, kind: "refresh", error: error.message }, { status: 500 });
    }
  }

  // SAVE GENERAL SETTINGS (default action)
  try {
    const orderPlacementMode = formData.get("order_placement_mode");
    const orderPlacementTime = formData.get("order_placement_time");
    const orderPlacementTimezone = formData.get("order_placement_timezone");
    const cancellationPolicy = formData.get("cancellation_policy") || "";

    const timeToDeliveryMeasure = formData.get("time_to_delivery_measure");
    const timeToDeliveryUnit = formData.get("time_to_delivery_unit");
    const paygReminderMeasure = formData.get("payg_reminder_measure");
    const paygReminderUnit = formData.get("payg_reminder_unit");
    const pauseCheckMeasure = formData.get("pause_check_measure");
    const pauseCheckUnit = formData.get("pause_check_unit");
    const reminderIntervalMeasure = formData.get("reminder_interval_measure");
    const reminderIntervalUnit = formData.get("reminder_interval_unit");

    const timingConfigs = {
      time_to_delivery: timeToDeliveryMeasure && timeToDeliveryUnit
        ? { measure: parseInt(timeToDeliveryMeasure), unit: timeToDeliveryUnit }
        : DEFAULT_TIMING_CONFIGS.time_to_delivery,
      payg_reminder: paygReminderMeasure && paygReminderUnit
        ? { measure: parseInt(paygReminderMeasure), unit: paygReminderUnit }
        : DEFAULT_TIMING_CONFIGS.payg_reminder,
      pause_check: pauseCheckMeasure && pauseCheckUnit
        ? { measure: parseInt(pauseCheckMeasure), unit: pauseCheckUnit }
        : DEFAULT_TIMING_CONFIGS.pause_check,
      reminder_interval: reminderIntervalMeasure && reminderIntervalUnit
        ? { measure: parseInt(reminderIntervalMeasure), unit: reminderIntervalUnit }
        : DEFAULT_TIMING_CONFIGS.reminder_interval,
    };

    let shippingRules: any = undefined;
    const shippingRulesRaw = formData.get("shipping_rules");
    if (typeof shippingRulesRaw === "string" && shippingRulesRaw.length > 0) {
      try {
        shippingRules = JSON.parse(shippingRulesRaw);
      } catch (parseErr) {
        console.error("[ERROR] Invalid shipping_rules payload:", parseErr, "raw:", shippingRulesRaw.slice(0, 200));
        return json({ success: false, kind: "save", error: "Invalid shipping_rules payload" }, { status: 400 });
      }
    }

    if (!orderPlacementMode || !orderPlacementTime || !orderPlacementTimezone) {
      return json({ success: false, kind: "save", error: "All fields are required" }, { status: 400 });
    }

    if (!["individual", "batch"].includes(orderPlacementMode)) {
      return json({ success: false, kind: "save", error: "Invalid order placement mode" }, { status: 400 });
    }

    const timeRegex = /^([01]?[0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$/;
    if (!timeRegex.test(orderPlacementTime)) {
      return json({ success: false, kind: "save", error: "Invalid time format. Use HH:MM:SS format" }, { status: 400 });
    }

    const [existingSettings] = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    if (existingSettings) {
      await db
        .update(settingsTable)
        .set({
          order_placement_mode: orderPlacementMode,
          order_placement_time: orderPlacementTime,
          order_placement_timezone: orderPlacementTimezone,
          cancellation_policy: cancellationPolicy,
          timing_configs: timingConfigs,
          ...(shippingRules !== undefined ? { shipping_rules: shippingRules } : {}),
          updatedAt: new Date(),
        })
        .where(eq(settingsTable.shop, shop));
    } else {
      await db
        .insert(settingsTable)
        .values({
          shop,
          order_placement_mode: orderPlacementMode,
          order_placement_time: orderPlacementTime,
          order_placement_timezone: orderPlacementTimezone,
          cancellation_policy: cancellationPolicy,
          timing_configs: timingConfigs,
          ...(shippingRules !== undefined ? { shipping_rules: shippingRules } : {}),
          createdAt: new Date(),
          updatedAt: new Date(),
        });
    }

    // Brand settings: always synced alongside general settings. Logo sentinel:
    // - "__CLEAR__" → caller explicitly removed the logo
    // - "" or missing → no change
    // - non-empty string → set to this url
    const primaryColor = (formData.get("primaryColor") as string) || undefined;
    const secondaryColor = (formData.get("secondaryColor") as string) || undefined;
    const logoUrlRaw = formData.get("logoUrl") as string | null;
    const logoFileId = (formData.get("logoFileId") as string) || undefined;
    let logoUrl: string | null | undefined;
    if (logoUrlRaw === "__CLEAR__") logoUrl = null;
    else if (typeof logoUrlRaw === "string" && logoUrlRaw.length > 0) logoUrl = logoUrlRaw;
    else logoUrl = undefined;

    const brandSyncResult = await syncBrandSettings(admin, shop, {
      logoUrl,
      logoFileId,
      primaryColor,
      secondaryColor,
    });

    const warning = brandSyncResult.partialFailures && brandSyncResult.partialFailures.length > 0
      ? `Saved, but these locations failed to update: ${brandSyncResult.partialFailures.join(", ")}. Please retry.`
      : undefined;

    return json({
      success: true,
      kind: "save",
      message: "Settings updated successfully!",
      ...(warning ? { warning } : {}),
    });
  } catch (error) {
    console.error("[ERROR] Error updating settings:", error);
    return json({ success: false, kind: "save", error: error.message }, { status: 500 });
  }
}

// ==========================================
// HELPER: Initialize form state from settings
// ==========================================
function initializeFormState(settings: any) {
  return {
    orderPlacementMode: settings.order_placement_mode || "individual",
    orderPlacementTime: settings.order_placement_time ? settings.order_placement_time.slice(0, 5) : "09:00",
    orderPlacementTimezone: settings.order_placement_timezone || "Asia/Kolkata",
    cancellationPolicy: settings.cancellation_policy || "",
    timeToDeliveryMeasure: settings.timing_configs?.time_to_delivery?.measure?.toString() || "7",
    timeToDeliveryUnit: settings.timing_configs?.time_to_delivery?.unit || "days",
    paygReminderMeasure: settings.timing_configs?.payg_reminder?.measure?.toString() || "1",
    paygReminderUnit: settings.timing_configs?.payg_reminder?.unit || "days",
    pauseCheckMeasure: settings.timing_configs?.pause_check?.measure?.toString() || "48",
    pauseCheckUnit: settings.timing_configs?.pause_check?.unit || "hours",
    reminderIntervalMeasure: settings.timing_configs?.reminder_interval?.measure?.toString() || "24",
    reminderIntervalUnit: settings.timing_configs?.reminder_interval?.unit || "hours",
  };
}

// ==========================================
// MAIN COMPONENT
// ==========================================
export default function SettingsPage() {
  const { settings, brandSettings, shopCurrency, error, ccShipping } = useLoaderData<typeof loader>() as any;
  const fetcher = useFetcher<any>();

  const [selectedTab, setSelectedTab] = useState(0);
  const tabs = [
    { id: "order-placement", content: "Order Placement", panelID: "order-placement-panel" },
    { id: "timing-configs", content: "Timing Configurations", panelID: "timing-configs-panel" },
    { id: "cancellation-policy", content: "Cancellation Policy", panelID: "cancellation-policy-panel" },
    { id: "brand-settings", content: "Brand Settings", panelID: "brand-settings-panel" },
    { id: "shipping-zones", content: "Shipping Zones", panelID: "shipping-zones-panel" },
  ];

  const [formState, setFormState] = useState(() => initializeFormState(settings));

  const [logoUploadModalOpen, setLogoUploadModalOpen] = useState(false);
  const [uploadedLogo, setUploadedLogo] = useState<{ url: string; fileId?: string } | null>(brandSettings?.logo || null);
  // Flag set when the user explicitly removes the logo — distinguishes "cleared" from "never had one".
  const [logoCleared, setLogoCleared] = useState(false);
  const [primaryColor, setPrimaryColor] = useState(brandSettings?.primaryColor || "#005bd3");
  const [secondaryColor, setSecondaryColor] = useState(brandSettings?.secondaryColor || "#1a1a1a");

  const initialShippingConfig = useMemo(() => {
    const raw = ((settings as any).shipping_rules ?? {}) as Record<string, any>;
    return {
      default_mode: raw.default_mode ?? "static",
      static_rates: raw.static_rates ?? [],
    };
  }, [settings]);
  const [shippingConfig, setShippingConfig] = useState<{
    default_mode: string;
    static_rates: any[];
  }>(initialShippingConfig);

  // Refs holding the last-saved snapshot for change detection.
  const savedFormStateRef = useRef(JSON.stringify(initializeFormState(settings)));
  const savedLogoRef = useRef(JSON.stringify(brandSettings?.logo || null));
  const savedLogoClearedRef = useRef(false);
  const savedPrimaryColorRef = useRef(brandSettings?.primaryColor || "#005bd3");
  const savedSecondaryColorRef = useRef(brandSettings?.secondaryColor || "#1a1a1a");
  const savedShippingConfigRef = useRef(JSON.stringify(initialShippingConfig));

  // Tracks whether the currently-in-flight fetcher is a save (vs resync/refresh).
  const pendingSaveRef = useRef(false);
  // Forces a re-render after refs are updated so `hasChanges` recomputes and the save bar hides.
  const [, forceRender] = useReducer((x: number) => x + 1, 0);

  const hasFormChanges = JSON.stringify(formState) !== savedFormStateRef.current;
  const hasLogoChanges = JSON.stringify(uploadedLogo) !== savedLogoRef.current || logoCleared !== savedLogoClearedRef.current;
  const hasPrimaryColorChanges = primaryColor !== savedPrimaryColorRef.current;
  const hasSecondaryColorChanges = secondaryColor !== savedSecondaryColorRef.current;
  const hasShippingConfigChanges = JSON.stringify(shippingConfig) !== savedShippingConfigRef.current;
  const hasChanges = hasFormChanges || hasLogoChanges || hasPrimaryColorChanges || hasSecondaryColorChanges || hasShippingConfigChanges;

  const isLoading = fetcher.state === "submitting";
  // True while a save (not resync/refresh) is in flight, including revalidation.
  // Save submissions have no `actionType`; resync/refresh set one.
  const isSaving = fetcher.state !== "idle" && !fetcher.formData?.get("actionType");

  // Show/hide save bar based on changes
  useEffect(() => {
    if (typeof shopify !== "undefined" && shopify.saveBar) {
      if (hasChanges) {
        shopify.saveBar.show("settings-save-bar");
      } else {
        shopify.saveBar.hide("settings-save-bar");
      }
    }
  }, [hasChanges]);

  // Sync refs only AFTER the server confirms success. `pendingSaveRef` acts as the
  // single-consume gate so this runs exactly once per save response (Remix fetcher
  // transitions submitting → loading → idle, so checking only "state === idle" with a
  // pending-gate is simpler than tracking the prior state).
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.success && pendingSaveRef.current) {
      savedFormStateRef.current = JSON.stringify(formState);
      savedLogoRef.current = JSON.stringify(uploadedLogo);
      savedLogoClearedRef.current = logoCleared;
      savedPrimaryColorRef.current = primaryColor;
      savedSecondaryColorRef.current = secondaryColor;
      savedShippingConfigRef.current = JSON.stringify(shippingConfig);
      pendingSaveRef.current = false;
      setLogoCleared(false);
      forceRender();
    }
  }, [fetcher.state, fetcher.data, formState, uploadedLogo, logoCleared, primaryColor, secondaryColor, shippingConfig]);

  const confirmIfDirty = useCallback(
    (actionLabel: string) => {
      if (!hasChanges) return true;
      return window.confirm(
        `You have unsaved changes. ${actionLabel} anyway? Your unsaved edits will remain in the form but won't be saved by this action.`,
      );
    },
    [hasChanges],
  );

  const handleSave = useCallback(() => {
    const formData = new FormData();
    formData.append("order_placement_mode", formState.orderPlacementMode);
    formData.append("order_placement_time", `${formState.orderPlacementTime}:00`);
    formData.append("order_placement_timezone", formState.orderPlacementTimezone);
    formData.append("cancellation_policy", formState.cancellationPolicy);
    formData.append("time_to_delivery_measure", formState.timeToDeliveryMeasure);
    formData.append("time_to_delivery_unit", formState.timeToDeliveryUnit);
    formData.append("payg_reminder_measure", formState.paygReminderMeasure);
    formData.append("payg_reminder_unit", formState.paygReminderUnit);
    formData.append("pause_check_measure", formState.pauseCheckMeasure);
    formData.append("pause_check_unit", formState.pauseCheckUnit);
    formData.append("reminder_interval_measure", formState.reminderIntervalMeasure);
    formData.append("reminder_interval_unit", formState.reminderIntervalUnit);
    // Logo: explicit clear sentinel when the user removed it; otherwise the URL (empty = no change).
    if (logoCleared && !uploadedLogo) {
      formData.append("logoUrl", "__CLEAR__");
    } else {
      formData.append("logoUrl", uploadedLogo?.url || "");
    }
    formData.append("logoFileId", uploadedLogo?.fileId || "");
    formData.append("primaryColor", primaryColor);
    formData.append("secondaryColor", secondaryColor);
    formData.append("shipping_rules", JSON.stringify(shippingConfig));

    pendingSaveRef.current = true;
    fetcher.submit(formData, { method: "post" });
  }, [formState, uploadedLogo, logoCleared, primaryColor, secondaryColor, shippingConfig, fetcher]);

  const handleRefreshShippingSync = useCallback(() => {
    if (!confirmIfDirty("Refresh shipping sync")) return;
    const formData = new FormData();
    formData.append("actionType", "refreshShippingSync");
    fetcher.submit(formData, { method: "POST" });
  }, [fetcher, confirmIfDirty]);

  const handleResyncMetaobjects = useCallback(() => {
    if (!confirmIfDirty("Resync metaobjects")) return;
    const formData = new FormData();
    formData.append("actionType", "resyncMetaobjects");
    fetcher.submit(formData, { method: "POST" });
  }, [fetcher, confirmIfDirty]);

  const handleRecoverOrphans = useCallback(() => {
    if (!confirmIfDirty("Recover orphaned metaobjects")) return;
    const ok = window.confirm(
      "This rotates the metaobject install id for this shop. All current metaobjects (subscriptions, bundles, portal, banners, landing pages) will be re-created at fresh handles and the old ones cleaned up. Brief storefront flicker during the run. Use this ONLY if you're seeing UNDEFINED_OBJECT_TYPE upsert errors. Proceed?",
    );
    if (!ok) return;
    const formData = new FormData();
    formData.append("actionType", "resyncMetaobjectsRotate");
    fetcher.submit(formData, { method: "POST" });
  }, [fetcher, confirmIfDirty]);

  const handleResyncShipping = useCallback(() => {
    if (!confirmIfDirty("Resync shipping")) return;
    const formData = new FormData();
    formData.append("actionType", "resyncShipping");
    fetcher.submit(formData, { method: "POST" });
  }, [fetcher, confirmIfDirty]);

  const handleAdaptShipping = useCallback(() => {
    if (!confirmIfDirty("Adapt shipping for custom checkout")) return;
    const formData = new FormData();
    formData.append("actionType", "adapt_shipping_for_custom_checkout");
    fetcher.submit(formData, { method: "POST" });
  }, [fetcher, confirmIfDirty]);

  const handleDiscard = () => {
    setFormState(JSON.parse(savedFormStateRef.current));
    setUploadedLogo(JSON.parse(savedLogoRef.current));
    setLogoCleared(savedLogoClearedRef.current);
    setPrimaryColor(savedPrimaryColorRef.current);
    setSecondaryColor(savedSecondaryColorRef.current);
    setShippingConfig(JSON.parse(savedShippingConfigRef.current));
  };

  const updateFormState = (key: string, value: any) => {
    setFormState((prev) => ({ ...prev, [key]: value }));
  };

  const modeOptions = [
    { label: "Individual - Queue manages timing", value: "individual" },
    { label: "Batch - Set specific time of day", value: "batch" },
  ];

  const timezoneOptions = [
    { label: "Asia/Kolkata (IST)", value: "Asia/Kolkata" },
    { label: "America/New_York (EST)", value: "America/New_York" },
    { label: "America/Los_Angeles (PST)", value: "America/Los_Angeles" },
    { label: "Europe/London (GMT)", value: "Europe/London" },
    { label: "Asia/Tokyo (JST)", value: "Asia/Tokyo" },
    { label: "Australia/Sydney (AEST)", value: "Australia/Sydney" },
    { label: "UTC", value: "UTC" },
  ];

  const timingUnitOptions = [
    { label: "Minute(s)", value: "mins" },
    { label: "Hour(s)", value: "hours" },
    { label: "Day(s)", value: "days" },
    { label: "Week(s)", value: "weeks" },
    { label: "Month(s)", value: "months" },
  ];

  const countries = useMemo(
    () => deriveCountriesFromShippingSync((settings as any).shipping_sync),
    [(settings as any).shipping_sync],
  );

  const banner = fetcher.data
    ? fetcher.data.success
      ? { tone: fetcher.data.warning ? ("warning" as const) : ("success" as const), message: fetcher.data.message, warning: fetcher.data.warning }
      : { tone: "critical" as const, message: `Error: ${fetcher.data.error}` }
    : null;

  return (
    <Page title="Settings" backAction={{ content: "Dashboard", url: "/app" }}>
      {isSaving && (
        <div
          aria-busy="true"
          aria-live="polite"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(255,255,255,0.55)",
            zIndex: 9999,
            cursor: "wait",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backdropFilter: "blur(1px)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
            <Spinner accessibilityLabel="Saving settings" size="large" />
            <Text as="p" variant="bodyMd">Saving…</Text>
          </div>
        </div>
      )}
      <BlockStack gap="400">
        {error && (
          <Banner tone="critical">
            <Text as="p">Failed to load settings: {error}</Text>
          </Banner>
        )}

        {banner && (
          <Banner tone={banner.tone}>
            <Text as="p">{banner.message}</Text>
            {banner.warning && <Text as="p">{banner.warning}</Text>}
          </Banner>
        )}

        <Card padding="0">
          <Tabs tabs={tabs} selected={selectedTab} onSelect={setSelectedTab}>
            <div style={{ padding: "16px" }}>
              {/* Order Placement Tab */}
              {selectedTab === 0 && (
                <BlockStack gap="400">
                  <FormLayout>
                    <Select
                      label="Order Placement Mode"
                      options={modeOptions}
                      value={formState.orderPlacementMode}
                      onChange={(value) => updateFormState("orderPlacementMode", value)}
                      helpText={
                        formState.orderPlacementMode === "individual"
                          ? "Orders are placed in real-time when they're due"
                          : "All orders are placed at a specific time of day"
                      }
                    />

                    {formState.orderPlacementMode === "batch" && (
                      <TextField
                        label="Batch Processing Time"
                        type="time"
                        value={formState.orderPlacementTime}
                        onChange={(value) => updateFormState("orderPlacementTime", value)}
                        helpText="Time of day when batch orders will be placed"
                      />
                    )}

                    <Select
                      label="Timezone"
                      options={timezoneOptions}
                      value={formState.orderPlacementTimezone}
                      onChange={(value) => updateFormState("orderPlacementTimezone", value)}
                      helpText="Timezone for order placement scheduling"
                    />
                  </FormLayout>
                </BlockStack>
              )}

              {/* Timing Configurations Tab */}
              {selectedTab === 1 && (
                <BlockStack gap="400">
                  <Text as="p" variant="bodyMd" tone="subdued">
                    Configure timing for various pay-as-you-go features
                  </Text>
                  <FormLayout>
                    <Text as="p" variant="headingSm">
                      Time to Delivery
                    </Text>
                    <Text as="p" variant="bodySm" tone="subdued">
                      Time between payment collection and order fulfillment
                    </Text>
                    <InlineStack gap="400" blockAlign="end">
                      <div style={{ flexGrow: 1 }}>
                        <TextField
                          label="Duration"
                          type="number"
                          value={formState.timeToDeliveryMeasure}
                          onChange={(value) => updateFormState("timeToDeliveryMeasure", value)}
                          min="1"
                        />
                      </div>
                      <div style={{ flexGrow: 1 }}>
                        <Select
                          label="Unit"
                          options={timingUnitOptions}
                          value={formState.timeToDeliveryUnit}
                          onChange={(value) => updateFormState("timeToDeliveryUnit", value)}
                        />
                      </div>
                    </InlineStack>

                    <Text as="p" variant="headingSm">
                      Payment Reminder
                    </Text>
                    <Text as="p" variant="bodySm" tone="subdued">
                      How long before delivery to send payment reminder
                    </Text>
                    <InlineStack gap="400" blockAlign="end">
                      <div style={{ flexGrow: 1 }}>
                        <TextField
                          label="Duration"
                          type="number"
                          value={formState.paygReminderMeasure}
                          onChange={(value) => updateFormState("paygReminderMeasure", value)}
                          min="1"
                        />
                      </div>
                      <div style={{ flexGrow: 1 }}>
                        <Select
                          label="Unit"
                          options={timingUnitOptions}
                          value={formState.paygReminderUnit}
                          onChange={(value) => updateFormState("paygReminderUnit", value)}
                        />
                      </div>
                    </InlineStack>

                    <Text as="p" variant="headingSm">
                      Reminder Interval
                    </Text>
                    <Text as="p" variant="bodySm" tone="subdued">
                      Time between payment reminders if payment not received
                    </Text>
                    <InlineStack gap="400" blockAlign="end">
                      <div style={{ flexGrow: 1 }}>
                        <TextField
                          label="Duration"
                          type="number"
                          value={formState.reminderIntervalMeasure}
                          onChange={(value) => updateFormState("reminderIntervalMeasure", value)}
                          min="1"
                        />
                      </div>
                      <div style={{ flexGrow: 1 }}>
                        <Select
                          label="Unit"
                          options={timingUnitOptions}
                          value={formState.reminderIntervalUnit}
                          onChange={(value) => updateFormState("reminderIntervalUnit", value)}
                        />
                      </div>
                    </InlineStack>

                    <Text as="p" variant="headingSm">
                      Pause Check
                    </Text>
                    <Text as="p" variant="bodySm" tone="subdued">
                      Time after which unpaid PAYG subscriptions are automatically paused
                    </Text>
                    <InlineStack gap="400" blockAlign="end">
                      <div style={{ flexGrow: 1 }}>
                        <TextField
                          label="Duration"
                          type="number"
                          value={formState.pauseCheckMeasure}
                          onChange={(value) => updateFormState("pauseCheckMeasure", value)}
                          min="1"
                        />
                      </div>
                      <div style={{ flexGrow: 1 }}>
                        <Select
                          label="Unit"
                          options={timingUnitOptions}
                          value={formState.pauseCheckUnit}
                          onChange={(value) => updateFormState("pauseCheckUnit", value)}
                        />
                      </div>
                    </InlineStack>
                  </FormLayout>
                </BlockStack>
              )}

              {/* Cancellation Policy Tab */}
              {selectedTab === 2 && (
                <BlockStack gap="400">
                  <FormLayout>
                    <TextField
                      label="Policy Text"
                      value={formState.cancellationPolicy}
                      onChange={(value) => updateFormState("cancellationPolicy", value)}
                      multiline={6}
                      helpText="This will be displayed to customers when they request cancellation"
                      placeholder="Enter your cancellation policy and terms..."
                    />
                  </FormLayout>
                </BlockStack>
              )}

              {/* Brand Settings Tab */}
              {selectedTab === 3 && (
                <BlockStack gap="400">
                  <Text as="p" variant="bodyMd" tone="subdued">
                    Customize your brand appearance for the customer portal and email notifications.
                  </Text>

                  <BlockStack gap="300">
                    <Text variant="headingSm">Portal Logo</Text>

                    {uploadedLogo ? (
                      <InlineStack gap="400" blockAlign="center">
                        <div
                          style={{
                            width: "120px",
                            height: "60px",
                            border: "1px solid #e5e7eb",
                            borderRadius: "8px",
                            overflow: "hidden",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            background: "#f8f9fa",
                          }}
                        >
                          <img
                            src={uploadedLogo.url}
                            alt="Portal logo"
                            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                          />
                        </div>
                        <Button onClick={() => setLogoUploadModalOpen(true)}>Change Logo</Button>
                        <Button
                          tone="critical"
                          variant="plain"
                          onClick={() => {
                            setUploadedLogo(null);
                            setLogoCleared(true);
                          }}
                        >
                          Remove
                        </Button>
                      </InlineStack>
                    ) : (
                      <InlineStack>
                        <Button
                          onClick={() => {
                            setLogoUploadModalOpen(true);
                          }}
                        >
                          Upload Logo
                        </Button>
                      </InlineStack>
                    )}

                    <Text variant="bodySm" tone="subdued">
                      Recommended: PNG or SVG, max 200x100px
                    </Text>
                  </BlockStack>

                  <Divider />

                  <BlockStack gap="300">
                    <Text variant="headingSm">Brand Colors</Text>
                    <Text variant="bodySm" tone="subdued">
                      These colors are used in your customer portal and email notifications.
                    </Text>

                    <BlockStack gap="200">
                      <Text variant="bodySm">Primary Color</Text>
                      <InlineStack gap="200" blockAlign="center">
                        <input
                          id="primary-color-picker"
                          type="color"
                          value={primaryColor}
                          onChange={(e) => setPrimaryColor(e.target.value)}
                          style={{
                            width: "40px",
                            height: "40px",
                            border: "1px solid #e5e7eb",
                            borderRadius: "8px",
                            cursor: "pointer",
                            padding: "2px",
                          }}
                        />
                        <TextField
                          label=""
                          labelHidden
                          value={primaryColor}
                          onChange={(value) => setPrimaryColor(value)}
                          autoComplete="off"
                          monospaced
                        />
                      </InlineStack>
                      <Text variant="bodySm" tone="subdued">
                        Buttons, links, accents
                      </Text>
                    </BlockStack>

                    <BlockStack gap="200">
                      <Text variant="bodySm">Secondary Color</Text>
                      <InlineStack gap="200" blockAlign="center">
                        <input
                          id="secondary-color-picker"
                          type="color"
                          value={secondaryColor}
                          onChange={(e) => setSecondaryColor(e.target.value)}
                          style={{
                            width: "40px",
                            height: "40px",
                            border: "1px solid #e5e7eb",
                            borderRadius: "8px",
                            cursor: "pointer",
                            padding: "2px",
                          }}
                        />
                        <TextField
                          label=""
                          labelHidden
                          value={secondaryColor}
                          onChange={(value) => setSecondaryColor(value)}
                          autoComplete="off"
                          monospaced
                        />
                      </InlineStack>
                      <Text variant="bodySm" tone="subdued">
                        Text, headings
                      </Text>
                    </BlockStack>
                  </BlockStack>
                </BlockStack>
              )}

              {/* Shipping Zones Tab */}
              {selectedTab === 4 && (
                <BlockStack gap="500">
                  <ShippingSyncPanel
                    shippingSync={(settings as any).shipping_sync}
                    fetchedAt={(settings as any).shipping_sync_fetched_at}
                    onRefresh={handleRefreshShippingSync}
                    isRefreshing={isLoading && fetcher.formData?.get("actionType") === "refreshShippingSync"}
                  />

                  <Divider />

                  <BlockStack gap="300">
                    <BlockStack gap="100">
                      <Text as="h2" variant="headingMd">
                        Default shipping mode
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Applies shop-wide. Plans inherit unless they set an override.
                      </Text>
                    </BlockStack>
                    <ChoiceList
                      title="Mode"
                      titleHidden
                      choices={[
                        { label: "Static", value: "static", helpText: "Define your own rates with conditions (zip, state, cart amount)." },
                        { label: "Free", value: "free", helpText: "No shipping charges — free for all subscriptions." },
                      ]}
                      selected={[shippingConfig.default_mode]}
                      onChange={(vals) => setShippingConfig((prev) => ({ ...prev, default_mode: vals[0] }))}
                    />
                  </BlockStack>

                  {shippingConfig.default_mode === "static" && (
                    <>
                      <Divider />
                      <StaticRatesSection
                        rates={shippingConfig.static_rates as any}
                        currency={shopCurrency ?? "USD"}
                        countries={countries}
                        onChange={(nextRates) => setShippingConfig((prev) => ({ ...prev, static_rates: nextRates }))}
                      />
                    </>
                  )}

                  <Divider />

                  {/* Custom-checkout shipping product */}
                  <BlockStack gap="200">
                    <Text as="h2" variant="headingMd">Custom checkout shipping</Text>
                    <Text as="p" tone="subdued">
                      Builds a shipping product whose variants are your static rates (incl. per-plan
                      overrides), so shipping can be charged on custom checkouts. Run this after editing
                      rates, then re-sync affected plans under Custom Checkout Adapt.
                    </Text>
                    <InlineStack gap="200" blockAlign="center">
                      <Button
                        onClick={handleAdaptShipping}
                        loading={isLoading && fetcher.formData?.get("actionType") === "adapt_shipping_for_custom_checkout"}
                      >
                        {ccShipping?.exists ? "Re-adapt shipping for custom checkout" : "Adapt shipping for custom checkout"}
                      </Button>
                      <Badge tone={ccShipping?.exists ? "success" : undefined}>
                        {ccShipping?.exists ? `Built (${ccShipping.variantCount} rate variants)` : "Not built"}
                      </Badge>
                    </InlineStack>
                  </BlockStack>

                  <Divider />

                  <BlockStack gap="200">
                    <BlockStack gap="100">
                      <Text as="h2" variant="headingMd">
                        Apply shop defaults to existing plans
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Re-resolves shipping on every plan and bundle that inherits shop defaults (no plan-level override set) against the current shop mode and static rates. Plans and bundles with an explicit shipping override are not touched — open each one and save it to pick up new shop defaults.
                      </Text>
                    </BlockStack>
                    <InlineStack>
                      <Button
                        onClick={handleResyncShipping}
                        loading={isLoading && fetcher.formData?.get("actionType") === "resyncShipping"}
                      >
                        Resync inheriting plans & bundles
                      </Button>
                    </InlineStack>
                  </BlockStack>
                </BlockStack>
              )}
            </div>
          </Tabs>
        </Card>

        {/* Advanced: Resync Metaobjects */}
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              Advanced
            </Text>
            <Text as="p" variant="bodySm" tone="subdued">
              Resync all metaobjects (subscriptions, bundles, portal settings) to fix stale references. Use this after
              reinstalling the app or if the portal is showing errors.
            </Text>
            <InlineStack gap="200">
              <Button
                onClick={handleResyncMetaobjects}
                loading={isLoading && fetcher.formData?.get("actionType") === "resyncMetaobjects"}
              >
                Resync All Metaobjects
              </Button>
              <Button
                tone="critical"
                onClick={handleRecoverOrphans}
                loading={isLoading && fetcher.formData?.get("actionType") === "resyncMetaobjectsRotate"}
              >
                Recover orphaned metaobjects
              </Button>
            </InlineStack>
          </BlockStack>
        </Card>
      </BlockStack>

      {/* Save Bar */}
      <ui-save-bar id="settings-save-bar">
        <button variant="primary" onClick={handleSave} disabled={isLoading}>
          {isLoading ? "Saving..." : "Save"}
        </button>
        <button onClick={handleDiscard}>Discard</button>
      </ui-save-bar>

      {/* Image Upload Modal for Portal Logo */}
      <ImageUploadModal
        open={logoUploadModalOpen}
        onClose={() => setLogoUploadModalOpen(false)}
        onImageUploaded={(result) => {
          setUploadedLogo({ url: result.url, fileId: result.fileId });
          setLogoCleared(false);
          setLogoUploadModalOpen(false);
        }}
        title="Upload Portal Logo"
      />
    </Page>
  );
}
