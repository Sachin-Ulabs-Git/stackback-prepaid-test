// test-create-order.tsx

import { createShopifyOrder } from "../utils/scheduler"; // Adjust the import path as needed
import { AdminApiContext } from "@shopify/shopify-app-remix/dist/ts/server/clients";
import { authenticate } from "../shopify.server";

async function main() {
    const {admin} = await authenticate.webhook(request);
  // Pass in the order parameters you need to place an order.
  const email = "shubham@unifynd.com";
  const variantId = "gid://shopify/ProductVariant/45850636058846";
  const quantity = 1;
  const amount = 74.99;
  const currencyCode = "USD"; // Test currency - should be configurable per test

  try {
    const order = await createShopifyOrder({
      admin,
      email,
      variantId,
      quantity,
      amount,
      currencyCode,
    });
    console.log("Order placed successfully:", order);
  } catch (error) {
    console.error("Error placing order:", error);
  }
}

main();
