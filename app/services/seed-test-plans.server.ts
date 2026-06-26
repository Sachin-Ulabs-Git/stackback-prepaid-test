import { eq, desc, and, inArray } from "drizzle-orm";
import {
  subscribeTable,
  subscribePlanOptionTable,
  bundleTable,
  bundlePlanOptionTable,
} from "../../drizzle/schema";
import { db } from "../db.server";

export interface SeedResult {
  created: string[];
  skipped: string[];
}

export interface ClearResult {
  deletedSubscriptions: string[];
  deletedBundles: string[];
  inUse: string[];   // FK constraint blocked the delete (real customer data attached)
  notFound: string[]; // not present in DB (already cleared / never seeded)
}

// ============================================================
// Seed types
// ============================================================
interface PlanOptionSeed {
  title: string;
  planFreq: { value: number; unit: string };
  planDuration: number | null;        // ignored when plan_type === true (customer choice)
  discount: { type: string; value: number } | null;
  plan_type?: boolean;                // false (default) = fixed duration, true = customer choice
  subtype: "prepaid" | "pay_as_you_go" | "both";
  subtype_config: {
    prepaid: boolean;
    pay_as_you_go: boolean;
    min_duration?: number;            // required when plan_type === true
    max_duration?: number;            // required when plan_type === true
  };
  tag?: { label: string; color: string } | null;
}

interface BundlePlanOptionSeed extends PlanOptionSeed {
  mix_match_config?: { min_products: number; max_products: number } | null;
}

interface SubscriptionSeed {
  title: string;
  internal_title: string;
  option: PlanOptionSeed;
}

interface BundleSeed {
  title: string;
  internal_title: string;
  bundle_type: "fixed" | "mix_and_match";
  bundle_config: Record<string, any>;
  option: BundlePlanOptionSeed;
}

// ============================================================
// Code generators
// ============================================================
async function getNextSubscribeCode(shop: string): Promise<number> {
  const result = await db
    .select({ maxCode: subscribeTable.subscribe_code })
    .from(subscribeTable)
    .where(eq(subscribeTable.shop, shop))
    .orderBy(desc(subscribeTable.subscribe_code))
    .limit(1);
  return (!result.length || !result[0].maxCode) ? 1001 : result[0].maxCode + 1;
}

async function getNextPlanOptionCode(shop: string): Promise<number> {
  const result = await db
    .select({ maxCode: subscribePlanOptionTable.optionCode })
    .from(subscribePlanOptionTable)
    .innerJoin(subscribeTable, eq(subscribePlanOptionTable.subscribeId, subscribeTable.id))
    .where(eq(subscribeTable.shop, shop))
    .orderBy(desc(subscribePlanOptionTable.optionCode))
    .limit(1);
  return (!result.length || !result[0].maxCode) ? 1001 : result[0].maxCode + 1;
}

async function getNextBundleCode(shop: string): Promise<number> {
  const result = await db
    .select({ maxCode: bundleTable.bundle_code })
    .from(bundleTable)
    .where(eq(bundleTable.shop, shop))
    .orderBy(desc(bundleTable.bundle_code))
    .limit(1);
  return (!result.length || !result[0].maxCode) ? 1001 : result[0].maxCode + 1;
}

async function getNextBundleOptionCode(shop: string): Promise<number> {
  const result = await db
    .select({ maxCode: bundlePlanOptionTable.optionCode })
    .from(bundlePlanOptionTable)
    .innerJoin(bundleTable, eq(bundlePlanOptionTable.bundleId, bundleTable.id))
    .where(eq(bundleTable.shop, shop))
    .orderBy(desc(bundlePlanOptionTable.optionCode))
    .limit(1);
  return (!result.length || !result[0].maxCode) ? 1001 : result[0].maxCode + 1;
}

// ============================================================
// Existence checks
// ============================================================
async function subscriptionTitleExists(shop: string, title: string): Promise<boolean> {
  const result = await db
    .select({ id: subscribeTable.id })
    .from(subscribeTable)
    .where(and(eq(subscribeTable.shop, shop), eq(subscribeTable.title, title)))
    .limit(1);
  return result.length > 0;
}

async function bundleTitleExists(shop: string, title: string): Promise<boolean> {
  const result = await db
    .select({ id: bundleTable.id })
    .from(bundleTable)
    .where(and(eq(bundleTable.shop, shop), eq(bundleTable.title, title)))
    .limit(1);
  return result.length > 0;
}

// ============================================================
// Seeders
// ============================================================
async function seedSubscription(shop: string, seed: SubscriptionSeed, result: SeedResult) {
  if (await subscriptionTitleExists(shop, seed.title)) {
    result.skipped.push(seed.title);
    return;
  }

  const subscribeCode = await getNextSubscribeCode(shop);
  const optionCode = await getNextPlanOptionCode(shop);

  const [plan] = await db.insert(subscribeTable).values({
    title: seed.title,
    internal_title: seed.internal_title,
    shop,
    active: true,
    subscription_api: false,
    subscribe_code: subscribeCode,
  }).returning();

  await db.insert(subscribePlanOptionTable).values({
    subscribeId: plan.id,
    shop,
    optionCode,
    title: seed.option.title,
    planFreq: seed.option.planFreq,
    planDuration: seed.option.planDuration,
    discount: seed.option.discount,
    plan_type: seed.option.plan_type ?? false,
    subtype: seed.option.subtype,
    subtype_config: seed.option.subtype_config,
    tag: seed.option.tag ?? null,
    freebies: null,
    image: null,
  });

  result.created.push(seed.title);
}

async function seedBundle(shop: string, seed: BundleSeed, result: SeedResult) {
  if (await bundleTitleExists(shop, seed.title)) {
    result.skipped.push(seed.title);
    return;
  }

  const bundleCode = await getNextBundleCode(shop);
  const optionCode = await getNextBundleOptionCode(shop);

  const [bundle] = await db.insert(bundleTable).values({
    title: seed.title,
    internal_title: seed.internal_title,
    shop,
    active: true,
    bundle_type: seed.bundle_type,
    bundle_code: bundleCode,
    bundle_config: seed.bundle_config,
    show_on_pdp: true,
  }).returning();

  await db.insert(bundlePlanOptionTable).values({
    bundleId: bundle.id,
    shop,
    optionCode,
    title: seed.option.title,
    planFreq: seed.option.planFreq,
    planDuration: seed.option.planDuration,
    discount: seed.option.discount,
    plan_type: seed.option.plan_type ?? false,
    subtype: seed.option.subtype,
    subtype_config: seed.option.subtype_config,
    mix_match_config: seed.option.mix_match_config || null,
    tag: seed.option.tag ?? null,
    freebies: null,
    image: null,
  });

  result.created.push(seed.title);
}

// ============================================================
// Subscription seed data
// ============================================================
const SUBSCRIPTIONS: SubscriptionSeed[] = [
  {
    title: "Test Sub (Prepaid+PAYG)",
    internal_title: "Seeded: single subscription, fixed duration, both payment types",
    option: {
      title: "Monthly x6 (15% off)",
      planFreq: { value: 1, unit: "months" },
      planDuration: 6,
      discount: { type: "percentage", value: 15 },
      plan_type: false,
      subtype: "both",
      subtype_config: { prepaid: true, pay_as_you_go: true },
      tag: { label: "Best Value", color: "#4CAF50" },
    },
  },
  {
    title: "Test Sub - Customer Choice (Prepaid)",
    internal_title: "Seeded: single subscription, customer chooses duration, prepaid",
    option: {
      title: "Monthly, customer picks 2-12 deliveries (10% off)",
      planFreq: { value: 1, unit: "months" },
      planDuration: null,
      discount: { type: "percentage", value: 10 },
      plan_type: true,
      subtype: "prepaid",
      subtype_config: {
        prepaid: true,
        pay_as_you_go: false,
        min_duration: 2,
        max_duration: 12,
      },
    },
  },
  {
    title: "Test Sub - Customer Choice (PAYG)",
    internal_title: "Seeded: single subscription, customer chooses duration, PAYG",
    option: {
      title: "Bi-weekly, customer picks 4-24 deliveries",
      planFreq: { value: 2, unit: "weeks" },
      planDuration: null,
      discount: null,
      plan_type: true,
      subtype: "pay_as_you_go",
      subtype_config: {
        prepaid: false,
        pay_as_you_go: true,
        min_duration: 4,
        max_duration: 24,
      },
    },
  },
];

// ============================================================
// Bundle seed data
// ============================================================
const FIXED_BUNDLES: BundleSeed[] = [
  {
    title: "Fixed Bundle - Sum of Products",
    internal_title: "Seeded: fixed, sum_of_products pricing",
    bundle_type: "fixed",
    bundle_config: {
      pricing_type: "sum_of_products",
      static_price: null,
      percentage_off: null,
      buy_products: [],
      free_products: [],
    },
    option: {
      title: "Monthly x6 (10% off, Prepaid)",
      planFreq: { value: 1, unit: "months" },
      planDuration: 6,
      discount: { type: "percentage", value: 10 },
      subtype: "prepaid",
      subtype_config: { prepaid: true, pay_as_you_go: false },
    },
  },
  {
    title: "Fixed Bundle - Static Price",
    internal_title: "Seeded: fixed, static price $99",
    bundle_type: "fixed",
    bundle_config: {
      pricing_type: "static",
      static_price: 99,
      percentage_off: null,
      buy_products: [],
      free_products: [],
    },
    option: {
      title: "Monthly x4 (PAYG)",
      planFreq: { value: 1, unit: "months" },
      planDuration: 4,
      discount: null,
      subtype: "pay_as_you_go",
      subtype_config: { prepaid: false, pay_as_you_go: true },
    },
  },
  {
    title: "Fixed Bundle - Buy X Get Y",
    internal_title: "Seeded: fixed, buy_x_get_y pricing",
    bundle_type: "fixed",
    bundle_config: {
      pricing_type: "buy_x_get_y",
      static_price: null,
      percentage_off: null,
      buy_products: [],
      free_products: [],
    },
    option: {
      title: "Monthly x6 (Prepaid)",
      planFreq: { value: 1, unit: "months" },
      planDuration: 6,
      discount: null,
      subtype: "prepaid",
      subtype_config: { prepaid: true, pay_as_you_go: false },
    },
  },
  {
    title: "Fixed Bundle - Percentage Off",
    internal_title: "Seeded: fixed, 20% off all products",
    bundle_type: "fixed",
    bundle_config: {
      pricing_type: "percentage_off",
      static_price: null,
      percentage_off: 20,
      buy_products: [],
      free_products: [],
    },
    option: {
      title: "Bi-weekly x8 (Both)",
      planFreq: { value: 2, unit: "weeks" },
      planDuration: 8,
      discount: { type: "percentage", value: 15 },
      subtype: "both",
      subtype_config: { prepaid: true, pay_as_you_go: true },
    },
  },
  {
    title: "Fixed Bundle - Customer Choice",
    internal_title: "Seeded: fixed, sum_of_products, customer chooses duration",
    bundle_type: "fixed",
    bundle_config: {
      pricing_type: "sum_of_products",
      static_price: null,
      percentage_off: null,
      buy_products: [],
      free_products: [],
    },
    option: {
      title: "Monthly, customer picks 3-8 deliveries (Prepaid)",
      planFreq: { value: 1, unit: "months" },
      planDuration: null,
      discount: { type: "percentage", value: 10 },
      plan_type: true,
      subtype: "prepaid",
      subtype_config: {
        prepaid: true,
        pay_as_you_go: false,
        min_duration: 3,
        max_duration: 8,
      },
    },
  },
];

const MIX_MATCH_BUNDLES: BundleSeed[] = [
  {
    title: "M&M Bundle - Sum of Products",
    internal_title: "Seeded: mix_and_match, sum_of_products pricing",
    bundle_type: "mix_and_match",
    bundle_config: {
      pricing_type: "sum_of_products",
      min_products: 2,
      max_products: 4,
      static_price: null,
      percentage_off: null,
      tiers: null,
    },
    option: {
      title: "Monthly x6 (15% off, PAYG)",
      planFreq: { value: 1, unit: "months" },
      planDuration: 6,
      discount: { type: "percentage", value: 15 },
      subtype: "pay_as_you_go",
      subtype_config: { prepaid: false, pay_as_you_go: true },
      mix_match_config: { min_products: 2, max_products: 4 },
    },
  },
  {
    title: "M&M Bundle - Static Price",
    internal_title: "Seeded: mix_and_match, static price $149",
    bundle_type: "mix_and_match",
    bundle_config: {
      pricing_type: "static",
      min_products: 2,
      max_products: 5,
      static_price: 149,
      percentage_off: null,
      tiers: null,
    },
    option: {
      title: "Monthly x4 (Prepaid)",
      planFreq: { value: 1, unit: "months" },
      planDuration: 4,
      discount: null,
      subtype: "prepaid",
      subtype_config: { prepaid: true, pay_as_you_go: false },
      mix_match_config: { min_products: 2, max_products: 5 },
    },
  },
  {
    title: "M&M Bundle - Percentage Off",
    internal_title: "Seeded: mix_and_match, 25% off all products",
    bundle_type: "mix_and_match",
    bundle_config: {
      pricing_type: "percentage_off",
      min_products: 1,
      max_products: 3,
      static_price: null,
      percentage_off: 25,
      tiers: null,
    },
    option: {
      title: "Weekly x12 (Both)",
      planFreq: { value: 1, unit: "weeks" },
      planDuration: 12,
      discount: { type: "percentage", value: 10 },
      subtype: "both",
      subtype_config: { prepaid: true, pay_as_you_go: true },
      mix_match_config: { min_products: 1, max_products: 3 },
    },
  },
  {
    title: "M&M Bundle - Tiered",
    internal_title: "Seeded: mix_and_match, tiered pricing",
    bundle_type: "mix_and_match",
    bundle_config: {
      pricing_type: "tiered",
      min_products: 1,
      max_products: 5,
      static_price: null,
      percentage_off: null,
      tiers: [
        { min_quantity: 1, discount_type: "percentage", discount_value: 15 },
        { min_quantity: 3, discount_type: "percentage", discount_value: 20 },
        { min_quantity: 5, discount_type: "percentage", discount_value: 30 },
      ],
    },
    option: {
      title: "Monthly x6 (PAYG)",
      planFreq: { value: 1, unit: "months" },
      planDuration: 6,
      discount: null,
      subtype: "pay_as_you_go",
      subtype_config: { prepaid: false, pay_as_you_go: true },
      mix_match_config: { min_products: 1, max_products: 5 },
    },
  },
  {
    title: "M&M Bundle - Customer Choice",
    internal_title: "Seeded: mix_and_match, static price, customer chooses duration",
    bundle_type: "mix_and_match",
    bundle_config: {
      pricing_type: "static",
      min_products: 2,
      max_products: 6,
      static_price: 99,
      percentage_off: null,
      tiers: null,
    },
    option: {
      title: "Monthly, customer picks 2-6 deliveries (Both)",
      planFreq: { value: 1, unit: "months" },
      planDuration: null,
      discount: null,
      plan_type: true,
      subtype: "both",
      subtype_config: {
        prepaid: true,
        pay_as_you_go: true,
        min_duration: 2,
        max_duration: 6,
      },
      mix_match_config: { min_products: 2, max_products: 6 },
    },
  },
];

// ============================================================
// Public API
// ============================================================
export async function seedTestPlans(shop: string): Promise<SeedResult> {
  const result: SeedResult = { created: [], skipped: [] };

  for (const seed of SUBSCRIPTIONS) {
    await seedSubscription(shop, seed, result);
  }

  for (const seed of FIXED_BUNDLES) {
    await seedBundle(shop, seed, result);
  }

  for (const seed of MIX_MATCH_BUNDLES) {
    await seedBundle(shop, seed, result);
  }

  return result;
}

const ALL_SEED_SUBSCRIPTION_TITLES: string[] = SUBSCRIPTIONS.map(s => s.title);
const ALL_SEED_BUNDLE_TITLES: string[] = [
  ...FIXED_BUNDLES.map(b => b.title),
  ...MIX_MATCH_BUNDLES.map(b => b.title),
];

export async function clearTestPlans(shop: string): Promise<ClearResult> {
  const result: ClearResult = {
    deletedSubscriptions: [],
    deletedBundles: [],
    inUse: [],
    notFound: [],
  };

  // Subscriptions
  const subRows = await db
    .select({ id: subscribeTable.id, title: subscribeTable.title })
    .from(subscribeTable)
    .where(and(eq(subscribeTable.shop, shop), inArray(subscribeTable.title, ALL_SEED_SUBSCRIPTION_TITLES)));

  const foundSubTitles = new Set(subRows.map(s => s.title));
  for (const expected of ALL_SEED_SUBSCRIPTION_TITLES) {
    if (!foundSubTitles.has(expected)) result.notFound.push(expected);
  }

  for (const row of subRows) {
    try {
      await db.delete(subscribeTable).where(eq(subscribeTable.id, row.id));
      result.deletedSubscriptions.push(row.title);
    } catch (err: any) {
      // FK violation = real subscription_details rows reference this plan
      if (err?.code === "23503") {
        result.inUse.push(row.title);
      } else {
        throw err;
      }
    }
  }

  // Bundles
  const bundleRows = await db
    .select({ id: bundleTable.id, title: bundleTable.title })
    .from(bundleTable)
    .where(and(eq(bundleTable.shop, shop), inArray(bundleTable.title, ALL_SEED_BUNDLE_TITLES)));

  const foundBundleTitles = new Set(bundleRows.map(b => b.title));
  for (const expected of ALL_SEED_BUNDLE_TITLES) {
    if (!foundBundleTitles.has(expected)) result.notFound.push(expected);
  }

  for (const row of bundleRows) {
    try {
      await db.delete(bundleTable).where(eq(bundleTable.id, row.id));
      result.deletedBundles.push(row.title);
    } catch (err: any) {
      if (err?.code === "23503") {
        result.inUse.push(row.title);
      } else {
        throw err;
      }
    }
  }

  return result;
}
