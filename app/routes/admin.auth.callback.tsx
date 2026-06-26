import { useEffect, useState } from "react";

// Supabase appends the session token in the URL hash (#access_token=...),
// which only the browser can read. Parse it client-side, then hand the token
// to the server action at /admin/auth/process to validate + set the cookie.
export default function AdminAuthCallback() {
  const [status, setStatus] = useState<"processing" | "error">("processing");
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const hashParams = new URLSearchParams(window.location.hash.substring(1));
        const accessToken = hashParams.get("access_token");

        if (!accessToken) {
          setStatus("error");
          setError("No access token found. Please request a new sign-in link.");
          return;
        }

        const response = await fetch("/admin/auth/process", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ access_token: accessToken }),
        });

        const result = await response.json();

        if (response.ok && result.success) {
          window.location.replace("/admin/shop-queues");
        } else {
          setStatus("error");
          setError(result.error || "You are not authorized to access this area.");
        }
      } catch (err) {
        console.error("❌ Admin auth error:", err);
        setStatus("error");
        setError("Something went wrong during sign-in. Please try again.");
      }
    })();
  }, []);

  const wrap: React.CSSProperties = {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#f6f6f7",
    fontFamily: "Arial, sans-serif",
    padding: "20px",
  };
  const card: React.CSSProperties = {
    width: "100%",
    maxWidth: "420px",
    background: "#fff",
    border: "1px solid #e1e3e5",
    borderRadius: "10px",
    padding: "28px",
    textAlign: "center",
    boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
  };

  if (status === "error") {
    return (
      <div style={wrap}>
        <div style={card}>
          <h2 style={{ margin: "0 0 10px", fontSize: "18px", color: "#8e1000" }}>
            Sign-In Failed
          </h2>
          <p style={{ margin: "0 0 20px", fontSize: "13px", color: "#6d7175" }}>
            {error}
          </p>
          <a
            href="/admin/login"
            style={{
              display: "inline-block",
              padding: "10px 16px",
              fontSize: "14px",
              fontWeight: "bold",
              color: "#fff",
              background: "#008060",
              borderRadius: "8px",
              textDecoration: "none",
            }}
          >
            Back to Sign In
          </a>
        </div>
      </div>
    );
  }

  return (
    <div style={wrap}>
      <div style={card}>
        <h2 style={{ margin: 0, fontSize: "18px", color: "#1a1a1a" }}>
          Verifying your sign-in link...
        </h2>
        <p style={{ margin: "10px 0 0", fontSize: "13px", color: "#6d7175" }}>
          Please wait, you'll be redirected shortly.
        </p>
      </div>
    </div>
  );
}
