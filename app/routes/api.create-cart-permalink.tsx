// app/routes/api.create-cart-permalink.tsx
import { json } from "@remix-run/node";
import type { ActionFunctionArgs } from "@remix-run/node";
import { db } from "../db.server";
import { subscribeTable, subscribePlanOptionTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";

// Enhanced cart permalink creation function
async function createCartPermalink(requestData) {
  const { type, shop, selectedVariants, planId, swapDetails } = requestData;

  console.log(`🔗 Creating cart permalink for type: ${type}`);

  let properties = {};
  
  if (type === "subscription") {
    // Original subscription logic
    const [plan] = await db
      .select()
      .from(subscribeTable)
      .where(eq(subscribeTable.id, planId))
      .limit(1);

    if (!plan) {
      throw new Error("Subscription plan not found");
    }

    const planOptions = await db
      .select()
      .from(subscribePlanOptionTable)
      .where(eq(subscribePlanOptionTable.subscribeId, planId));

    if (planOptions.length === 0) {
      throw new Error("No plan options found for this subscription");
    }

    const selectedOption = planOptions[0];

    properties = {
      plan_option_code: selectedOption.optionCode.toString(),
      plan_option_title: selectedOption.title,
      subscription_frequency: selectedOption.planFreq.value.toString(),
      subscription_unit: selectedOption.planFreq.unit,
      subscription_duration: selectedOption.planDuration.toString(),
      _subscription_plan_id: planId.toString(),
      _created_by: "admin_manual"
    };
  } else if (type === "product_swap") {
    // New product swap logic
    console.log("🔄 Creating cart for product swap:", swapDetails);
    
    properties = {
      _swap_type: "product_replacement",
      _original_product: swapDetails.originalProduct.title,
      _original_variant_id: swapDetails.originalProduct.variantId,
      _original_price: swapDetails.originalProduct.price.toString(),
      _new_product: swapDetails.newProduct.title,
      _new_variant_id: swapDetails.newProduct.variantId,
      _new_price: swapDetails.newProduct.price.toString(),
      _price_difference: swapDetails.priceDifference.toString(),
      _original_order_date: swapDetails.orderDetails.datetime,
      _swap_created_by: "admin",
      _swap_created_at: new Date().toISOString(),
      _swap_reason: "admin_product_replacement"
    };
  } else {
    throw new Error(`Unsupported cart type: ${type}`);
  }

  // Base64 encode properties (URL-safe, UTF-8). Buffer utf-8 (not btoa, which is
  // Latin1-only and throws on non-ASCII plan/product titles) — matches the
  // ?properties= encoder in app/utils/order-edit-cart.ts.
  const encoded = Buffer.from(JSON.stringify(properties), "utf-8").toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  // Build cart URL with variants and properties
  const variantPairs = selectedVariants.map(v => {
    const variantId = v.variantId.replace('gid://shopify/ProductVariant/', '');
    return `${variantId}:${v.quantity}`;
  }).join(',');

  // Ensure shop domain format is correct
  let cleanShopDomain = shop;

  console.log("🔗 Input shop domain:", shop);

  // Remove protocol if present
  cleanShopDomain = cleanShopDomain.replace(/^https?:\/\//, '');

  // Remove trailing slash
  cleanShopDomain = cleanShopDomain.replace(/\/$/, '');

  // Remove any admin prefix
  cleanShopDomain = cleanShopDomain.replace(/^admin\./, '');

  // If it doesn't have .myshopify.com, add it
  if (!cleanShopDomain.includes('.myshopify.com')) {
    cleanShopDomain = `${cleanShopDomain}.myshopify.com`;
  }

  const cartUrl = `https://${cleanShopDomain}/cart/${variantPairs}?properties=${encoded}`;

  console.log(`✅ Cart URL created for shop '${shop}' -> '${cleanShopDomain}': ${cartUrl}`);

  return {
    checkoutUrl: cartUrl,
    properties: properties,
    variants: selectedVariants,
    encodedProperties: encoded,
    type: type
  };
}

export async function action({ request }: ActionFunctionArgs) {
  try {
    if (request.method !== "POST") {
      return json({ success: false, error: "Method not allowed" }, { status: 405 });
    }

    const body = await request.json();
    const { type = "subscription" } = body; // Default to subscription for backward compatibility

    console.log(`🔗 Cart permalink request type: ${type}`);

    if (type === "subscription") {
      // Original subscription logic
      const { shop, planId, selectedVariants } = body;

      if (!shop || !planId || !selectedVariants || !Array.isArray(selectedVariants)) {
        return json({ 
          success: false, 
          error: "Missing required fields: shop, planId, or selectedVariants" 
        }, { status: 400 });
      }

      if (selectedVariants.length === 0) {
        return json({ 
          success: false, 
          error: "At least one variant must be selected" 
        }, { status: 400 });
      }

      for (const variant of selectedVariants) {
        if (!variant.variantId || !variant.quantity || variant.quantity <= 0) {
          return json({ 
            success: false, 
            error: "Invalid variant data: missing variantId or invalid quantity" 
          }, { status: 400 });
        }
      }

      console.log(`🔗 Creating subscription cart permalink for shop: ${shop}, plan: ${planId}`);

      const cartResult = await createCartPermalink({ type, shop, planId, selectedVariants });

      return json({
        success: true,
        checkoutUrl: cartResult.checkoutUrl,
        properties: cartResult.properties,
        variants: cartResult.variants,
        encodedProperties: cartResult.encodedProperties
      });

    } else if (type === "product_swap") {
      // New product swap logic
      const { shop, selectedVariants, swapDetails } = body;

      if (!shop || !selectedVariants || !Array.isArray(selectedVariants) || !swapDetails) {
        return json({ 
          success: false, 
          error: "Missing required fields: shop, selectedVariants, or swapDetails" 
        }, { status: 400 });
      }

      if (selectedVariants.length === 0) {
        return json({ 
          success: false, 
          error: "At least one variant must be selected" 
        }, { status: 400 });
      }

      // Validate swap details
      if (!swapDetails.originalProduct || !swapDetails.newProduct) {
        return json({ 
          success: false, 
          error: "Missing product details in swapDetails" 
        }, { status: 400 });
      }

      console.log(`🔄 Creating product swap cart for shop: ${shop}`);

      const cartResult = await createCartPermalink({ 
        type, 
        shop, 
        selectedVariants, 
        swapDetails 
      });

      return json({
        success: true,
        checkoutUrl: cartResult.checkoutUrl,
        properties: cartResult.properties,
        variants: cartResult.variants,
        encodedProperties: cartResult.encodedProperties,
        swapDetails: swapDetails
      });

    } else {
      return json({ 
        success: false, 
        error: `Unsupported cart type: ${type}` 
      }, { status: 400 });
    }

  } catch (error) {
    console.error("Error creating cart permalink:", error);
    
    return json({
      success: false,
      error: error.message || "An unexpected error occurred"
    }, { status: 500 });
  }
}

export async function loader() {
  return json({ success: false, error: "Method not allowed" }, { status: 405 });
}