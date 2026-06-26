/**
 * List all templates on the sandbox WABA using META_WA_DEV_* DIRECTLY (not the
 * DB-stored token). Isolates whether *this env token* can read templates — the
 * same Graph call the Integrations loader makes, with zero app/DB in the way.
 *
 *   npm run wa:list-templates
 */

import { CloudApiAdapter, WhatsAppCloudApiError } from "../app/services/whatsapp/adapters/cloud-api";

async function main() {
  const accessToken = process.env.META_WA_DEV_ACCESS_TOKEN;
  const phoneNumberId = process.env.META_WA_DEV_PHONE_ID ?? "";
  const wabaId = process.env.META_WA_DEV_WABA_ID;
  if (!accessToken || !wabaId) {
    console.error("❌ META_WA_DEV_ACCESS_TOKEN and META_WA_DEV_WABA_ID are required");
    process.exitCode = 1;
    return;
  }

  const adapter = new CloudApiAdapter({ accessToken, phoneNumberId, wabaId });
  const all = await adapter.listTemplates();
  console.log(`✅ ${all.length} template(s) on WABA ${wabaId}:`);
  for (const t of all) {
    console.log(`   ${t.name}  [${t.language}]  ${t.status}  ${t.category}`);
    // Print the registered URL-button base + sample so we can see how {{1}} is placed.
    const buttonsComp = (t.components ?? []).find((c: any) => c.type === "BUTTONS");
    for (const b of buttonsComp?.buttons ?? []) {
      if (b.type === "URL") {
        console.log(`        ↳ URL button "${b.text}"  url=${b.url}  example=${JSON.stringify(b.example)}`);
      }
    }
  }
}

main().catch((e) => {
  if (e instanceof WhatsAppCloudApiError) {
    console.error("❌ list failed:", {
      code: e.code,
      subcode: e.subcode,
      message: e.message,
      raw: e.raw,
    });
  } else {
    console.error("❌ list failed:", e?.message ?? e);
  }
  process.exitCode = 1;
});
