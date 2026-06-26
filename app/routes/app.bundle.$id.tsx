import React, { useState, useEffect, useMemo, useCallback } from "react";
import { BundlePricingCalculator } from "../utils/bundle-pricing-calculator";
import { json, redirect } from "@remix-run/node";
import {
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
  useNavigate,
} from "@remix-run/react";
import { authenticate } from "../shopify.server";
import {
  Card,
  Button,
  InlineStack,
  Page,
  Text,
  TextField,
  BlockStack,
  Box,
  RadioButton,
  Modal,
  Select,
  InlineGrid,
  IndexTable,
  ButtonGroup,
  Banner,
  Checkbox,
  Badge,
  Icon,
  Spinner,
} from "@shopify/polaris";
import { DeleteIcon, DragHandleIcon } from "@shopify/polaris-icons";
import { useAppBridge } from "@shopify/app-bridge-react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { eq, and, inArray } from "drizzle-orm";
import { db } from "../db.server";
import {
  bundleTable,
  bundleProductTable,
  bundlePlanOptionTable,
  settingsTable,
  shopLandingPagesTable,
  landingTemplatesTable,
} from "../../drizzle/schema";
import {
  getBundle,
  createBundleVariantMetafieldJson,
  mergePurchaseOptionWithExistingMetafield,
  removeBundleFromMetafield,
  createBundleSellingPlanGroup,
  getNextBundleOptionCode,
  getNextBundleCode,
  setBundleActive,
  softDeleteBundle,
} from "../models/Bundle.server";
import { resolveEffectivePlanShipping } from "../models/Subscribe.server";
import { enrichRatesWithPersistedVariants } from "../services/custom-checkout/shipping.server";
import { deriveCountriesFromShippingSync } from "../components/settings/shipping-countries";
import {
  associateProductsWithSellingPlanGroup,
  deleteSellingPlanGroup,
} from "../services/subscription.server";
import {
  syncBundleToMetaobject,
  removeBundleMetaobject,
  getBundleMetaobject,
} from "../services/bundle-metaobject.server";
import { PlanOptionModal } from "../components/PlanOptionModal";
import { PlanShippingSection } from "../components/subscribe/PlanShippingSection";
import type { PlanOptionData } from "../types/plan-option";

// ========== LOADER ==========
export async function loader({ request, params }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  // Get shop currency
  const shopQuery = `
    query getShop {
      shop {
        currencyCode
        myshopifyDomain
      }
    }
  `;

  // Parallelize shop query + bundle fetch (independent)
  const isNew = params.id === "new";
  const [shopResponse, bundle, [shopSettings]] = await Promise.all([
    admin.graphql(shopQuery),
    isNew ? Promise.resolve(null) : getBundle(Number(params.id), shop),
    db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1),
  ]);

  const shopData = await shopResponse.json();
  const shopCurrency = shopData.data.shop.currencyCode;
  const shopDomain = shopData.data.shop.myshopifyDomain;

  // Extract order timing settings for PlanOptionModal preview
  const timingConfigs = (shopSettings?.timing_configs as any) || {
    time_to_delivery: { measure: 7, unit: "days" },
    payg_reminder: { measure: 1, unit: "days" },
    reminder_interval: { measure: 24, unit: "hours" },
  };
  const orderSettings = {
    time_to_delivery: timingConfigs.time_to_delivery || { measure: 7, unit: "days" },
    payg_reminder: timingConfigs.payg_reminder || { measure: 1, unit: "days" },
    reminder_interval: timingConfigs.reminder_interval || { measure: 24, unit: "hours" },
    batch_mode: shopSettings?.order_placement_mode || "individual",
    batch_time: shopSettings?.order_placement_time || "09:00:00",
    batch_timezone: shopSettings?.order_placement_timezone || "Asia/Kolkata",
  };

  // Shop-level shipping config (default_mode + static_rates + per-country restrictions).
  // Normalise legacy flat-by-country shape the same way settings/subscribe do.
  const shopShippingConfig = (() => {
    const raw = (shopSettings?.shipping_rules ?? {}) as Record<string, any>;
    const isLegacyFlat =
      !("default_mode" in raw) &&
      !("static_rates" in raw) &&
      !("countries" in raw);
    const countries = isLegacyFlat ? raw : (raw.countries ?? {});
    return {
      default_mode: (raw.default_mode ?? "static") as "sync" | "static" | "free",
      static_rates: Array.isArray(raw.static_rates) ? raw.static_rates : [],
      countries,
    };
  })();

  // Countries (with provinces) for the plan-level condition-override picker — the same
  // market-filtered list the settings static-rate editor uses.
  const shopCountries = deriveCountriesFromShippingSync(shopSettings?.shipping_sync);

  if (isNew) {
    return json({
      title: "",
      internal_title: "",
      bundle_type: "fixed",
      shipping_override: null,
      shipping_rate: "",
      is_subscription: false,
      options: [],
      products: [],
      active: true,
      show_on_pdp: true,
      is_flash_sale_bundle: false,
      isFlashSaleLocked: false,
      id: undefined,
      shipping_type: null,
      shipping_static_overrides: null,
      shopCurrency,
      shopDomain,
      orderSettings,
      shopShippingConfig,
      shopCountries,
    });
  }

  if (!bundle) throw new Response("Bundle not found", { status: 404 });

  // Fetch Shopify variant data for existing products
  let enrichedProducts = bundle.products || [];

  if (bundle.products && bundle.products.length > 0) {
    try {
      const variantIds = bundle.products.map(p => p.productVariantId);

      if (variantIds.length > 0) {
        const variantQuery = `
          query getVariants($ids: [ID!]!) {
            nodes(ids: $ids) {
              ... on ProductVariant {
                id
                title
                price
                sku
                product {
                  id
                  title
                  handle
                  images(first: 1) {
                    nodes {
                      url
                      altText
                    }
                  }
                }
              }
            }
          }
        `;

        const variantResponse = await admin.graphql(variantQuery, {
          variables: { ids: variantIds }
        });
        const variantData = await variantResponse.json();

        const validNodes = variantData.data.nodes.filter(Boolean);
        const validVariantIds = new Set(validNodes.map((v: any) => v.id));

        // Auto-heal: detect and remove deleted variants
        const deletedVariantIds = variantIds.filter((id: string) => !validVariantIds.has(id));
        if (deletedVariantIds.length > 0) {
          db.delete(bundleProductTable)
            .where(and(
              eq(bundleProductTable.bundleId, Number(params.id)),
              inArray(bundleProductTable.productVariantId, deletedVariantIds)
            ))
            .catch(() => {});
        }

        // Filter out deleted variants and enrich with fresh Shopify data
        enrichedProducts = bundle.products
          .filter(bundleProduct => validVariantIds.has(bundleProduct.productVariantId))
          .map(bundleProduct => {
            const shopifyVariant = validNodes.find(
              (v: any) => v.id === bundleProduct.productVariantId
            );

            return {
              ...bundleProduct,
              productTitle: shopifyVariant.product.title,
              variantTitle: shopifyVariant.title === 'Default Title' ? shopifyVariant.product.title : shopifyVariant.title,
              variantPrice: shopifyVariant.price,
              variantSku: shopifyVariant.sku || '',
              productImage: shopifyVariant.product.images.nodes[0]?.url || '',
              productAlt: shopifyVariant.product.images.nodes[0]?.altText || '',
              productId: shopifyVariant.product.id,
              productHandle: shopifyVariant.product.handle,
            };
          });
      }
    } catch (error) {
      // ignore
    }
  }

  // Flash-sale lock check: is this bundle currently referenced by an active
  // flash-sale landing page? If yes, the toggle is read-only (can't uncheck).
  // User-facing rule: "one-way after first save; unlock only when referencing
  // flash-sale landing page is deactivated".
  let isFlashSaleLocked = false;
  if (bundle.bundle_code != null && (bundle as any).is_flash_sale_bundle) {
    try {
      const activeFlashLandings = await db
        .select({ custom_settings: shopLandingPagesTable.custom_settings })
        .from(shopLandingPagesTable)
        .innerJoin(
          landingTemplatesTable,
          eq(shopLandingPagesTable.template_id, landingTemplatesTable.id),
        )
        .where(
          and(
            eq(shopLandingPagesTable.shop, shop),
            eq(shopLandingPagesTable.is_active, true),
            eq(landingTemplatesTable.template_key, "flash-sale"),
          ),
        );
      for (const row of activeFlashLandings) {
        // Flash-sale settings store windows as `windows.items[]`, not a bare
        // array — see app.landing-pages.customize.$id_.flash-sale.$saleId.tsx
        // (validator reads `incoming.windows.items`, UI sets `windows.items`).
        const windowItems = (row.custom_settings as any)?.windows?.items ?? [];
        if (Array.isArray(windowItems) && windowItems.some((w: any) => Number(w?.bundle_code) === Number(bundle.bundle_code))) {
          isFlashSaleLocked = true;
          break;
        }
      }
    } catch (e) {
      console.warn("[bundle loader] flash-sale-lock check failed:", e);
    }
  }

  return json({
    ...bundle,
    is_flash_sale_bundle: (bundle as any).is_flash_sale_bundle ?? false,
    isFlashSaleLocked,
    products: enrichedProducts,
    is_subscription: bundle.options && bundle.options.length > 0,
    shipping_type: (bundle as any).shipping_type ?? null,
    shipping_static_overrides: (bundle as any).shipping_static_overrides ?? null,
    shopCurrency,
    shopDomain,
    orderSettings,
    shopShippingConfig,
    shopCountries,
  });
}

const MAX_VARIANTS_PER_PLAN = 120;

// ========== ACTION ==========
export async function action({ request, params }) {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  const formData = await request.formData();
  const rawData = Object.fromEntries(formData);

  // Handle PAUSE/RESUME
  if (rawData.action === "pause" || rawData.action === "resume") {
    const result = await setBundleActive(Number(params.id), shop, admin, rawData.action === "resume");
    return json(result);
  }

  // Handle DELETE
  if (rawData.action === "delete") {
    const result = await softDeleteBundle(Number(params.id), shop, admin);
    if (!result.success) return json(result);
    return json({ ...result, navigateTo: "/app/bundles" });
  }

  // HANDLE SAVE
  const { batchGetVariantMetafields, batchUpdateVariantMetafields } = await import("../models/Subscribe.server");

  const submittedProducts = JSON.parse(rawData.products || "[]");
  const submittedOptions = JSON.parse(rawData.options || "[]");
  const isSubscription = rawData.is_subscription === "true";

  if (submittedProducts.length > MAX_VARIANTS_PER_PLAN) {
    return json({ success: false, error: `Maximum ${MAX_VARIANTS_PER_PLAN} product variants allowed per bundle. You have ${submittedProducts.length}. Please remove some variants and try again.` }, { status: 400 });
  }

  // Bundle-level shipping fields: null (inherit) or explicit mode string; overrides blob
  const rawShippingType = rawData.shipping_type;
  const shippingType =
    rawShippingType === "sync" || rawShippingType === "static" || rawShippingType === "free"
      ? rawShippingType
      : null;
  let shippingStaticOverrides: any = null;
  if (rawData.shipping_static_overrides) {
    try {
      const parsed = JSON.parse(rawData.shipping_static_overrides);
      if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
        shippingStaticOverrides = parsed;
      }
    } catch {
      // Leave null on bad payload rather than failing the whole save.
    }
  }

  // Build bundle_config based on bundle_type
  let bundleConfig = null;

  if (rawData.bundle_type === "fixed") {
    const pricingType = rawData.fixed_pricing_type || "static";

    bundleConfig = {
      pricing_type: pricingType,
      // Only save relevant fields based on pricing_type
      static_price: pricingType === "static" ? (rawData.fixed_static_price || null) : null,
      percentage_off: pricingType === "percentage_off" ? (rawData.fixed_percentage_off || null) : null,
      buy_products: pricingType === "buy_x_get_y" ? JSON.parse(rawData.fixed_buy_products || "[]") : [],
      free_products: pricingType === "buy_x_get_y" ? JSON.parse(rawData.fixed_free_products || "[]") : [],
    };
  } else if (rawData.bundle_type === "mix_and_match") {
    const pricingType = rawData.byb_pricing_type || "sum_of_products";

    bundleConfig = {
      min_products: parseInt(rawData.byb_min_products) || 1,
      max_products: parseInt(rawData.byb_max_products) || 10,
      pricing_type: pricingType,
      static_price: pricingType === "static" ? (rawData.byb_static_price || null) : null,
      percentage_off: pricingType === "percentage_off" ? (rawData.byb_percentage_off || null) : null,
      tiers: pricingType === "tiered" ? JSON.parse(rawData.byb_tiers || "[]") : null,
    };
  }
  // Add other bundle types later: tiered, etc.

  console.log("[BUNDLE-SAVE]", {
    id: params.id,
    bundle_type: rawData.bundle_type,
    byb_pricing_type: rawData.byb_pricing_type,
    raw_byb_tiers: rawData.byb_tiers,                 // exact submitted string
    bundleConfig_tiers: (bundleConfig as any)?.tiers, // what we're about to persist
  });

  let bundle;

  // Helpers to build row payloads from form data
  const buildBundleProductRow = (product: any, serialNumber: number) => {
    return {
      bundleId: bundle.id,
      shop,
      productId: product.productId,
      variantId: product.variantId,
      productHandle: product.productHandle,
      productVariantId: product.productVariantId,
      serialNumber,
      quantity: product.quantity || 1,
      required: product.required ?? true,
      group: product.group || null,
      display_only: product.display_only === true,
    };
  };

  const buildBundleOptionRow = (opt: any, optionCode: number) => {
    const prepaidEnabled = opt.subtype_prepaid ?? opt.subtype_config?.prepaid ?? true;
    const payAsYouGoEnabled = opt.subtype_pay_as_you_go ?? opt.subtype_config?.pay_as_you_go ?? false;
    return {
      bundleId: bundle.id,
      shop,
      title: opt.title,
      optionCode,
      planFreq: opt.planFreq || null,
      planDuration: opt.planDuration || null,
      discount: opt.discount || null,
      plan_type: opt.plan_type ?? false,
      subtype: prepaidEnabled && payAsYouGoEnabled ? 'both' : prepaidEnabled ? 'prepaid' : payAsYouGoEnabled ? 'pay_as_you_go' : 'prepaid',
      subtype_config: {
        prepaid: prepaidEnabled,
        pay_as_you_go: payAsYouGoEnabled,
        min_duration: opt.minDeliveries || 2,
        max_duration: opt.maxDeliveries || 12,
      },
      mix_match_config: opt.mix_match_config || null,
      tag: opt.tag || null,
      freebies: opt.freebies || null,
      image: opt.image || null,
    };
  };

  // CREATE OR UPDATE BUNDLE
  if (params.id === "new") {
    // Get next bundle code for this shop
    const bundleCode = await getNextBundleCode(shop);

    const bundleData = {
      shop,
      title: rawData.title,
      internal_title: rawData.internal_title,
      bundle_type: rawData.bundle_type,
      bundle_config: bundleConfig,
      active: rawData.active === "true",
      show_on_pdp: rawData.show_on_pdp === "true",
      is_flash_sale_bundle: rawData.is_flash_sale_bundle === "true",
      bundle_code: bundleCode,
      shipping_type: shippingType,
      shipping_static_overrides: shippingStaticOverrides,
    };

    const [created] = await db.insert(bundleTable).values(bundleData).returning();
    bundle = created;

    // NEW bundle: all submitted products + options are inserts
    if (submittedProducts.length > 0) {
      const productInsertValues = submittedProducts.map((p: any, i: number) => buildBundleProductRow(p, i + 1));
      await db.insert(bundleProductTable).values(productInsertValues);
    }

    if (isSubscription && submittedOptions.length > 0) {
      let nextCode = await getNextBundleOptionCode(shop);
      const usedCodes = new Set<number>();
      const optionInsertValues = submittedOptions.map((opt: any) => {
        while (usedCodes.has(nextCode)) nextCode++;
        const code = nextCode++;
        usedCodes.add(code);
        return buildBundleOptionRow(opt, code);
      });
      await db.insert(bundlePlanOptionTable).values(optionInsertValues);
    }
  } else {
    // Fetch existing bundle to check if bundle_code exists
    const [existingBundle] = await db
      .select()
      .from(bundleTable)
      .where(eq(bundleTable.id, Number(params.id)))
      .limit(1);

    // Generate bundle_code if it doesn't exist
    let bundleCodeToSet = existingBundle?.bundle_code;
    if (!bundleCodeToSet) {
      bundleCodeToSet = await getNextBundleCode(shop);
    }

    // Update bundle
    const bundleData = {
      shop,
      title: rawData.title,
      internal_title: rawData.internal_title,
      bundle_type: rawData.bundle_type,
      bundle_config: bundleConfig,
      active: rawData.active === "true",
      show_on_pdp: rawData.show_on_pdp === "true",
      is_flash_sale_bundle: rawData.is_flash_sale_bundle === "true",
      bundle_code: bundleCodeToSet,
      shipping_type: shippingType,
      shipping_static_overrides: shippingStaticOverrides,
    };

    const [updated] = await db
      .update(bundleTable)
      .set(bundleData)
      .where(eq(bundleTable.id, Number(params.id)))
      .returning();
    bundle = updated;

    // Get existing products and options
    const [existingProducts, existingOptions] = await Promise.all([
      db.select().from(bundleProductTable).where(eq(bundleProductTable.bundleId, bundle.id)),
      db.select().from(bundlePlanOptionTable).where(eq(bundlePlanOptionTable.bundleId, bundle.id)),
    ]);

    // ===== OPTIONS DIFF (by primary key id) =====
    const existingOptionsById = new Map(existingOptions.map(o => [o.id, o]));
    const submittedOptionIds = new Set(
      submittedOptions.filter((o: any) => o.id != null).map((o: any) => Number(o.id))
    );

    const optionsToInsert = submittedOptions.filter((o: any) => o.id == null);
    const optionsToUpdate = submittedOptions.filter((o: any) => o.id != null && existingOptionsById.has(Number(o.id)));
    // If bundle switched from subscription to one-time, all existing options are toDelete
    const optionsToDelete = !isSubscription
      ? existingOptions
      : existingOptions.filter(o => !submittedOptionIds.has(o.id));

    // ===== PRODUCTS DIFF (by productVariantId) =====
    const submittedVariantIds = new Set(submittedProducts.map((p: any) => p.productVariantId));
    const existingProductByVariant = new Map(existingProducts.map(p => [p.productVariantId, p]));
    const productsToInsert = submittedProducts.filter((p: any) => !existingProductByVariant.has(p.productVariantId));
    const productsToUpdate = submittedProducts.filter((p: any) => existingProductByVariant.has(p.productVariantId));
    const productsToDelete = existingProducts.filter(p => !submittedVariantIds.has(p.productVariantId));

    // ===== Cleanup Shopify-side state for removed products =====
    if (productsToDelete.length > 0) {
      const { batchGetVariantMetafields, batchUpdateVariantMetafields } = await import("../models/Subscribe.server");
      const { removeVariantPurchaseOption } = await import("../utils/shopify-metaobject.server");

      let metaobjectId = null;
      try {
        const bundleMetaobject = await getBundleMetaobject(admin, shop, existingBundle?.bundle_code);
        metaobjectId = bundleMetaobject?._metaobject_id;
      } catch {
        // ignore
      }

      const removedVariantIds = productsToDelete.map(p => p.productVariantId);
      const removedExistingMetafields = await batchGetVariantMetafields(admin, removedVariantIds);

      const removedUpdates: Array<{ variantId: string; plansConfig: any }> = [];
      for (const product of productsToDelete) {
        const existing = removedExistingMetafields.get(product.productVariantId) || null;
        const updatedMetafield = removeBundleFromMetafield(existing, existingBundle?.bundle_code);
        removedUpdates.push({ variantId: product.productVariantId, plansConfig: updatedMetafield || null });
      }
      if (removedUpdates.length > 0) {
        await batchUpdateVariantMetafields(admin, removedUpdates);
      }

      if (metaobjectId) {
        await Promise.all(
          productsToDelete.map(product =>
            removeVariantPurchaseOption(admin, product.productVariantId, metaobjectId).catch(() => {})
          )
        );
      }
    }

    // ===== Cleanup metaobjects for removed plan options =====
    if (optionsToDelete.length > 0) {
      const { deleteBundleOptionMetaobject } = await import("../services/bundle-metaobject.server");

      await Promise.all(
        optionsToDelete.map(option =>
          deleteBundleOptionMetaobject(admin, shop, existingBundle?.bundle_code, option.optionCode).catch(() => {})
        )
      );
    }

    // ===== DB DELETES (only the rows actually being removed) =====
    if (optionsToDelete.length > 0) {
      await db.delete(bundlePlanOptionTable).where(and(
        eq(bundlePlanOptionTable.bundleId, bundle.id),
        inArray(bundlePlanOptionTable.id, optionsToDelete.map(o => o.id)),
      ));
    }
    if (productsToDelete.length > 0) {
      await db.delete(bundleProductTable).where(and(
        eq(bundleProductTable.bundleId, bundle.id),
        inArray(bundleProductTable.id, productsToDelete.map(p => p.id)),
      ));
    }

    // ===== DB UPDATES for changed rows (id and optionCode never change) =====
    for (const opt of optionsToUpdate) {
      const row = buildBundleOptionRow(opt, Number(opt.optionCode));
      const { bundleId, shop: _shop, optionCode: _code, ...updateSet } = row;
      await db.update(bundlePlanOptionTable)
        .set(updateSet)
        .where(and(
          eq(bundlePlanOptionTable.id, Number(opt.id)),
          eq(bundlePlanOptionTable.bundleId, bundle.id),
        ));
    }

    for (let i = 0; i < productsToUpdate.length; i++) {
      const p = productsToUpdate[i];
      const row = buildBundleProductRow(p, i + 1);
      const { bundleId, shop: _shop, ...updateSet } = row;
      await db.update(bundleProductTable)
        .set(updateSet)
        .where(and(
          eq(bundleProductTable.productVariantId, p.productVariantId),
          eq(bundleProductTable.bundleId, bundle.id),
        ));
    }

    // ===== DB INSERTS for genuinely new rows =====
    if (isSubscription && optionsToInsert.length > 0) {
      const usedCodes = new Set<number>(
        optionsToUpdate.map((o: any) => Number(o.optionCode)).filter((c: number) => !Number.isNaN(c))
      );
      let nextCode = await getNextBundleOptionCode(shop);
      const optionInsertValues = optionsToInsert.map((opt: any) => {
        while (usedCodes.has(nextCode)) nextCode++;
        const code = nextCode++;
        usedCodes.add(code);
        return buildBundleOptionRow(opt, code);
      });
      await db.insert(bundlePlanOptionTable).values(optionInsertValues);
    }

    if (productsToInsert.length > 0) {
      const productInsertValues = productsToInsert.map((p: any, i: number) =>
        buildBundleProductRow(p, productsToUpdate.length + i + 1)
      );
      await db.insert(bundleProductTable).values(productInsertValues);
    }
  }

  // Query saved products for metaobject sync
  const products = await db
    .select()
    .from(bundleProductTable)
    .where(eq(bundleProductTable.bundleId, bundle.id));

  // Handle Selling Plan Group - Only for subscription bundles
  // If bundle was subscription but is now one-time, delete old selling plan group
  if (!isSubscription && bundle.shopify_selling_plan_group_id) {
    try {
      await deleteSellingPlanGroup(admin.graphql, bundle.shopify_selling_plan_group_id);
      await db.update(bundleTable)
        .set({ shopify_selling_plan_group_id: null })
        .where(eq(bundleTable.id, bundle.id));
    } catch {
      // ignore
    }
  }

  // Only create selling plan group for subscription bundles
  let sellingPlanResult: { success: boolean; sellingPlanGroupId?: string } | null = null;

  if (isSubscription) {
    // Delete existing selling plan group if updating (like subscribe.$id does)
    if (bundle.shopify_selling_plan_group_id && params.id !== "new") {
      try {
        await deleteSellingPlanGroup(admin.graphql, bundle.shopify_selling_plan_group_id);
      } catch {
        // Continue anyway - we'll create a new one
      }
    }

    sellingPlanResult = await createBundleSellingPlanGroup(
      admin.graphql,
      {
        id: bundle.id,
        title: bundle.title,
        internal_title: bundle.internal_title,
      }
    );

    if (sellingPlanResult.success) {
      await db.update(bundleTable)
        .set({ shopify_selling_plan_group_id: sellingPlanResult.sellingPlanGroupId })
        .where(eq(bundleTable.id, bundle.id))
        .returning();

      const variantIds = submittedProducts.map(p => p.productVariantId);
      await associateProductsWithSellingPlanGroup(
        admin.graphql,
        sellingPlanResult.sellingPlanGroupId,
        variantIds
      );
    }
  }

  // Fetch bundle with options for metafield sync
  const bundleWithOptions = await getBundle(bundle.id, shop);

  // Enrich products with Shopify variant data (prices, titles, images)
  let enrichedProductsForMetafield = bundleWithOptions.products || [];

  if (bundleWithOptions.products && bundleWithOptions.products.length > 0) {
    try {
      const variantIds = bundleWithOptions.products.map(p => p.productVariantId);

      const variantQuery = `
        query getVariants($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on ProductVariant {
              id
              title
              price
              sku
              product {
                id
                title
                handle
                images(first: 1) {
                  nodes {
                    url
                    altText
                  }
                }
              }
            }
          }
        }
      `;

      const variantResponse = await admin.graphql(variantQuery, {
        variables: { ids: variantIds }
      });
      const variantData = await variantResponse.json();

      const validNodesForMetafield = variantData.data.nodes.filter(Boolean);
      enrichedProductsForMetafield = bundleWithOptions.products.map(bundleProduct => {
        const shopifyVariant = validNodesForMetafield.find(
          v => v.id === bundleProduct.productVariantId
        );

        if (shopifyVariant) {
          return {
            ...bundleProduct,
            productTitle: shopifyVariant.product.title,
            variantTitle: shopifyVariant.title === 'Default Title' ? shopifyVariant.product.title : shopifyVariant.title,
            variantPrice: shopifyVariant.price,
            variantSku: shopifyVariant.sku || '',
            productImage: shopifyVariant.product.images.nodes[0]?.url || '',
            productAlt: shopifyVariant.product.images.nodes[0]?.altText || '',
            productId: shopifyVariant.product.id,
            productHandle: shopifyVariant.product.handle,
          };
        }

        return bundleProduct;
      });

    } catch (error) {
      // ignore
    }
  }

  // Sync metafields for all products (batch: 1 fetch + 1 update instead of 2N)
  const syncVariantIds = submittedProducts.map((p: any) => p.productVariantId);
  const syncExistingMetafields = await batchGetVariantMetafields(admin, syncVariantIds);

  const syncUpdates: Array<{ variantId: string; plansConfig: any }> = [];
  for (const product of submittedProducts) {
    const bundleMetafieldData = createBundleVariantMetafieldJson(
      bundleWithOptions,
      enrichedProductsForMetafield,
      bundleWithOptions.options || [],
      product.productVariantId
    );
    if (!bundleMetafieldData) continue;

    const existing = syncExistingMetafields.get(product.productVariantId) || null;
    const mergedMetafield = mergePurchaseOptionWithExistingMetafield(
      "Bundle",
      bundleMetafieldData.bundleData,
      existing,
      bundle.bundle_code
    );
    syncUpdates.push({ variantId: product.productVariantId, plansConfig: mergedMetafield });
  }
  if (syncUpdates.length > 0) {
    await batchUpdateVariantMetafields(admin, syncUpdates);
  }

  // Sync to metaobject for theme blocks (3-way sync: DB → Metafield + Metaobject)
  if (bundle.bundle_code) {
    try {
      // Shipping config comes from the shop-level cache (settings.shipping_sync)
      // + shop config (settings.shipping_rules), merged with bundle-level
      // overrides. resolveEffectivePlanShipping is the single source of truth.
      const [shopSettingsRow] = await db
        .select()
        .from(settingsTable)
        .where(eq(settingsTable.shop, shop))
        .limit(1);
      const shopShipping = (shopSettingsRow?.shipping_sync as any) ?? null;
      const shopShippingRules = (shopSettingsRow?.shipping_rules as any) ?? {};

      const {
        mode: effectiveShippingMode,
        countries: shippingCountries,
        staticRates: effectiveStaticRates,
      } = resolveEffectivePlanShipping(bundle as any, shopShippingRules, shopShipping);

      // Persisted per-member custom-checkout dummy variant lives on bundleProductTable (DB), not in
      // the editor form. Map it back by productVariantId so a plain save doesn't null the members'
      // dummy_variant_id in the metaobject (only re-Adapt would otherwise restore them).
      const persistedMemberDummyByVariant = new Map<string, string | null>(
        (bundleWithOptions.products || []).map((p: any) => [p.productVariantId, p.dummy_variant_id ?? null]),
      );

      const bundleForMetaobject = {
        id: bundle.id,
        title: bundle.title,
        internal_title: bundle.internal_title,
        bundle_type: bundle.bundle_type,
        bundle_code: bundle.bundle_code,
        bundle_config: bundleConfig,
        active: bundle.active,
        show_on_pdp: bundle.show_on_pdp,
        is_flash_sale_bundle: (bundle as any).is_flash_sale_bundle === true,
        shopify_selling_plan_group_id: sellingPlanResult?.sellingPlanGroupId || bundle.shopify_selling_plan_group_id,
        shipping_type: effectiveShippingMode,
        shipping_countries: shippingCountries,
        // Preserve the custom-checkout shipping variantId per rate (shared helper) so a
        // plain bundle save doesn't wipe it out of the metaobject's shipping_static_rates.
        shipping_static_rates: enrichRatesWithPersistedVariants(effectiveStaticRates, (bundle as any).dummy_shipping_variants),
        // Preserve the custom-checkout adapter state (built via the adapt route) so a plain
        // bundle save doesn't wipe it from the metaobject's bundle_config.
        dummy_product_id: (bundleWithOptions as any).dummy_product_id ?? null,
        dummy_discount: (bundleWithOptions as any).dummy_discount ?? null,
        custom_checkout_active: (bundleWithOptions as any).custom_checkout_active ?? true,
        products: submittedProducts.map(p => ({
          productId: p.productId,
          productVariantId: p.productVariantId,
          quantity: p.quantity || 1,
          required: p.required ?? true,
          group: p.group || null,
          display_only: p.display_only === true,
          // Re-attach the persisted adapter dummy variant (form doesn't carry it) so the
          // metaobject products_json keeps member dummies on every save, not just on Adapt.
          dummy_variant_id: persistedMemberDummyByVariant.get(p.productVariantId) ?? null,
        })),
        options: (bundleWithOptions.options || []).map(opt => ({
          optionCode: opt.optionCode,
          title: opt.title,
          planFreq: opt.planFreq,
          planDuration: opt.planDuration,
          discount: opt.discount,
          plan_type: opt.plan_type,
          subtype: opt.subtype,
          subtype_config: opt.subtype_config,
          mix_match_config: opt.mix_match_config,
          // New fields for nested metaobjects
          tag: opt.tag || null,
          freebies: opt.freebies || null,
          image: opt.image || null,
          // Preserve the per-option custom-checkout discount → bundle_config.option_discounts.
          dummy_discount: (opt as any).dummy_discount ?? null,
        })),
      };

      const metaobjectResult = await syncBundleToMetaobject(admin, shop, bundleForMetaobject);
      if (!metaobjectResult.success) {
        throw new Error(`Metaobject sync failed: ${metaobjectResult.error || "unknown error"}`);
      }
    } catch (error) {
      return json({
        success: false,
        error: `Save failed: ${error instanceof Error ? error.message : "Metaobject sync error"}`,
      });
    }
  }

  // For NEW bundles, use server-side redirect to prevent race condition
  // where user could save again before client-side navigation completes
  if (params.id === "new") {
    return redirect(`/app/bundle/${bundle.id}`);
  }

  return json({
    success: true,
    message: "Bundle updated successfully",
  });
}

// ========== REACT COMPONENT ==========

// === Deep-ish compare helper (shallow for primitives/arrays/objects) ===
function shallowEqual(obj1, obj2) {
  if (obj1 === obj2) return true;
  if (
    typeof obj1 !== "object" ||
    typeof obj2 !== "object" ||
    obj1 == null ||
    obj2 == null
  )
    return false;
  const keys1 = Object.keys(obj1);
  const keys2 = Object.keys(obj2);
  if (keys1.length !== keys2.length) return false;
  for (const k of keys1) {
    if (Array.isArray(obj1[k]) && Array.isArray(obj2[k])) {
      if (obj1[k].length !== obj2[k].length) return false;
      for (let i = 0; i < obj1[k].length; i++) {
        if (typeof obj1[k][i] === "object") {
          if (!shallowEqual(obj1[k][i], obj2[k][i])) return false;
        } else {
          if (obj1[k][i] !== obj2[k][i]) return false;
        }
      }
    } else if (typeof obj1[k] === "object" && typeof obj2[k] === "object") {
      if (!shallowEqual(obj1[k], obj2[k])) return false;
    } else if (obj1[k] !== obj2[k]) return false;
  }
  return true;
}

// --- Shared inline styles ---
const CELL_STYLE = { padding: '12px 16px', borderBottom: '1px solid #e3e3e3' } as const;
const LOADING_OVERLAY_STYLE = {
  position: "fixed" as const, top: 0, left: 0, right: 0, bottom: 0,
  backgroundColor: "rgba(255, 255, 255, 0.7)", zIndex: 9999,
  display: "flex", alignItems: "center", justifyContent: "center", cursor: "wait" as const,
};
const LOADING_BOX_STYLE = {
  padding: "20px 40px", backgroundColor: "white", borderRadius: "8px",
  boxShadow: "0 2px 10px rgba(0,0,0,0.1)", display: "flex",
  alignItems: "center", gap: "12px",
};
const PRODUCT_IMAGE_STYLE = { width: 40, height: 40, objectFit: "cover" as const, borderRadius: 4 };
const CARD_IMAGE_STYLE = { width: 48, height: 48, borderRadius: 4, objectFit: 'cover' as const, flexShrink: 0 };

// Shared product card list for pricing configuration tabs
const ProductCardList = React.memo(({ products, shopCurrency, discountedPrices }: { products: any[]; shopCurrency: string; discountedPrices?: Record<string, number> }) => (
  <BlockStack gap="200">
    {products.map((product, idx) => {
      const vid = product.productVariantId;
      const origPrice = parseFloat(product.variantPrice) || 0;
      const discPrice = discountedPrices?.[vid];
      const hasDiscount = discPrice != null && Math.abs(discPrice - origPrice) > 0.01;
      return (
        <Box key={vid || idx} padding="300" background="bg-surface-secondary" borderRadius="200">
          <InlineStack gap="300" blockAlign="start">
            {product.productImage && (
              <img src={product.productImage} alt={product.productTitle || ""} style={CARD_IMAGE_STYLE} />
            )}
            <BlockStack gap="100">
              <Text variant="bodyMd" fontWeight="medium">{product.productTitle}</Text>
              <Text variant="bodySm" tone="subdued">{product.variantTitle}</Text>
              {hasDiscount ? (
                <InlineStack gap="200" blockAlign="center">
                  <Text variant="bodySm" tone="subdued"><s>{shopCurrency}{origPrice.toFixed(2)}</s></Text>
                  <Text variant="bodySm" fontWeight="semibold">{discPrice === 0 ? "FREE" : `${shopCurrency}${discPrice.toFixed(2)}`}</Text>
                  {origPrice > 0 && (
                    <Text variant="bodySm" tone="success" fontWeight="semibold">
                      {discPrice === 0 ? "100" : Math.round(((origPrice - discPrice) / origPrice) * 100)}% OFF
                    </Text>
                  )}
                </InlineStack>
              ) : (
                <Text variant="bodySm" fontWeight="semibold">{shopCurrency}{product.variantPrice}</Text>
              )}
            </BlockStack>
          </InlineStack>
        </Box>
      );
    })}
  </BlockStack>
));

// Selectable product card list for BYB pricing simulation
const SimProductCardList = React.memo(({
  products, shopCurrency, simProducts, simPrices, onToggle, onQuantityChange
}: {
  products: any[];
  shopCurrency: string;
  simProducts: Record<string, number>;
  simPrices: Record<string, number>;
  onToggle: (variantId: string) => void;
  onQuantityChange: (variantId: string, qty: number) => void;
}) => (
  <BlockStack gap="200">
    {products.map((product, idx) => {
      const variantId = product.productVariantId;
      const isSelected = (simProducts[variantId] || 0) > 0;
      const qty = simProducts[variantId] || 1;
      const originalPrice = parseFloat(product.variantPrice) || 0;
      const discountedPrice = simPrices[variantId];
      const hasDiscount = isSelected && discountedPrice !== undefined && Math.abs(discountedPrice - originalPrice) > 0.01;
      return (
        <Box key={variantId || idx} padding="300"
          background={isSelected ? "bg-surface-success-subdued" : "bg-surface-secondary"}
          borderRadius="200">
          <InlineStack gap="300" blockAlign="center">
            <Checkbox checked={isSelected} onChange={() => onToggle(variantId)} label="" labelHidden />
            {product.productImage && (
              <img src={product.productImage} alt={product.productTitle || ""} style={CARD_IMAGE_STYLE} />
            )}
            <BlockStack gap="100">
              <Text variant="bodyMd" fontWeight="medium">{product.productTitle}</Text>
              <Text variant="bodySm" tone="subdued">{product.variantTitle}</Text>
              {hasDiscount ? (() => {
                const pctOff = originalPrice > 0 ? ((originalPrice - discountedPrice) / originalPrice * 100).toFixed(0) : '0';
                return (
                  <InlineStack gap="200" blockAlign="center">
                    <Text variant="bodySm" tone="subdued">
                      <span style={{ textDecoration: "line-through" }}>{shopCurrency}{originalPrice.toFixed(2)}</span>
                    </Text>
                    <Text variant="bodySm" fontWeight="semibold" tone="success">
                      {shopCurrency}{discountedPrice.toFixed(2)}
                    </Text>
                    <Text variant="bodySm" tone="success">
                      ({pctOff}% off)
                    </Text>
                  </InlineStack>
                );
              })() : (
                <Text variant="bodySm" fontWeight="semibold">{shopCurrency}{product.variantPrice}</Text>
              )}
            </BlockStack>
            {isSelected && (
              <div style={{ width: 70, marginLeft: "auto" }}>
                <TextField
                  label="Qty"
                  type="number"
                  min={1}
                  value={String(qty)}
                  onChange={v => onQuantityChange(variantId, Math.max(1, parseInt(v) || 1))}
                  autoComplete="off"
                  labelHidden
                />
              </div>
            )}
          </InlineStack>
        </Box>
      );
    })}
  </BlockStack>
));

// Compact tier row for tiered pricing configuration
const TierRow = React.memo(({ tier, index, onUpdate, onRemove }: {
  tier: any;
  index: number;
  onUpdate: (index: number, tier: any) => void;
  onRemove: (index: number) => void;
}) => {
  return (
    <Box padding="200" background="bg-surface-secondary" borderRadius="200">
      <InlineStack gap="200" blockAlign="end" wrap={false}>
        <div style={{ flex: 1 }}>
          <TextField
            label="Min Products"
            type="text"
            value={tier.min_quantity?.toString() || ""}
            onChange={v => {
              if (v !== "" && !/^\d+$/.test(v)) return;
              onUpdate(index, { ...tier, min_quantity: v });
            }}
            autoComplete="off"
            placeholder="1"
            labelHidden={index > 0}
          />
        </div>
        <div style={{ flex: 1 }}>
          <TextField
            label="Discount %"
            type="number"
            min={0}
            max={100}
            value={tier.discount_value?.toString() || ""}
            onChange={v => {
              if (v !== "") {
                const numValue = parseFloat(v);
                if (isNaN(numValue) || numValue < 0 || numValue > 100) return;
              }
              onUpdate(index, { ...tier, discount_value: v, discount_type: "percentage" });
            }}
            suffix="%"
            autoComplete="off"
            placeholder="0"
            labelHidden={index > 0}
          />
        </div>
        <Button tone="critical" variant="plain" onClick={() => onRemove(index)}>
          Remove
        </Button>
      </InlineStack>
    </Box>
  );
});

function formatDiscount(discount: any, currency: string): string {
  if (!discount) return "—";
  if (discount.type === "percentage") return `${discount.value}%`;
  if (discount.type === "amount") return `${currency}${discount.value}`;
  return "—";
}

// --- Sortable Row Component for Drag and Drop ---
const BundleSortableRow = React.memo(function BundleSortableRow({ id, idx, opt, children }: { id: string; idx: number; opt: any; children: React.ReactNode }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    backgroundColor: isDragging ? '#f4f6f8' : undefined,
  };

  return (
    <tr ref={setNodeRef} style={style}>
      <td style={CELL_STYLE}>
        <button
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          style={{
            cursor: 'grab',
            background: 'none',
            border: 'none',
            padding: '4px',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Icon source={DragHandleIcon} tone="base" />
        </button>
      </td>
      <td style={CELL_STYLE}>{opt.title}</td>
      {children}
    </tr>
  );
});

// --- Bundle Plan Options Table (memoized) ---
interface BundlePlanOptionsTableProps {
  options: any[];
  onReorder: (reordered: any[]) => void;
  onAdd: () => void;
  onEdit: (idx: number) => void;
  onRemove: (idx: number) => void;
  shopCurrency: string;
}

const BundlePlanOptionsTable = React.memo(({
  options,
  onReorder,
  onAdd,
  onEdit,
  onRemove,
  shopCurrency,
}: BundlePlanOptionsTableProps) => {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = useCallback((event: any) => {
    const { active, over } = event;
    if (active.id !== over.id) {
      const oldIndex = options.findIndex((_, i) => String(i) === active.id);
      const newIndex = options.findIndex((_, i) => String(i) === over.id);
      onReorder(arrayMove(options, oldIndex, newIndex));
    }
  }, [options, onReorder]);

  return (
    <Card roundedAbove="sm">
      <BlockStack gap="300">
        <InlineStack align="space-between">
          <Text as="h2" variant="headingMd">Plan Options</Text>
          <Button primary onClick={onAdd}>Add Plan Option</Button>
        </InlineStack>

        {options.length === 0 ? (
          <Box paddingBlock="400">
            <Text as="p" tone="subdued" alignment="center">
              No plan options added yet. Add subscription plan options.
            </Text>
          </Box>
        ) : isMounted ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={options.map((_, i) => String(i))}
              strategy={verticalListSortingStrategy}
            >
              <IndexTable
                itemCount={options.length}
                headings={[
                  { title: "" },
                  { title: "Title" },
                  { title: "Frequency" },
                  { title: "Duration" },
                  { title: "Payment Types" },
                  { title: "Discount" },
                  { title: "Actions" },
                ]}
                selectable={false}
              >
                {options.map((opt, idx) => (
                  <BundleSortableRow key={idx} id={String(idx)} idx={idx} opt={opt}>
                    <td style={CELL_STYLE}>
                      {opt.planFreq?.value} {opt.planFreq?.unit}
                    </td>
                    <td style={CELL_STYLE}>
                      {(opt.plan_type === false && opt.planDuration) ? opt.planDuration : "Customer Choice"}
                    </td>
                    <td style={CELL_STYLE}>
                      {(() => {
                        const types: string[] = [];
                        if (opt.subtype_prepaid) types.push("Prepaid");
                        if (opt.subtype_pay_as_you_go) types.push("Pay as you go");
                        return types.length > 0 ? types.join(", ") : "—";
                      })()}
                    </td>
                    <td style={CELL_STYLE}>
                      {formatDiscount(opt.discount, shopCurrency)}
                    </td>
                    <td style={CELL_STYLE}>
                      <ButtonGroup>
                        <Button
                          variant="plain"
                          tone="primary"
                          onClick={() => onEdit(idx)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="plain"
                          tone="critical"
                          onClick={() => onRemove(idx)}
                        >
                          Remove
                        </Button>
                      </ButtonGroup>
                    </td>
                  </BundleSortableRow>
                ))}
              </IndexTable>
            </SortableContext>
          </DndContext>
        ) : (
          <div suppressHydrationWarning style={{ minHeight: '100px' }} />
        )}
      </BlockStack>
    </Card>
  );
});
BundlePlanOptionsTable.displayName = "BundlePlanOptionsTable";

export default function BundleForm() {
  const bundle = useLoaderData();
  const isDeleted = !!bundle?.deletedAt;
  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const navigate = useNavigate();
  const shopify = useAppBridge();

  const shopCurrency = bundle.shopCurrency || "USD";
  const isEditMode = Boolean(bundle.id);
  // True iff this bundle is currently referenced by an active flash-sale landing page.
  // Drives the "can't uncheck Flash Sale" behavior.
  const isFlashSaleLocked = Boolean(bundle.isFlashSaleLocked);
  const isSaving = navigation.state === "submitting" && navigation.formData?.get("action") !== "delete" && navigation.formData?.get("action") !== "pause" && navigation.formData?.get("action") !== "resume";
  const isDeleting = navigation.state === "submitting" && navigation.formData?.get("action") === "delete";

  // Initialize form state
  const initializeFormState = (data) => {
    // NOTE: Shipping overrides removed - Shopify manages all rates via delivery profiles
    // Always use "sync" mode - fetch and use Shopify's actual shipping rates

    // Extract bundle type-specific configuration from bundle_config
    const bundleConfig = data.bundle_config || {};
    const fixedConfig = data.bundle_type === "fixed" ? bundleConfig : {};
    const bybConfig = data.bundle_type === "mix_and_match" ? bundleConfig : {};

    return {
      title: data.title || "",
      internal_title: data.internal_title || "",
      bundle_type: data.bundle_type || "fixed",
      is_subscription: data.is_subscription || false,
      options: (data.options || []).map(opt => ({
        ...opt,
        subtype_prepaid: opt.subtype_prepaid ?? opt.subtype_config?.prepaid ?? true,
        subtype_pay_as_you_go: opt.subtype_pay_as_you_go ?? opt.subtype_config?.pay_as_you_go ?? false,
        minDeliveries: opt.subtype_config?.min_duration || 2,
        maxDeliveries: opt.subtype_config?.max_duration || 12,
      })),
      products: data.products || [],
      active: data.active !== false,
      show_on_pdp: data.show_on_pdp !== false,
      is_flash_sale_bundle: data.is_flash_sale_bundle === true,
      // Fixed bundle configuration (extracted from bundle_config)
      // pricing_type values: "static", "buy_x_get_y", "percentage_off"
      fixed_pricing_type: fixedConfig.pricing_type || "static",
      fixed_static_price: fixedConfig.static_price || "",
      fixed_percentage_off: fixedConfig.percentage_off || "",
      fixed_buy_products: fixedConfig.buy_products || [],
      fixed_free_products: fixedConfig.free_products || [],
      // Build your box configuration (extracted from bundle_config)
      byb_min_products: String(bybConfig.min_products || 1),
      byb_max_products: String(bybConfig.max_products || 10),
      byb_pricing_type: bybConfig.pricing_type || "sum_of_products",
      byb_static_price: bybConfig.static_price || "",
      byb_percentage_off: bybConfig.percentage_off || "",
      byb_tiers: bybConfig.tiers || [],
      // Bundle-level shipping override: null = inherit shop default, else explicit mode.
      shipping_type: data?.shipping_type ?? null,
      // Bundle-level static-rate price overrides: { [rateId]: { price } }
      shipping_static_overrides: data?.shipping_static_overrides ?? {},
    };
  };

  const initialState = useMemo(() => initializeFormState(bundle), []);
  const [formState, setFormState] = useState(initialState);
  const [cleanFormState, setCleanFormState] = useState(initialState);

  // BYB pricing simulation state — pre-select min_products items
  const [simProducts, setSimProducts] = useState<Record<string, number>>(() => {
    const minQty = Number(bundle.bundle_config?.min_products) || 1;
    const products = bundle.products || [];
    const initial: Record<string, number> = {};
    for (let i = 0; i < Math.min(minQty, products.length); i++) {
      if (products[i].productVariantId) {
        initial[products[i].productVariantId] = 1;
      }
    }
    return initial;
  });

  // Modal state
  const [modalState, setModalState] = useState({
    isOpen: false,
    type: null,
    title: '',
    message: '',
    onConfirm: null,
    confirmLabel: 'Confirm',
    tone: 'warning'
  });

  // Option modal state
  const [optionModalActive, setOptionModalActive] = useState(false);
  const [editingOptionIdx, setEditingOptionIdx] = useState<number | null>(null);

  // Handle form changes - memoized to prevent child re-renders
  const handleChange = useCallback((field, value) => {
    setFormState(prev => ({ ...prev, [field]: value }));
  }, []);

  // Calculate if there are changes
  const hasChanges = !shallowEqual(formState, cleanFormState);

  // Trigger save bar
  useEffect(() => {
    if (typeof shopify !== 'undefined' && shopify.saveBar) {
      if (hasChanges) {
        shopify.saveBar.show('plan-save-bar');
      } else {
        shopify.saveBar.hide('plan-save-bar');
      }
    }
  }, [hasChanges, shopify]);

  // Handle action data (pause/resume/delete responses)
  useEffect(() => {
    if (actionData?.success) {
      if (actionData.navigateTo) navigate(actionData.navigateTo);
      if (actionData.message) (window as any).shopify?.toast?.show(actionData.message);
    } else if (actionData?.error) {
      (window as any).shopify?.toast?.show(actionData.error, { isError: true });
    }
  }, [actionData, navigate]);


  const openModal = useCallback((type, title, message, onConfirm, confirmLabel = 'Confirm', tone = 'warning') => {
    setModalState({
      isOpen: true,
      type,
      title,
      message,
      onConfirm,
      confirmLabel,
      tone
    });
  }, []);

  const closeModal = useCallback(() => {
    setModalState({
      isOpen: false,
      type: null,
      title: '',
      message: '',
      onConfirm: null,
      confirmLabel: 'Confirm',
      tone: 'warning'
    });
  }, []);

  // Handle save
  const handleSaveBarSave = useCallback(() => {
    // Validation: Require title
    if (!formState.title.trim()) {
      openModal(
        "error",
        "Title Required",
        "Please enter a bundle title.",
        null,
        "OK"
      );
      return;
    }

    // Validation: Require at least one product
    if (formState.products.length === 0) {
      openModal(
        "error",
        "Products Required",
        "Please select at least one product for this bundle.",
        null,
        "OK"
      );
      return;
    }

    // Validation: Maximum variant limit
    if (formState.products.length > MAX_VARIANTS_PER_PLAN) {
      openModal(
        "error",
        "Too Many Variants",
        `Maximum ${MAX_VARIANTS_PER_PLAN} product variants allowed per bundle. You have ${formState.products.length}. Please remove some variants.`,
        null,
        "OK"
      );
      return;
    }

    // Validation: min/max products for BYOB
    if (formState.bundle_type === "mix_and_match") {
      const minP = Number(formState.byb_min_products) || 1;
      const maxP = Number(formState.byb_max_products) || 1;
      if (minP > maxP) {
        openModal("error", "Invalid Configuration", "Minimum products cannot exceed maximum products.", null, "OK");
        return;
      }
    }

    // Validation: Require at least one plan option for subscription bundles
    if (formState.is_subscription && formState.options.length === 0) {
      openModal(
        "error",
        "Plan Options Required",
        "Subscription bundles require at least one frequency plan option.",
        null,
        "OK"
      );
      return;
    }

    // Shipping-zone data for the metaobject comes from the shop-level cache
    // at save time (settings.shipping_sync), so the bundle editor no longer
    // gates save on a per-bundle fetch. Save discipline is handled by the
    // other form validations.

    const formData = new FormData();
    formData.append("action", "save");
    formData.append("title", formState.title);
    formData.append("internal_title", formState.internal_title);
    formData.append("bundle_type", formState.bundle_type);
    formData.append("active", formState.active.toString());
    formData.append("show_on_pdp", formState.show_on_pdp.toString());
    formData.append("is_flash_sale_bundle", formState.is_flash_sale_bundle.toString());
    formData.append("is_subscription", formState.is_subscription.toString());
    formData.append("products", JSON.stringify(formState.products));
    formData.append("options", JSON.stringify(formState.options));

    // Fixed bundle configuration
    formData.append("fixed_pricing_type", formState.fixed_pricing_type);
    formData.append("fixed_static_price", formState.fixed_static_price);
    formData.append("fixed_percentage_off", formState.fixed_percentage_off);
    formData.append("fixed_buy_products", JSON.stringify(formState.fixed_buy_products));
    formData.append("fixed_free_products", JSON.stringify(formState.fixed_free_products));

    // Build your box configuration
    formData.append("byb_min_products", formState.byb_min_products.toString());
    formData.append("byb_max_products", formState.byb_max_products.toString());
    formData.append("byb_pricing_type", formState.byb_pricing_type);
    formData.append("byb_static_price", formState.byb_static_price);
    formData.append("byb_percentage_off", formState.byb_percentage_off);
    formData.append("byb_tiers", JSON.stringify(formState.byb_tiers));

    // Bundle-level shipping override. Empty string = inherit shop default (null column).
    formData.append("shipping_type", formState.shipping_type ?? "");
    formData.append("shipping_static_overrides", JSON.stringify(formState.shipping_static_overrides ?? {}));

    submit(formData, { method: "post" });

    // Update clean state AFTER submit to prevent double-saves
    setCleanFormState({ ...formState });
  }, [formState, openModal, submit]);

  const handleSaveBarDiscard = useCallback(() => {
    setFormState(cleanFormState);
    shopify.saveBar.hide('plan-save-bar');
  }, [cleanFormState]);

  // Product Picker - Build initial selection with variants for pre-selection
  const buildInitialSelection = (products) => {
    const productGroups = {};

    products.forEach(product => {
      if (!productGroups[product.productId]) {
        productGroups[product.productId] = {
          id: product.productId,
          variants: []
        };
      }
      const variantId = product.variantId || product.productVariantId;
      if (variantId) {
        productGroups[product.productId].variants.push({
          id: variantId
        });
      }
    });

    return Object.values(productGroups);
  };

  const openProductPicker = useCallback(async () => {
    const initialSelection = buildInitialSelection(formState.products);

    const selected = await shopify.resourcePicker({
      type: "product",
      action: "select",
      multiple: true,
      selectionIds: initialSelection,
      filter: {
        variants: true,
        archived: false,
        draft: false,
      },
    });

    if (selected && selected.length > 0) {
      const newProducts = [];
      const currentlySelectedVariantIds = formState.products.map(p => p.variantId || p.productVariantId);

      // Process ALL variants from each product
      for (const product of selected) {
        if (product.variants && product.variants.length > 0) {
          for (const variant of product.variants) {
            // Check if variant is already in the list
            if (currentlySelectedVariantIds.includes(variant.id)) {
              continue;
            }

            newProducts.push({
              productId: product.id,
              productHandle: product.handle,
              productVariantId: variant.id,
              variantId: variant.id,
              productTitle: product.title,
              variantTitle: variant.title,
              variantPrice: variant.price,
              variantSku: variant.sku || '',
              productImage: product.images?.[0]?.originalSrc || '',
              productAlt: product.images?.[0]?.altText || '',
              quantity: 1,
              required: true,
              group: null,
              display_only: false,
            });
          }
        }
      }

      // Cap at MAX_VARIANTS_PER_PLAN
      const remaining = MAX_VARIANTS_PER_PLAN - formState.products.length;
      if (remaining <= 0) {
        openModal('error', 'Variant Limit Reached', `Maximum ${MAX_VARIANTS_PER_PLAN} variants per bundle. Please remove some variants before adding more.`, null, 'OK');
        return;
      }
      if (newProducts.length > remaining) {
        const dropped = newProducts.length - remaining;
        newProducts.splice(remaining);
        openModal('info', 'Some Variants Not Added', `Only ${remaining} of ${remaining + dropped} new variants were added to stay within the ${MAX_VARIANTS_PER_PLAN} variant limit.`, closeModal, 'OK', 'info');
      }

      if (newProducts.length > 0) {
        const updatedProducts = [...formState.products, ...newProducts];
        handleChange('products', updatedProducts);
      }
    }
  }, [formState.products, handleChange, openModal, closeModal]);

  const removeProduct = useCallback((index) => {
    const updatedProducts = formState.products.filter((_, i) => i !== index);

    setFormState(prev => ({
      ...prev,
      products: updatedProducts,
    }));

  }, [formState.products]);

  const updateProductQuantity = useCallback((index, value) => {
    setFormState(prev => {
      const updated = [...prev.products];
      const parsedQty = parseInt(value);
      updated[index] = {
        ...updated[index],
        quantity: isNaN(parsedQty) || parsedQty < 1 ? 1 : parsedQty
      };
      return { ...prev, products: updated };
    });
  }, []);

  const updateProductDisplayOnly = useCallback((index, value) => {
    setFormState(prev => {
      const updated = [...prev.products];
      updated[index] = { ...updated[index], display_only: value };
      return { ...prev, products: updated };
    });
  }, []);

  // Options Management
  const openOptionModal = useCallback(() => {
    setEditingOptionIdx(null);
    setOptionModalActive(true);
  }, []);

  const openEditOptionModal = useCallback((idx: number) => {
    setEditingOptionIdx(idx);
    setOptionModalActive(true);
  }, []);

  const handleCloseOptionModal = useCallback(() => {
    setOptionModalActive(false);
    setEditingOptionIdx(null);
  }, []);

  // Store PlanOptionData directly (same pattern as subscribe)
  const handleSaveOption = useCallback((optionData: PlanOptionData) => {
    setFormState(fs => {
      if (editingOptionIdx === null) {
        return { ...fs, options: [...fs.options, optionData] };
      } else {
        return {
          ...fs,
          options: fs.options.map((opt, idx) =>
            idx === editingOptionIdx
              ? { ...optionData, id: opt.id, optionCode: opt.optionCode }
              : opt
          ),
        };
      }
    });
  }, [editingOptionIdx]);

  const removeOption = useCallback((idx) => {
    handleChange('options', formState.options.filter((_, i) => i !== idx));
  }, [formState.options, handleChange]);

  // Products Table Component - Memoized to prevent focus loss
  const ProductsTable = useMemo(() => (
    <Card roundedAbove="sm">
      <BlockStack gap="300">
        <InlineStack align="space-between">
          <Text as="h2" variant="headingMd">Products</Text>
          <Button onClick={openProductPicker}>Add Products</Button>
        </InlineStack>

        {formState.products.length === 0 ? (
          <Box paddingBlock="400">
            <Text as="p" tone="subdued" alignment="center">
              No products added yet. Click "Add Products" to get started.
            </Text>
          </Box>
        ) : (
          <IndexTable
            itemCount={formState.products.length}
            headings={[
              { title: "Product" },
              { title: "Price" },
              { title: "Delivery Profile" },
              ...(formState.bundle_type === "fixed" ? [{ title: "Quantity" }] : []),
              { title: "Display only" },
              { title: "Actions" },
            ]}
            selectable={false}
          >
            {formState.products.map((product, index) => (
              <IndexTable.Row key={index} id={index.toString()} position={index}>
                <IndexTable.Cell>
                  <InlineStack gap="300" blockAlign="center">
                    {product.productImage && (
                      <img
                        src={product.productImage}
                        alt={product.productAlt}
                        style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 4 }}
                      />
                    )}
                    <BlockStack gap="100">
                      <Text fontWeight="semibold">{product.productTitle}</Text>
                      <Text tone="subdued" variant="bodySm">{product.variantTitle}</Text>
                    </BlockStack>
                  </InlineStack>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  {shopCurrency} {product.variantPrice}
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Badge tone="info">{product.delivery_profile || "General Profile"}</Badge>
                </IndexTable.Cell>
                {formState.bundle_type === "fixed" && (
                  <IndexTable.Cell>
                    <div style={{ width: '80px' }}>
                      <TextField
                        type="number"
                        value={String(product.quantity || 1)}
                        onChange={(value) => updateProductQuantity(index, value)}
                        min={1}
                        step={1}
                        autoComplete="off"
                        label="Quantity"
                        labelHidden
                      />
                    </div>
                  </IndexTable.Cell>
                )}
                <IndexTable.Cell>
                  <Checkbox
                    label="Display only"
                    labelHidden
                    checked={product.display_only === true}
                    onChange={(value) => updateProductDisplayOnly(index, value)}
                  />
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Button
                    icon={DeleteIcon}
                    tone="critical"
                    onClick={() => removeProduct(index)}
                  />
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        )}
        {formState.products.length > 0 && (
          <Text variant="bodySm" tone="subdued">
            {formState.products.length} / {MAX_VARIANTS_PER_PLAN} variant{formState.products.length === 1 ? '' : 's'} selected
          </Text>
        )}
      </BlockStack>
    </Card>
  ), [formState.products, formState.bundle_type, shopCurrency, openProductPicker, updateProductQuantity, updateProductDisplayOnly, removeProduct]);

  // Fixed Bundle Configuration Component - Memoized to prevent focus loss
  const FixedBundleConfiguration = useMemo(() => {
    const originalTotal = formState.products.reduce(
      (sum, p) => sum + (parseFloat(p.variantPrice) || 0) * (p.quantity || 1), 0
    );

    const moveToFree = (productVariantId) => {
      setFormState(prev => ({
        ...prev,
        fixed_free_products: [...prev.fixed_free_products, productVariantId],
        fixed_buy_products: prev.fixed_buy_products.filter(p => p !== productVariantId),
      }));
    };

    const moveFromFree = (productVariantId) => {
      setFormState(prev => ({
        ...prev,
        fixed_free_products: prev.fixed_free_products.filter(p => p !== productVariantId),
      }));
    };

    const getProductDetails = (productVariantId) => {
      return formState.products.find(p => p.productVariantId === productVariantId);
    };

    return (
      <Card roundedAbove="sm">
        <BlockStack gap="400">
          <Text as="h2" variant="headingMd">Bundle Pricing</Text>

          <BlockStack gap="300">
            <ButtonGroup variant="segmented" fullWidth>
              <Button
                pressed={formState.fixed_pricing_type === "sum_of_products"}
                onClick={() => handleChange("fixed_pricing_type", "sum_of_products")}
              >
                Original Price
              </Button>
              <Button
                pressed={formState.fixed_pricing_type === "static"}
                onClick={() => handleChange("fixed_pricing_type", "static")}
              >
                Static Price
              </Button>
              <Button
                pressed={formState.fixed_pricing_type === "buy_x_get_y"}
                onClick={() => handleChange("fixed_pricing_type", "buy_x_get_y")}
              >
                Buy X Get Y
              </Button>
              <Button
                pressed={formState.fixed_pricing_type === "percentage_off"}
                onClick={() => handleChange("fixed_pricing_type", "percentage_off")}
              >
                Percentage Off
              </Button>
            </ButtonGroup>
          </BlockStack>

          {(() => {
            const fixedCalc = new BundlePricingCalculator({
              products: formState.products,
              selectedProducts: {},
              bundleType: "fixed",
              bundleConfig: {
                pricing_type: formState.fixed_pricing_type,
                static_price: parseFloat(formState.fixed_static_price) || undefined,
                percentage_off: parseFloat(formState.fixed_percentage_off) || undefined,
                free_products: formState.fixed_free_products || [],
              },
            }).calculate();

            const fixedDiscountedPrices: Record<string, number> = {};
            Object.entries(fixedCalc.perProductPrices).forEach(([vid, [, price]]) => {
              fixedDiscountedPrices[vid] = price;
            });

            return (<>

          {formState.fixed_pricing_type === "sum_of_products" && (
            formState.products.length === 0 ? (
              <Text variant="bodySm" tone="subdued">Add products to see pricing breakdown</Text>
            ) : (
              <InlineGrid columns={['twoThirds', 'oneThird']} gap="400">
                <ProductCardList products={formState.products} shopCurrency={shopCurrency} discountedPrices={fixedDiscountedPrices} />

                <Box padding="400" background="bg-surface-info-subdued" borderRadius="200">
                  <BlockStack gap="300">
                    <Text variant="headingSm" fontWeight="semibold">What the customer gets</Text>
                    <Text variant="bodySm" tone="subdued">
                      When a customer purchases this bundle, {formState.products.reduce((sum, p) => sum + (p.quantity || 1), 0)} item{formState.products.reduce((sum, p) => sum + (p.quantity || 1), 0) === 1 ? '' : 's'} will be added to their cart across {formState.products.length} product{formState.products.length === 1 ? '' : 's'}.
                    </Text>
                    <Box borderBlockStartWidth="025" borderColor="border" paddingBlockStart="300">
                      <BlockStack gap="100">
                        <Text variant="bodyMd" fontWeight="semibold">
                          Bundle price: {shopCurrency}{originalTotal.toFixed(2)}
                        </Text>
                        <Text variant="bodySm" tone="subdued">
                          Customer pays original price of all products combined
                        </Text>
                      </BlockStack>
                    </Box>
                  </BlockStack>
                </Box>
              </InlineGrid>
            )
          )}

          {formState.fixed_pricing_type === "static" && (() => {
            const staticPrice = fixedCalc.discountedTotal;
            const savings = fixedCalc.discountAmount;
            const savingsPercent = fixedCalc.subtotal > 0 ? ((savings / fixedCalc.subtotal) * 100).toFixed(1) : '0';

            return formState.products.length === 0 ? (
              <Text variant="bodySm" tone="subdued">Add products to configure pricing</Text>
            ) : (
              <InlineGrid columns={['twoThirds', 'oneThird']} gap="400">
                <ProductCardList products={formState.products} shopCurrency={shopCurrency} discountedPrices={fixedDiscountedPrices} />

                <Box padding="400" background="bg-surface-info-subdued" borderRadius="200">
                  <BlockStack gap="300">
                    <Text variant="headingSm" fontWeight="semibold">Set bundle price</Text>
                    <TextField
                      label="Bundle Price"
                      type="number"
                      value={formState.fixed_static_price}
                      onChange={(v) => handleChange("fixed_static_price", v)}
                      prefix={shopCurrency}
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      autoComplete="off"
                    />
                    <Box borderBlockStartWidth="025" borderColor="border" paddingBlockStart="300">
                      <BlockStack gap="200">
                        <InlineStack align="space-between">
                          <Text variant="bodySm" tone="subdued">Original price</Text>
                          <Text variant="bodySm">{shopCurrency}{originalTotal.toFixed(2)}</Text>
                        </InlineStack>
                        <InlineStack align="space-between">
                          <Text variant="bodySm" tone="subdued">Bundle price</Text>
                          <Text variant="bodySm" fontWeight="semibold">{shopCurrency}{staticPrice.toFixed(2)}</Text>
                        </InlineStack>
                        {savings > 0 && (
                          <InlineStack align="space-between">
                            <Text variant="bodySm" tone="success">Customer saves</Text>
                            <Text variant="bodySm" tone="success" fontWeight="semibold">
                              {shopCurrency}{savings.toFixed(2)} ({savingsPercent}%)
                            </Text>
                          </InlineStack>
                        )}
                      </BlockStack>
                    </Box>
                  </BlockStack>
                </Box>
              </InlineGrid>
            );
          })()}

          {formState.fixed_pricing_type === "buy_x_get_y" && (() => {
            const buyProducts = formState.products.filter(p => !formState.fixed_free_products.includes(p.productVariantId));
            const freeProducts = formState.fixed_free_products.map(id => getProductDetails(id)).filter(Boolean);
            const paidTotal = fixedCalc.discountedTotal;
            const freeTotal = fixedCalc.freeProductsValue;
            const savingsPercent = fixedCalc.subtotal > 0 ? (fixedCalc.discountAmount / fixedCalc.subtotal * 100).toFixed(1) : '0';

            return formState.products.length === 0 ? (
              <Text variant="bodySm" tone="subdued">Add products to the bundle first to configure Buy X Get Y pricing</Text>
            ) : (
              <InlineGrid columns={['oneHalf', 'oneHalf']} gap="400">
                {/* Left: Buy X (Paid) */}
                <BlockStack gap="300">
                  <Text variant="headingSm" fontWeight="semibold">Buy X (Paid)</Text>
                  {buyProducts.length === 0 ? (
                    <Text variant="bodySm" tone="subdued">All products moved to free</Text>
                  ) : (
                    buyProducts.map((product) => (
                      <Box
                        key={product.productVariantId}
                        padding="300"
                        background="bg-surface-secondary"
                        borderRadius="200"
                      >
                        <InlineStack align="space-between" blockAlign="center">
                          <InlineStack gap="300" blockAlign="start">
                            {product.productImage && (
                              <img
                                src={product.productImage}
                                alt={product.productTitle || ""}
                                style={{ width: 48, height: 48, borderRadius: 4, objectFit: 'cover', flexShrink: 0 }}
                              />
                            )}
                            <BlockStack gap="100">
                              <Text variant="bodyMd" fontWeight="medium">{product.productTitle}</Text>
                              <Text variant="bodySm" tone="subdued">{product.variantTitle}</Text>
                              <Text variant="bodySm" fontWeight="semibold">{shopCurrency}{product.variantPrice}</Text>
                            </BlockStack>
                          </InlineStack>
                          <Button
                            variant="plain"
                            onClick={() => moveToFree(product.productVariantId)}
                          >
                            Make Free &rarr;
                          </Button>
                        </InlineStack>
                      </Box>
                    ))
                  )}
                </BlockStack>

                {/* Right: Get Y (Free) + Summary */}
                <BlockStack gap="300">
                  <Text variant="headingSm" fontWeight="semibold">Get Y (Free)</Text>
                  {freeProducts.length === 0 ? (
                    <Box padding="400" background="bg-surface-success-subdued" borderRadius="200">
                      <Text variant="bodySm" tone="subdued">Move products here to make them free for the customer</Text>
                    </Box>
                  ) : (
                    freeProducts.map((product) => (
                      <Box
                        key={product.productVariantId}
                        padding="300"
                        background="bg-surface-success-subdued"
                        borderRadius="200"
                      >
                        <InlineStack align="space-between" blockAlign="center">
                          <InlineStack gap="300" blockAlign="start">
                            {product.productImage && (
                              <img
                                src={product.productImage}
                                alt={product.productTitle || ""}
                                style={{ width: 48, height: 48, borderRadius: 4, objectFit: 'cover', flexShrink: 0 }}
                              />
                            )}
                            <BlockStack gap="100">
                              <Text variant="bodyMd" fontWeight="medium">{product.productTitle}</Text>
                              <Text variant="bodySm" tone="subdued">{product.variantTitle}</Text>
                              <InlineStack gap="200" blockAlign="center">
                                <Text variant="bodySm" tone="subdued"><s>{shopCurrency}{product.variantPrice}</s></Text>
                                <Text variant="bodySm" tone="success" fontWeight="semibold">FREE</Text>
                                <Text variant="bodySm" tone="success" fontWeight="semibold">100% OFF</Text>
                              </InlineStack>
                            </BlockStack>
                          </InlineStack>
                          <Button
                            variant="plain"
                            onClick={() => moveFromFree(product.productVariantId)}
                          >
                            &larr; Move Back
                          </Button>
                        </InlineStack>
                      </Box>
                    ))
                  )}

                  {/* Summary */}
                  <Box padding="400" background="bg-surface-info-subdued" borderRadius="200">
                    <BlockStack gap="200">
                      <Text variant="headingSm" fontWeight="semibold">Pricing Summary</Text>
                      <InlineStack align="space-between">
                        <Text variant="bodySm" tone="subdued">Original price</Text>
                        <Text variant="bodySm">{shopCurrency}{originalTotal.toFixed(2)}</Text>
                      </InlineStack>
                      <InlineStack align="space-between">
                        <Text variant="bodySm" tone="subdued">Customer pays</Text>
                        <Text variant="bodySm" fontWeight="semibold">{shopCurrency}{paidTotal.toFixed(2)}</Text>
                      </InlineStack>
                      {freeTotal > 0 && (
                        <>
                          <InlineStack align="space-between">
                            <Text variant="bodySm" tone="subdued">Free items value</Text>
                            <Text variant="bodySm">{shopCurrency}{freeTotal.toFixed(2)}</Text>
                          </InlineStack>
                          <Box borderBlockStartWidth="025" borderColor="border" paddingBlockStart="200">
                            <InlineStack align="space-between">
                              <Text variant="bodySm" tone="success">Total discount</Text>
                              <Text variant="bodySm" tone="success" fontWeight="semibold">
                                {shopCurrency}{fixedCalc.discountAmount.toFixed(2)} ({savingsPercent}%)
                              </Text>
                            </InlineStack>
                          </Box>
                        </>
                      )}
                    </BlockStack>
                  </Box>
                </BlockStack>
              </InlineGrid>
            );
          })()}

          {formState.fixed_pricing_type === "percentage_off" && (() => {
            const discountPct = parseFloat(formState.fixed_percentage_off) || 0;
            const discountAmount = fixedCalc.discountAmount;
            const bundlePrice = fixedCalc.discountedTotal;

            return formState.products.length === 0 ? (
              <Text variant="bodySm" tone="subdued">Add products to configure pricing</Text>
            ) : (
              <InlineGrid columns={['twoThirds', 'oneThird']} gap="400">
                <ProductCardList products={formState.products} shopCurrency={shopCurrency} discountedPrices={fixedDiscountedPrices} />

                <Box padding="400" background="bg-surface-info-subdued" borderRadius="200">
                  <BlockStack gap="300">
                    <Text variant="headingSm" fontWeight="semibold">Set discount</Text>
                    <TextField
                      label="Discount Percentage"
                      type="number"
                      value={formState.fixed_percentage_off}
                      onChange={(v) => {
                        if (v !== "") {
                          const numValue = parseFloat(v);
                          if (isNaN(numValue) || numValue < 0 || numValue > 100) return;
                        }
                        handleChange("fixed_percentage_off", v);
                      }}
                      suffix="%"
                      min="0"
                      max="100"
                      step="1"
                      placeholder="0"
                      autoComplete="off"
                    />
                    <Box borderBlockStartWidth="025" borderColor="border" paddingBlockStart="300">
                      <BlockStack gap="200">
                        <InlineStack align="space-between">
                          <Text variant="bodySm" tone="subdued">Original price</Text>
                          <Text variant="bodySm">{shopCurrency}{originalTotal.toFixed(2)}</Text>
                        </InlineStack>
                        <InlineStack align="space-between">
                          <Text variant="bodySm" tone="subdued">Bundle price</Text>
                          <Text variant="bodySm" fontWeight="semibold">{shopCurrency}{bundlePrice.toFixed(2)}</Text>
                        </InlineStack>
                        {discountAmount > 0 && (
                          <InlineStack align="space-between">
                            <Text variant="bodySm" tone="success">Customer saves</Text>
                            <Text variant="bodySm" tone="success" fontWeight="semibold">
                              {shopCurrency}{discountAmount.toFixed(2)} ({discountPct}%)
                            </Text>
                          </InlineStack>
                        )}
                      </BlockStack>
                    </Box>
                  </BlockStack>
                </Box>
              </InlineGrid>
            );
          })()}

            </>);
          })()}
        </BlockStack>
      </Card>
    );
  }, [formState.fixed_pricing_type, formState.fixed_static_price, formState.fixed_percentage_off, formState.fixed_buy_products, formState.fixed_free_products, formState.products, shopCurrency, handleChange]);

  // BYB simulation callbacks
  const toggleSimProduct = useCallback((variantId: string) => {
    setSimProducts(prev => {
      const current = prev[variantId] || 0;
      if (current > 0) {
        const { [variantId]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [variantId]: 1 };
    });
  }, []);

  const changeSimQty = useCallback((variantId: string, qty: number) => {
    setSimProducts(prev => ({ ...prev, [variantId]: qty }));
  }, []);

  // Memoized callbacks for tier operations (extracted for BuildYourBoxConfiguration useMemo)
  const handleTierUpdate = useCallback((index, updatedTier) => {
    setFormState(prev => {
      const newTiers = [...prev.byb_tiers];
      newTiers[index] = updatedTier;
      return { ...prev, byb_tiers: newTiers };
    });
  }, []);

  const handleTierRemove = useCallback((index) => {
    setFormState(prev => ({
      ...prev,
      byb_tiers: prev.byb_tiers.filter((_, i) => i !== index)
    }));
  }, []);

  const addTier = useCallback(() => {
    setFormState(prev => ({
      ...prev,
      byb_tiers: [...prev.byb_tiers, { min_quantity: 2, discount_type: "percentage", discount_value: 0 }]
    }));
  }, []);

  // Build your box Configuration Component - Memoized to prevent focus loss
  const BuildYourBoxConfiguration = useMemo(() => (
    <Card roundedAbove="sm">
      <BlockStack gap="400">
        <Text variant="headingMd" as="h2">Build your box Configuration</Text>

        <InlineStack gap="400">
          <TextField
            label="Minimum Quantity"
            type="number"
            value={String(formState.byb_min_products)}
            onChange={v => handleChange("byb_min_products", v)}
            min="1"
            autoComplete="off"
            helpText="Minimum quantity customer must select"
          />
          <TextField
            label="Maximum Quantity"
            type="number"
            value={String(formState.byb_max_products)}
            onChange={v => handleChange("byb_max_products", v)}
            min="1"
            autoComplete="off"
            helpText="Maximum quantity customer can select"
          />
        </InlineStack>
        {Number(formState.byb_min_products) > Number(formState.byb_max_products) && (
          <Text variant="bodySm" tone="critical">
            Minimum products cannot exceed maximum products
          </Text>
        )}

        <BlockStack gap="300">
          <Text variant="headingSm" as="h3">Pricing</Text>

          <ButtonGroup variant="segmented" fullWidth>
            <Button
              pressed={formState.byb_pricing_type === "sum_of_products"}
              onClick={() => handleChange("byb_pricing_type", "sum_of_products")}
            >
              Sum of Products
            </Button>
            {/* Static Price intentionally unavailable for mix-and-match bundles */}
            <Button
              pressed={formState.byb_pricing_type === "percentage_off"}
              onClick={() => handleChange("byb_pricing_type", "percentage_off")}
            >
              Percentage Off
            </Button>
            <Button
              pressed={formState.byb_pricing_type === "tiered"}
              onClick={() => handleChange("byb_pricing_type", "tiered")}
            >
              Tiered
            </Button>
          </ButtonGroup>

          {/* Simulation computed values */}
          {(() => {
            const hasSimulation = Object.values(simProducts).some(qty => qty > 0);
            const minProducts = Number(formState.byb_min_products) || 1;
            const maxProducts = Number(formState.byb_max_products) || 1;

            const simCalc = new BundlePricingCalculator({
              products: formState.products,
              selectedProducts: simProducts,
              bundleType: "mix_and_match",
              bundleConfig: {
                pricing_type: formState.byb_pricing_type,
                static_price: parseFloat(formState.byb_static_price) || undefined,
                percentage_off: parseFloat(formState.byb_percentage_off) || undefined,
                tiers: formState.byb_tiers,
                min_products: minProducts,
                max_products: maxProducts,
              },
            }).calculate();

            const simTotal = simCalc.subtotal;
            const simTotalQty = simCalc.totalQty;
            const simPrices: Record<string, number> = {};
            Object.entries(simCalc.perProductPrices).forEach(([vid, [, price]]) => {
              simPrices[vid] = price;
            });

            const validationWarning = hasSimulation
              ? simTotalQty < minProducts
                ? `Select at least ${minProducts} items to simulate valid pricing`
                : simTotalQty > maxProducts
                  ? `Selection exceeds maximum of ${maxProducts} items`
                  : null
              : null;

            const simProductList = (
              <SimProductCardList
                products={formState.products}
                shopCurrency={shopCurrency}
                simProducts={simProducts}
                simPrices={simPrices}
                onToggle={toggleSimProduct}
                onQuantityChange={changeSimQty}
              />
            );

            const simSummaryBox = (title: string, rows: Array<{ label: string; value: string; tone?: string; bold?: boolean }>) => (
              <Box borderBlockStartWidth="025" borderColor="border" paddingBlockStart="300">
                <BlockStack gap="200">
                  <Text variant="bodySm" fontWeight="semibold">{title}</Text>
                  {validationWarning && (
                    <Banner tone="warning">
                      <Text variant="bodySm">{validationWarning}</Text>
                    </Banner>
                  )}
                  {rows.map((row, i) => (
                    <InlineStack key={i} align="space-between">
                      <Text variant="bodySm" tone={row.tone as any || "subdued"}>{row.label}</Text>
                      <Text variant="bodySm" tone={row.tone as any || undefined} fontWeight={row.bold ? "semibold" : undefined}>
                        {row.value}
                      </Text>
                    </InlineStack>
                  ))}
                </BlockStack>
              </Box>
            );

            return (
              <>
                {/* Sum of Products tab */}
                {formState.byb_pricing_type === "sum_of_products" && (
                  <InlineGrid columns={['twoThirds', 'oneThird']} gap="400">
                    {simProductList}
                    <Box padding="400" background="bg-surface-info-subdued" borderRadius="200">
                      <BlockStack gap="300">
                        <Text variant="headingSm" fontWeight="semibold">What the customer gets</Text>
                        <Text variant="bodySm" tone="subdued">
                          Customer picks {minProducts}–{maxProducts} products from this pool. They pay the sum of selected product prices — no discount applied.
                        </Text>
                        <Text variant="bodySm" fontWeight="medium">{formState.products.length} products available</Text>
                        {hasSimulation && simSummaryBox(
                          `Simulated pricing (${Object.keys(simCalc.perProductPrices).length} product${Object.keys(simCalc.perProductPrices).length === 1 ? '' : 's'}, ${simTotalQty} item${simTotalQty === 1 ? '' : 's'})`,
                          [
                            { label: "Bundle price", value: `${shopCurrency}${simTotal.toFixed(2)}`, bold: true },
                            { label: "Discount", value: "No discount applied" },
                          ]
                        )}
                      </BlockStack>
                    </Box>
                  </InlineGrid>
                )}

                {/* Static Price tab */}
                {formState.byb_pricing_type === "static" && (() => {
                  const staticPrice = simCalc.discountedTotal;
                  const savings = simCalc.discountAmount;
                  const savingsPercent = simTotal > 0 ? ((savings / simTotal) * 100).toFixed(1) : '0';
                  return (
                    <InlineGrid columns={['twoThirds', 'oneThird']} gap="400">
                      {simProductList}
                      <Box padding="400" background="bg-surface-info-subdued" borderRadius="200">
                        <BlockStack gap="300">
                          <Text variant="headingSm" fontWeight="semibold">Set bundle price</Text>
                          <TextField
                            label="Bundle Price"
                            type="number"
                            value={formState.byb_static_price}
                            onChange={v => handleChange("byb_static_price", v)}
                            prefix={shopCurrency}
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            autoComplete="off"
                          />
                          <Text variant="bodySm" tone="subdued">
                            Customer picks {minProducts}–{maxProducts} products and pays a flat {shopCurrency}{formState.byb_static_price || "0"} regardless of which products they choose.
                          </Text>
                          {hasSimulation && simSummaryBox(
                            `Simulated pricing (${Object.keys(simCalc.perProductPrices).length} product${Object.keys(simCalc.perProductPrices).length === 1 ? '' : 's'}, ${simTotalQty} item${simTotalQty === 1 ? '' : 's'})`,
                            [
                              { label: "Original price", value: `${shopCurrency}${simTotal.toFixed(2)}` },
                              { label: "Bundle price", value: `${shopCurrency}${staticPrice.toFixed(2)}`, bold: true },
                              ...(savings > 0 ? [{ label: "Customer saves", value: `${shopCurrency}${savings.toFixed(2)} (${savingsPercent}%)`, tone: "success", bold: true }] : []),
                            ]
                          )}
                        </BlockStack>
                      </Box>
                    </InlineGrid>
                  );
                })()}

                {/* Percentage Off tab */}
                {formState.byb_pricing_type === "percentage_off" && (() => {
                  const pct = parseFloat(formState.byb_percentage_off) || 0;
                  const discountedTotal = simCalc.discountedTotal;
                  const savings = simCalc.discountAmount;
                  return (
                    <InlineGrid columns={['twoThirds', 'oneThird']} gap="400">
                      {simProductList}
                      <Box padding="400" background="bg-surface-info-subdued" borderRadius="200">
                        <BlockStack gap="300">
                          <Text variant="headingSm" fontWeight="semibold">Set discount</Text>
                          <TextField
                            label="Discount Percentage"
                            type="number"
                            value={formState.byb_percentage_off}
                            onChange={v => {
                              if (v !== "") {
                                const numValue = parseFloat(v);
                                if (isNaN(numValue) || numValue < 0 || numValue > 100) return;
                              }
                              handleChange("byb_percentage_off", v);
                            }}
                            suffix="%"
                            min="0"
                            max="100"
                            step="1"
                            placeholder="0"
                            autoComplete="off"
                          />
                          <Text variant="bodySm" tone="subdued">
                            Customer picks {minProducts}–{maxProducts} products and gets {formState.byb_percentage_off || "0"}% off the total price of their selected products.
                          </Text>
                          {hasSimulation && simSummaryBox(
                            `Simulated pricing (${Object.keys(simCalc.perProductPrices).length} product${Object.keys(simCalc.perProductPrices).length === 1 ? '' : 's'}, ${simTotalQty} item${simTotalQty === 1 ? '' : 's'})`,
                            [
                              { label: "Original price", value: `${shopCurrency}${simTotal.toFixed(2)}` },
                              { label: "Discount", value: `${pct}%` },
                              { label: "Bundle price", value: `${shopCurrency}${discountedTotal.toFixed(2)}`, bold: true },
                              ...(savings > 0 ? [{ label: "Customer saves", value: `${shopCurrency}${savings.toFixed(2)} (${pct}%)`, tone: "success", bold: true }] : []),
                            ]
                          )}
                        </BlockStack>
                      </Box>
                    </InlineGrid>
                  );
                })()}

                {/* Tiered tab */}
                {formState.byb_pricing_type === "tiered" && (() => {
                  const applicableTier = simCalc.applicableTier;
                  const tierPct = applicableTier ? applicableTier.discount_value : 0;
                  const discountedTotal = simCalc.discountedTotal;
                  const savings = simCalc.discountAmount;

                  return (
                    <InlineGrid columns={['oneHalf', 'oneHalf']} gap="400">
                      {simProductList}
                      <Box padding="400" background="bg-surface-info-subdued" borderRadius="200">
                        <BlockStack gap="300">
                          <Text variant="headingSm" fontWeight="semibold">Configure tiers</Text>
                          <Text variant="bodySm" tone="subdued">
                            Discount increases based on how many products the customer selects.
                          </Text>

                          {hasSimulation && simSummaryBox(
                            `Simulated pricing (${simTotalQty} item${simTotalQty === 1 ? '' : 's'})`,
                            [
                              { label: "Total items", value: `${simTotalQty}` },
                              { label: "Applicable tier", value: applicableTier ? `Buy ${applicableTier.min_quantity}+ → ${tierPct}% off` : "No tier matched" },
                              { label: "Original price", value: `${shopCurrency}${simTotal.toFixed(2)}` },
                              { label: "Bundle price", value: `${shopCurrency}${discountedTotal.toFixed(2)}`, bold: true },
                              ...(savings > 0 ? [{ label: "Customer saves", value: `${shopCurrency}${savings.toFixed(2)} (${tierPct}%)`, tone: "success", bold: true }] : []),
                            ]
                          )}

                          {formState.byb_tiers.map((tier, index) => (
                            <TierRow
                              key={index}
                              tier={tier}
                              index={index}
                              onUpdate={handleTierUpdate}
                              onRemove={handleTierRemove}
                            />
                          ))}

                          <Button onClick={addTier}>
                            Add Tier
                          </Button>
                        </BlockStack>
                      </Box>
                    </InlineGrid>
                  );
                })()}
              </>
            );
          })()}
        </BlockStack>
      </BlockStack>
    </Card>
  ), [formState.byb_min_products, formState.byb_max_products, formState.byb_pricing_type, formState.byb_static_price, formState.byb_percentage_off, formState.byb_tiers, formState.products, shopCurrency, handleChange, handleTierUpdate, handleTierRemove, addTier, simProducts, toggleSimProduct, changeSimQty]);

  const handleOptionsReorder = useCallback((reorderedOptions: any[]) => {
    handleChange('options', reorderedOptions);
  }, [handleChange]);

  return (
    <>
      {/* Loading overlay to prevent editing during save */}
      {isSaving && (
        <div style={LOADING_OVERLAY_STYLE}>
          <div style={LOADING_BOX_STYLE}>
            <span className="Polaris-Spinner Polaris-Spinner--sizeLarge" />
            <Text variant="bodyMd" fontWeight="semibold">
              {bundle.id ? "Saving bundle..." : "Creating bundle..."}
            </Text>
          </div>
        </div>
      )}

      {!isDeleted && (
        <ui-save-bar id="plan-save-bar">
          <button variant="primary" onClick={handleSaveBarSave} disabled={isSaving}>
            {bundle.id ? "Save" : "Create Bundle"}
          </button>
          <button onClick={handleSaveBarDiscard} disabled={isSaving}>Discard</button>
        </ui-save-bar>
      )}

      <Page
        title={bundle.bundle_code ? `Edit Bundle - ${bundle.bundle_code}` : "Create Bundle"}
        backAction={{ content: "All Bundles", onAction: () => { if (!hasChanges) navigate("/app/bundles"); } }}
        primaryAction={
          bundle.id && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Text as="span" fontWeight="bold">
                {isDeleted ? (
                  <span style={{
                    display: "inline-block", padding: "3px 14px",
                    background: "#d72c0d", color: "#fff",
                    borderRadius: 8, fontSize: 14, fontWeight: 600,
                  }}>Deleted</span>
                ) : bundle.active ? (
                  <span style={{
                    display: "inline-flex", alignItems: "center",
                    padding: "3px 14px", background: "#32c48d", color: "#fff",
                    borderRadius: 8, fontSize: 14, fontWeight: 600,
                  }}>Active</span>
                ) : (
                  <span style={{
                    display: "inline-block", padding: "3px 14px",
                    background: "#fd665a", color: "#fff",
                    borderRadius: 8, fontSize: 14, fontWeight: 600,
                  }}>Paused</span>
                )}
              </Text>
            </span>
          )
        }
        secondaryActions={bundle.id && !isDeleted ? [
          bundle.active
            ? {
                content: "Pause Bundle",
                tone: "warning",
                onAction: () => {
                  openModal(
                    'pause',
                    'Pause Bundle',
                    'Pause this bundle? Customers will not be able to purchase it.',
                    () => {
                      submit({ action: "pause" }, { method: "post" });
                      closeModal();
                    },
                    'Pause Bundle',
                    'warning'
                  );
                },
                disabled: isSaving || isDeleting,
              }
            : {
                content: "Resume Bundle",
                tone: "success",
                onAction: () => {
                  openModal(
                    'resume',
                    'Resume Bundle',
                    'Resume this bundle? Customers will be able to purchase it again.',
                    () => {
                      submit({ action: "resume" }, { method: "post" });
                      closeModal();
                    },
                    'Resume Bundle',
                    'success'
                  );
                },
                disabled: isSaving || isDeleting,
              },
          {
            content: "Delete Bundle",
            icon: DeleteIcon,
            destructive: true,
            onAction: () => {
              openModal(
                'delete',
                'Delete Bundle',
                'Are you sure you want to delete this bundle? This action cannot be undone.',
                () => {
                  submit({ action: "delete" }, { method: "post" });
                  closeModal();
                },
                'Delete Bundle',
                'critical'
              );
            },
            loading: isDeleting,
            disabled: isSaving || isDeleting,
          },
        ] : []}
      >
        {isDeleted && (
          <div style={{ maxWidth: "1400px", margin: "0 auto 12px auto" }}>
            <Banner tone="critical">
              <p>
                This bundle was deleted on {new Date(bundle.deletedAt).toLocaleDateString()}. It is read-only —
                existing customer subscriptions continue to bill, but the bundle cannot be re-enabled or edited.
              </p>
            </Banner>
          </div>
        )}
        <div
          style={{
            maxWidth: "1400px",
            margin: "0 auto 40px auto",
            ...(isDeleted ? { pointerEvents: "none" as const, opacity: 0.6 } : {}),
          }}
        >
          <InlineGrid columns={{ xs: 1, md: "2fr 1fr" }} gap="400">
            <BlockStack gap="400">
              {/* Title Card */}
              <Card roundedAbove="sm">
                <BlockStack gap="300">
                  <Text as="h2" variant="headingMd">Title</Text>
                  <TextField
                    label="Bundle Title"
                    labelHidden
                    helpText="This will be visible to customers"
                    autoComplete="off"
                    value={formState.title}
                    onChange={v => handleChange("title", v)}
                  />
                  <TextField
                    label="Internal Title"
                    value={formState.internal_title || ""}
                    onChange={v => handleChange("internal_title", v)}
                    helpText="Optional. Only visible to staff."
                  />
                  <BlockStack gap="200">
                    <Text variant="bodyMd" fontWeight="semibold">
                      Bundle Type
                    </Text>
                    <BlockStack gap="100">
                      <RadioButton
                        label="Fixed Bundle"
                        checked={formState.bundle_type === "fixed"}
                        id="bundle_type_fixed"
                        name="bundle_type"
                        onChange={() => handleChange("bundle_type", "fixed")}
                      />
                      <Box paddingInlineStart="600">
                        <Text variant="bodySm" tone="subdued">
                          All products in bundle are mandatory to buy
                        </Text>
                      </Box>
                    </BlockStack>
                    <BlockStack gap="100">
                      <RadioButton
                        label="Build your box"
                        checked={formState.bundle_type === "mix_and_match"}
                        id="bundle_type_mix_and_match"
                        name="bundle_type"
                        onChange={() => handleChange("bundle_type", "mix_and_match")}
                      />
                      <Box paddingInlineStart="600">
                        <Text variant="bodySm" tone="subdued">
                          Customer can select products from the bundle products
                        </Text>
                      </Box>
                    </BlockStack>
                  </BlockStack>
                  <Checkbox
                    label="Show on Product Detail Page (PDP)"
                    checked={formState.show_on_pdp}
                    onChange={(val) => handleChange("show_on_pdp", val)}
                    helpText="Display this bundle as a purchase option on product pages"
                  />
                  <Checkbox
                    label="Flash Sale Bundle"
                    checked={formState.is_flash_sale_bundle}
                    onChange={(val) => {
                      // Lock: if currently referenced by an active flash-sale landing page,
                      // the toggle can't be unchecked. Deactivate the landing page first.
                      if (isFlashSaleLocked && formState.is_flash_sale_bundle && !val) return;
                      handleChange("is_flash_sale_bundle", val);
                    }}
                    disabled={isFlashSaleLocked && formState.is_flash_sale_bundle}
                    helpText={
                      isFlashSaleLocked && formState.is_flash_sale_bundle
                        ? "Locked — deactivate the flash-sale landing page referencing this bundle to unset."
                        : "When on, this bundle is only surfaced inside flash-sale landing pages and hidden from regular bundle lists."
                    }
                  />
                </BlockStack>
              </Card>

              {/* Products */}
              {ProductsTable}

              {/* Fixed Bundle Configuration (only for fixed bundles) */}
              {formState.bundle_type === "fixed" && FixedBundleConfiguration}

              {/* Build your box Configuration (only for mix_and_match bundles) */}
              {formState.bundle_type === "mix_and_match" && BuildYourBoxConfiguration}

              {/* Subscription Checkbox */}
              <Card roundedAbove="sm">
                <BlockStack gap="400">
                  <Checkbox
                    label="This is a subscription"
                    checked={formState.is_subscription}
                    onChange={(val) => handleChange('is_subscription', val)}
                    helpText="Enable if you want to offer this bundle as a subscription"
                  />

                  {/* Plan Options & Shipping (shown when subscription is checked) */}
                  {formState.is_subscription && (
                    <BlockStack gap="400">
                      {/* Plan Options */}
                      <BundlePlanOptionsTable
                        options={formState.options}
                        onReorder={handleOptionsReorder}
                        onAdd={openOptionModal}
                        onEdit={openEditOptionModal}
                        onRemove={removeOption}
                        shopCurrency={shopCurrency}
                      />

                      {/* Shipping — mode selector + static overrides, mirrors subscribe */}
                      <PlanShippingSection
                        shopDefaultMode={bundle.shopShippingConfig?.default_mode ?? "static"}
                        shopStaticRates={bundle.shopShippingConfig?.static_rates ?? []}
                        countries={bundle.shopCountries ?? []}
                        shopCurrency={shopCurrency}
                        planShippingType={formState.shipping_type ?? null}
                        onShippingTypeChange={(next) =>
                          setFormState((prev) => ({ ...prev, shipping_type: next }))
                        }
                        planStaticOverrides={formState.shipping_static_overrides ?? {}}
                        onOverridesChange={(next) =>
                          setFormState((prev) => ({ ...prev, shipping_static_overrides: next }))
                        }
                      />
                    </BlockStack>
                  )}
                </BlockStack>
              </Card>
            </BlockStack>

            {/* Right Side - Summary */}
            <BlockStack gap={{ xs: "400", md: "200" }}>
              <Card roundedAbove="sm">
                <BlockStack gap="400">
                  {/* BUNDLE NAME */}
                  <Text as="h2" variant="headingMd" fontWeight="bold">
                    {formState.title || "Bundle"}
                  </Text>

                  {/* COUNTS */}
                  <Text variant="bodyMd" tone="subdued" as="div">
                    {formState.products.length} Product{formState.products.length === 1 ? "" : "s"} Selected<br />
                    {formState.is_subscription && (
                      <>{formState.options.length} Plan Option{formState.options.length === 1 ? "" : "s"}</>
                    )}
                  </Text>

                  {/* BUNDLE TYPE */}
                  <Text as="h3" variant="headingSm" fontWeight="semibold">
                    Bundle Type
                  </Text>
                  <Text variant="bodyMd" tone="subdued">
                    {formState.bundle_type === "fixed" ? "Fixed Bundle" : "Build Your Box"}
                  </Text>

                  {/* PRICING DETAILS */}
                  <Text as="h3" variant="headingSm" fontWeight="semibold">
                    Pricing Configuration
                  </Text>
                  <BlockStack gap="100">
                    {formState.bundle_type === "fixed" && (
                      <>
                        {formState.fixed_pricing_type === "static" && (
                          <Text variant="bodyMd" tone="subdued">
                            Static Price: {shopCurrency} {formState.fixed_static_price || "0"}
                          </Text>
                        )}
                        {formState.fixed_pricing_type === "percentage_off" && (
                          <Text variant="bodyMd" tone="subdued">
                            {formState.fixed_percentage_off || "0"}% off bundle total
                          </Text>
                        )}
                        {formState.fixed_pricing_type === "buy_x_get_y" && (
                          <Text variant="bodyMd" tone="subdued">
                            Buy {formState.fixed_buy_products.length} Get {formState.fixed_free_products.length} Free
                          </Text>
                        )}
                      </>
                    )}
                    {formState.bundle_type === "mix_and_match" && (
                      <>
                        <Text variant="bodySm" tone="subdued">
                          Products: {formState.byb_min_products} - {formState.byb_max_products}
                        </Text>
                        {formState.byb_pricing_type === "sum_of_products" && (
                          <Text variant="bodyMd" tone="subdued">Sum of selected products</Text>
                        )}
                        {formState.byb_pricing_type === "static" && (
                          <Text variant="bodyMd" tone="subdued">
                            Static Price: {shopCurrency} {formState.byb_static_price || "0"}
                          </Text>
                        )}
                        {formState.byb_pricing_type === "percentage_off" && (
                          <Text variant="bodyMd" tone="subdued">
                            {formState.byb_percentage_off || "0"}% off total
                          </Text>
                        )}
                        {formState.byb_pricing_type === "tiered" && (
                          <Text variant="bodyMd" tone="subdued">
                            Tiered pricing ({formState.byb_tiers.length} tier{formState.byb_tiers.length === 1 ? "" : "s"})
                          </Text>
                        )}
                      </>
                    )}
                  </BlockStack>

                  {/* SUBSCRIPTION PLAN OPTIONS */}
                  {formState.is_subscription && (
                    <>
                      <Text as="h3" variant="headingSm" fontWeight="semibold">
                        Plan Options
                      </Text>
                      <BlockStack gap="200">
                        {formState.options.length === 0 ? (
                          <Text tone="subdued">No plan options defined.</Text>
                        ) : (
                          formState.options.map((opt, idx) => {
                            const freq = opt.planFreq ? `Every ${opt.planFreq.value} ${opt.planFreq.unit.replace(/s$/, '')}${opt.planFreq.value > 1 ? 's' : ''}` : '';
                            const dur = (opt.plan_type === false && opt.planDuration)
                              ? `- ${opt.planDuration} deliver${opt.planDuration === 1 ? 'y' : 'ies'}`
                              : opt.plan_type === true ? "- Customer selects" : "";
                            const hasFreebies = opt.freebies && opt.freebies.length > 0;
                            const discount = opt.discount
                              ? opt.discount.type === "percentage"
                                ? `${opt.discount.value}% off`
                                : `${shopCurrency}${opt.discount.value} off`
                              : null;
                            return (
                              <BlockStack key={idx} gap="050">
                                <Text variant="bodyMd">
                                  {opt.title || freq}
                                </Text>
                                <Text variant="bodySm" tone="subdued">
                                  {freq} {dur}
                                  {discount && <> • {discount}</>}
                                  {hasFreebies && <> • {opt.freebies.length} freebie{opt.freebies.length === 1 ? "" : "s"}</>}
                                </Text>
                              </BlockStack>
                            );
                          })
                        )}
                      </BlockStack>

                      {/* SHIPPING CONFIGURATION */}
                      <Text as="h3" variant="headingSm" fontWeight="semibold">
                        Shipping
                      </Text>
                      <BlockStack gap="100">
                        <Text variant="bodyMd" tone="subdued">
                          Using Shopify rates
                        </Text>
                      </BlockStack>
                    </>
                  )}
                </BlockStack>
              </Card>
            </BlockStack>
          </InlineGrid>
        </div>
      </Page>

      {/* Plan Option Modal */}
      <PlanOptionModal
        open={optionModalActive}
        onClose={handleCloseOptionModal}
        onSave={handleSaveOption}
        initialData={editingOptionIdx !== null ? formState.options[editingOptionIdx] : undefined}
        isEditing={editingOptionIdx !== null}
        orderSettings={bundle.orderSettings}
      />

      {/* Confirmation Modal */}
      <Modal
        open={modalState.isOpen}
        onClose={closeModal}
        title={modalState.title}
        primaryAction={modalState.onConfirm ? {
          content: modalState.confirmLabel,
          onAction: modalState.onConfirm,
          tone: modalState.tone === 'critical' ? 'critical' : undefined,
        } : undefined}
        secondaryActions={modalState.onConfirm ? [
          {
            content: "Cancel",
            onAction: closeModal,
          },
        ] : [
          {
            content: "OK",
            onAction: closeModal,
          },
        ]}
      >
        <Modal.Section>
          <Text>{modalState.message}</Text>
        </Modal.Section>
      </Modal>
    </>
  );
}
