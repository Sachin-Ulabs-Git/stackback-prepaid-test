import { json } from "@remix-run/node";
import { eq } from "drizzle-orm";
import { supabaseAdmin } from "../lib/supabase.server";
import { db } from "../db.server";
import { adminUsersTable } from "../../drizzle/schema";
import { getActiveAdmin } from "../lib/require-admin.server";
import { commitSession, getSession } from "../admin-session";

export async function action({ request }: { request: Request }) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, { status: 405 });
  }

  try {
    const { access_token } = await request.json();

    if (!access_token) {
      return json({ success: false, error: "Missing access token" });
    }

    // Validate the Supabase token and resolve the verified email.
    const {
      data: { user },
      error,
    } = await supabaseAdmin.auth.getUser(access_token);

    if (error || !user?.email) {
      console.error("❌ Admin token validation failed:", error);
      return json({ success: false, error: "Invalid or expired sign-in link" });
    }

    const email = user.email.trim().toLowerCase();

    // Authoritative allowlist check — the DB table is the gate, not Supabase.
    const admin = await getActiveAdmin(email);
    if (!admin) {
      console.log("🚫 Token valid but email not allowlisted:", email);
      return json({ success: false, error: "You are not authorized to access this area." });
    }

    await db
      .update(adminUsersTable)
      .set({ last_login_at: new Date() })
      .where(eq(adminUsersTable.email, admin.email));

    const session = await getSession(request.headers.get("Cookie"));
    session.set("email", admin.email);
    session.set("authenticatedAt", new Date().toISOString());

    console.log("✅ Admin authenticated:", admin.email);

    return json(
      { success: true },
      { headers: { "Set-Cookie": await commitSession(session) } },
    );
  } catch (err) {
    console.error("❌ Admin auth processing error:", err);
    return json({ success: false, error: "Authentication processing failed" });
  }
}
