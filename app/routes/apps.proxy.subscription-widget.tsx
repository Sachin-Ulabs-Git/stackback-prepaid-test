import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { normalizeMetafield } from "../utils/metafield-compact";

/**
 * API endpoint to fetch variant-specific subscription data
 * URL: /apps/proxy/subscription-widget?variant=VARIANT_ID
 */
export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const { session } = await authenticate.public.appProxy(request);
    
    if (!session) {
      return json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const variantId = url.searchParams.get("variant");

    if (!variantId) {
      return json({ 
        success: false, 
        error: "Variant ID is required" 
      }, { status: 400 });
    }

    // Create admin API context
    const { admin } = await authenticate.public.appProxy(request);

    // Fetch variant data with metafields
    const variantResponse = await admin.graphql(`#graphql
      query getVariantWithMetafields($variantId: ID!) {
        productVariant(id: "gid://shopify/ProductVariant/${variantId}") {
          id
          title
          price
          compareAtPrice
          sku
          product {
            id
            title
            handle
          }
          metafields(namespace: "$app:subscribed") {
            key
            value
            type
          }
        }
      }
    `, {
      variables: {
        variantId: variantId
      }
    });

    const variantData = await variantResponse.json();
    
    if (variantData.errors) {
      console.error("GraphQL errors:", variantData.errors);
      return json({ 
        success: false, 
        error: "Failed to fetch variant data" 
      }, { status: 500 });
    }

    const variant = variantData.data?.productVariant;
    
    if (!variant) {
      return json({ 
        success: false, 
        error: "Variant not found" 
      }, { status: 404 });
    }

    // Find the plans_config metafield
    const plansConfigMetafield = variant.metafields.find(
      (metafield: any) => metafield.key === "plans_config"
    );

    if (!plansConfigMetafield || !plansConfigMetafield.value) {
      return json({ 
        success: false, 
        error: "No subscription configuration found for this variant",
        variant: {
          id: variant.id.replace("gid://shopify/ProductVariant/", ""),
          title: variant.title,
          price: parseFloat(variant.price),
          compareAtPrice: variant.compareAtPrice ? parseFloat(variant.compareAtPrice) : null,
          sku: variant.sku,
          product: {
            id: variant.product.id.replace("gid://shopify/Product/", ""),
            title: variant.product.title,
            handle: variant.product.handle
          }
        }
      });
    }

    // Parse the plans configuration
    let plansConfig;
    try {
      plansConfig = normalizeMetafield(JSON.parse(plansConfigMetafield.value));
    } catch (error) {
      console.error("Error parsing plans config:", error);
      return json({
        success: false,
        error: "Invalid subscription configuration"
      }, { status: 500 });
    }

    // Check if subscription is active
    if (!plansConfig.active) {
      return json({ 
        success: false, 
        error: "Subscription is not active for this variant",
        variant: {
          id: variant.id.replace("gid://shopify/ProductVariant/", ""),
          title: variant.title,
          price: parseFloat(variant.price),
          compareAtPrice: variant.compareAtPrice ? parseFloat(variant.compareAtPrice) : null,
          sku: variant.sku,
          product: {
            id: variant.product.id.replace("gid://shopify/Product/", ""),
            title: variant.product.title,
            handle: variant.product.handle
          }
        }
      });
    }

    // Return successful response
    return json({
      success: true,
      variant: {
        id: variant.id.replace("gid://shopify/ProductVariant/", ""),
        title: variant.title,
        price: parseFloat(variant.price),
        compareAtPrice: variant.compareAtPrice ? parseFloat(variant.compareAtPrice) : null,
        sku: variant.sku,
        product: {
          id: variant.product.id.replace("gid://shopify/Product/", ""),
          title: variant.product.title,
          handle: variant.product.handle
        }
      },
      plans_config: plansConfig
    });

  } catch (error) {
    console.error("Error in subscription widget API:", error);
    return json({ 
      success: false, 
      error: "Internal server error" 
    }, { status: 500 });
  }
}

/**
 * Alternative endpoint for POST requests (if needed for complex data)
 */
export async function action({ request }: LoaderFunctionArgs) {
  try {
    const { session } = await authenticate.public.appProxy(request);
    
    if (!session) {
      return json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const formData = await request.formData();
    const variantId = formData.get("variant") as string;
    const productId = formData.get("product") as string;

    if (!variantId) {
      return json({ 
        success: false, 
        error: "Variant ID is required" 
      }, { status: 400 });
    }

    // Create admin API context
    const { admin } = await authenticate.public.appProxy(request);

    // Batch fetch multiple variants if needed
    const variantIds = Array.isArray(variantId) ? variantId : [variantId];
    
    const batchResponse = await admin.graphql(`#graphql
      query getMultipleVariantsWithMetafields($variantIds: [ID!]!) {
        nodes(ids: $variantIds) {
          ... on ProductVariant {
            id
            title
            price
            compareAtPrice
            sku
            product {
              id
              title
              handle
            }
            metafields(namespace: "$app:subscribed") {
              key
              value
              type
            }
          }
        }
      }
    `, {
      variables: {
        variantIds: variantIds.map(id => `gid://shopify/ProductVariant/${id}`)
      }
    });

    const batchData = await batchResponse.json();
    
    if (batchData.errors) {
      console.error("GraphQL errors:", batchData.errors);
      return json({ 
        success: false, 
        error: "Failed to fetch variant data" 
      }, { status: 500 });
    }

    const variants = batchData.data?.nodes || [];
    const results = variants.map((variant: any) => {
      const plansConfigMetafield = variant.metafields.find(
        (metafield: any) => metafield.key === "plans_config"
      );

      let plansConfig = null;
      if (plansConfigMetafield && plansConfigMetafield.value) {
        try {
          plansConfig = normalizeMetafield(JSON.parse(plansConfigMetafield.value));
        } catch (error) {
          console.error("Error parsing plans config for variant:", variant.id, error);
        }
      }

      return {
        variant: {
          id: variant.id.replace("gid://shopify/ProductVariant/", ""),
          title: variant.title,
          price: parseFloat(variant.price),
          compareAtPrice: variant.compareAtPrice ? parseFloat(variant.compareAtPrice) : null,
          sku: variant.sku,
          product: {
            id: variant.product.id.replace("gid://shopify/Product/", ""),
            title: variant.product.title,
            handle: variant.product.handle
          }
        },
        plans_config: plansConfig,
        has_subscription: plansConfig && plansConfig.active
      };
    });

    return json({
      success: true,
      variants: results
    });

  } catch (error) {
    console.error("Error in subscription widget batch API:", error);
    return json({ 
      success: false, 
      error: "Internal server error" 
    }, { status: 500 });
  }
}