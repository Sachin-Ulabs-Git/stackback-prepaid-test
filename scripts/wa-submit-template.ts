/**
 * Submit a WhatsApp template to Meta for approval (Cloud API / Gupshup only).
 *
 *   npm run wa:submit-template
 *
 * UTILITY category (transactional, no opt-in). 5 BODY variables, in the SAME
 * order app/services/whatsapp/event-mappers.ts:paygMapper produces them:
 *   {{1}} customer_name  {{2}} delivery_number  {{3}} amount_due
 *   {{4}} due_date       {{5}} pay_url
 *
 * After it shows APPROVED (check: npm run wa:template-status), map it:
 *   WA_SEED_TEMPLATE=payg_invoice_reminder WA_SEED_LANGUAGE=en_US \
 *   WA_SEED_VARS=customer_name,delivery_number,amount_due,due_date,pay_url \
 *   npm run seed:whatsapp
 */

import { pool } from "../app/db.server";
import { getAdapter } from "../app/services/whatsapp/factory";
import { WhatsAppCloudApiError } from "../app/services/whatsapp/adapters/cloud-api";
import type { TemplateSpec } from "../app/services/whatsapp/types";

const SHOP = process.env.WA_SEED_SHOP ?? "development-shubham.myshopify.com";
const NAME = process.env.WA_TEMPLATE_NAME ?? "payg_invoice_reminder";
const LANGUAGE = process.env.WA_TEMPLATE_LANGUAGE ?? "en_US";

// ---- Edit the customer-facing copy here ----
// NOTE: Meta forbids a variable at the very start or end of the body — keep
// literal text on both ends (the trailing "Thank you!" matters).
const BODY_TEXT =
  "Hi {{1}}, a payment is due for your upcoming delivery #{{2}}. " +
  "Amount: {{3}}, due by {{4}}. Complete your payment here: {{5}} — thank you!";
const BODY_EXAMPLE = ["Shubham", "2", "₹499.00", "12 Jun 2025", "https://stackback.example/pay/abc"];
// --------------------------------------------

const spec: TemplateSpec = {
  name: NAME,
  language: LANGUAGE,
  category: "UTILITY",
  components: [
    {
      type: "BODY",
      text: BODY_TEXT,
      example: { body_text: [BODY_EXAMPLE] },
    },
  ],
};

async function main() {
  const adapter = await getAdapter(SHOP);
  if (!adapter.submitTemplate) {
    console.error("❌ This provider can't submit templates via API (use its dashboard).");
    process.exitCode = 1;
    return;
  }
  console.log(`📝 Submitting '${NAME}' (${LANGUAGE}, UTILITY) for ${SHOP} ...`);
  const res = await adapter.submitTemplate(spec);
  console.log(`✅ Submitted. id=${res.id} status=${res.status}`);
  console.log(`   Poll approval: npm run wa:template-status`);
}

main()
  .catch((e) => {
    if (e instanceof WhatsAppCloudApiError) {
      console.error("❌ Submit failed:");
      console.error("   code:", e.code, "subcode:", e.subcode);
      console.error("   message:", e.message);
      console.error("   fbtrace:", e.fbtraceId);
      console.error("   raw:", JSON.stringify(e.raw, null, 2));
    } else {
      console.error("❌ Submit failed:", e?.message ?? e);
    }
    process.exitCode = 1;
  })
  .finally(() => pool.end());
