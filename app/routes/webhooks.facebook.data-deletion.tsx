// Facebook Data Deletion Callback — the HTTPS endpoint Meta pings with a
// signed_request when a user requests data deletion. Verifies the signature
// with META_APP_SECRET, logs the request, and returns the status URL +
// confirmation code Meta requires.
//
// Configure in Meta App Dashboard → Facebook Login → Settings →
//   "Data Deletion Request URL" = https://app.stackback.ai/webhooks/facebook/data-deletion
//
// Note: user_id is a Facebook user id. It only maps to our stored data once
// Embedded Signup (Facebook Login) is added (Phase 2); until then we validly
// log + respond, and wire real deletion when that mapping exists.

import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import crypto from "node:crypto";
import { logComplianceAction } from "../utils/compliance-data";

const STATUS_BASE = "https://app.stackback.ai/data-deletion/status";

/** base64url → Buffer */
function b64url(input: string): Buffer {
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

/** Verify Facebook's signed_request (`encoded_sig.payload`) with the app secret. */
function parseSignedRequest(signed: string, appSecret: string): { user_id?: string } {
  const [encodedSig, payload] = signed.split(".");
  if (!encodedSig || !payload) throw new Error("Malformed signed_request");

  const expected = crypto.createHmac("sha256", appSecret).update(payload).digest();
  const provided = b64url(encodedSig);
  if (expected.length !== provided.length || !crypto.timingSafeEqual(provided, expected)) {
    throw new Error("Invalid signed_request signature");
  }
  return JSON.parse(b64url(payload).toString("utf8"));
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, { status: 405 });
  }

  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) {
    console.error("❌ FB data deletion: META_APP_SECRET not set");
    return json({ error: "Server not configured" }, { status: 500 });
  }

  try {
    const form = await request.formData();
    const signed = String(form.get("signed_request") ?? "");
    if (!signed) return json({ error: "Missing signed_request" }, { status: 400 });

    const { user_id } = parseSignedRequest(signed, appSecret);

    // Unique, alphanumeric confirmation code for this request.
    const confirmationCode = crypto.randomBytes(8).toString("hex");

    logComplianceAction("facebook_data_deletion", {
      facebook_user_id: user_id,
      confirmation_code: confirmationCode,
      received_at: new Date().toISOString(),
    });

    // Meta requires exactly this shape: { url, confirmation_code }.
    return json({
      url: `${STATUS_BASE}?code=${confirmationCode}`,
      confirmation_code: confirmationCode,
    });
  } catch (error) {
    console.error("❌ FB data deletion callback error:", error);
    return json({ error: "Invalid request" }, { status: 400 });
  }
}

// Endpoint only — no UI.
export default function FacebookDataDeletionCallback() {
  return null;
}
