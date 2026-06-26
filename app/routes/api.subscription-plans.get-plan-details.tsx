import { json } from "@remix-run/node";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { db } from "../db.server";
import {
  subscribeTable,
  subscribeProductTable,
  subscribePlanOptionTable,
  bundleTable
} from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { authenticate } from "../shopify.server";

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
    
    const { variantId, sellingPlanGroupId } = await request.json();
    
    if (!variantId || !sellingPlanGroupId) {
      return json({ 
        success: false, 
        error: "Missing required parameters: variantId and sellingPlanGroupId" 
      }, { status: 400 });
    }

    console.log('🔍 Looking for plan with:', { variantId, sellingPlanGroupId, shop });

    // First, find the subscription plan by matching the selling plan group ID
    // The sellingPlanGroupId is stored as shopify_selling_plan_group_id in your subscribeTable
    const plans = await db
      .select()
      .from(subscribeTable)
      .where(
        and(
          eq(subscribeTable.shop, shop),
          eq(subscribeTable.shopify_selling_plan_group_id, sellingPlanGroupId)
        )
      )
      .limit(1);

    if (!plans || plans.length === 0) {
      // Check bundleTable
      const bundles = await db
        .select()
        .from(bundleTable)
        .where(
          and(
            eq(bundleTable.shop, shop),
            eq(bundleTable.shopify_selling_plan_group_id, sellingPlanGroupId)
          )
        )
        .limit(1);

      if (bundles && bundles.length > 0) {
        const bundle = bundles[0];
        return json({
          success: true,
          type: 'bundle',
          plan: { id: bundle.id, title: bundle.title }
        }, {
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, Authorization",
          }
        });
      }

      return json({
        success: false,
        error: "Plan not found for the given selling plan group ID"
      });
    }

    const plan = plans[0];

    // Get the plan options
    const options = await db
      .select()
      .from(subscribePlanOptionTable)
      .where(
        and(
          eq(subscribePlanOptionTable.subscribeId, plan.id),
          eq(subscribePlanOptionTable.shop, shop)
        )
      );

    // Format the response to match the form state structure
    const planDetails = {
      id: plan.id,
      title: plan.title,
      internal_title: plan.internal_title || '',
      plan_type: plan.plan_type,
      subscription_api: plan.subscription_api,
      options: options.map((opt) => ({
        id: opt.id,
        title: opt.title,
        optionCode: opt.optionCode,
        planFreq: opt.planFreq,
        planDuration: opt.planDuration,
        discount: opt.discount,
        freebies: Array.isArray(opt.freebies)
          ? opt.freebies
          : typeof opt.freebies === "string"
            ? opt.freebies
              ? JSON.parse(opt.freebies)
              : []
            : [],
      }))
    };

    console.log('📦 Returning plan details:', planDetails);

    return json({
      success: true,
      type: 'subscription',
      plan: planDetails
    }, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      }
    });

  } catch (error) {
    console.error('Error fetching plan details:', error);
    return json({ 
      success: false, 
      error: "Internal server error while fetching plan details" 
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