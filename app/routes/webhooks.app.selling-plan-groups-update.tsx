import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import {
  subscribeTable,
  subscribeProductTable,
  subscribePlanOptionTable,
  bundleTable,
  bundleProductTable,
  bundlePlanOptionTable
} from "../../drizzle/schema";
import { eq, and, inArray, sql } from "drizzle-orm";
import { clearMetafield, updateMetafield, createVariantSpecificMetafieldJson } from "../models/Subscribe.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const { topic, shop, payload, admin } = await authenticate.webhook(request);
    
    console.log('📡 Selling Plan Groups Update Webhook:', { topic, shop });
    console.log('📦 Payload:', JSON.stringify(payload, null, 2));

    // Extract selling plan group data
    const sellingPlanGroupId = `gid://shopify/SellingPlanGroup/${payload.id}`;
    const productVariants = payload.product_variants || [];
    const products = payload.products || [];

    console.log('🔍 Processing selling plan group update:', {
      sellingPlanGroupId,
      productVariantsCount: productVariants.length,
      productsCount: products.length
    });

    // Find the corresponding plan/bundle in our database
    // First check subscriptions
    const existingPlans = await db
      .select()
      .from(subscribeTable)
      .where(
        and(
          eq(subscribeTable.shop, shop),
          eq(subscribeTable.shopify_selling_plan_group_id, sellingPlanGroupId)
        )
      )
      .limit(1);

    // If not found in subscriptions, check bundles
    const existingBundles = await db
      .select()
      .from(bundleTable)
      .where(
        and(
          eq(bundleTable.shop, shop),
          eq(bundleTable.shopify_selling_plan_group_id, sellingPlanGroupId)
        )
      )
      .limit(1);

    // Determine which type we found
    let entityType: 'subscription' | 'bundle' | null = null;
    let entity: any = null;

    if (existingPlans.length > 0) {
      entityType = 'subscription';
      entity = existingPlans[0];
      console.log('✅ Found matching subscription plan:', entity.id, entity.title);
    } else if (existingBundles.length > 0) {
      entityType = 'bundle';
      entity = existingBundles[0];
      console.log('✅ Found matching bundle:', entity.id, entity.title);
    } else {
      console.log('❌ No matching plan or bundle found in database for selling plan group:', sellingPlanGroupId);
      return new Response('No matching plan or bundle found', { status: 200 });
    }

    const plan = entity; // For backward compatibility with existing code

    // Bundles use isAdminDisplay selling plan groups for product grouping only
    // They should NOT auto-sync variants via webhook - managed via bundle form only
    if (entityType === 'bundle') {
      console.log('ℹ️ Bundle detected - skipping webhook sync (bundles are managed via admin form only)');
      return new Response('Bundle selling plan group - no webhook sync needed', { status: 200 });
    }

    // Get current products/variants in our database (subscriptions only from here)
    const currentProducts = await db
      .select()
      .from(subscribeProductTable)
      .where(
        and(
          eq(subscribeProductTable.subscribeId, plan.id),
          eq(subscribeProductTable.shop, shop)
        )
      );

    const currentVariantIds = new Set(currentProducts.map(p => p.productVariantId));
    
    // Extract variant IDs from webhook payload
    // Note: When products are added to selling plan groups, ALL their variants are included
    // We need to fetch variants for products in the payload
    let webhookVariantIds = new Set([
      ...productVariants.map((variant: any) => `gid://shopify/ProductVariant/${variant.id}`)
    ]);

    // If products are included, fetch their variants via GraphQL
    if (products.length > 0) {
      console.log('🔍 Fetching variants for products:', products.map(p => p.id));
      
      for (const product of products) {
        const productId = `gid://shopify/Product/${product.id}`;
        
        try {
          const response = await admin.graphql(`
            query getProductVariants($id: ID!) {
              product(id: $id) {
                variants(first: 250) {
                  edges {
                    node {
                      id
                    }
                  }
                }
              }
            }
          `, {
            variables: { id: productId }
          });

          const result = await response.json();
          const variants = result.data?.product?.variants?.edges || [];
          
          variants.forEach((edge: any) => {
            webhookVariantIds.add(edge.node.id);
          });
          
          console.log('📦 Found', variants.length, 'variants for product', product.title);
        } catch (error) {
          console.error('❌ Failed to fetch variants for product:', productId, error);
        }
      }
    }

    webhookVariantIds = new Set([...webhookVariantIds]); // Convert back to Set

    console.log('📊 Comparison:', {
      currentVariants: Array.from(currentVariantIds),
      webhookVariants: Array.from(webhookVariantIds),
    });

    // Find newly added variants
    const addedVariants = [...webhookVariantIds].filter(id => !currentVariantIds.has(id));
    
    // Find removed variants  
    const removedVariants = [...currentVariantIds].filter(id => !webhookVariantIds.has(id));

    console.log('🔄 Changes detected:', {
      added: addedVariants,
      removed: removedVariants
    });

    // Process additions
    if (addedVariants.length > 0) {
      console.log('➕ Adding new variants to plan:', addedVariants);
      
      // Get plan options for metafield creation
      const planOptions = await db
        .select()
        .from(subscribePlanOptionTable)
        .where(
          and(
            eq(subscribePlanOptionTable.subscribeId, plan.id),
            eq(subscribePlanOptionTable.shop, shop)
          )
        );

      // For each new variant, get product details and add to database
      for (const variantId of addedVariants) {
        try {
          // Get variant and product details
          const response = await admin.graphql(`
            query getVariantDetails($id: ID!) {
              productVariant(id: $id) {
                id
                product {
                  id
                  title
                  handle
                }
              }
            }
          `, {
            variables: { id: variantId }
          });

          const result = await response.json();
          const variant = result.data?.productVariant;
          
          if (variant) {
            const product = variant.product;
            
            // Get the next serial number for this plan (position in the plan group)
            const maxSerialResult = await db
              .select({ maxSerial: sql<number>`COALESCE(MAX(serial_number), 0)` })
              .from(subscribeProductTable)
              .where(
                and(
                  eq(subscribeProductTable.subscribeId, plan.id),
                  eq(subscribeProductTable.shop, shop)
                )
              );
            
            const nextSerial = (maxSerialResult[0]?.maxSerial || 0) + 1;

            // Insert into database
            const insertData = {
              subscribeId: plan.id,
              shop: shop,
              productId: product.id,
              productHandle: product.handle,
              productVariantId: variantId,
              serialNumber: nextSerial // Position in the plan group
            };
            
            await db.insert(subscribeProductTable).values(insertData);
            console.log('✅ Added variant to database:', product.title, variantId);
            
            // Create and update metafield
            const currentProducts = await db
              .select()
              .from(subscribeProductTable)
              .where(
                and(
                  eq(subscribeProductTable.subscribeId, plan.id),
                  eq(subscribeProductTable.shop, shop)
                )
              );

            const variantMetafield = createVariantSpecificMetafieldJson(
              plan,
              planOptions,
              currentProducts,
              variantId
            );
            
            if (variantMetafield) {
              await updateMetafield(admin, variantId, variantMetafield);
              console.log('✅ Updated metafield for variant:', variantId);
            }
            
          } else {
            console.error('❌ Could not fetch variant details for:', variantId);
          }
        } catch (error) {
          console.error('❌ Error adding variant:', variantId, error);
        }
      }
      
      console.log('✅ Added', addedVariants.length, 'variants to plan');
    }

    // Process removals
    if (removedVariants.length > 0) {
      console.log('➖ Removing variants from plan:', removedVariants);
      
      // Use admin client for metafield clearing (already authenticated above)
      
      // Remove from database
      await db
        .delete(subscribeProductTable)
        .where(
          and(
            eq(subscribeProductTable.subscribeId, plan.id),
            eq(subscribeProductTable.shop, shop),
            inArray(subscribeProductTable.productVariantId, removedVariants)
          )
        );
      
      // Clear metafields for removed variants
      for (const variantId of removedVariants) {
        try {
          await clearMetafield(admin, variantId);
          console.log('🧹 Cleared metafield for variant:', variantId);
        } catch (error) {
          console.error('❌ Failed to clear metafield for variant:', variantId, error);
        }
      }
      
      console.log('✅ Removed', removedVariants.length, 'variants from database and cleared metafields');
    }

    return new Response('Selling plan group update processed', { status: 200 });

  } catch (error) {
    console.error('❌ Error processing selling plan groups update webhook:', error);
    return new Response('Error processing webhook', { status: 500 });
  }
};