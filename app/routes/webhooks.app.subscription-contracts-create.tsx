// app/routes/webhooks.app.subscription-contracts-create.tsx
import { authenticate } from "../shopify.server";

export const action = async ({ request }) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  console.log(`🔔 Received ${topic} webhook for ${shop}`);

  // Contract linking was previously handled by the legacy subscription-queue.
  // The queue worker has been removed. Contract linking is not currently active.
  console.log(`ℹ️ Contract ${payload?.id} received for order ${payload?.origin_order_id} — no active handler`);

  return new Response("OK", { status: 200 });
};