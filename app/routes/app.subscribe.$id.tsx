import React, { useState, useEffect, useCallback, useMemo } from "react";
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
  Icon,
  Banner,
  Spinner,
  Collapsible,
  Checkbox,
} from "@shopify/polaris";
import { DeleteIcon, GiftCardIcon, DragHandleIcon } from "@shopify/polaris-icons";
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
  subscribeTable,
  subscribeProductTable,
  subscribePlanOptionTable,
  settingsTable,
} from "../../drizzle/schema";
import {
  getPlan,
  getNextPlanOptionCode,
  getNextSubscribeCode,
  createVariantSpecificMetafieldJson,
  batchGetVariantMetafields,
  batchUpdateVariantMetafields,
  mergeSubscriptionWithExistingMetafield,
  removeSubscriptionFromMetafield,
  resolveEffectivePlanShipping,
  setPlanActive,
  softDeletePlan,
} from "../models/Subscribe.server";
import { enrichRatesWithPersistedVariants } from "../services/custom-checkout/shipping.server";
import { deriveCountriesFromShippingSync } from "../components/settings/shipping-countries";
import {
  createSellingPlanGroup,
  associateProductsWithSellingPlanGroup,
  deleteSellingPlanGroup,
} from "../services/subscription.server";
import {
  syncSubscribeToMetaobject,
  removeSubscribeMetaobject,
  deletePlanOptionMetaobject,
  getSubscribeMetaobject,
} from "../services/subscribe-metaobject.server";
import { removeVariantPurchaseOption } from "../utils/shopify-metaobject.server";
import { PlanOptionModal } from "../components/PlanOptionModal";
import { PlanShippingSection } from "../components/subscribe/PlanShippingSection";
import { PlanSummaryCard } from "../components/subscribe/PlanSummaryCard";
import type { PlanOptionData } from "../types/plan-option";

// ========== LOADER ==========
export async function loader({ request, params }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  
  // Extract query parameters for pre-population
  const url = new URL(request.url);
  const productVariantId = url.searchParams.get('product_variant_id');

  // First, get shop currency information and subscription eligibility
  const shopQuery = `
    query getShop {
      shop {
        currencyCode
        myshopifyDomain
        features {
          eligibleForSubscriptions
        }
      }
    }
  `;

  // Parallelize shop query + plan fetch (independent)
  const isNew = params.id === "new";
  const [shopResponse, plan, [shopSettings]] = await Promise.all([
    admin.graphql(shopQuery),
    isNew ? Promise.resolve(null) : getPlan(Number(params.id), admin.graphql, shop),
    db.select().from(settingsTable).where(eq(settingsTable.shop, shop)).limit(1),
  ]);

  const shopData = await shopResponse.json();
  const shopCurrency = shopData.data.shop.currencyCode;
  const shopDomain = shopData.data.shop.myshopifyDomain;
  const eligibleForSubscriptions = shopData.data.shop.features.eligibleForSubscriptions;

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
  // Normalise legacy flat-by-country shape the same way the settings page does.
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
      plan_type: 0,
      options: [],
      products: [],
      id: undefined,
      shipping_type: null,
      shipping_static_overrides: null,
      shopCurrency,
      shopDomain,
      eligibleForSubscriptions,
      orderSettings,
      shopShippingConfig,
      shopCountries,
    });
  }

  if (!plan) throw new Response("Plan not found", { status: 404 });

  // Fetch actual Shopify variant data for existing products
  let enrichedProducts = plan.products || [];
  
  if (plan.products && plan.products.length > 0) {
    try {
      // Get all variant IDs from the plan products
      const variantIds = plan.products.map(p => p.productVariantId || p.variantId);
      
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
          db.delete(subscribeProductTable)
            .where(and(
              eq(subscribeProductTable.subscribeId, Number(params.id)),
              inArray(subscribeProductTable.productVariantId, deletedVariantIds)
            ))
            .catch(() => {});
        }

        // Filter out deleted variants and enrich with fresh Shopify data
        enrichedProducts = plan.products
          .filter(planProduct => validVariantIds.has(planProduct.productVariantId || planProduct.variantId))
          .map(planProduct => {
            const variantId = planProduct.productVariantId || planProduct.variantId;
            const shopifyVariant = validNodes.find(
              (v: any) => v.id === variantId
            );

            return {
              ...planProduct,
              productTitle: shopifyVariant.product.title,
              variantTitle: shopifyVariant.title === 'Default Title' ? shopifyVariant.product.title : shopifyVariant.title,
              variantPrice: shopifyVariant.price,
              variantSku: shopifyVariant.sku || '',
              productImage: shopifyVariant.product.images.nodes[0]?.url || '',
              productAlt: shopifyVariant.product.images.nodes[0]?.altText || '',
              productId: shopifyVariant.product.id,
              variantId: shopifyVariant.id,
              productVariantId: shopifyVariant.id,
            };
          });
      }
    } catch (error) {
      // Continue with existing data if Shopify fetch fails
      enrichedProducts = plan.products.map(planProduct => ({
        ...planProduct,
        productTitle: planProduct.productTitle || planProduct.title || "Unknown Product",
        variantTitle: planProduct.variantTitle || "Default Title",
        variantPrice: planProduct.variantPrice || "0.00",
        variantSku: planProduct.variantSku || '',
        productImage: planProduct.productImage || '',
        productAlt: planProduct.productAlt || '',
      }));
    }
  }

  return json({
    ...plan,
    products: enrichedProducts,
    shipping_type: (plan as any).shipping_type ?? null,
    shipping_static_overrides: (plan as any).shipping_static_overrides ?? null,
    shopCurrency,
    shopDomain,
    eligibleForSubscriptions,
    orderSettings,
    shopShippingConfig,
    shopCountries,
  });
}

const MAX_VARIANTS_PER_PLAN = 120;

export async function action({ request, params }) {
  const { session, admin } = await authenticate.admin(request);
  const { shop } = session;

  const rawData = Object.fromEntries(await request.formData());

  // Get shop information (needed for selling plan group creation)
  const shopQuery = `
    query getShop {
      shop {
        currencyCode
        myshopifyDomain
      }
    }
  `;
  const shopResponse = await admin.graphql(shopQuery);
  const shopData = await shopResponse.json();
  const shopCurrency = shopData.data.shop.currencyCode;
  const shopDomain = shopData.data.shop.myshopifyDomain;

  const submittedProducts = rawData.products ? JSON.parse(rawData.products) : [];
  const submittedOptions = rawData.options ? JSON.parse(rawData.options) : [];

  if (submittedProducts.length > MAX_VARIANTS_PER_PLAN) {
    return json({ success: false, error: `Maximum ${MAX_VARIANTS_PER_PLAN} product variants allowed per plan. You have ${submittedProducts.length}. Please remove some variants and try again.` }, { status: 400 });
  }

  let oldPlan = null;
  if (params.id !== "new") {
    oldPlan = await getPlan(Number(params.id), admin.graphql, shop); 
  }

  // Plan-level shipping fields: null (inherit) or explicit mode string; overrides blob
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

  const planData = {
    title: rawData.title,
    internal_title: rawData.internal_title,
    shop,
    plan_type: rawData.plan_type === "1",
    subscription_api: rawData.subscription_api === "1",
    shipping_type: shippingType,
    shipping_static_overrides: shippingStaticOverrides,
  };

  let plan;

  // Handle pause/resume actions
  if (rawData.action === "pause" || rawData.action === "resume") {
    const result = await setPlanActive(Number(params.id), shop, admin, rawData.action === "resume");
    if (!result.success) return json(result);
    return json({ ...result, navigateTo: "/app" });
  }

  // Handle delete action
  if (rawData.action === "delete") {
    const result = await softDeletePlan(Number(params.id), shop, admin);
    if (!result.success) return json(result);
    return json({ ...result, navigateTo: "/app" });
  }

  // Helpers to build row payloads from form data
  const buildProductRow = (product: any, serialNumber: number) => {
    return {
      subscribeId: plan.id,
      shop,
      productId: product.productId,
      variantId: product.variantId,
      productHandle: product.productHandle,
      productVariantId: product.productVariantId,
      serialNumber,
    };
  };

  const buildOptionRow = (opt: any, optionCode: number) => ({
    subscribeId: plan.id,
    shop,
    title: opt.title,
    tag: opt.tag || null,
    optionCode,
    planFreq: opt.planFreq,
    planDuration: opt.planDuration,
    discount: opt.discount || null,
    freebies: opt.freebies || null,
    plan_type: opt.plan_type ?? false,
    subtype: opt.subtype_prepaid && opt.subtype_pay_as_you_go ? 'both' : opt.subtype_prepaid ? 'prepaid' : opt.subtype_pay_as_you_go ? 'pay_as_you_go' : 'prepaid',
    subtype_config: {
      prepaid: opt.subtype_prepaid ?? true,
      pay_as_you_go: opt.subtype_pay_as_you_go ?? false,
      min_duration: opt.minDeliveries || 2,
      max_duration: opt.maxDeliveries || 12,
    },
    image: opt.image || null,
  });

  // CREATE OR UPDATE PLAN
  if (params.id === "new") {
    // Generate subscribe_code for new subscription
    const subscribeCode = await getNextSubscribeCode(shop);
    const [created] = await db.insert(subscribeTable).values({
      ...planData,
      subscribe_code: subscribeCode,
    }).returning();
    plan = created;

    // NEW plan: all submitted products + options are inserts
    if (submittedProducts.length > 0) {
      const productInsertValues = submittedProducts.map((p: any, i: number) => buildProductRow(p, i + 1));
      await db.insert(subscribeProductTable).values(productInsertValues);
    }

    if (submittedOptions.length > 0) {
      let nextCode = await getNextPlanOptionCode(shop);
      const usedCodes = new Set<number>();
      const optionInsertValues = submittedOptions.map((opt: any) => {
        while (usedCodes.has(nextCode)) nextCode++;
        const code = nextCode++;
        usedCodes.add(code);
        return buildOptionRow(opt, code);
      });
      await db.insert(subscribePlanOptionTable).values(optionInsertValues);
    }
  } else {
    // Update existing plan
    const [updated] = await db
      .update(subscribeTable)
      .set(planData)
      .where(eq(subscribeTable.id, Number(params.id)))
      .returning();
    plan = updated;

    // Get existing products and options
    const [existingProducts, existingOptions] = await Promise.all([
      db.select().from(subscribeProductTable).where(eq(subscribeProductTable.subscribeId, plan.id)),
      db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.subscribeId, plan.id)),
    ]);

    // ===== OPTIONS DIFF (by primary key id) =====
    const existingOptionsById = new Map(existingOptions.map(o => [o.id, o]));
    const submittedOptionIds = new Set(
      submittedOptions.filter((o: any) => o.id != null).map((o: any) => Number(o.id))
    );

    const optionsToInsert = submittedOptions.filter((o: any) => o.id == null);
    const optionsToUpdate = submittedOptions.filter((o: any) => o.id != null && existingOptionsById.has(Number(o.id)));
    const optionsToDelete = existingOptions.filter(o => !submittedOptionIds.has(o.id));

    // ===== PRODUCTS DIFF (by productVariantId — already the natural business key) =====
    const submittedVariantIds = new Set(submittedProducts.map((p: any) => p.productVariantId));
    const existingProductByVariant = new Map(existingProducts.map(p => [p.productVariantId, p]));
    const productsToInsert = submittedProducts.filter((p: any) => !existingProductByVariant.has(p.productVariantId));
    const productsToUpdate = submittedProducts.filter((p: any) => existingProductByVariant.has(p.productVariantId));
    const productsToDelete = existingProducts.filter(p => !submittedVariantIds.has(p.productVariantId));

    // ===== Cleanup Shopify-side state for removed products =====
    if (productsToDelete.length > 0) {
      const subscribeMetaobject = await getSubscribeMetaobject(admin, shop, plan.id);
      const metaobjectId = subscribeMetaobject?._metaobject_id;

      console.log("[subscribe.save] productsToDelete cleanup", {
        planId: plan.id,
        subscribeCode: plan.subscribe_code,
        removedCount: productsToDelete.length,
        removedVariantIds: productsToDelete.map(p => p.productVariantId),
        metaobjectLookupHandle: subscribeMetaobject?._handle ?? null,
        metaobjectId: metaobjectId ?? null,
        metaobjectIdMissing: !metaobjectId,
      });

      try {
        const removedVariantIds = productsToDelete.map(p => p.productVariantId);
        const existingMetafields = await batchGetVariantMetafields(admin, removedVariantIds);

        const updates: Array<{ variantId: string; plansConfig: any }> = [];
        for (const product of productsToDelete) {
          const existing = existingMetafields.get(product.productVariantId) || null;
          const updatedMetafield = removeSubscriptionFromMetafield(existing, plan.subscribe_code);
          updates.push({ variantId: product.productVariantId, plansConfig: updatedMetafield || null });
        }
        if (updates.length > 0) {
          await batchUpdateVariantMetafields(admin, updates);
        }

        if (metaobjectId) {
          await Promise.all(
            productsToDelete.map(product =>
              removeVariantPurchaseOption(admin, product.productVariantId, metaobjectId).catch(err => {
                console.error("[subscribe.save] removeVariantPurchaseOption threw", {
                  planId: plan.id,
                  variantId: product.productVariantId,
                  metaobjectId,
                  error: err instanceof Error ? err.message : String(err),
                });
              })
            )
          );
        } else {
          console.warn("[subscribe.save] skipped removeVariantPurchaseOption: metaobjectId not found", {
            planId: plan.id,
            lookupHandle: subscribeMetaobject?._handle ?? null,
          });
        }
      } catch (err) {
        console.error("[subscribe.save] cleanup block threw", {
          planId: plan.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // ===== Cleanup metaobjects for removed plan options =====
    if (optionsToDelete.length > 0) {
      await Promise.all(
        optionsToDelete.map(option =>
          deletePlanOptionMetaobject(admin, shop, plan.id, option.optionCode).catch(() => {})
        )
      );
    }

    // ===== DB DELETES (only the rows actually being removed) =====
    if (optionsToDelete.length > 0) {
      await db.delete(subscribePlanOptionTable).where(and(
        eq(subscribePlanOptionTable.subscribeId, plan.id),
        inArray(subscribePlanOptionTable.id, optionsToDelete.map(o => o.id)),
      ));
    }
    if (productsToDelete.length > 0) {
      await db.delete(subscribeProductTable).where(and(
        eq(subscribeProductTable.subscribeId, plan.id),
        inArray(subscribeProductTable.id, productsToDelete.map(p => p.id)),
      ));
    }

    // ===== DB UPDATES for changed rows (id and optionCode never change) =====
    for (const opt of optionsToUpdate) {
      const row = buildOptionRow(opt, Number(opt.optionCode));
      // Strip fields we never want to overwrite via update
      const { subscribeId, shop: _shop, optionCode: _code, ...updateSet } = row;
      await db.update(subscribePlanOptionTable)
        .set(updateSet)
        .where(and(
          eq(subscribePlanOptionTable.id, Number(opt.id)),
          eq(subscribePlanOptionTable.subscribeId, plan.id),
        ));
    }

    // Renumber serialNumber based on submission order, update all kept products
    for (let i = 0; i < productsToUpdate.length; i++) {
      const p = productsToUpdate[i];
      const row = buildProductRow(p, i + 1);
      const { subscribeId, shop: _shop, ...updateSet } = row;
      await db.update(subscribeProductTable)
        .set(updateSet)
        .where(and(
          eq(subscribeProductTable.productVariantId, p.productVariantId),
          eq(subscribeProductTable.subscribeId, plan.id),
        ));
    }

    // ===== DB INSERTS for genuinely new rows =====
    if (optionsToInsert.length > 0) {
      // Set-based dedup against codes already in this plan
      const usedCodes = new Set<number>(
        optionsToUpdate.map((o: any) => Number(o.optionCode)).filter((c: number) => !Number.isNaN(c))
      );
      let nextCode = await getNextPlanOptionCode(shop);
      const optionInsertValues = optionsToInsert.map((opt: any) => {
        while (usedCodes.has(nextCode)) nextCode++;
        const code = nextCode++;
        usedCodes.add(code);
        return buildOptionRow(opt, code);
      });
      await db.insert(subscribePlanOptionTable).values(optionInsertValues);
    }

    if (productsToInsert.length > 0) {
      // New products get serial numbers continuing from updated products
      const productInsertValues = productsToInsert.map((p: any, i: number) =>
        buildProductRow(p, productsToUpdate.length + i + 1)
      );
      await db.insert(subscribeProductTable).values(productInsertValues);
    }
  }

  // FETCH LATEST DATA FOR METAFIELD UPDATE — parallel
  const [planRowResults2, options, products] = await Promise.all([
    db.select().from(subscribeTable).where(eq(subscribeTable.id, plan.id)).limit(1),
    db.select().from(subscribePlanOptionTable).where(eq(subscribePlanOptionTable.subscribeId, plan.id)),
    db.select().from(subscribeProductTable).where(eq(subscribeProductTable.subscribeId, plan.id)),
  ]);
  const planRow = planRowResults2[0];

  // Sync to Shopify: SPG, metafields, metaobject — all must succeed or save fails
  try {
    // 1. Create/recreate Selling Plan Group
    let sellingPlanGroupId = planRow.shopify_selling_plan_group_id;

    const spgPlanData = {
      id: planRow.id,
      title: planRow.title,
      internal_title: planRow.internal_title,
      options: options.map(opt => ({
        title: opt.title,
        optionCode: opt.optionCode,
        planFreq: opt.planFreq,
        planDuration: opt.planDuration,
        discount: opt.discount
      })),
      isAdminDisplay: planRow.subscription_api !== true,
    };

    if (sellingPlanGroupId && params.id !== "new") {
      await deleteSellingPlanGroup(admin.graphql, sellingPlanGroupId);
    }

    const sellingPlanResult = await createSellingPlanGroup(admin.graphql, spgPlanData, shopCurrency);

    if (!sellingPlanResult.success) {
      throw new Error(`Selling plan group failed: ${sellingPlanResult.error}`);
    }

    sellingPlanGroupId = sellingPlanResult.sellingPlanGroupId;
    await db.update(subscribeTable)
      .set({ shopify_selling_plan_group_id: sellingPlanGroupId })
      .where(eq(subscribeTable.id, plan.id));

    const productVariantIds = products.map(p => p.productVariantId).filter(Boolean);
    if (productVariantIds.length > 0) {
      const associateResult = await associateProductsWithSellingPlanGroup(
        admin.graphql,
        sellingPlanGroupId,
        productVariantIds
      );
      if (!associateResult.success) {
        throw new Error(`Failed to associate products with selling plan group: ${associateResult.error}`);
      }
    }

    // 2. Batch metafield update
    const variantIds = products.map(p => p.productVariantId);
    const existingMetafields = await batchGetVariantMetafields(admin, variantIds);

    const metafieldUpdates: Array<{ variantId: string; plansConfig: any }> = [];
    for (const product of products) {
      const existing = existingMetafields.get(product.productVariantId) || null;
      const metafieldResult = createVariantSpecificMetafieldJson(planRow, options, products, product.productVariantId);
      if (metafieldResult?.subscriptionData) {
        const merged = mergeSubscriptionWithExistingMetafield(metafieldResult.subscriptionData, planRow.subscribe_code, existing);
        metafieldUpdates.push({ variantId: product.productVariantId, plansConfig: merged });
      }
    }
    if (metafieldUpdates.length > 0) {
      await batchUpdateVariantMetafields(admin, metafieldUpdates);
    }

    // 3. Sync to metaobject for theme blocks.
    //
    // Shipping config comes from the shop-level cache (settings.shipping_sync)
    // + shop config (settings.shipping_rules), merged with plan-level overrides.
    // resolveEffectivePlanShipping is the single source of truth.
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
    } = resolveEffectivePlanShipping(plan as any, shopShippingRules, shopShipping);

    const subscribeForMetaobject = {
      id: plan.id,
      subscribe_code: planRow.subscribe_code,
      title: plan.title,
      internal_title: plan.internal_title,
      active: plan.active,
      subscription_api: plan.subscription_api,
      shopify_selling_plan_group_id: plan.shopify_selling_plan_group_id,
      shipping_type: effectiveShippingMode,
      shipping_countries: shippingCountries,
      // Preserve the custom-checkout shipping variantId per rate (shared helper) so a
      // plan save doesn't wipe it out of the metaobject's shipping_static_rates.
      shipping_static_rates: enrichRatesWithPersistedVariants(
        effectiveStaticRates,
        (planRow as any).dummy_shipping_variants,
      ),
      products: products.map(p => ({
        productVariantId: p.productVariantId,
        serialNumber: p.serialNumber,
        // Preserve the custom-checkout dummy variant map so a plan save doesn't
        // wipe it out of the metaobject's products_json.
        dummyVariants: (p as any).dummy_variants ?? null,
      })),
      options: options.map(opt => ({
        optionCode: opt.optionCode,
        title: opt.title,
        planFreq: opt.planFreq,
        planDuration: opt.planDuration,
        discount: opt.discount,
        freebies: opt.freebies,
        tag: opt.tag,
        plan_type: opt.plan_type,
        subtype: opt.subtype,
        subtype_config: opt.subtype_config,
        image: opt.image,
      })),
    };

    const metaobjectResult = await syncSubscribeToMetaobject(admin, shop, subscribeForMetaobject);
    if (!metaobjectResult.success) {
      throw new Error(`Metaobject sync failed: ${metaobjectResult.error || "unknown error"}`);
    }
  } catch (error) {
    return json({
      success: false,
      error: `Save failed: ${error instanceof Error ? error.message : "Shopify sync error"}`,
    });
  }

  // Only reach here if ALL syncs succeeded
  if (params.id === "new") {
    return redirect(`/app/subscribe/${plan.id}`);
  }

  return json({
    success: true,
    message: "Plan saved successfully",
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
const CELL_STYLE_CENTER = { ...CELL_STYLE, textAlign: 'center' as const };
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

function formatDiscount(discount: any): string {
  if (!discount) return "—";
  if (discount.type === "percentage") return `${discount.value}%`;
  if (discount.type === "amount") return `₹${discount.value}`;
  return "—";
}

// --- Sortable Row Component for Drag and Drop ---
function SortableRow({ id, idx, opt, children }: { id: string; idx: number; opt: any; children: React.ReactNode }) {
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
}

// --- Selling Plan Options Table (memoized) ---
interface SellingPlanOptionsTableProps {
  options: any[];
  onReorder: (reorderedOptions: any[]) => void;
  onAdd: () => void;
  onEdit: (idx: number) => void;
  onRemove: (idx: number) => void;
}

const SellingPlanOptionsTable = React.memo(({
  options,
  onReorder,
  onAdd,
  onEdit,
  onRemove,
}: SellingPlanOptionsTableProps) => {
  const resourceName = { singular: "option", plural: "options" };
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
    <Card roundedAbove="sm" padding="0">
      <Box paddingInline="400" paddingBlock="400">
        <InlineStack align="space-between" gap="200" direction="row">
          <Text as="h2" variant="headingMd">Selling Plan Options</Text>
          <Button primary onClick={onAdd}>Add Plan Option</Button>
        </InlineStack>
      </Box>
      {isMounted ? (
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
              resourceName={resourceName}
              itemCount={options.length}
              selectable={false}
              headings={[
                { title: "" },
                { title: "Title" },
                { title: "Tag" },
                { title: "Frequency" },
                { title: "Duration" },
                { title: "Payment Types" },
                { title: "Discount" },
                { title: "Freebies" },
                { title: "Actions", alignment: "center" },
              ]}
            >
              {options.map((opt, idx) => (
                <SortableRow key={idx} id={String(idx)} idx={idx} opt={opt}>
                  <td style={CELL_STYLE}>
                    {opt.tag?.label && (
                      <span
                        style={{
                          display: "inline-block",
                          background: opt.tag.color || "#888",
                          color: "#fff",
                          borderRadius: 8,
                          padding: "2px 8px",
                          fontSize: 12,
                        }}
                      >
                        {opt.tag.label}
                      </span>
                    )}
                  </td>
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
                    {formatDiscount(opt.discount)}
                  </td>
                  <td style={CELL_STYLE}>
                    {(opt.freebies && opt.freebies.length > 0)
                      ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <Icon source={GiftCardIcon} tone="base" />
                            ×{opt.freebies.length}
                          </span>
                        )
                      : "—"}
                  </td>
                  <td style={CELL_STYLE_CENTER}>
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
                </SortableRow>
              ))}
            </IndexTable>
          </SortableContext>
        </DndContext>
      ) : (
        <div suppressHydrationWarning style={{ minHeight: '100px' }} />
      )}
    </Card>
  );
});
SellingPlanOptionsTable.displayName = "SellingPlanOptionsTable";

// --- Products Table (memoized) ---
interface ProductsTableProps {
  products: any[];
  onSelect: () => void;
  onRemove: (idx: number) => void;
  isPickerOpen: boolean;
  shopCurrency: string;
}

const ProductsTable = React.memo(({
  products,
  onSelect,
  onRemove,
  isPickerOpen,
  shopCurrency,
}: ProductsTableProps) => {
  const resourceName = { singular: "variant", plural: "variants" };

  return (
    <Card roundedAbove="sm" padding="0">
      <Box paddingInline="400" paddingBlock="400">
        <InlineStack align="space-between" gap="200" direction="row">
          <Text as="h2" variant="headingMd">Product Variants</Text>
          <Button
            variant="primary"
            onClick={onSelect}
            loading={isPickerOpen}
            disabled={isPickerOpen}
          >
            {products.length === 0 ? 'Select Product Variants' : 'Modify Selection'}
          </Button>
        </InlineStack>
      </Box>

      {products.length === 0 && (
        <Box padding="400">
          <BlockStack gap="200" inlineAlign="center">
            <Text variant="bodyMd" tone="subdued" alignment="center">
              No product variants selected yet
            </Text>
            <Text variant="bodySm" tone="subdued" alignment="center">
              Click "Select Product Variants" above to choose specific variants for this subscription plan
            </Text>
          </BlockStack>
        </Box>
      )}

      {products.length > 0 && (
        <IndexTable
          resourceName={resourceName}
          itemCount={products.length}
          selectable={false}
          headings={[
            { title: "Image" },
            { title: "Product Title" },
            { title: "Variant Title" },
            { title: "Price", alignment: "end" },
            { title: "Actions", alignment: "center" },
          ]}
        >
          {products.map((product, idx) => {
            const variantId = product.variantId || product.productVariantId;
            return (
              <IndexTable.Row
                id={String(variantId)}
                key={variantId || idx}
                position={idx}
              >
                <IndexTable.Cell>
                  <img
                    src={product.productImage || ""}
                    alt={product.productAlt || ""}
                    width={40}
                    height={40}
                    style={{
                      borderRadius: 8,
                      background: "#eee",
                      objectFit: "cover",
                    }}
                  />
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text variant="bodyMd" fontWeight="medium">
                    {product.productTitle?.split(' - ')[0] || `Product ${product.productId}`}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text variant="bodyMd" tone="subdued">
                    {product.variantTitle || 'Default Variant'}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text variant="bodyMd" alignment="end">
                    {shopCurrency === 'INR'
                      ? `₹${product.variantPrice || '0.00'}`
                      : shopCurrency === 'USD'
                      ? `$${product.variantPrice || '0.00'}`
                      : `${shopCurrency} ${product.variantPrice || '0.00'}`}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Button
                    icon={DeleteIcon}
                    variant="plain"
                    tone="critical"
                    onClick={() => onRemove(idx)}
                    accessibilityLabel={`Remove ${product.variantTitle || 'variant'}`}
                  >
                    Remove
                  </Button>
                </IndexTable.Cell>
              </IndexTable.Row>
            );
          })}
        </IndexTable>
      )}

      {isPickerOpen && (
        <Box padding="400" borderColor="border-subdued" borderBlockStartWidth="025">
          <InlineStack gap="200" blockAlign="center">
            <Spinner size="small" />
            <Text variant="bodySm" tone="subdued">
              Opening resource picker...
            </Text>
          </InlineStack>
        </Box>
      )}

      {products.length > 0 && (
        <Box padding="400" borderColor="border-subdued" borderBlockStartWidth="025">
          <InlineStack gap="400" blockAlign="center" wrap={false}>
            <Text variant="bodySm" tone="subdued">
              {products.length} / {MAX_VARIANTS_PER_PLAN} variant{products.length === 1 ? '' : 's'} selected
            </Text>
            <Text variant="bodySm" tone="subdued">
              {new Set(products.map(p => p.productId)).size} unique product{new Set(products.map(p => p.productId)).size === 1 ? '' : 's'}
            </Text>
          </InlineStack>
        </Box>
      )}
    </Card>
  );
});
ProductsTable.displayName = "ProductsTable";

export default function PlanForm() {
  const errors = useActionData()?.errors || {};
  const plan = useLoaderData();
  const isDeleted = !!plan?.deletedAt;

  const shopCurrency = plan.shopCurrency || "USD"; // Default to USD if not provided

  // State variables
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  // Modal state
  const [modalState, setModalState] = useState({
    isOpen: false,
    type: null, // 'conflict', 'error', 'info', 'pause', 'resume', 'delete'
    title: '',
    message: '',
    onConfirm: null,
    confirmLabel: 'Confirm',
    tone: 'warning'
  });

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


  
  // Move the initialization logic to a helper function
const initializeFormState = (planData) => {
  return {
    ...planData,
    plan_type: planData?.plan_type ? true : false,
    subscription_api: planData?.subscription_api ? true : false,
    options: planData?.options?.length ? planData.options.map(opt => ({
      ...opt,
      subtype_prepaid: opt.subtype_prepaid ?? opt.subtype_config?.prepaid ?? true,
      subtype_pay_as_you_go: opt.subtype_pay_as_you_go ?? opt.subtype_config?.pay_as_you_go ?? false,
      minDeliveries: opt.subtype_config?.min_duration || 2,
      maxDeliveries: opt.subtype_config?.max_duration || 12,
    })) : [],
    products: planData?.products || [],
    // Plan-level shipping override: null = inherit shop default, else explicit mode.
    shipping_type: planData?.shipping_type ?? null,
    // Plan-level static-rate price overrides: { [rateId]: { price } }
    shipping_static_overrides: planData?.shipping_static_overrides ?? {},
  };
};


  const [formState, setFormState] = useState(() => initializeFormState(plan));
  const [cleanFormState, setCleanFormState] = useState(() => initializeFormState(plan));

  const isEditMode = Boolean(plan.id);
  const nav = useNavigation();
  const isSaving = nav.state === "submitting" && nav.formData?.get("action") !== "delete";
  const isDeleting = nav.state === "submitting" && nav.formData?.get("action") === "delete";
  const navigate = useNavigate();
  const submit = useSubmit();

  // Plan Option Modal state
  const [modalActive, setModalActive] = useState(false);
  const [editingOptionIdx, setEditingOptionIdx] = useState<number | null>(null);

  // Handle action responses — success toast or error banner
  const actionData = useActionData();
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    if (actionData?.success) {
      setSaveError(null);
      if (actionData.navigateTo) navigate(actionData.navigateTo);
      if (actionData.message) (window as any).shopify?.toast?.show(actionData.message);
    } else if (actionData?.error) {
      setSaveError(actionData.error);
    }
  }, [actionData, navigate]);

  // Plan Option Modal handlers
  const handleOpenModal = useCallback(() => {
    setEditingOptionIdx(null);
    setModalActive(true);
  }, []);

  const handleEditOption = useCallback((idx: number) => {
    setEditingOptionIdx(idx);
    setModalActive(true);
  }, []);

  const handleCloseModal = useCallback(() => {
    setModalActive(false);
    setEditingOptionIdx(null);
  }, []);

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
  const handleChange = useCallback((field, value) => {
    setFormState(fs => ({ ...fs, [field]: value }));
  }, []);

  const removeOption = useCallback((idx) => {
    setFormState(fs => ({
      ...fs,
      options: fs.options.filter((_, i) => i !== idx),
    }));
  }, []);

  const processSelection = useCallback((selection) => {
    const currentlySelectedVariantIds = formState.products.map(p => p.variantId || p.productVariantId);
    const newSelections = [];

    selection.forEach(product => {
      if (product.variants && product.variants.length > 0) {
        product.variants.forEach(variant => {
          if (currentlySelectedVariantIds.includes(variant.id)) {
            return;
          }

          newSelections.push({
            productId: product.id,
            variantId: variant.id,
            productVariantId: variant.id,
            productTitle: product.title,
            productHandle: product.handle,
            productAlt: product.images?.[0]?.altText || '',
            productImage: product.images?.[0]?.originalSrc || '',
            variantTitle: variant.title || 'Default',
            variantSku: variant.sku || '',
            variantPrice: variant.price || '0',
          });
        });
      }
    });

    // Cap at MAX_VARIANTS_PER_PLAN
    const remaining = MAX_VARIANTS_PER_PLAN - formState.products.length;
    if (remaining <= 0) {
      openModal('error', 'Variant Limit Reached', `Maximum ${MAX_VARIANTS_PER_PLAN} variants per plan. Please remove some variants before adding more.`, null, 'OK');
      return;
    }
    if (newSelections.length > remaining) {
      const dropped = newSelections.length - remaining;
      newSelections.splice(remaining);
      openModal('info', 'Some Variants Not Added', `Only ${remaining} of ${remaining + dropped} new variants were added to stay within the ${MAX_VARIANTS_PER_PLAN} variant limit.`, closeModal, 'OK', 'info');
    }

    setFormState(fs => ({
      ...fs,
      products: [...fs.products, ...newSelections],
    }));

    if (newSelections.length === 0) {
      openModal(
        'info',
        'No Variants Added',
        'All selected variants are already in this plan.',
        closeModal,
        'OK',
        'info'
      );
    }
  }, [formState.products, openModal, closeModal]);

  const buildInitialSelection = (products) => {
    const productGroups = {};
    products.forEach(product => {
      if (!productGroups[product.productId]) {
        productGroups[product.productId] = { id: product.productId, variants: [] };
      }
      const variantId = product.variantId || product.productVariantId;
      if (variantId) {
        productGroups[product.productId].variants.push({ id: variantId });
      }
    });
    return Object.values(productGroups);
  };

  const selectProduct = useCallback(async () => {
    setIsPickerOpen(true);
    try {
      const selection = await window.shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: true,
        selectionIds: buildInitialSelection(formState.products),
        filter: {
          variants: true,
          archived: false,
          draft: false,
        },
        query: "published_status:published",
      });

      if (!selection || selection.length === 0) {
        return;
      }

      processSelection(selection);

    } catch (error) {
      openModal(
        'error',
        'Error',
        `An error occurred while selecting variants: ${error.message}`,
        closeModal,
        'OK',
        'critical'
      );
    } finally {
      setIsPickerOpen(false);
    }
  }, [processSelection, openModal, closeModal, formState.products]);

  const removeProduct = useCallback((idx) => {
    const updatedProducts = formState.products.filter((_, i) => i !== idx);

    setFormState(fs => ({
      ...fs,
      products: updatedProducts,
    }));
  }, [formState.products]);

// Shipping-zone data for the metaobject comes from the shop-level cache at save
// time (settings.shipping_sync), so the plan editor no longer gates save on a
// per-plan fetch. Save discipline is handled by the other form validations.

const variantsCount = useMemo(() =>
  formState.products.reduce((sum, p) =>
    sum + (p.variants?.length || (p.productVariantId ? 1 : 0)), 0),
  [formState.products]
);

const handleSave = useCallback(() => {
  // Validation: Require title
  if (!formState.title.trim()) {
    openModal(
      "error",
      "Title Required",
      "Please enter a plan title.",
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
      "Please select at least one product variant for this subscription plan.",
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
      `Maximum ${MAX_VARIANTS_PER_PLAN} product variants allowed per plan. You have ${formState.products.length}. Please remove some variants.`,
      null,
      "OK"
    );
    return;
  }

  // Validation: Require at least one plan option
  if (formState.options.length === 0) {
    openModal(
      "error",
      "Plan Options Required",
      "Please add at least one frequency plan option for this subscription.",
      null,
      "OK"
    );
    return;
  }

  submit(
    {
      title: formState.title,
      internal_title: formState.internal_title,
      plan_type: formState.plan_type ? "1" : "0",
      subscription_api: formState.subscription_api ? "1" : "0",
      options: JSON.stringify(formState.options),
      products: JSON.stringify(formState.products),
      // Plan-level shipping override. Empty string = inherit shop default (null column).
      shipping_type: formState.shipping_type ?? "",
      shipping_static_overrides: JSON.stringify(formState.shipping_static_overrides ?? {}),
    },
    { method: "post" }
  );
  
  // Update clean state AFTER submit to prevent double-saves
  setCleanFormState({ ...formState });
}, [formState, isEditMode, cleanFormState, submit, openModal]);

  const handleOptionsReorder = useCallback((reorderedOptions: any[]) => {
    handleChange('options', reorderedOptions);
  }, [handleChange]);


  // --- MAIN RENDER ---
  const hasChanges = useMemo(
    () => !shallowEqual(formState, cleanFormState) && !modalActive,
    [formState, cleanFormState, modalActive]
  );

  // Save bar visibility control
  useEffect(() => {
    if (typeof shopify !== 'undefined' && shopify.saveBar) {
      if (hasChanges) {
        shopify.saveBar.show('plan-save-bar');
      } else {
        shopify.saveBar.hide('plan-save-bar');
      }
    }
  }, [hasChanges]);

  const handleSaveBarSave = useCallback(() => {
    handleSave();
  }, [handleSave]);

  const handleSaveBarDiscard = useCallback(() => {
    setFormState(cleanFormState);
  }, [cleanFormState]);

  return (
    <>
    {/* Loading overlay to prevent editing during save */}
    {isSaving && (
      <div style={LOADING_OVERLAY_STYLE}>
        <div style={LOADING_BOX_STYLE}>
          <span className="Polaris-Spinner Polaris-Spinner--sizeLarge" />
          <Text variant="bodyMd" fontWeight="semibold">
            {plan.id ? "Saving plan..." : "Creating plan..."}
          </Text>
        </div>
      </div>
    )}

    {!isDeleted && (
      <ui-save-bar id="plan-save-bar">
        <button variant="primary" onClick={handleSaveBarSave} disabled={isSaving}>
          {plan.id ? "Save" : "Create Plan"}
        </button>
        <button onClick={handleSaveBarDiscard} disabled={isSaving}>Discard</button>
      </ui-save-bar>
    )}
    <Page
      title={plan.subscribe_code ? `Edit Plan - ${plan.subscribe_code}` : "Create Plan"}
      backAction={{ content: "All Plans", onAction: () => { if (!hasChanges) navigate("/app/subscriptions"); } }}
      primaryAction={
        plan.id && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Text as="span" fontWeight="bold">
              {isDeleted ? (
                <span style={{
                  display: "inline-block", padding: "3px 14px",
                  background: "#d72c0d", color: "#fff",
                  borderRadius: 8, fontSize: 14, fontWeight: 600,
                }}>Deleted</span>
              ) : plan.active ? (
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
      secondaryActions={plan.id && !isDeleted ? [
        plan.active
          ? {
              content: "Pause Plan",
              tone: "warning",
              onAction: () => {
                openModal(
                  'pause',
                  'Pause Plan',
                  'Pause this plan? Customers will not be able to subscribe.',
                  () => {
                    submit({ action: "pause" }, { method: "post" });
                    closeModal();
                  },
                  'Pause Plan',
                  'warning'
                );
              },
              disabled: isSaving || isDeleting,
            }
          : {
              content: "Resume Plan",
              tone: "success",
              onAction: () => {
                openModal(
                  'resume',
                  'Resume Plan',
                  'Resume this plan? Customers will be able to subscribe again.',
                  () => {
                    submit({ action: "resume" }, { method: "post" });
                    closeModal();
                  },
                  'Resume Plan',
                  'success'
                );
              },
              disabled: isSaving || isDeleting,
            },
        {
          content: "Delete Plan",
          icon: DeleteIcon,
          destructive: true,
          onAction: () => {
            openModal(
              'delete',
              'Delete Plan',
              'Are you sure you want to delete this plan? This action cannot be undone.',
              () => {
                submit({ action: "delete" }, { method: "post" });
                closeModal();
              },
              'Delete Plan',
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
              This plan was deleted on {new Date(plan.deletedAt).toLocaleDateString()}. It is read-only —
              existing customer subscriptions continue to bill, but the plan cannot be re-enabled or edited.
            </p>
          </Banner>
        </div>
      )}
      {saveError && (
        <div style={{ maxWidth: "1400px", margin: "0 auto 12px auto" }}>
          <Banner tone="critical" onDismiss={() => setSaveError(null)}>
            <p>{saveError}</p>
          </Banner>
        </div>
      )}
      <div
        className="plan-form-wrapper"
        style={{
          maxWidth: "1400px",
          margin: "0 auto 40px auto",
          ...(isDeleted ? { pointerEvents: "none" as const, opacity: 0.6 } : {}),
        }}
      >
        <InlineGrid columns={{ xs: 1, md: "2fr 1fr" }} gap="400">
          <BlockStack gap="400">
            <Card roundedAbove="sm">
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Title</Text>
                <TextField
                  id="title"
                  helpText="This will be visible to customers"
                  label="Plan Name"
                  labelHidden
                  autoComplete="off"
                  value={formState.title}
                  onChange={v => handleChange("title", v)}
                  error={errors.title}
                />
                <TextField
                  id="internal_title"
                  label="Internal Title"
                  value={formState.internal_title || ""}
                  onChange={v => handleChange("internal_title", v)}
                  helpText="Optional. Only visible to staff."
                />
              </BlockStack>
            </Card>
            <SellingPlanOptionsTable
              options={formState.options}
              onReorder={handleOptionsReorder}
              onAdd={handleOpenModal}
              onEdit={handleEditOption}
              onRemove={removeOption}
            />
            <ProductsTable
              products={formState.products}
              onSelect={selectProduct}
              onRemove={removeProduct}
              isPickerOpen={isPickerOpen}
              shopCurrency={shopCurrency}
            />
            {/* Only show shipping for non-subscription API plans */}
            {!formState.subscription_api && (
              <PlanShippingSection
                shopDefaultMode={plan.shopShippingConfig?.default_mode ?? "static"}
                shopStaticRates={plan.shopShippingConfig?.static_rates ?? []}
                countries={plan.shopCountries ?? []}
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
            )}
          </BlockStack>
          
          <BlockStack gap={{ xs: "400", md: "200" }}>
            <PlanSummaryCard
              title={formState.title}
              productsCount={formState.products.length}
              variantsCount={variantsCount}
              options={formState.options}
            />
          </BlockStack>
        </InlineGrid>
      </div>

      {/* Plan Option Modal */}
      <PlanOptionModal
        open={modalActive}
        onClose={handleCloseModal}
        onSave={handleSaveOption}
        initialData={editingOptionIdx !== null ? formState.options[editingOptionIdx] : undefined}
        isEditing={editingOptionIdx !== null}
        orderSettings={plan.orderSettings}
      />

      {/* Confirmation Modal */}
      <Modal
        open={modalState.isOpen}
        onClose={closeModal}
        title={modalState.title}
        primaryAction={{
          content: modalState.confirmLabel,
          onAction: () => {
            if (modalState.onConfirm) {
              modalState.onConfirm();
            }
          },
          tone: modalState.tone,
        }}
        secondaryActions={[
          {
            content: 'Cancel',
            onAction: closeModal,
          },
        ]}
      >
        <Modal.Section>
          <Text as="p" style={{ whiteSpace: 'pre-line' }}>
            {modalState.message}
          </Text>
        </Modal.Section>
      </Modal>
    </Page>
    </>
  );
}