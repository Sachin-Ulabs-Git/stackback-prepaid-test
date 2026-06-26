import { json } from "@remix-run/node";
import { shopify } from "~/shopify.server";


export const action = async ({ request }: { request: Request }) => {
    try {
        const body = await request.json();
    
        console.log("Received ORDER_CREATED Pub/Sub event:", JSON.stringify(body, null, 2));
    } catch (error) {
        console.error("Error processing ORDER_CREATED event:", error);
        return json({ success: false, error: error.message }, { status: 500 });
      }
};