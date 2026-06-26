/**
 * Check a WhatsApp template's approval status on the WABA.
 *
 *   npm run wa:template-status
 *
 * Override: WA_TEMPLATE_NAME, WA_TEMPLATE_LANGUAGE, WA_SEED_SHOP.
 * Status is one of APPROVED | PENDING | REJECTED | PAUSED | DISABLED (or NOT FOUND).
 */

import { pool } from "../app/db.server";
import { getAdapter } from "../app/services/whatsapp/factory";

const SHOP = process.env.WA_SEED_SHOP ?? "development-shubham.myshopify.com";
const NAME = process.env.WA_TEMPLATE_NAME ?? "payg_invoice_reminder";
const LANGUAGE = process.env.WA_TEMPLATE_LANGUAGE ?? "en_US";

async function main() {
  const adapter = await getAdapter(SHOP);
  if (!adapter.getTemplateStatus) {
    console.error("❌ This provider can't query template status via API.");
    process.exitCode = 1;
    return;
  }
  const status = await adapter.getTemplateStatus(NAME, LANGUAGE);
  console.log(`Template '${NAME}' (${LANGUAGE}): ${status ?? "NOT FOUND"}`);
}

main()
  .catch((e) => {
    console.error("❌ Status check failed:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
