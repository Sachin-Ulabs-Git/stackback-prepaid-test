/**
 * Seed Test Plans Script (CLI wrapper)
 *
 * Creates all plan type + pricing type combinations for any dev store.
 * DB-only — no Shopify API calls, no product config needed.
 * Safe to run multiple times — skips plans whose titles already exist on that shop.
 *
 * Usage:
 *   npm run seed:test-plans -- <shop-domain>
 *   npm run seed:test-plans -- nova-prima-2.myshopify.com
 *
 * The same logic is exposed as a button on /app/purchase-options in dev/stage.
 * Source of truth: app/services/seed-test-plans.server.ts
 */

import { seedTestPlans } from "../app/services/seed-test-plans.server";

async function main() {
  const shop = process.argv[2];

  if (!shop) {
    console.error("Usage: npm run seed:test-plans -- <shop-domain>");
    console.error("Example: npm run seed:test-plans -- nova-prima-2.myshopify.com");
    process.exit(1);
  }

  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set. Check your .env file.");
    process.exit(1);
  }

  console.log(`\nSeeding test plans for: ${shop}\n`);

  try {
    const result = await seedTestPlans(shop);

    if (result.created.length) {
      console.log("\nCreated:");
      for (const title of result.created) console.log(`  + ${title}`);
    }
    if (result.skipped.length) {
      console.log("\nSkipped (already exist):");
      for (const title of result.skipped) console.log(`  - ${title}`);
    }

    console.log(`\nDone! ${result.created.length} created, ${result.skipped.length} skipped.`);
    console.log(`Open the app UI to see the plans, add products, and hit "Save" to sync.\n`);
  } catch (error) {
    console.error("Seed failed:", error);
    process.exit(1);
  }

  process.exit(0);
}

main();
