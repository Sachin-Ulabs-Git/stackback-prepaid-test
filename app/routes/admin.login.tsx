import { json } from "@remix-run/node";
import { useActionData, useNavigation, Form } from "@remix-run/react";
import { supabase } from "../lib/supabase.server";
import { getActiveAdmin } from "../lib/require-admin.server";

export async function action({ request }: { request: Request }) {
  const formData = await request.formData();
  const email = String(formData.get("email") || "").trim().toLowerCase();

  if (!email) {
    return json({ ok: false as const, error: "Email is required" });
  }

  // Generic response either way to avoid leaking who is on the team.
  const generic = {
    ok: true as const,
    message: "If your email is authorized, a sign-in link has been sent. Check your inbox.",
  };

  // Only actually send a magic link to allowlisted, active team members.
  const admin = await getActiveAdmin(email);
  if (!admin) {
    console.log("🚫 Admin login attempt for non-allowlisted email:", email);
    return json(generic);
  }

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${process.env.SHOPIFY_APP_URL}/admin/auth/callback`,
    },
  });

  if (error) {
    console.error("❌ Admin magic link send failed:", error.message);
    return json({
      ok: false as const,
      error: "Could not send the sign-in link. Please try again.",
    });
  }

  return json(generic);
}

export default function AdminLoginPage() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isLoading = navigation.state === "submitting";

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#f6f6f7",
        fontFamily: "Arial, sans-serif",
        padding: "20px",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "420px",
          background: "#fff",
          border: "1px solid #e1e3e5",
          borderRadius: "10px",
          padding: "28px",
          boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
        }}
      >
        <h1 style={{ margin: "0 0 6px", fontSize: "20px", color: "#1a1a1a" }}>
          Team Sign In
        </h1>
        <p style={{ margin: "0 0 20px", fontSize: "13px", color: "#6d7175" }}>
          Enter your team email to receive a secure sign-in link.
        </p>

        {actionData && actionData.ok === false && (
          <div
            style={{
              background: "#fbeae5",
              border: "1px solid #d72c0d",
              borderRadius: "8px",
              padding: "12px",
              marginBottom: "16px",
              fontSize: "13px",
              color: "#8e1000",
            }}
          >
            {actionData.error}
          </div>
        )}

        {actionData && actionData.ok === true && (
          <div
            style={{
              background: "#e3f1df",
              border: "1px solid #008060",
              borderRadius: "8px",
              padding: "12px",
              marginBottom: "16px",
              fontSize: "13px",
              color: "#003d2c",
            }}
          >
            {actionData.message}
          </div>
        )}

        <Form method="post">
          <label
            htmlFor="admin-email"
            style={{
              display: "block",
              fontSize: "13px",
              fontWeight: "bold",
              marginBottom: "6px",
              color: "#1a1a1a",
            }}
          >
            Email Address
          </label>
          <input
            id="admin-email"
            type="email"
            name="email"
            required
            placeholder="you@ulabsglobal.com"
            autoComplete="email"
            disabled={isLoading}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "10px 12px",
              fontSize: "14px",
              border: "1px solid #8c9196",
              borderRadius: "8px",
              marginBottom: "16px",
            }}
          />
          <button
            type="submit"
            disabled={isLoading}
            style={{
              width: "100%",
              padding: "11px 16px",
              fontSize: "14px",
              fontWeight: "bold",
              color: "#fff",
              background: isLoading ? "#6d7175" : "#008060",
              border: "none",
              borderRadius: "8px",
              cursor: isLoading ? "default" : "pointer",
            }}
          >
            {isLoading ? "Sending..." : "Send Sign-In Link"}
          </button>
        </Form>
      </div>
    </div>
  );
}
