import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { db } from "../db.server";
import { settingsTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";

/**
 * API endpoint to fetch cancellation policy for the subscription widget
 * URL: /apps/proxy/cancellation-policy
 */
export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const { session } = await authenticate.public.appProxy(request);
    
    if (!session) {
      return json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const shop = session.shop;

    // Get settings for this shop
    const [existingSettings] = await db
      .select({
        cancellation_policy: settingsTable.cancellation_policy
      })
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    if (!existingSettings || !existingSettings.cancellation_policy) {
      return json({ 
        success: false, 
        cancellation_policy: ""
      });
    }

    return json({
      success: true,
      cancellation_policy: existingSettings.cancellation_policy
    });

  } catch (error) {
    console.error("Error in cancellation policy API:", error);
    return json({ 
      success: false, 
      error: "Internal server error" 
    }, { status: 500 });
  }
}