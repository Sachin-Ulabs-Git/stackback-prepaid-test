import { json } from "@remix-run/node";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { db } from "../db.server";
import { 
  subscribeTable, 
  subscribePlanOptionTable,
  subscribeProductTable 
} from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { authenticate } from "../shopify.server";
import { 
  updateMetafield,
  createVariantSpecificMetafieldJson,
} from "../models/Subscribe.server";
import {
  createSellingPlanGroup,
  deleteSellingPlanGroup,
  associateProductsWithSellingPlanGroup,
} from "../services/subscription.server";

// Handle CORS preflight requests
export async function loader({ request }: LoaderFunctionArgs) {
  return json({}, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    }
  });
}

export async function action({ request }: ActionFunctionArgs) {
  try {
    const { admin, session } = await authenticate.admin(request);
    const shop = session.shop;
    
    const { planId, planData } = await request.json();
    
    if (!planId || !planData) {
      return json({ 
        success: false, 
        error: "Missing required parameters: planId and planData" 
      }, { status: 400 });
    }

    console.log('🔄 Updating plan:', { planId, shop, planData });

    // 1. Update the main plan record in database
    const updateResult = await db
      .update(subscribeTable)
      .set({
        title: planData.title,
        internal_title: planData.internal_title || null,
        plan_type: planData.plan_type,
        subscription_api: planData.subscription_api, // Should always be false now
      })
      .where(
        and(
          eq(subscribeTable.id, planId),
          eq(subscribeTable.shop, shop)
        )
      )
      .returning();

    if (!updateResult.length) {
      return json({ 
        success: false, 
        error: "Plan not found or could not be updated" 
      }, { status: 404 });
    }

    const updatedPlan = updateResult[0];

    // 2. Update plan options - delete existing and insert new ones
    await db
      .delete(subscribePlanOptionTable)
      .where(
        and(
          eq(subscribePlanOptionTable.subscribeId, planId),
          eq(subscribePlanOptionTable.shop, shop)
        )
      );

    if (planData.options && planData.options.length > 0) {
      const optionInserts = planData.options.map((option: any, index: number) => ({
        subscribeId: planId,
        shop: shop,
        optionCode: option.optionCode || (index + 1001), // Use existing or generate
        title: option.title,
        planFreq: option.planFreq,
        planDuration: option.planDuration,
        tag: option.tag || null,
        discount: option.discount || null,
        freebies: option.freebies || null,
      }));

      await db
        .insert(subscribePlanOptionTable)
        .values(optionInserts);
    }

    console.log('✅ Database updated successfully');

    // 3. Get existing products for this plan
    const existingProducts = await db
      .select()
      .from(subscribeProductTable)
      .where(
        and(
          eq(subscribeProductTable.subscribeId, planId),
          eq(subscribeProductTable.shop, shop)
        )
      );

    // 4. Update selling plan group (titles/descriptions only, keep dummy structure)
    if (updatedPlan.shopify_selling_plan_group_id) {
      console.log('🔄 Updating selling plan group:', updatedPlan.shopify_selling_plan_group_id);
      
      // Delete and recreate selling plan group to update titles
      await deleteSellingPlanGroup(admin.graphql, updatedPlan.shopify_selling_plan_group_id);
      
      // Create new selling plan group with updated titles
      const sellingPlanResult = await createSellingPlanGroup(
        admin.graphql, 
        {
          id: planId,
          title: planData.title,
          internal_title: planData.internal_title,
          options: planData.options || [],
          isAdminDisplay: true // Always admin display (dummy plans)
        }, 
        'USD' // TODO: Get from shop
      );

      if (sellingPlanResult.success) {
        const newSellingPlanGroupId = sellingPlanResult.sellingPlanGroupId;
        
        // Update plan with new selling plan group ID
        await db.update(subscribeTable)
          .set({ shopify_selling_plan_group_id: newSellingPlanGroupId })
          .where(eq(subscribeTable.id, planId));
        
        // Re-associate existing products with new selling plan group
        if (existingProducts.length > 0) {
          const productVariantIds = existingProducts.map(p => p.productVariantId);
          await associateProductsWithSellingPlanGroup(
            admin.graphql,
            newSellingPlanGroupId,
            productVariantIds
          );
          console.log('✅ Re-associated products with updated selling plan group');
        }
        
        console.log('✅ Selling plan group updated successfully');
      } else {
        console.error('❌ Failed to update selling plan group:', sellingPlanResult.error);
      }
    }

    // 5. Update metafields for all existing products
    if (existingProducts.length > 0) {
      console.log('🔄 Updating metafields for', existingProducts.length, 'products');
      
      for (const product of existingProducts) {
        const variantMetafield = createVariantSpecificMetafieldJson(
          updatedPlan,
          planData.options || [],
          existingProducts,
          product.productVariantId
        );
        
        if (variantMetafield) {
          await updateMetafield(admin, product.productVariantId, variantMetafield);
        }
      }
      
      console.log('✅ Metafields updated successfully');
    }

    return json({ 
      success: true, 
      message: "Plan updated successfully",
      updatedPlan: {
        id: updatedPlan.id,
        title: updatedPlan.title,
        internal_title: updatedPlan.internal_title,
        plan_type: updatedPlan.plan_type,
        subscription_api: updatedPlan.subscription_api
      }
    }, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      }
    });

  } catch (error) {
    console.error('Error updating plan:', error);
    return json({ 
      success: false, 
      error: "Internal server error while updating plan: " + error.message 
    }, { 
      status: 500,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS", 
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      }
    });
  }
}