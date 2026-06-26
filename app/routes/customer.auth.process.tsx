// app/routes/customer.auth.process.tsx
import { json } from "@remix-run/node";
import { supabaseAdmin } from "../lib/supabase.server";
import { handleSupabaseAuth } from "../models/Subscribe.server";
import { commitSession, getSession } from "../session";

export async function action({ request }) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  try {
    const { access_token, shop, customer_id } = await request.json();

    if (!access_token || !shop) {
      return json({
        success: false,
        error: "Missing required parameters"
      });
    }

    // Get user from Supabase using access token
    const { data: { user }, error } = await supabaseAdmin.auth.getUser(access_token);

    if (error || !user) {
      console.error("❌ Supabase user retrieval failed:", error);
      return json({
        success: false,
        error: "Invalid or expired authentication token"
      });
    }

    console.log("✅ Supabase user retrieved:", user.email);

    // Process with your customer system
    const authResult = await handleSupabaseAuth(user, shop, customer_id);
    
    if (!authResult.success) {
      console.error("❌ Customer auth failed:", authResult.error);
      return json({
        success: false,
        error: authResult.error || "Failed to authenticate with customer system"
      });
    }

    // Create session
    const session = await getSession(request.headers.get("Cookie"));
    session.set("customerId", authResult.customer.shopify_customer_id);
    session.set("customerEmail", authResult.customer.email);
    session.set("shop", shop);
    session.set("supabaseUserId", authResult.supabaseUser.id);
    session.set("authenticatedAt", new Date().toISOString());

    console.log("✅ Session created, authentication complete");

    return json({ success: true }, {
      headers: {
        "Set-Cookie": await commitSession(session),
      },
    });

  } catch (error) {
    console.error("❌ Auth processing error:", error);
    return json({
      success: false,
      error: "Authentication processing failed"
    });
  }
}