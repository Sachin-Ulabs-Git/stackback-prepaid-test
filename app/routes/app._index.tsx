import { json, redirect } from "@remix-run/node";
import { useLoaderData, useNavigate, useFetcher } from "@remix-run/react";
import {
  Page,
  Card,
  Banner,
  BlockStack,
  Text,
  InlineGrid,
  Button,
  Badge,
  InlineStack,
  Divider,
  Icon,
  Select,
  TextField,
  FormLayout,
  ChoiceList,
  Spinner,
} from "@shopify/polaris";
import {
  CheckIcon,
} from "@shopify/polaris-icons";
import {
  PlusIcon,
  OrderIcon,
  SettingsIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import {
  getPlans,
  getMetafield,
  createMetafield,
  getShopDummyProductMetafield,
  createShopDummyProductMetafieldDefinition,
  createFutureDeliveriesProductWithMetafield,
  getShopDummyVariantMetafield,
  createShopDummyVariantMetafieldDefinition,
  ensureSubscriptionShippingSetup,
  checkSubscriptionSetupStatus,
  getPurchaseOptionsMetafieldDefinition,
  createPurchaseOptionsMetafieldDefinition,
  fetchAndSaveBrandSettings,
  createOrUpdateShopSettings,
  getShopSettings,
} from "../models/Subscribe.server";
import { db } from "../db.server";
import { subscriptionDetailsTable, shopPortalSettingsTable, settingsTable } from "../../drizzle/schema";
import { eq, count } from "drizzle-orm";
import { getCurrentUsage, getShopTier, checkIfDevelopmentStore, fixDevelopmentStoreRecords } from "../utils/billing";
import { 
  PRICING_TIERS,
  ALL_PLANS,
  MONTHLY_STARTER_PLAN,
  MONTHLY_GROWTH_PLAN,
  MONTHLY_PROFESSIONAL_PLAN,
  MONTHLY_ENTERPRISE_PLAN
} from "../config/billing";
import { getCurrentSubscription, createUsageBasedSubscription } from "../services/shopify-billing.server";
import { syncAllMetaobjectDefinitions, syncSettingsToMetaobject, flattenComponentSettings } from "../services/portal-metaobject.server";
import { syncBundleMetaobjectDefinition } from "../services/bundle-metaobject.server";
import { syncBrandSettings } from "../utils/sync-brand-settings.server";
import { syncSubscribeMetaobjectDefinition } from "../services/subscribe-metaobject.server";
import { ImageUploadModal } from "../components/ImageUploadModal";
import { useState, useEffect } from "react";

// ========== LOADER ==========
export async function loader({ request }) {
  const { admin, session, billing } = await authenticate.admin(request);
  
  // Check for billing success parameter for post-payment user feedback
  const url = new URL(request.url);
  const billingParam = url.searchParams.get('billing');
  let billingMessage = null;
  
  if (billingParam === 'success') {
    billingMessage = { type: 'success', text: 'Payment successful! Your billing plan is now active.' };
  }
  
  // ✅ BILLING REMOVED - No longer requiring billing checks

  // Fetch shop timezone from Shopify
  const shopTimezoneQuery = await admin.graphql(`
    query getShopTimezone {
      shop {
        ianaTimezone
        timezoneAbbreviation
      }
    }
  `);
  const shopTimezoneData = await shopTimezoneQuery.json();
  const shopTimezone = shopTimezoneData?.data?.shop?.ianaTimezone || "America/New_York";

  // Run all queries in parallel for better performance
  const [setupStatus, currentUsage, shopTier, settings, portalSettingsRow] = await Promise.all([
    checkSubscriptionSetupStatus(admin, session.shop),
    getCurrentUsage(session.shop),
    getShopTier(session.shop),
    db.select({
      onboarding_status: settingsTable.onboarding_status,
      order_placement_time: settingsTable.order_placement_time,
      order_placement_mode: settingsTable.order_placement_mode,
      order_placement_timezone: settingsTable.order_placement_timezone,
      timing_configs: settingsTable.timing_configs,
    })
      .from(settingsTable)
      .where(eq(settingsTable.shop, session.shop))
      .limit(1)
      .then(rows => rows[0] || {
        onboarding_status: {},
        order_placement_time: "09:00:00",
        order_placement_mode: "individual",
        order_placement_timezone: null, // Will use shop timezone as default
        timing_configs: null,
      }),
    db.select({
      custom_settings: shopPortalSettingsTable.custom_settings,
    })
      .from(shopPortalSettingsTable)
      .where(eq(shopPortalSettingsTable.shop, session.shop))
      .limit(1)
      .then(rows => rows[0] || null),
  ]);

  // Get onboarding status from settings
  const onboardingStatus = (settings.onboarding_status || {}) as {
    theme_widget_done?: boolean;
    admin_blocks_done?: boolean;
    delivery_schedule_done?: boolean;
    portal_customization_done?: boolean;
    checkout_blocks_done?: boolean;
  };

  // Extract portal settings (header_logo for onboarding)
  const portalCustomSettings = (portalSettingsRow?.custom_settings || {}) as Record<string, any>;
  const portalHeaderLogo = portalCustomSettings?.global?.header_logo || null;
  const portalColors = portalCustomSettings?.global?.colors || {};
  const brandPrimaryColor = portalColors?.primary_brand_color || '#005bd3';
  const brandSecondaryColor = portalColors?.secondary_color || '#1a1a1a';

  // Get timing configuration
  const timingConfigs = (settings.timing_configs || {}) as {
    time_to_delivery?: { measure: number; unit: string };
    payg_reminder?: { measure: number; unit: string };
    reminder_interval?: { measure: number; unit: string };
  };

  const tier = PRICING_TIERS[shopTier];

  // Simplified logging
  console.log(`🏪 Dashboard loaded for ${session.shop} - Setup: ${setupStatus.isComplete ? '✅' : '⏳'}, Tier: ${shopTier}`);

  let stats = {
    totalPlans: 0,
    activePlans: 0,
    totalSubscriptions: 0,
    activeSubscriptions: 0
  };

  // Only get stats if setup is complete
  if (setupStatus.isComplete) {
    // Get plans and subscription counts in parallel
    const [plans, subscriptions] = await Promise.all([
      getPlans(session.shop, admin.graphql),
      db
        .select()
        .from(subscriptionDetailsTable)
        .where(eq(subscriptionDetailsTable.shop, session.shop)),
    ]);

    stats.totalPlans = plans.length;
    stats.activePlans = plans.filter(p => p.active).length;
    stats.totalSubscriptions = subscriptions.length;
    stats.activeSubscriptions = subscriptions.filter(
      s => s.status === 'ACTIVE' || s.status === 'active'
    ).length;
  }
  
  // Fix development store detection in background (one-time fix for existing records)
  fixDevelopmentStoreRecords(session.shop).catch(error => {
    console.error(`❌ Failed to fix development store records:`, error);
  });

  // TEMPORARILY DISABLED: Portal metaobject definitions are now managed via shopify.app.toml
  // TODO: Remove this commented code once TOML-based definitions are confirmed working
  /*
  syncAllMetaobjectDefinitions(admin).then(async (result) => {
    if (result.success) {
      console.log(`🎨 Portal metaobject definitions synced for ${session.shop}`);

      // Seed the portal's metaobject handle on first setup (derived from shop domain).
      const modernResult = result.results?.modern;
      if (modernResult?.internalType) {
        try {
          await db
            .insert(shopPortalSettingsTable)
            .values({
              shop: session.shop,
              metaobject_handle: session.shop.replace(".myshopify.com", ""),
            })
            .onConflictDoUpdate({
              target: shopPortalSettingsTable.shop,
              set: {
                metaobject_handle: session.shop.replace(".myshopify.com", ""),
                updated_at: new Date(),
              },
            });
          console.log(`✅ Seeded metaobject handle for ${session.shop}`);
        } catch (error) {
          console.error(`❌ Failed to seed metaobject handle:`, error);
        }
      }
    } else {
      console.error(`❌ Failed to sync portal metaobject definitions:`, result.results);
    }
  }).catch(error => {
    console.error(`❌ Portal metaobject sync error:`, error);
  });
  */

  // TEMPORARILY DISABLED: Metaobject definitions are now managed via shopify.app.toml
  // These enable theme blocks to use metaobject pickers for plan selection
  // TODO: Remove this commented code once TOML-based definitions are confirmed working
  /*
  syncBundleMetaobjectDefinition(admin).then((result) => {
    if (result.success) {
      console.log(`📦 Bundle metaobject definition synced for ${session.shop}${result.created ? ' (created)' : ''}`);
    } else {
      console.error(`❌ Failed to sync bundle metaobject definition:`, result.error);
    }
  }).catch(error => {
    console.error(`❌ Bundle metaobject sync error:`, error);
  });

  syncSubscribeMetaobjectDefinition(admin).then(async (result) => {
    if (result.success) {
      console.log(`📋 Subscribe metaobject definition synced for ${session.shop}${result.created ? ' (created)' : ''}`);

      // Store definition IDs and internal types to DB (like portal pattern)
      if (result.planOptionDefinitionId || result.subscribeDefinitionId || result.internalType || result.planOptionType) {
        try {
          await db
            .update(settingsTable)
            .set({
              // Definition IDs (GIDs)
              subscribe_plan_option_definition_id: result.planOptionDefinitionId || null,
              subscribe_plan_definition_id: result.subscribeDefinitionId || null,
              // Internal type strings (for Liquid)
              subscribe_plan_option_type: result.planOptionType || null,
              subscribe_plan_type: result.internalType || null,
              updatedAt: new Date(),
            })
            .where(eq(settingsTable.shop, session.shop));
          console.log(`✅ Saved subscribe metaobject info for ${session.shop}: type=${result.internalType}, optionType=${result.planOptionType}`);
        } catch (error) {
          console.error(`❌ Failed to save subscribe metaobject info:`, error);
        }
      }
    } else {
      console.error(`❌ Failed to sync subscribe metaobject definition:`, result.error);
    }
  }).catch(error => {
    console.error(`❌ Subscribe metaobject sync error:`, error);
  });
  */

  // TEMPORARILY DISABLED: Metafield definitions are now managed via shopify.app.toml
  // TODO: Remove this commented code once TOML-based definitions are confirmed working
  /*
  getPurchaseOptionsMetafieldDefinition(admin).then(async (existing) => {
    if (!existing) {
      try {
        const result = await createPurchaseOptionsMetafieldDefinition(admin);
        if (result) {
          console.log(`✅ Purchase options metafield definition created for ${session.shop}`);
        } else {
          console.error(`❌ Failed to create purchase options metafield definition - no result returned`);
        }
      } catch (error) {
        console.error(`❌ Failed to create purchase options metafield definition:`, error);
      }
    }
  }).catch(error => {
    console.error(`❌ Purchase options metafield sync error:`, error);
  });
  */

  return json({
    setupStatus,
    stats,
    shop: session.shop,
    appUrl: process.env.SHOPIFY_APP_URL,
    onboardingStatus,
    scheduleSettings: {
      orderPlacementTime: settings.order_placement_time || "09:00:00",
      orderPlacementMode: settings.order_placement_mode || "individual",
      orderPlacementTimezone: settings.order_placement_timezone || shopTimezone,
      timeToDelivery: timingConfigs.time_to_delivery || { measure: 7, unit: "days" },
      paygReminder: timingConfigs.payg_reminder || { measure: 1, unit: "days" },
      reminderInterval: timingConfigs.reminder_interval || { measure: 24, unit: "hours" },
    },
    portalSettings: {
      header_logo: portalHeaderLogo,
      brand_primary_color: brandPrimaryColor,
      brand_secondary_color: brandSecondaryColor,
    },
    shopTimezone, // Pass shop's default timezone for reference
    billing: {
      usage: currentUsage,
      tier: tier,
      tierKey: shopTier,
      month: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      status: {
        hasActiveSubscription: true, // Always true now
        needsBillingSetup: false, // Never need setup
        subscriptionData: null,
        isDevelopmentStore: false
      },
      message: billingMessage
    }
  });
}


// ========== ACTION ==========
export async function action({ request }) {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const actionType = formData.get("action");

  // ✅ HANDLE BOTH runAutoSetup AND activate_cart_transform
  if (actionType === "runAutoSetup" || actionType === "activateCartTransform") {
    try {
      console.log(`🚀 Starting ${actionType}...`);

      // Single call that handles everything (including cart transform activation)
      const setupResult = await ensureSubscriptionShippingSetup(admin, session.shop);

      // Also fetch and save brand settings for email templates (non-blocking)
      fetchAndSaveBrandSettings(admin, session.shop).catch(error => {
        console.error(`❌ Failed to fetch brand settings for ${session.shop}:`, error.message);
      });

      if (setupResult.success) {
        return json({
          success: true,
          message: "✅ Setup completed successfully! All components configured."
        });
      } else {
        return json({
          success: false,
          error: `Setup failed: ${setupResult.errors?.join(', ') || 'Unknown error'}`
        }, { status: 500 });
      }
    } catch (error) {
      console.error("❌ Setup failed:", error);
      return json({
        success: false,
        error: `Setup failed: ${error.message}`
      }, { status: 500 });
    }
  }

  // ✅ BILLING REDIRECT ACTION - Return navigation instruction
  if (actionType === "setupBilling") {
    return json({ success: true, navigateTo: "/app/billing" });
  }

  // ✅ MARK ONBOARDING STEP AS DONE
  if (actionType === "markStepDone") {
    const stepId = formData.get("stepId") as string;
    if (!stepId) {
      return json({ error: "Step ID required" }, { status: 400 });
    }

    try {
      // Get current onboarding status
      const [settings] = await db
        .select({ onboarding_status: settingsTable.onboarding_status })
        .from(settingsTable)
        .where(eq(settingsTable.shop, session.shop))
        .limit(1);

      const currentStatus = (settings?.onboarding_status || {}) as Record<string, boolean>;

      // Update the specific step
      const stepKey = stepId.replace(/-/g, '_') + '_done'; // e.g., "theme-widget" -> "theme_widget_done"
      const updatedStatus = { ...currentStatus, [stepKey]: true };

      // Save to database
      await db
        .update(settingsTable)
        .set({
          onboarding_status: updatedStatus,
          updatedAt: new Date()
        })
        .where(eq(settingsTable.shop, session.shop));

      return json({ success: true, message: `Step "${stepId}" marked as done` });
    } catch (error) {
      console.error("❌ Failed to mark step as done:", error);
      return json({ success: false, error: error.message }, { status: 500 });
    }
  }

  // ✅ SAVE DELIVERY SCHEDULE SETTINGS
  if (actionType === "saveScheduleSettings") {
    try {
      const orderPlacementMode = formData.get("orderPlacementMode") as string || "individual";
      const orderPlacementTime = formData.get("orderPlacementTime") as string || "09:00:00";
      const orderPlacementTimezone = formData.get("orderPlacementTimezone") as string || "Asia/Kolkata";
      const timeToDeliveryMeasure = parseInt(formData.get("timeToDeliveryMeasure") as string) || 7;
      const timeToDeliveryUnit = formData.get("timeToDeliveryUnit") as string || "days";
      const paygReminderMeasure = parseInt(formData.get("paygReminderMeasure") as string) || 1;
      const paygReminderUnit = formData.get("paygReminderUnit") as string || "days";
      const reminderIntervalMeasure = parseInt(formData.get("reminderIntervalMeasure") as string) || 24;
      const reminderIntervalUnit = formData.get("reminderIntervalUnit") as string || "hours";

      // Get current settings to preserve other timing configs
      const [currentSettings] = await db
        .select({ timing_configs: settingsTable.timing_configs, onboarding_status: settingsTable.onboarding_status })
        .from(settingsTable)
        .where(eq(settingsTable.shop, session.shop))
        .limit(1);

      const currentTimingConfigs = (currentSettings?.timing_configs || {}) as Record<string, any>;
      const currentOnboardingStatus = (currentSettings?.onboarding_status || {}) as Record<string, boolean>;

      // Update all timing configs
      const updatedTimingConfigs = {
        ...currentTimingConfigs,
        time_to_delivery: { measure: timeToDeliveryMeasure, unit: timeToDeliveryUnit },
        payg_reminder: { measure: paygReminderMeasure, unit: paygReminderUnit },
        reminder_interval: { measure: reminderIntervalMeasure, unit: reminderIntervalUnit },
      };

      // Mark delivery schedule step as done
      const updatedOnboardingStatus = {
        ...currentOnboardingStatus,
        delivery_schedule_done: true,
      };

      // Save to database
      await db
        .update(settingsTable)
        .set({
          order_placement_mode: orderPlacementMode,
          order_placement_time: orderPlacementTime,
          order_placement_timezone: orderPlacementTimezone,
          timing_configs: updatedTimingConfigs,
          onboarding_status: updatedOnboardingStatus,
          updatedAt: new Date()
        })
        .where(eq(settingsTable.shop, session.shop));

      return json({ success: true, message: "Schedule settings saved successfully!" });
    } catch (error) {
      console.error("❌ Failed to save schedule settings:", error);
      return json({ success: false, error: error.message }, { status: 500 });
    }
  }

  // ✅ SAVE PORTAL LOGO
  if (actionType === "savePortalLogo") {
    try {
      const logoUrl = formData.get("logoUrl") as string;
      const logoFileId = formData.get("logoFileId") as string;

      if (!logoUrl) {
        return json({ error: "Logo URL required" }, { status: 400 });
      }

      // Use centralized sync function - syncs to all 3 locations
      await syncBrandSettings(admin, session.shop, {
        logoUrl,
        logoFileId,
      });

      // Mark onboarding step as done
      const [currentOnboarding] = await db
        .select({ onboarding_status: settingsTable.onboarding_status })
        .from(settingsTable)
        .where(eq(settingsTable.shop, session.shop))
        .limit(1);

      const currentOnboardingStatus = (currentOnboarding?.onboarding_status || {}) as Record<string, boolean>;
      const updatedOnboardingStatus = {
        ...currentOnboardingStatus,
        portal_customization_done: true,
      };

      await db
        .update(settingsTable)
        .set({
          onboarding_status: updatedOnboardingStatus,
          updatedAt: new Date(),
        })
        .where(eq(settingsTable.shop, session.shop));

      return json({ success: true, message: "Portal logo saved!" });
    } catch (error) {
      console.error("❌ Failed to save portal logo:", error);
      return json({ success: false, error: error.message }, { status: 500 });
    }
  }

  // ✅ SAVE BRAND SETTINGS (Logo + Colors) - syncs to portal settings, metaobjects, and email brand_settings
  if (actionType === "saveBrandSettings") {
    try {
      const logoUrl = formData.get("logoUrl") as string;
      const logoFileId = formData.get("logoFileId") as string;
      const primaryColor = formData.get("primaryColor") as string || '#005bd3';
      const secondaryColor = formData.get("secondaryColor") as string || '#1a1a1a';

      // Use centralized sync function - syncs to all 3 locations
      await syncBrandSettings(admin, session.shop, {
        logoUrl: logoUrl || undefined,
        logoFileId: logoFileId || undefined,
        primaryColor,
        secondaryColor,
      });

      // Mark onboarding step as done
      const [currentOnboarding] = await db
        .select({ onboarding_status: settingsTable.onboarding_status })
        .from(settingsTable)
        .where(eq(settingsTable.shop, session.shop))
        .limit(1);

      const currentOnboardingStatus = (currentOnboarding?.onboarding_status || {}) as Record<string, boolean>;
      const updatedOnboardingStatus = {
        ...currentOnboardingStatus,
        portal_customization_done: true,
      };

      await db
        .update(settingsTable)
        .set({
          onboarding_status: updatedOnboardingStatus,
          updatedAt: new Date(),
        })
        .where(eq(settingsTable.shop, session.shop));

      return json({ success: true, message: "Brand settings saved!" });
    } catch (error) {
      console.error("❌ Failed to save brand settings:", error);
      return json({ success: false, error: error.message }, { status: 500 });
    }
  }

  return json({ error: "Invalid action" }, { status: 400 });
}

// ========== SETUP GUIDE COMPONENT ==========
function SetupGuide({ steps, onMarkDone, title, description, showProgress = true }) {
  const completedSteps = steps.filter(step => step.completed).length;
  const totalSteps = steps.length;
  const allComplete = completedSteps === totalSteps;

  return (
    <Card>
      <BlockStack gap="400">
        {/* Header */}
        <BlockStack gap="200">
          <Text variant="headingMd" as="h2">
            {title || "Setup guide"}
          </Text>
          {description && (
            <Text variant="bodyMd" tone="subdued">
              {description}
            </Text>
          )}
        </BlockStack>

        {/* Progress */}
        {showProgress && (
          <Text variant="bodySm" tone="subdued">
            {completedSteps} of {totalSteps} steps completed
          </Text>
        )}

        {/* Steps */}
        <BlockStack gap="0">
          {steps.map((step, index) => (
            <SetupGuideStep
              key={step.id}
              step={step}
              isLast={index === steps.length - 1}
              onMarkDone={onMarkDone}
            />
          ))}
        </BlockStack>

        {allComplete && showProgress && (
          <Banner tone="success">
            <Text>All steps in this section completed!</Text>
          </Banner>
        )}
      </BlockStack>
    </Card>
  );
}

function SetupGuideStep({ step, isLast, onMarkDone }) {
  const [expanded, setExpanded] = useState(step.locked ? false : (step.defaultExpanded ?? false));

  return (
    <>
      <div style={{ padding: "12px 0", opacity: step.locked ? 0.5 : 1, pointerEvents: step.locked ? "none" : "auto" }}>
        <BlockStack gap="300">
          {/* Step Header */}
          <InlineStack align="space-between" blockAlign="center">
            <InlineStack gap="300" blockAlign="center">
              {/* Checkbox/Check icon */}
              <div
                style={{
                  width: "20px",
                  height: "20px",
                  borderRadius: "50%",
                  border: step.completed ? "none" : "2px solid #c9cccf",
                  background: step.completed ? "#008060" : "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {step.completed && (
                  <Icon source={CheckIcon} tone="base" />
                )}
              </div>

              <BlockStack gap="100">
                <Text
                  variant="bodyMd"
                  fontWeight={step.completed ? "regular" : "semibold"}
                  tone={step.completed || step.locked ? "subdued" : undefined}
                >
                  {step.title}
                </Text>
                {!expanded && step.helpText && (
                  <Text variant="bodySm" tone="subdued">
                    {step.helpText}
                  </Text>
                )}
              </BlockStack>
            </InlineStack>

            {!step.locked && (
              <Button
                variant="plain"
                onClick={() => setExpanded(!expanded)}
                accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} ${step.title}`}
              >
                {expanded ? 'Hide' : 'Show'}
              </Button>
            )}
          </InlineStack>

          {/* Expanded Content */}
          {expanded && (
            <div style={{ paddingLeft: "44px" }}>
              <BlockStack gap="300">
                {/* Custom expanded content or default description */}
                {step.expandedContent ? (
                  step.expandedContent
                ) : (
                  <>
                    <Text variant="bodyMd" tone="subdued">
                      {step.description}
                    </Text>

                    {step.helpText && (
                      <Text variant="bodySm" tone="subdued">
                        {step.helpText}
                      </Text>
                    )}
                  </>
                )}

                {/* Actions */}
                {(step.primaryAction || step.secondaryAction) && (
                  <InlineStack gap="200">
                    {step.primaryAction && (
                      <>
                        {step.primaryAction.url ? (
                          <Button
                            variant="primary"
                            url={step.primaryAction.url}
                            target="_blank"
                            loading={step.primaryAction.loading}
                          >
                            {step.primaryAction.content}
                          </Button>
                        ) : (
                          <Button
                            variant="primary"
                            onClick={step.primaryAction.onAction}
                            loading={step.primaryAction.loading}
                          >
                            {step.primaryAction.content}
                          </Button>
                        )}
                      </>
                    )}

                    {step.secondaryAction && (
                      <>
                        {step.secondaryAction.url ? (
                          <Button
                            url={step.secondaryAction.url}
                            target="_blank"
                          >
                            {step.secondaryAction.content}
                          </Button>
                        ) : (
                          <Button
                            onClick={step.secondaryAction.onAction}
                          >
                            {step.secondaryAction.content}
                          </Button>
                        )}
                      </>
                    )}
                  </InlineStack>
                )}
              </BlockStack>
            </div>
          )}
        </BlockStack>
      </div>

      {!isLast && <Divider />}
    </>
  );
}

// ========== NAVIGATION TILES ==========
function NavigationTile({ 
  icon, 
  title, 
  description, 
  onClick, 
  disabled = false, 
  badge = null,
  variant = "primary" 
}) {
  return (
    <Card>
      <div 
        style={{
          padding: "24px",
          textAlign: "center",
          cursor: disabled ? "not-allowed" : "pointer",
          opacity: disabled ? 0.5 : 1,
          transition: "all 0.2s ease",
          borderRadius: "8px"
        }}
        onClick={disabled ? undefined : onClick}
        onMouseEnter={(e) => {
          if (!disabled) {
            e.currentTarget.style.transform = "translateY(-2px)";
            e.currentTarget.style.boxShadow = "0 4px 12px rgba(0,0,0,0.1)";
          }
        }}
        onMouseLeave={(e) => {
          if (!disabled) {
            e.currentTarget.style.transform = "translateY(0)";
            e.currentTarget.style.boxShadow = "none";
          }
        }}
      >
        <BlockStack gap="300" align="center">
          <div style={{ 
            fontSize: "48px",
            color: disabled ? "#a5a5a5" : variant === "secondary" ? "#007bff" : "#00a651"
          }}>
            {icon}
          </div>
          
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}>
              <Text variant="headingMd" fontWeight="semibold">
                {title}
              </Text>
              {badge && <Badge tone="info">{badge}</Badge>}
            </div>
            <Text variant="bodyMd" color="subdued" alignment="center">
              {description}
            </Text>
          </div>

          {disabled && (
            <Badge tone="warning">Setup Required</Badge>
          )}
        </BlockStack>
      </div>
    </Card>
  );
}

// Old components removed - now using SetupGuide pattern

// ========== FAQ ACCORDION ITEM ==========
function FaqItem({ question, children, isLast }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div style={{ padding: "12px 0" }}>
        <BlockStack gap="200">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setOpen(!open)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setOpen(!open);
              }
            }}
            style={{
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <Text variant="bodyMd" fontWeight="semibold">{question}</Text>
            <div style={{ flexShrink: 0 }}>
              <Icon source={open ? ChevronUpIcon : ChevronDownIcon} tone="subdued" />
            </div>
          </div>
          {open && <div>{children}</div>}
        </BlockStack>
      </div>
      {!isLast && <Divider />}
    </>
  );
}

// ========== MAIN COMPONENT ==========
export default function AppIndex() {
  const { setupStatus, stats, shop, appUrl, billing, onboardingStatus, scheduleSettings, portalSettings, shopTimezone } = useLoaderData();
  const navigate = useNavigate();
  const fetcher = useFetcher();
  const [successMessage, setSuccessMessage] = useState("");

  // Compute auto-setup status early (needed by useEffect below)
  const autoSetupComplete = setupStatus.automaticSetup.dummyProduct.completed &&
                            setupStatus.automaticSetup.cartTransform.completed;

  // Schedule settings form state - use shop timezone as default
  const [orderPlacementMode, setOrderPlacementMode] = useState(scheduleSettings?.orderPlacementMode || "individual");
  const [orderPlacementTime, setOrderPlacementTime] = useState(scheduleSettings?.orderPlacementTime || "09:00:00");
  const [orderPlacementTimezone, setOrderPlacementTimezone] = useState(scheduleSettings?.orderPlacementTimezone || shopTimezone || "America/New_York");
  const [timeToDeliveryMeasure, setTimeToDeliveryMeasure] = useState(String(scheduleSettings?.timeToDelivery?.measure || 7));
  const [timeToDeliveryUnit, setTimeToDeliveryUnit] = useState(scheduleSettings?.timeToDelivery?.unit || "days");
  const [paygReminderMeasure, setPaygReminderMeasure] = useState(String(scheduleSettings?.paygReminder?.measure || 1));
  const [paygReminderUnit, setPaygReminderUnit] = useState(scheduleSettings?.paygReminder?.unit || "days");
  const [reminderIntervalMeasure, setReminderIntervalMeasure] = useState(String(scheduleSettings?.reminderInterval?.measure || 24));
  const [reminderIntervalUnit, setReminderIntervalUnit] = useState(scheduleSettings?.reminderInterval?.unit || "hours");

  // Portal logo upload state
  const [logoUploadModalOpen, setLogoUploadModalOpen] = useState(false);
  const [uploadedLogo, setUploadedLogo] = useState<{ url: string; fileId?: string } | null>(portalSettings?.header_logo || null);

  // Brand colors state
  const [primaryColor, setPrimaryColor] = useState(portalSettings?.brand_primary_color || '#005bd3');
  const [secondaryColor, setSecondaryColor] = useState(portalSettings?.brand_secondary_color || '#1a1a1a');

  // Show loading state on initial mount and hide when data loads
  useEffect(() => {
    // Hide loading indicator when component mounts with data
    if (typeof shopify !== 'undefined') {
      shopify.loading(false);
    }
  }, []);

  // Handle fetcher responses
  useEffect(() => {
    if (fetcher.data) {
      const { success, message, error, navigateTo } = fetcher.data;

      if (success) {
        // Handle navigation if specified
        if (navigateTo) {
          navigate(navigateTo);
          return;
        }

        // Handle success messages
        if (message) {
          setSuccessMessage(message);
          setTimeout(() => setSuccessMessage(""), 5000);

          // Show loading before reload
          if (typeof shopify !== 'undefined') {
            shopify.loading(true);
          }

          // Use client-side reload instead of window.location.reload()
          setTimeout(() => {
            navigate(".", { replace: true });
          }, 1500);
        }
      } else if (error) {
        setSuccessMessage(`❌ ${error}`);
        setTimeout(() => setSuccessMessage(""), 5000);
      }
    }
  }, [fetcher.data, navigate]);

  // Auto-run setup if afterAuth hasn't completed it yet
  useEffect(() => {
    if (!autoSetupComplete && fetcher.state === "idle" && !fetcher.data) {
      const formData = new FormData();
      formData.append("action", "runAutoSetup");
      fetcher.submit(formData, { method: "post" });
    }
  }, [autoSetupComplete]);

  // Handler for marking dismissible steps as done
  const handleMarkStepDone = (stepId: string) => {
    const formData = new FormData();
    formData.append("action", "markStepDone");
    formData.append("stepId", stepId);
    fetcher.submit(formData, { method: "post" });
  };

  // ========== BUILD UNIFIED SETUP STEPS ==========

  // All unified setup steps
  const allSetupSteps = [];

  // Step 1: App Configuration (runs automatically — no user action needed)
  allSetupSteps.push({
    id: 'automatic-setup',
    title: autoSetupComplete ? 'App configured' : 'Configuring app...',
    description: autoSetupComplete
      ? 'StackBack is connected to your Shopify store.'
      : 'Setting up StackBack for your store. This usually takes a few seconds.',
    completed: autoSetupComplete,
    expandedContent: (
      <BlockStack gap="400">
        {!autoSetupComplete ? (
          <InlineStack gap="300" blockAlign="center">
            <Spinner size="small" />
            <Text variant="bodyMd">Configuring your store...</Text>
          </InlineStack>
        ) : (
          <Banner tone="success">
            <Text>All components configured successfully!</Text>
          </Banner>
        )}
      </BlockStack>
    ),
  });

  // Step 2: Select Billing Plan — HIDDEN FOR NOW (flip to true to restore)
  const SHOW_BILLING_STEP = false;
  if (SHOW_BILLING_STEP) {
    const hasActivePlan = billing?.tierKey && billing.tierKey !== 'NO_PLAN' && billing.tierKey !== 'DEVELOPMENT';
    const canSelectBilling = autoSetupComplete; // Only requires auto-setup (no shipping profile needed)

    allSetupSteps.push({
      id: 'billing-plan',
      title: 'Select a billing plan',
      description: hasActivePlan
        ? `You're on the ${billing.tier?.name} plan at $${billing.tier?.price}/month. ${billing.tier?.description}`
        : canSelectBilling
          ? 'Choose a subscription plan that fits your business size. Your 7-day free trial begins immediately after selection.'
          : 'Complete the automatic setup above before selecting a billing plan.',
      completed: hasActivePlan,
      expandedContent: !canSelectBilling && !hasActivePlan ? (
        <Banner tone="warning">
          <Text>Please complete the automatic setup before selecting a billing plan.</Text>
        </Banner>
      ) : undefined,
      primaryAction: !hasActivePlan && canSelectBilling ? {
        content: 'Choose a plan',
        onAction: () => navigate('/app/billing'),
      } : undefined,
      secondaryAction: hasActivePlan ? {
        content: 'Change plan',
        onAction: () => navigate('/app/billing'),
      } : undefined,
      helpText: hasActivePlan ? `Current plan: ${billing.tier?.name}` : undefined,
    });
  }

  // Step 3: Activate Theme Widget (dismissible)
  allSetupSteps.push({
    id: 'theme-widget',
    title: 'Activate subscription widget on your theme',
    description: 'Add the Subscribe Widget block to your product pages so customers can select subscription options.',
    completed: onboardingStatus?.theme_widget_done ?? false,
    expandedContent: (
      <BlockStack gap="300">
        <Text variant="bodyMd">
          To enable subscription options on your product pages:
        </Text>

        <BlockStack gap="200">
          <Text variant="bodyMd">1. Go to <strong>Online Store → Themes</strong> in your Shopify admin</Text>
          <Text variant="bodyMd">2. Click <strong>Customize</strong> on your active theme</Text>
          <Text variant="bodyMd">3. Navigate to a <strong>Product page</strong> template</Text>
          <Text variant="bodyMd">4. Add the <strong>"Subscribe Widget"</strong> block in the product form section</Text>
          <Text variant="bodyMd">5. Save and publish your theme</Text>
        </BlockStack>

        <InlineStack gap="300">
          <Button
            variant="primary"
            url={`shopify://admin/themes`}
            target="_blank"
          >
            Open theme editor
          </Button>

          <Button
            url={`https://${shop}`}
            target="_blank"
          >
            View store
          </Button>

          {!(onboardingStatus?.theme_widget_done) && (
            <Button
              variant="primary"
              onClick={() => handleMarkStepDone('theme-widget')}
            >
              Mark as Done
            </Button>
          )}
        </InlineStack>

        <Text variant="bodySm" tone="subdued">
          The Subscribe Widget will automatically appear on products that have subscription plans configured.
        </Text>
      </BlockStack>
    ),
  });

  // Step 4: Set Delivery & Order Processing Schedule
  // Build timezone options with shop's timezone marked as detected
  const baseTimezoneOptions = [
    { label: "US/Eastern (EST/EDT)", value: "America/New_York" },
    { label: "US/Central (CST/CDT)", value: "America/Chicago" },
    { label: "US/Mountain (MST/MDT)", value: "America/Denver" },
    { label: "US/Pacific (PST/PDT)", value: "America/Los_Angeles" },
    { label: "India (IST)", value: "Asia/Kolkata" },
    { label: "UK (GMT/BST)", value: "Europe/London" },
    { label: "Central Europe (CET/CEST)", value: "Europe/Paris" },
    { label: "Australia/Sydney (AEST/AEDT)", value: "Australia/Sydney" },
    { label: "UTC", value: "UTC" },
  ];

  // Add shop's timezone to options if not already present, and mark it as detected
  const timezoneOptions = baseTimezoneOptions.map(opt => {
    if (opt.value === shopTimezone) {
      return { ...opt, label: `${opt.label} - Your store's timezone` };
    }
    return opt;
  });

  // If shop's timezone is not in the list, add it at the top
  if (shopTimezone && !baseTimezoneOptions.some(opt => opt.value === shopTimezone)) {
    timezoneOptions.unshift({
      label: `${shopTimezone} - Your store's timezone`,
      value: shopTimezone,
    });
  }

  const timeOptions = [
    { label: "12:00 AM (Midnight)", value: "00:00:00" },
    { label: "1:00 AM", value: "01:00:00" },
    { label: "2:00 AM", value: "02:00:00" },
    { label: "3:00 AM", value: "03:00:00" },
    { label: "4:00 AM", value: "04:00:00" },
    { label: "5:00 AM", value: "05:00:00" },
    { label: "6:00 AM", value: "06:00:00" },
    { label: "7:00 AM", value: "07:00:00" },
    { label: "8:00 AM", value: "08:00:00" },
    { label: "9:00 AM", value: "09:00:00" },
    { label: "10:00 AM", value: "10:00:00" },
    { label: "11:00 AM", value: "11:00:00" },
    { label: "12:00 PM (Noon)", value: "12:00:00" },
    { label: "1:00 PM", value: "13:00:00" },
    { label: "2:00 PM", value: "14:00:00" },
    { label: "3:00 PM", value: "15:00:00" },
    { label: "4:00 PM", value: "16:00:00" },
    { label: "5:00 PM", value: "17:00:00" },
    { label: "6:00 PM", value: "18:00:00" },
    { label: "7:00 PM", value: "19:00:00" },
    { label: "8:00 PM", value: "20:00:00" },
    { label: "9:00 PM", value: "21:00:00" },
    { label: "10:00 PM", value: "22:00:00" },
    { label: "11:00 PM", value: "23:00:00" },
  ];

  const handleSaveScheduleSettings = () => {
    const formData = new FormData();
    formData.append("action", "saveScheduleSettings");
    formData.append("orderPlacementMode", orderPlacementMode);
    formData.append("orderPlacementTime", orderPlacementTime);
    formData.append("orderPlacementTimezone", orderPlacementTimezone);
    formData.append("timeToDeliveryMeasure", timeToDeliveryMeasure);
    formData.append("timeToDeliveryUnit", timeToDeliveryUnit);
    formData.append("paygReminderMeasure", paygReminderMeasure);
    formData.append("paygReminderUnit", paygReminderUnit);
    formData.append("reminderIntervalMeasure", reminderIntervalMeasure);
    formData.append("reminderIntervalUnit", reminderIntervalUnit);
    fetcher.submit(formData, { method: "post" });
  };

  allSetupSteps.push({
    id: 'delivery-schedule',
    title: 'Set your delivery & order processing schedule',
    description: 'Configure when orders are placed and how far in advance deliveries are scheduled.',
    completed: onboardingStatus?.delivery_schedule_done ?? false,
    expandedContent: (
      <BlockStack gap="400">
        <Text variant="bodyMd">
          Configure your delivery timing and order processing schedule. These settings determine when subscription orders are created and processed.
        </Text>

        {/* Order Processing Mode - Radio Buttons */}
        <ChoiceList
          title="Order processing mode"
          choices={[
            {
              label: "Individual",
              value: "individual",
              helpText: "Process each order immediately when it becomes due",
            },
            {
              label: "Batch",
              value: "batch",
              helpText: "Collect all orders and process them together at a scheduled time",
            },
          ]}
          selected={[orderPlacementMode]}
          onChange={(value) => setOrderPlacementMode(value[0])}
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', columnGap: '80px', rowGap: '16px' }}>
          {/* Timezone */}
          <Select
            label="Timezone"
            options={timezoneOptions}
            value={orderPlacementTimezone}
            onChange={setOrderPlacementTimezone}
            helpText="All scheduling times use this timezone."
          />

          {/* Batch Time (only shown when batch mode is selected) */}
          {orderPlacementMode === "batch" && (
            <Select
              label="Batch processing time"
              options={timeOptions}
              value={orderPlacementTime}
              onChange={setOrderPlacementTime}
              helpText="Orders processed at this time daily."
            />
          )}

          {/* Time to Delivery */}
          <BlockStack gap="100">
            <Text variant="bodySm" fontWeight="semibold">Lead time before delivery</Text>
            <InlineGrid columns={2} gap="200">
              <TextField
                label=""
                labelHidden
                type="number"
                value={timeToDeliveryMeasure}
                onChange={setTimeToDeliveryMeasure}
                min={1}
                autoComplete="off"
              />
              <Select
                label=""
                labelHidden
                options={[
                  { label: "Mins", value: "mins" },
                  { label: "Hours", value: "hours" },
                  { label: "Days", value: "days" },
                  { label: "Weeks", value: "weeks" },
                  { label: "Months", value: "months" },
                ]}
                value={timeToDeliveryUnit}
                onChange={setTimeToDeliveryUnit}
              />
            </InlineGrid>
          </BlockStack>

          {/* Payment Reminder */}
          <BlockStack gap="100">
            <Text variant="bodySm" fontWeight="semibold">Payment reminder (PAYG)</Text>
            <InlineGrid columns={2} gap="200">
              <TextField
                label=""
                labelHidden
                type="number"
                value={paygReminderMeasure}
                onChange={setPaygReminderMeasure}
                min={1}
                autoComplete="off"
              />
              <Select
                label=""
                labelHidden
                options={[
                  { label: "Mins", value: "mins" },
                  { label: "Hours", value: "hours" },
                  { label: "Days", value: "days" },
                  { label: "Weeks", value: "weeks" },
                  { label: "Months", value: "months" },
                ]}
                value={paygReminderUnit}
                onChange={setPaygReminderUnit}
              />
            </InlineGrid>
          </BlockStack>

          {/* Reminder Interval */}
          <BlockStack gap="100">
            <Text variant="bodySm" fontWeight="semibold">Reminder interval</Text>
            <InlineGrid columns={2} gap="200">
              <TextField
                label=""
                labelHidden
                type="number"
                value={reminderIntervalMeasure}
                onChange={setReminderIntervalMeasure}
                min={1}
                autoComplete="off"
              />
              <Select
                label=""
                labelHidden
                options={[
                  { label: "Mins", value: "mins" },
                  { label: "Hours", value: "hours" },
                  { label: "Days", value: "days" },
                  { label: "Weeks", value: "weeks" },
                  { label: "Months", value: "months" },
                ]}
                value={reminderIntervalUnit}
                onChange={setReminderIntervalUnit}
              />
            </InlineGrid>
          </BlockStack>
        </div>
      </BlockStack>
    ),
    primaryAction: {
      content: onboardingStatus?.delivery_schedule_done ? 'Update Settings' : 'Save Settings',
      loading: fetcher.state !== "idle",
      onAction: handleSaveScheduleSettings,
    },
  });

  // Step 5: Enable Admin Blocks (dismissible)
  allSetupSteps.push({
    id: 'admin-blocks',
    title: 'Enable admin blocks for better workflow',
    description: 'Add subscription management blocks to your order and customer pages in Shopify admin.',
    completed: onboardingStatus?.admin_blocks_done ?? false,
    expandedContent: (
      <BlockStack gap="400">
        <Text variant="bodyMd">
          Subscription management blocks appear automatically on relevant admin pages. Here's how to use them:
        </Text>

        {/* Order Details Block */}
        <div style={{
          background: "#f8f9fa",
          padding: "16px",
          borderRadius: "8px",
          border: "1px solid #e5e7eb"
        }}>
          <BlockStack gap="300">
            <Text variant="headingSm" fontWeight="semibold">Order Details Block</Text>
            <Text variant="bodyMd">
              Shows subscription information and management options directly on order detail pages.
            </Text>

            <BlockStack gap="200">
              <Text variant="bodyMd">1. Go to any <strong>Order details page</strong> in Shopify admin</Text>
              <Text variant="bodyMd">2. Look for the <strong>"Subscription Orders"</strong> block</Text>
              <Text variant="bodyMd">3. Click <strong>"View Subscription Details"</strong> for any subscription order</Text>
              <Text variant="bodyMd">4. <strong>Remember to pin the block</strong> for easy access</Text>
            </BlockStack>

            <Text variant="bodySm" tone="subdued">
              <strong>Features:</strong> View linked subscriptions, manage subscription details, quick access to customer subscription dashboard
            </Text>

            <div style={{ textAlign: "center", marginTop: "12px" }}>
              <img
                src="https://t9016928151.p.clickup-attachments.com/t9016928151/46bb225b-bfc6-4499-964d-606fc819672c/block-orders.gif?view=open"
                alt="Order details block demonstration"
                style={{
                  width: "400px",
                  maxWidth: "100%",
                  borderRadius: "6px",
                  border: "1px solid #e5e7eb"
                }}
              />
            </div>
          </BlockStack>
        </div>

        {/* Customer Details Block */}
        <div style={{
          background: "#f0f9ff",
          padding: "16px",
          borderRadius: "8px",
          border: "1px solid #7dd3fc"
        }}>
          <BlockStack gap="300">
            <Text variant="headingSm" fontWeight="semibold">Customer Details Block</Text>
            <Text variant="bodyMd">
              Displays customer subscription summary and quick actions on customer detail pages.
            </Text>

            <BlockStack gap="200">
              <Text variant="bodyMd">1. Go to any <strong>Customer details page</strong> in Shopify admin</Text>
              <Text variant="bodyMd">2. Look for the <strong>"Customer Subscriptions"</strong> block</Text>
              <Text variant="bodyMd">3. View subscription history and status at a glance</Text>
              <Text variant="bodyMd">4. <strong>Remember to pin the block</strong> for easy access</Text>
            </BlockStack>

            <Text variant="bodySm" tone="subdued">
              <strong>Features:</strong> Subscription overview, quick status updates, direct links to subscription management
            </Text>

            <div style={{ textAlign: "center", marginTop: "12px" }}>
              <img
                src="https://t9016928151.p.clickup-attachments.com/t9016928151/2a21842f-92c0-42e8-acb3-c64161cb9fcc/customer-block.gif?view=open"
                alt="Customer details block demonstration"
                style={{
                  width: "400px",
                  maxWidth: "100%",
                  borderRadius: "6px",
                  border: "1px solid #7dd3fc"
                }}
              />
            </div>
          </BlockStack>
        </div>

        <InlineStack gap="300">
          <Button
            variant="primary"
            url={`shopify://admin/orders`}
            target="_blank"
          >
            View orders
          </Button>

          <Button
            url={`shopify://admin/customers`}
            target="_blank"
          >
            View customers
          </Button>

          <Button
            onClick={() => navigate("/app/purchase-contracts")}
          >
            Manage subscriptions
          </Button>

          {!(onboardingStatus?.admin_blocks_done) && (
            <Button
              variant="primary"
              onClick={() => handleMarkStepDone('admin-blocks')}
            >
              Mark as Done
            </Button>
          )}
        </InlineStack>

        <Text variant="bodySm" tone="subdued">
          Admin blocks automatically appear on relevant pages when you have active subscriptions. No additional setup required!
        </Text>
      </BlockStack>
    ),
  });

  // Step 6: Customize Portal & Add Navigation Link
  allSetupSteps.push({
    id: 'portal-customization',
    title: 'Customize customer portal & add portal link',
    description: 'Upload your logo and add the portal link to your store navigation.',
    completed: onboardingStatus?.portal_customization_done ?? false,
    expandedContent: (
      <BlockStack gap="400">
        <Text variant="bodyMd">
          Personalize your customer portal with your brand logo and make it easy for customers to find.
        </Text>

        {/* Logo Upload Section */}
        <BlockStack gap="300">
          <Text variant="headingSm">Portal Logo</Text>

          {uploadedLogo ? (
            <InlineStack gap="400" blockAlign="center">
              <div style={{
                width: "120px",
                height: "60px",
                border: "1px solid #e5e7eb",
                borderRadius: "8px",
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: "#f8f9fa"
              }}>
                <img
                  src={uploadedLogo.url}
                  alt="Portal logo"
                  style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                />
              </div>
              <Button onClick={() => setLogoUploadModalOpen(true)}>
                Change Logo
              </Button>
            </InlineStack>
          ) : (
            <InlineStack>
              <Button onClick={() => setLogoUploadModalOpen(true)}>
                Upload Logo
              </Button>
            </InlineStack>
          )}

          <Text variant="bodySm" tone="subdued">
            Recommended: PNG or SVG, max 200x100px
          </Text>
        </BlockStack>

        <Divider />

        {/* Brand Colors Section */}
        <BlockStack gap="300">
          <Text variant="headingSm">Brand Colors</Text>
          <Text variant="bodySm" tone="subdued">
            These colors are used in your customer portal and email notifications.
          </Text>

          <InlineStack gap="400" wrap={false}>
            {/* Primary Color */}
            <BlockStack gap="200">
              <Text variant="bodySm">Primary Color</Text>
              <InlineStack gap="200" blockAlign="center">
                <input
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
                  connectedLeft={
                    <div style={{
                      width: "24px",
                      height: "100%",
                      background: primaryColor,
                      borderRadius: "4px 0 0 4px",
                      border: "1px solid #e5e7eb",
                      borderRight: "none",
                    }} />
                  }
                />
              </InlineStack>
              <Text variant="bodySm" tone="subdued">Buttons, links, accents</Text>
            </BlockStack>

            {/* Secondary Color */}
            <BlockStack gap="200">
              <Text variant="bodySm">Secondary Color</Text>
              <InlineStack gap="200" blockAlign="center">
                <input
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
                  connectedLeft={
                    <div style={{
                      width: "24px",
                      height: "100%",
                      background: secondaryColor,
                      borderRadius: "4px 0 0 4px",
                      border: "1px solid #e5e7eb",
                      borderRight: "none",
                    }} />
                  }
                />
              </InlineStack>
              <Text variant="bodySm" tone="subdued">Text, headings</Text>
            </BlockStack>
          </InlineStack>

          <Button
            onClick={() => {
              const formData = new FormData();
              formData.append("action", "saveBrandSettings");
              formData.append("logoUrl", uploadedLogo?.url || "");
              formData.append("logoFileId", uploadedLogo?.fileId || "");
              formData.append("primaryColor", primaryColor);
              formData.append("secondaryColor", secondaryColor);
              fetcher.submit(formData, { method: "post" });
            }}
            loading={fetcher.state !== "idle"}
          >
            Save Brand Settings
          </Button>
        </BlockStack>

        <Divider />

        {/* Portal Link Instructions */}
        <BlockStack gap="300">
          <Text variant="headingSm">Add Portal Link to Navigation</Text>

          <Text variant="bodyMd">
            Help customers find their subscription portal by adding a link to your store navigation:
          </Text>

          <BlockStack gap="200">
            <Text variant="bodyMd">1. Go to <strong>Online Store → Navigation</strong></Text>
            <Text variant="bodyMd">2. Click on your <strong>Main menu</strong> (or footer menu)</Text>
            <Text variant="bodyMd">3. Click <strong>Add menu item</strong></Text>
            <Text variant="bodyMd">4. Enter name: <strong>"My Subscriptions"</strong> or <strong>"Manage Subscription"</strong></Text>
            <Text variant="bodyMd">5. For the link, paste:</Text>
          </BlockStack>

          <div style={{
            background: "#f8f9fa",
            padding: "12px 16px",
            borderRadius: "8px",
            border: "1px solid #e5e7eb",
            fontFamily: "monospace",
            fontSize: "14px"
          }}>
            /apps/stackback-portal
          </div>

          <InlineStack gap="300">
            <Button
              variant="primary"
              url="shopify://admin/menus"
              target="_blank"
            >
              Open Navigation Settings
            </Button>
            <Button
              onClick={() => {
                navigator.clipboard.writeText("/apps/stackback-portal");
                setSuccessMessage("Portal link copied to clipboard!");
                setTimeout(() => setSuccessMessage(""), 3000);
              }}
            >
              Copy Link
            </Button>
            {!(onboardingStatus?.portal_customization_done) && (
              <Button
                variant="primary"
                onClick={() => handleMarkStepDone('portal-customization')}
              >
                Mark as Done
              </Button>
            )}
          </InlineStack>
        </BlockStack>
      </BlockStack>
    ),
  });

  // Step 7: Install Checkout Experience Blocks
  allSetupSteps.push({
    id: 'checkout-blocks',
    title: 'Install checkout experience blocks',
    description: 'Add subscription details to Thank You and Customer Account pages.',
    completed: onboardingStatus?.checkout_blocks_done ?? false,
    expandedContent: (
      <BlockStack gap="400">
        <Text variant="bodyMd">
          Enhance your customer's checkout experience by displaying subscription information on key pages.
        </Text>

        {/* Thank You Page Block */}
        <div style={{
          background: "#f0fdf4",
          padding: "16px",
          borderRadius: "8px",
          border: "1px solid #86efac"
        }}>
          <BlockStack gap="300">
            <Text variant="headingSm" fontWeight="semibold">Thank You Page Block</Text>
            <Text variant="bodyMd">
              Confirm subscription details right after purchase to build customer confidence.
            </Text>

            <BlockStack gap="200">
              <Text variant="bodyMd">1. Go to <strong>Online Store → Themes → Customize</strong></Text>
              <Text variant="bodyMd">2. Select <strong>"Checkout and Customer Account"</strong> template</Text>
              <Text variant="bodyMd">3. Navigate to the <strong>Thank you page</strong> section</Text>
              <Text variant="bodyMd">4. Click <strong>Add app block</strong> and select <strong>"Subscription Confirmation"</strong></Text>
              <Text variant="bodyMd">5. Position it where you want and <strong>Save</strong></Text>
            </BlockStack>

            <Text variant="bodySm" tone="subdued">
              <strong>What customers see:</strong> Subscription summary, next delivery date, and manage subscription link
            </Text>
          </BlockStack>
        </div>

        {/* Customer Account Block */}
        <div style={{
          background: "#eff6ff",
          padding: "16px",
          borderRadius: "8px",
          border: "1px solid #93c5fd"
        }}>
          <BlockStack gap="300">
            <Text variant="headingSm" fontWeight="semibold">Customer Account Block</Text>
            <Text variant="bodyMd">
              Show active subscriptions in the customer account overview for easy management.
            </Text>

            <BlockStack gap="200">
              <Text variant="bodyMd">1. Go to <strong>Online Store → Themes → Customize</strong></Text>
              <Text variant="bodyMd">2. Select <strong>"Checkout and Customer Account"</strong> template</Text>
              <Text variant="bodyMd">3. Navigate to the <strong>Customer account</strong> section</Text>
              <Text variant="bodyMd">4. Click <strong>Add app block</strong> and select <strong>"Active Subscriptions"</strong></Text>
              <Text variant="bodyMd">5. Position it where you want and <strong>Save</strong></Text>
            </BlockStack>

            <Text variant="bodySm" tone="subdued">
              <strong>What customers see:</strong> List of active subscriptions with status, next billing date, and quick actions
            </Text>
          </BlockStack>
        </div>

        <InlineStack gap="300">
          <Button
            variant="primary"
            url="shopify://admin/themes"
            target="_blank"
          >
            Open Theme Editor
          </Button>
          {!(onboardingStatus?.checkout_blocks_done) && (
            <Button
              variant="primary"
              onClick={() => handleMarkStepDone('checkout-blocks')}
            >
              Mark as Done
            </Button>
          )}
        </InlineStack>

        <Text variant="bodySm" tone="subdued">
          These blocks only appear when a customer has an active subscription.
        </Text>
      </BlockStack>
    ),
  });

  // Split steps into 3 categories
  // 1. Mandatory Setup: automatic-setup + billing-plan (no shipping profile/carrier service required)
  const mandatorySteps = allSetupSteps.filter(s =>
    s.id === 'automatic-setup' || s.id === 'billing-plan'
  );

  // 2. Store Setup: theme-widget + delivery-schedule + portal-customization + checkout-blocks
  const storeSetupSteps = allSetupSteps.filter(s =>
    s.id === 'theme-widget' || s.id === 'delivery-schedule' || s.id === 'portal-customization' || s.id === 'checkout-blocks'
  );

  // 3. Optional Enhancements: admin-blocks only
  const optionalSteps = allSetupSteps.filter(s =>
    s.id === 'admin-blocks'
  );

  // Lock mechanism: show all steps, but mark future steps as locked (disabled)
  const applyLockState = (steps) => {
    let foundIncomplete = false;
    return steps.map(step => {
      const locked = foundIncomplete;
      if (!step.completed) foundIncomplete = true;
      return { ...step, locked };
    });
  };

  // Apply lock state for each category
  const visibleMandatorySteps = applyLockState(mandatorySteps);
  const visibleStoreSetupSteps = applyLockState(storeSetupSteps);
  const visibleOptionalSteps = applyLockState(optionalSteps);

  // Smart expansion logic: auto-expand the first incomplete step
  const applyExpansionLogic = (steps) => {
    steps.forEach((step, index) => {
      const isFirstIncomplete = !step.completed &&
        steps.slice(0, index).every(s => s.completed);
      step.defaultExpanded = isFirstIncomplete;
    });
  };

  applyExpansionLogic(visibleMandatorySteps);
  applyExpansionLogic(visibleStoreSetupSteps);
  applyExpansionLogic(visibleOptionalSteps);

  // Calculate overall progress
  const completedSteps = allSetupSteps.filter(s => s.completed).length;
  const allStepsComplete = completedSteps === allSetupSteps.length;
  const mandatoryComplete = mandatorySteps.every(s => s.completed);
  const isSetupComplete = setupStatus.isComplete;

  return (
    <Page title={allStepsComplete ? undefined : "Welcome to Subscription Management"}>
      <BlockStack gap="400">
        {/* Success Banner */}
        {successMessage && (
          <Banner
            tone={successMessage.includes("❌") ? "critical" : "success"}
            onDismiss={() => setSuccessMessage("")}
          >
            {successMessage}
          </Banner>
        )}

        {/* Billing Message */}
        {billing?.message && (
          <Banner tone={billing.message.type === 'success' ? 'success' : 'warning'}>
            <Text>{billing.message.text}</Text>
          </Banner>
        )}

        {/* 1. Mandatory Setup - always visible, with step lock */}
        <SetupGuide
          steps={visibleMandatorySteps}
          onMarkDone={handleMarkStepDone}
          title="Mandatory Setup"
          description="Complete these required steps to activate your subscription app."
        />

        {/* Pilot Welcome Note */}
        <Card>
          <BlockStack gap="500">
            <BlockStack gap="200">
              <Text variant="headingMd" as="h2">👋 Welcome to the StackBack Pilot</Text>
              <Text variant="bodyMd" tone="subdued">
                Thanks for joining us as one of our first pilot partners! This note covers who you'll be working with, what StackBack is, and what to expect on your store — so we're all starting from the same page.
              </Text>
            </BlockStack>

            <Divider />

            {/* Who you'll be working with */}
            <BlockStack gap="300">
              <Text variant="headingSm" as="h3">🤝 Meet the team</Text>
              <Text variant="bodyMd" tone="subdued">
                StackBack is built by <strong>U.Labs</strong> — the founding team is directly in the loop throughout your pilot.
              </Text>

              <BlockStack gap="200">
                <InlineStack gap="200" blockAlign="start" wrap={false}>
                  <Text variant="bodyMd">🎨</Text>
                  <Text variant="bodyMd"><strong>Rohan</strong> — CEO @ U.Labs &amp; Design Lead of StackBack</Text>
                </InlineStack>
                <InlineStack gap="200" blockAlign="start" wrap={false}>
                  <Text variant="bodyMd">🛠️</Text>
                  <Text variant="bodyMd"><strong>Shubham Kashyap</strong> — CTO @ U.Labs &amp; Lead Engineer of StackBack</Text>
                </InlineStack>
                <InlineStack gap="200" blockAlign="start" wrap={false}>
                  <Text variant="bodyMd">🧭</Text>
                  <Text variant="bodyMd"><strong>Sumant</strong> — Sr. Product Lead &amp; Roadmap Owner. Your main point of contact for day-to-day coordination, keeping your implementation and launch smooth.</Text>
                </InlineStack>
              </BlockStack>

              <Text variant="bodyMd" tone="subdued">
                💡 You're piloting an early product, so your feedback reaches the people building it — and shapes what gets added next.
              </Text>
            </BlockStack>

            <Divider />

            {/* How we'll work together */}
            <BlockStack gap="300">
              <Text variant="headingSm" as="h3">📱 How we'll work together</Text>
              <Text variant="bodyMd">
                During the pilot, <strong>we'll execute everything for you</strong>. To keep things smooth, we'll set up a <strong>WhatsApp group</strong> — please add all your key stakeholders. Loop us in for any confusion, clarification, or situation that needs handling.
              </Text>

              <Text variant="bodyMd" fontWeight="semibold">Why keep us in the loop?</Text>
              <BlockStack gap="200">
                <InlineStack gap="200" blockAlign="start" wrap={false}>
                  <Text variant="bodyMd">⚡</Text>
                  <Text variant="bodyMd"><strong>Fast resolutions.</strong> For operational issues we have API-level access to Shopify functionality, so we can act quickly.</Text>
                </InlineStack>
                <InlineStack gap="200" blockAlign="start" wrap={false}>
                  <Text variant="bodyMd">🚀</Text>
                  <Text variant="bodyMd"><strong>Shapes the product.</strong> Your feedback helps us build features that let you run different selling formats powerfully.</Text>
                </InlineStack>
                <InlineStack gap="200" blockAlign="start" wrap={false}>
                  <Text variant="bodyMd">🏆</Text>
                  <Text variant="bodyMd"><strong>We've seen it all.</strong> U.Labs has launched ecommerce for 75+ brands in the last two years — Shopify's limits, analytics and data-capture gaps, shipping disparities, custom checkout, and more.</Text>
                </InlineStack>
              </BlockStack>

              <Text variant="bodyMd" tone="subdued">
                So please use the WhatsApp group for any clarification, confusion, or data problems. 🙌
              </Text>
            </BlockStack>
          </BlockStack>
        </Card>

        {/* FAQs */}
        <Card>
          <BlockStack gap="300">
            <Text variant="headingMd" as="h2">❓ Frequently asked questions</Text>

            <BlockStack gap="0">
              <FaqItem question="What is StackBack?" isLast={false}>
                <Text variant="bodyMd" tone="subdued">
                  StackBack lets Shopify merchants sell in different formats — subscriptions, bundles, and add-ons — and present them across your preferred surfaces: product pages, one-click landing pages, and a personalised customer portal.
                </Text>
              </FaqItem>

              <FaqItem question="Will we be charged during the pilot?" isLast={false}>
                <BlockStack gap="300">
                  <Text variant="bodyMd" tone="subdued">
                    No — billing is disabled for pilot partners. You're on a free Pilot Program plan.
                  </Text>
                  <InlineStack>
                    <Button onClick={() => navigate("/app/billing")}>View billing</Button>
                  </InlineStack>
                </BlockStack>
              </FaqItem>

              <FaqItem question="What are Prepaid and Pay-As-You-Go subscription payments?" isLast={false}>
                <BlockStack gap="200">
                  <Text variant="bodyMd" tone="subdued">
                    <strong>Prepaid</strong> — the customer pays for all deliveries upfront. A 12-delivery subscription of a ₹100 product is charged ₹1,200 (+ shipping, if configured) at checkout. We build the future-order schedule and place the orders on Shopify automatically.
                  </Text>
                  <Text variant="bodyMd" tone="subdued">
                    <strong>Pay-As-You-Go</strong> — the customer pays only for the first delivery (₹100 + shipping). We build the schedule and, instead of auto-placing each order, send a payment link. Once paid, we place the order; if not, the subscription pauses and auto-resumes when they pay.
                  </Text>
                  <Text variant="bodyMd" tone="subdued">
                    You can offer both modes or just one, depending on your business.
                  </Text>
                </BlockStack>
              </FaqItem>

              <FaqItem question="Our customers don't read emails — can we send payment links on WhatsApp?" isLast={false}>
                <Text variant="bodyMd" tone="subdued">
                  Yes. We're integrated with the Meta API. It needs some setup on your WhatsApp Business Manager account so we can get templates approved — after that, notifications also reach your customers on WhatsApp.
                </Text>
              </FaqItem>

              <FaqItem question="I got my first subscription order — what do I do?" isLast={false}>
                <BlockStack gap="300">
                  <Text variant="bodyMd" tone="subdued">
                    Congrats! Open the Purchase Contract to see the schedule and order type.
                  </Text>
                  <InlineStack>
                    <Button onClick={() => navigate("/app/purchase-contracts")}>Open Purchase Contracts</Button>
                  </InlineStack>
                  <Text variant="bodyMd" tone="subdued">
                    On Shopify's Orders page you'll see <strong>two orders</strong>:
                  </Text>
                  <BlockStack gap="100">
                    <Text variant="bodyMd" tone="subdued">• From the <strong>Online Store</strong> channel — a product called "Payment For", marked "Shipping Not Required". This only collects payment.</Text>
                    <Text variant="bodyMd" tone="subdued">• From the <strong>StackBack Subscriptions and More</strong> channel — your real, shippable product. This is the order to fulfil.</Text>
                  </BlockStack>
                  <Text variant="bodyMd" fontWeight="semibold">Why split them?</Text>
                  <BlockStack gap="100">
                    <Text variant="bodyMd" tone="subdued">• We don't deduct inventory for future deliveries.</Text>
                    <Text variant="bodyMd" tone="subdued">• We keep one-time product discounts from conflicting with subscription discounts.</Text>
                    <Text variant="bodyMd" tone="subdued">• We can collect future deliveries' shipping with the order — not possible if checkout has only one unit of the real product.</Text>
                  </BlockStack>
                </BlockStack>
              </FaqItem>

              <FaqItem question="My store uses a custom checkout — most bundle apps don't work. Can StackBack?" isLast={true}>
                <BlockStack gap="200">
                  <Text variant="bodyMd" tone="subdued">
                    Yes. Many Indian merchants use custom mobile-number-based checkouts.
                  </Text>
                  <Text variant="bodyMd" tone="subdued">
                    <strong>Why don't most selling-format apps support it?</strong> Selling formats are a Shopify platform feature that only works inside Shopify's checkout — Shopify doesn't extend it to payment aggregators.
                  </Text>
                  <Text variant="bodyMd" tone="subdued">
                    <strong>How we solve it:</strong> our Custom Checkout Adapt tool lets you adapt your subscription and bundle configs by creating dummy products and discounts on your store. Our storefront widgets then mimic Shopify's backend so customers can check out through your custom checkout.
                  </Text>
                </BlockStack>
              </FaqItem>
            </BlockStack>
          </BlockStack>
        </Card>

        {/* 2. Store Setup — DISABLED (simplified) */}
        {/* <SetupGuide
          steps={visibleStoreSetupSteps}
          onMarkDone={handleMarkStepDone}
          title="Store Setup"
          description="Configure your store for the best subscription experience."
        /> */}

        {/* 3. Optional Enhancements — DISABLED (simplified) */}
        {/* {optionalSteps.length > 0 && (
          <SetupGuide
            steps={visibleOptionalSteps}
            onMarkDone={handleMarkStepDone}
            title="Optional Enhancements"
            description="Tools to simplify your admin workflows."
            showProgress={false}
          />
        )} */}

        {/* All Done Banner — DISABLED (simplified) */}
        {/* {allStepsComplete && (
          <Banner tone="success" title="Setup complete!">
            <Text>
              Congratulations! You've completed all setup steps. You're now ready to create subscription plans and start growing your subscription business.
            </Text>
          </Banner>
        )} */}

        {/* Stackback Portal Access Card — DISABLED (simplified) */}
        {/* <Card>
          <BlockStack gap="300">
            <InlineStack align="space-between">
              <Text as="h2" variant="headingMd">Stackback Portal</Text>
              <Badge tone={isSetupComplete ? "success" : "warning"}>
                {isSetupComplete ? "Customer Access" : "Setup Required"}
              </Badge>
            </InlineStack>

            <Text variant="bodyMd">
              Your customers can access their subscription dashboard directly from your store domain at:
            </Text>

            <div style={{
              background: "#f8f9fa",
              padding: "16px",
              borderRadius: "8px",
              border: "1px solid #e5e7eb",
              fontFamily: "monospace"
            }}>
              <Text variant="bodyMd" fontWeight="semibold">
                https://{shop}/apps/stackback-portal
              </Text>
            </div>

            <BlockStack gap="200">
              <Text variant="bodyMd">
                <strong>Features available to customers:</strong>
              </Text>
              <Text variant="bodySm" tone="subdued">
                • View all active and past subscriptions<br/>
                • Modify delivery frequency and skip deliveries<br/>
                • Update billing and shipping addresses<br/>
                • Pause, resume, or cancel subscriptions<br/>
                • Secure magic-link authentication
              </Text>
            </BlockStack>

            <InlineStack gap="300">
              <Button
                variant="primary"
                onClick={() => window.open(`https://${shop}/apps/stackback-portal`, '_blank')}
                disabled={!isSetupComplete}
              >
                Test Portal Access
              </Button>

              <Button
                variant="secondary"
                onClick={() => {
                  navigator.clipboard.writeText(`https://${shop}/apps/stackback-portal`);
                  setSuccessMessage("Portal URL copied to clipboard!");
                  setTimeout(() => setSuccessMessage(""), 3000);
                }}
              >
                Copy Portal URL
              </Button>

              <Button
                variant="plain"
                onClick={() => navigate("/app/customers")}
                disabled={!isSetupComplete}
              >
                View Customers
              </Button>
            </InlineStack>

            <Text variant="bodySm" tone="subdued">
              <strong>Tip:</strong> Add this URL to your order confirmation emails, customer account pages, or marketing materials for easy customer access.
            </Text>
          </BlockStack>
        </Card>

        ===== Navigation Tiles =====
        <InlineGrid columns={{ xs: 1, sm: 2, lg: 3 }} gap="400">
          <NavigationTile
            icon="📋"
            title="Purchase Options"
            description="Manage subscription plans and bundles"
            onClick={() => navigate("/app/purchase-options")}
            disabled={!isSetupComplete}
            badge={stats.totalPlans > 0 ? stats.totalPlans : null}
          />

          <NavigationTile
            icon="👥"
            title="Purchase Contracts"
            description="View and manage subscription and bundle orders"
            onClick={() => navigate("/app/purchase-contracts")}
            disabled={!isSetupComplete}
            badge={stats.activeSubscriptions > 0 ? stats.activeSubscriptions : null}
            variant="secondary"
          />

          <NavigationTile
            icon="👥"
            title="Customer Management"
            description="View customers and their subscription history"
            onClick={() => navigate("/app/customers")}
            disabled={!isSetupComplete}
            badge={stats.totalCustomers > 0 ? stats.totalCustomers : null}
            variant="secondary"
          />

          <NavigationTile
            icon="⚙️"
            title="Settings"
            description="Configure app settings and preferences"
            onClick={() => navigate("/app/settings")}
            disabled={!isSetupComplete}
            variant="secondary"
          />
        </InlineGrid> */}
      </BlockStack>

      {/* Image Upload Modal for Portal Logo — DISABLED (simplified) */}
      {/* <ImageUploadModal
        open={logoUploadModalOpen}
        onClose={() => setLogoUploadModalOpen(false)}
        onImageUploaded={(result) => {
          setUploadedLogo({ url: result.url, fileId: result.fileId });
          setLogoUploadModalOpen(false);

          // Save to database and sync to all locations (portal settings, metaobject, brand_settings)
          const formData = new FormData();
          formData.append("action", "saveBrandSettings");
          formData.append("logoUrl", result.url);
          formData.append("logoFileId", result.fileId || "");
          formData.append("primaryColor", primaryColor);
          formData.append("secondaryColor", secondaryColor);
          fetcher.submit(formData, { method: "post" });
        }}
        title="Upload Portal Logo"
      /> */}
    </Page>
  );
}