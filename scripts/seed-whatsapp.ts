/**
 * Dev seed: writes a per-shop WhatsApp config (from the sandbox META_WA_DEV_*
 * creds), maps one event → template, and enables the channel — so the pipeline
 * has the two rows it needs to actually send. Dev/sandbox only.
 *
 *   npm run seed:whatsapp
 *
 * Override via env (all optional):
 *   WA_SEED_SHOP      default development-shubham.myshopify.com
 *   WA_SEED_EVENT     default payg_invoice_reminder
 *   WA_SEED_TEMPLATE  default hello_world         (must be APPROVED on the WABA)
 *   WA_SEED_LANGUAGE  default en_US               (must match the template's language)
 *   WA_SEED_VARS      default ""                  comma list, e.g. customer_name,amount_due,due_date,pay_url
 *
 * NOTE: config default_language is set to WA_SEED_LANGUAGE so resolveTemplate's
 * fallback finds the row. hello_world is en_US — keep them aligned.
 */

import { pool } from "../app/db.server";
import { upsertWhatsappConfig, enableWhatsappChannel } from "../app/services/whatsapp/config.server";
import { saveWhatsappShopCustomization } from "../app/services/whatsapp/templates.server";
import { initializeWhatsappTemplates } from "../app/services/init-whatsapp-templates.server";

const SHOP = process.env.WA_SEED_SHOP ?? "development-shubham.myshopify.com";
const EVENT = process.env.WA_SEED_EVENT ?? "payg_invoice_reminder";
const TEMPLATE = process.env.WA_SEED_TEMPLATE ?? "hello_world";
const LANGUAGE = process.env.WA_SEED_LANGUAGE ?? "en_US";
const VARS = (process.env.WA_SEED_VARS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("❌ DATABASE_URL not set (run with: dotenv -e environments/local.env)");
    process.exitCode = 1;
    return;
  }
  const accessToken = process.env.META_WA_DEV_ACCESS_TOKEN;
  const phoneNumberId = process.env.META_WA_DEV_PHONE_ID;
  const wabaId = process.env.META_WA_DEV_WABA_ID;
  if (!accessToken || !phoneNumberId || !wabaId) {
    console.error("❌ META_WA_DEV_ACCESS_TOKEN / META_WA_DEV_PHONE_ID / META_WA_DEV_WABA_ID required");
    process.exitCode = 1;
    return;
  }

  console.log(`🌱 Seeding WhatsApp for ${SHOP}`);
  console.log(`   event=${EVENT} template=${TEMPLATE} lang=${LANGUAGE} vars=[${VARS.join(", ")}]`);

  // Ensure the global templates exist, then write a per-shop override that points
  // the event at the dev sandbox template name + language (so a real send works).
  await initializeWhatsappTemplates();
  await upsertWhatsappConfig(SHOP, {
    provider: "cloud_api",
    accessToken,
    phoneNumberId,
    wabaId,
    defaultLanguage: LANGUAGE,
  });
  await saveWhatsappShopCustomization(SHOP, EVENT, {
    provider_template_name: TEMPLATE,
    language: LANGUAGE,
    is_enabled: true,
  });
  await enableWhatsappChannel(SHOP, "cloud_api");

  console.log("✅ Done — global templates seeded, per-shop override + config written, channel enabled.");
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exitCode = 1;
  })
  .finally(() => pool.end()); // close DB cleanly — avoids the Windows libuv exit assertion
