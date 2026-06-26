/**
 * Direct WhatsApp send test — bypasses the queue/worker to isolate the outbound
 * path (config decrypt → adapter → Meta). Proves the seed + creds + template.
 *
 *   npm run wa:send-test -- 9199XXXXXXXX
 *   WA_TEST_PHONE=9199XXXXXXXX npm run wa:send-test
 *
 * Recipient must be a verified test number on the sandbox WABA.
 * bodyVariables is empty — fine for hello_world; a template with {{n}} vars needs them.
 */

import { pool } from "../app/db.server";
import { getAdapter } from "../app/services/whatsapp/factory";
import { resolveTemplate } from "../app/services/whatsapp/config.server";
import { normalizePhone } from "../app/services/whatsapp/phone";

const SHOP = process.env.WA_SEED_SHOP ?? "development-shubham.myshopify.com";
const EVENT = process.env.WA_TEST_EVENT ?? "payg_invoice_reminder";
const RAW = process.env.WA_TEST_PHONE ?? process.argv[2];

async function main() {
  const to = normalizePhone(RAW, "IN");
  if (!to) {
    console.error("❌ Pass a phone: npm run wa:send-test -- 9199XXXXXXXX  (or WA_TEST_PHONE=...)");
    process.exitCode = 1;
    return;
  }
  const tpl = await resolveTemplate(SHOP, EVENT);
  if (!tpl) {
    console.error(`❌ No template mapping for '${EVENT}' on ${SHOP} — run: npm run seed:whatsapp`);
    process.exitCode = 1;
    return;
  }
  const adapter = await getAdapter(SHOP);
  console.log(`📤 Sending '${tpl.provider_template_name}' (${tpl.language}) to ${to} ...`);
  const res = await adapter.sendTemplate({
    to,
    templateName: tpl.provider_template_name,
    language: tpl.language,
    bodyVariables: [],
  });
  console.log("✅ Accepted by Meta. messageId:", res.messageId);
}

main()
  .catch((e) => {
    console.error("❌ Send failed:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => pool.end()); // close DB cleanly — avoids the Windows libuv exit assertion
