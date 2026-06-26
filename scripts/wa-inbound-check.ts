/**
 * Read-only WhatsApp inbound/opt-out inspector.
 *
 *   npm run wa:inbound-check -- 917021087439
 *
 * Prints, for the shop:
 *   1. customer rows whose phone matches (precondition — is the number on customers.phone?)
 *   2. last ~10 whatsapp_message_events (sent / inbound / skipped_opted_out)
 *   3. the opt-out state for that phone
 */

import { pool, db } from "../app/db.server";
import { customerTable, whatsappMessageEvents, whatsappOptIns } from "../drizzle/schema";
import { and, eq, like, desc } from "drizzle-orm";
import { normalizePhone } from "../app/services/whatsapp/phone";

const SHOP = process.env.WA_SEED_SHOP ?? "development-shubham.myshopify.com";
const RAW = process.env.WA_TEST_PHONE ?? process.argv[2] ?? "917021087439";
const digits10 = RAW.replace(/\D/g, "").slice(-10);
const normalized = normalizePhone(RAW, "IN") ?? RAW;

async function main() {
  // 1. Precondition: is the number on a customer record (what resolveCustomerPhone reads)?
  const customers = await db
    .select({
      scid: customerTable.shopify_customer_id,
      phone: customerTable.phone,
      email: customerTable.email,
      first: customerTable.first_name,
    })
    .from(customerTable)
    .where(and(eq(customerTable.shop, SHOP), like(customerTable.phone, `%${digits10}%`)))
    .limit(10);
  console.log(`\n== customers matching *${digits10} (${SHOP}) ==`);
  if (!customers.length) {
    console.log("  (NONE — phone is not on any customer record; WhatsApp has no recipient)");
  } else {
    for (const c of customers) {
      console.log(`  ${c.scid}  phone=${c.phone}  email=${c.email ?? "-"}  ${c.first ?? ""}`);
    }
  }

  // 2. Recent message events
  const events = await db
    .select()
    .from(whatsappMessageEvents)
    .where(eq(whatsappMessageEvents.shop, SHOP))
    .orderBy(desc(whatsappMessageEvents.created_at))
    .limit(10);
  console.log(`\n== last ${events.length} whatsapp_message_events ==`);
  for (const e of events) {
    const ts = e.created_at instanceof Date ? e.created_at.toISOString() : String(e.created_at);
    console.log(
      `  ${ts}  ${e.direction}  ${e.status ?? "-"}  ${e.event_key ?? "-"}  to=${e.to_phone ?? "-"} from=${e.from_phone ?? "-"}`,
    );
  }

  // 3. Opt-out state
  const optIn = await db
    .select()
    .from(whatsappOptIns)
    .where(and(eq(whatsappOptIns.shop, SHOP), eq(whatsappOptIns.customer_phone, normalized)))
    .limit(1);
  console.log(`\n== opt-out state for ${normalized} ==`);
  if (!optIn.length) {
    console.log("  (no row — NOT opted out)");
  } else {
    const o = optIn[0];
    console.log(`  opted_out_at=${o.opted_out_at ?? "null (not opted out)"}  source=${o.opted_in_source ?? "-"}`);
  }
}

main()
  .catch((e) => {
    console.error("❌ inbound-check failed:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
