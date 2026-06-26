import {
  bigint,
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  json,
  jsonb,
  varchar,
  index,
  uniqueIndex,
  decimal,
  date,
  unique,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// SESSION TABLE
export const sessionTable = pgTable("session", {
  id: text("id").primaryKey(),
  shop: text("shop").notNull(),
  state: text("state").notNull(),
  isOnline: boolean("isOnline").default(false).notNull(),
  scope: text("scope"),
  expires: timestamp("expires", { mode: "date" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  refreshTokenExpires: timestamp("refreshTokenExpires", { mode: "date" }),
  userId: bigint("userId", { mode: "number" }),
  firstName: text("firstName"),
  lastName: text("lastName"),
  email: text("email"),
  accountOwner: boolean("accountOwner").default(false),
  locale: text("locale"),
  collaborator: boolean("collaborator").default(false),
  emailVerified: boolean("emailVerified").default(false),
});

// NEW: CUSTOMER TABLE - Using Shopify Customer ID as Primary Key
export const customerTable = pgTable(
  "customers",
  {
    shopify_customer_id: text("shopify_customer_id").primaryKey(),
    shop: text("shop").notNull(),
    first_name: text("first_name"),
    last_name: text("last_name"),
    email: text("email"),
    phone: text("phone"),
    number_of_subscriptions: integer("number_of_subscriptions")
      .default(0)
      .notNull(),
    created_at: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    updated_at: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull(),

    // NEW: Auth integration columns
    supabase_user_id: text("supabase_user_id"),
    last_magic_link_sent: timestamp("last_magic_link_sent", { mode: "date" }),
    magic_link_requests_count: integer("magic_link_requests_count")
      .default(0)
      .notNull(),
    last_login_at: timestamp("last_login_at", { mode: "date" }),
    is_authenticated: boolean("is_authenticated").default(false).notNull(),
  },
  (table) => ({
    // Performance indexes
    shopIdx: index("idx_customer_shop").on(table.shop),
    createdAtIdx: index("idx_customer_created_at").on(table.created_at),
  }),
);

// ADMIN ALLOWLIST TABLE - team members permitted to access /admin/* routes.
// An email must exist here (and be active) to complete admin magic-link login.
export const adminUsersTable = pgTable("admin_users", {
  email: text("email").primaryKey(), // lowercased team email
  name: text("name"),
  is_active: boolean("is_active").default(true).notNull(),
  last_login_at: timestamp("last_login_at", { mode: "date" }),
  created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
});

// PLAN SUGGESTOR DATASET — wrapped-blob store of a shop's fetched order history.
// One row per shop, overwritten on each pull (latest snapshot). Payload is the
// parsed RawOrder[] from the Bulk Operation; the analysis pipeline loads this
// blob and crunches it in memory (no inner-field indexing by design).
export const planSuggestorDatasetTable = pgTable("plan_suggestor_dataset", {
  shop: text("shop").primaryKey(),
  fetchedAt: timestamp("fetched_at", { mode: "date" }).defaultNow().notNull(),
  lookbackMonths: integer("lookback_months").notNull(),
  orderCount: integer("order_count").notNull(),
  payload: jsonb("payload").notNull(),
});

// Subscriptions table - dedicated table for subscription purchase type
// Future purchase types (one-time, pre-order, etc.) will have their own separate tables
export const subscribeTable = pgTable(
  "subscribe",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    internal_title: text("internal_title"), // Optional
    shop: text("shop").notNull(),
    createdAt: timestamp("createdAt", { mode: "date" }).defaultNow().notNull(),
    active: boolean("active").default(true).notNull(),
    subscription_api: boolean("subscription_api").default(false).notNull(), // Controls whether to use Shopify Subscription APIs
    // Shopify Subscription API integration
    shopify_selling_plan_group_id: text("shopify_selling_plan_group_id"), // For subscription API plans
    // Unique code per shop (like bundle_code) - starts at 1001, sequential
    subscribe_code: integer("subscribe_code"),
    // Plan-level shipping mode. null = inherit shop default from settings.shipping_rules.default_mode.
    // Explicit values: "sync" | "static" | "free"
    shipping_type: text("shipping_type"),
    // Per-plan price overrides for shop-level static rates (only meaningful when effective mode is "static").
    // Shape: { [rateId]: { price: number } }. Conditions stay locked at shop level.
    shipping_static_overrides: jsonb("shipping_static_overrides"),
    // Soft-delete timestamp. When set, the plan is hidden from new storefront purchases
    // (Shopify-side artifacts are stripped at delete time) but the row stays so existing
    // customer subscription contracts can still resolve their plan on recurring billing.
    deletedAt: timestamp("deletedAt", { mode: "date" }),
    // Custom-checkout adapter: GID of the one dummy product built for this plan.
    // The per-variant dummy variant map lives on subscribeProductTable.dummy_variants.
    dummy_product_id: text("dummy_product_id"),
    // Custom-checkout adapter: this plan's effective shipping rates → the shared
    // shipping product's variant for each. Shape: { [rateId]: { variantId, name, price } }.
    // Kept here so plan-save can preserve the metaobject's shipping_static_rates variantIds.
    dummy_shipping_variants: jsonb("dummy_shipping_variants"),
    // Custom-checkout adapter on/off switch. When false the storefront uses the normal
    // checkout flow (the dummy product/discounts stay built but aren't used). Default true.
    custom_checkout_active: boolean("custom_checkout_active").default(true).notNull(),
  },
  (table) => ({
    // Performance indexes
    shopIdx: index("idx_subscribe_shop").on(table.shop),
    activeIdx: index("idx_subscribe_active").on(table.active),
    createdAtIdx: index("idx_subscribe_created_at").on(table.createdAt),
    subscribeCodeIdx: index("idx_subscribe_code").on(table.subscribe_code),
  }),
);

export const subscribePlanOptionTable = pgTable(
  "subscribe_plan_option",
  {
    id: serial("id").primaryKey(),
    subscribeId: integer("subscribeId")
      .notNull()
      .references(() => subscribeTable.id, { onDelete: "cascade" }),
    shop: text("shop").notNull(),
    optionCode: integer("option_code").notNull(),
    title: text("title").notNull(),
    planFreq: json("planFreq").notNull(),
    planDuration: integer("planDuration"),
    tag: json("tag"),
    discount: json("discount"),
    freebies: json("freebies"),
    // MOVED FROM subscribe table: plan_type now at option level
    plan_type: boolean("plan_type").default(false).notNull(), // false = fixed duration, true = customer choice
    // NEW: Subscription subtypes (prepaid, postpaid, pay_as_you_go, etc.)
    subtype: text("subtype"), // Optional subtype for subscription plans
    subtype_config: json("subtype_config"), // Subtype-specific configuration
    // Image for theme blocks (stored as { url, fileId })
    image: json("image"),
    // Custom-checkout adapter: per-option subscription discount record (full-price
    // dummy model). { id, code, title, method:"code", type:"percentage", value, createdAt }.
    // Mirrors bundlePlanOptionTable.dummy_discount.
    dummy_discount: jsonb("dummy_discount"),
  },
  (table) => ({
    // Performance indexes - Critical for option lookups
    shopIdx: index("idx_subscribe_plan_option_shop").on(table.shop),
    optionCodeShopIdx: index("idx_subscribe_plan_option_code_shop").on(
      table.optionCode,
      table.shop,
    ),
    subscribeIdShopIdx: index("idx_subscribe_plan_option_subscribe_shop").on(
      table.subscribeId,
      table.shop,
    ),
    planTypeShopIdx: index("idx_subscribe_plan_option_type_shop").on(
      table.plan_type,
      table.shop,
    ),
    subtypeShopIdx: index("idx_subscribe_plan_option_subtype_shop").on(
      table.subtype,
      table.shop,
    ),
  }),
);

export const subscribeProductTable = pgTable(
  "subscribe_product",
  {
    id: serial("id").primaryKey(),
    subscribeId: integer("subscribeId")
      .notNull()
      .references(() => subscribeTable.id, { onDelete: "cascade" }),
    shop: text("shop").notNull(),
    productId: text("productId").notNull(),
    productHandle: text("productHandle").notNull(),
    productVariantId: text("productVariantId").notNull(),
    shopify_shipping: boolean("shopify_shipping").default(false).notNull(),
    shipping_rates: jsonb("shipping"), // ✅ Changed from json to jsonb
    serialNumber: integer("serial_number"),
    // Custom-checkout adapter: this source variant's dummy variants, keyed by
    // plan option code. Shape: { [optionCode]: { variantId, price } }.
    // DEPRECATED by the full-price model — superseded by dummy_variant_id below.
    dummy_variants: jsonb("dummy_variants"),
    // Custom-checkout adapter (full-price model): this source variant's single
    // full-price dummy variant GID. Mirrors bundleProductTable.dummy_variant_id.
    dummy_variant_id: text("dummy_variant_id"),
  },
  (table) => ({
    // Performance indexes - Critical for product lookups
    shopIdx: index("idx_subscribe_product_shop").on(table.shop),
    subscribeIdShopIdx: index("idx_subscribe_product_subscribe_shop").on(
      table.subscribeId,
      table.shop,
    ),
    serialNumberShopIdx: index("idx_subscribe_product_serial_shop").on(
      table.serialNumber,
      table.shop,
    ),

    // ✅ NOTE: Advanced JSONB indexes (GIN, expression indexes) need to be created manually via SQL
    // These provide better performance for shipping data queries but aren't supported by drizzle-kit generate
    // See migration file for manual index creation SQL
  }),
);

// SUBSCRIPTION_DETAILS TABLE - UPDATED with shipping address columns
export const subscriptionDetailsTable = pgTable(
  "subscription_details",
  {
    id: serial("id").primaryKey(),
    subscriptionCode: varchar("subscription_code", { length: 10 }),
    planId: integer("planId")
      .notNull()
      .references(() => subscribeTable.id),
    plan_option_code: integer("plan_option_code"), // NEW: Store the selected option code from subscribePlanOptionTable
    shop: text("shop").notNull(), // 👈 NEW: Add shop column
    customer: text("customer").notNull(),
    customerEmail: text("customerEmail").notNull(),
    details: text("details"),
    planStatus: varchar("plan_status", { length: 16 }).default("active"),
    parent_order_id: text("parent_order_id"),

    // NEW: Product variant ID to distinguish different products within same plan
    variant_id: text("variant_id"),

    // NEW: Cancellation request tracking
    cancellation_requested_at: timestamp("cancellation_requested_at", {
      mode: "date",
    }),
    cancellation_reason: text("cancellation_reason"),

    // NEW: Pause tracking for PAYG subscriptions
    paused_at: text("paused_at"), // ISO timestamp when subscription was paused
    pause_reason: text("pause_reason"), // Reason for pausing

    // NEW: Link to customer table using Shopify Customer ID
    shopify_customer_id: text("shopify_customer_id").references(
      () => customerTable.shopify_customer_id,
    ),

    // NEW: Shopify contract ID for subscription link extensions
    shopify_contract_id: text("shopify_contract_id"),

    // NEW: Shipping Address Columns
    shipping_address_line1: text("shipping_address_line1"),
    shipping_address_line2: text("shipping_address_line2"),
    shipping_city: text("shipping_city"),
    shipping_state: text("shipping_state"),
    shipping_postal_code: text("shipping_postal_code"),
    shipping_country: text("shipping_country"),
    shipping_phone: text("shipping_phone"),
  },
  (table) => ({
    // Performance indexes - Critical for subscription lookups
    shopIdx: index("idx_subscription_details_shop").on(table.shop),
    customerShopIdx: index("idx_subscription_details_customer_shop").on(
      table.shopify_customer_id,
      table.shop,
    ),
    planIdIdx: index("idx_subscription_details_plan_id").on(table.planId),
    statusIdx: index("idx_subscription_details_status").on(table.planStatus),
    idDescIdx: index("idx_subscription_details_id_desc").on(table.id),
    // Unique constraint to prevent duplicate subscriptions for same order + variant combination
    uniqueOrderShopVariant: unique("unique_parent_order_shop_variant").on(
      table.parent_order_id,
      table.shop,
      table.variant_id,
    ),
  }),
);

// ========== BUNDLES TABLES ==========
// Bundles table - dedicated table for bundle purchase type
export const bundleTable = pgTable(
  "bundle",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    internal_title: text("internal_title"), // Optional internal name
    shop: text("shop").notNull(),
    createdAt: timestamp("createdAt", { mode: "date" }).defaultNow().notNull(),
    active: boolean("active").default(true).notNull(),
    bundle_type: text("bundle_type").default("fixed").notNull(), // fixed, mix_and_match, tiered

    // Unique bundle code per shop for cart transform (e.g., 1001, 1002)
    // All products in a bundle share the same bundle_code
    bundle_code: integer("bundle_code"),

    // Bundle type-specific configuration
    // For fixed: { pricing_type, static_price, percentage_off, buy_products, free_products }
    // For mix_and_match: { min_products, max_products, ... }
    // For tiered: { tiers: [...] }
    bundle_config: jsonb("bundle_config"),

    // Display settings
    show_on_pdp: boolean("show_on_pdp").default(true).notNull(), // Show bundle on Product Detail Page

    // Flash-sale flag. When true, the bundle is filtered out of regular storefront
    // surfaces (Shop Bundles nav, bundle-landing customizer, etc.) and only appears
    // inside flash-sale landing pages. One-way after first save until the referencing
    // flash-sale landing page is deactivated (enforced client-side in the bundle editor).
    is_flash_sale_bundle: boolean("is_flash_sale_bundle").default(false).notNull(),

    // Shopify Selling Plan Group ID (used to group products together)
    shopify_selling_plan_group_id: text("shopify_selling_plan_group_id"),

    // Bundle-level shipping mode. null = inherit shop default from settings.shipping_rules.default_mode.
    // Explicit values: "sync" | "static" | "free"
    shipping_type: text("shipping_type"),
    // Per-bundle price overrides for shop-level static rates (only meaningful when effective mode is "static").
    // Shape: { [rateId]: { price: number } }. Conditions stay locked at shop level.
    shipping_static_overrides: jsonb("shipping_static_overrides"),

    // Custom-checkout adapter: the per-bundle dummy product (one full-price variant
    // per member). Shopify product GID. null until adapted for custom checkout.
    dummy_product_id: text("dummy_product_id"),

    // Custom-checkout adapter: the Shopify discount code created for this bundle,
    // chosen by detecting bundle_config.pricing_type. Shape:
    // { id, code, type, value, createdAt }. null until a discount is created.
    dummy_discount: jsonb("dummy_discount"),

    // Custom-checkout adapter: this bundle's effective static rates → the shared
    // shipping product's variant for each. Shape: { [rateId]: { variantId, name, price } }.
    // Mirrors subscribeTable.dummy_shipping_variants; preserves the metaobject's
    // shipping_static_rates variantIds across bundle-save.
    dummy_shipping_variants: jsonb("dummy_shipping_variants"),

    // Custom-checkout adapter on/off switch. When false the storefront uses the normal
    // checkout flow (the dummy product/discounts stay built but aren't used). Default true.
    custom_checkout_active: boolean("custom_checkout_active").default(true).notNull(),

    // Soft-delete timestamp. When set, the bundle is hidden from new storefront purchases
    // (Shopify-side artifacts are stripped at delete time) but the row stays so existing
    // customer bundle contracts can still resolve their config on recurring billing.
    deletedAt: timestamp("deletedAt", { mode: "date" }),
  },
  (table) => ({
    // Performance indexes
    shopIdx: index("idx_bundle_shop").on(table.shop),
    activeIdx: index("idx_bundle_active").on(table.active),
    createdAtIdx: index("idx_bundle_created_at").on(table.createdAt),
    bundleTypeIdx: index("idx_bundle_type").on(table.bundle_type),
    // Unique constraint: bundle_code must be unique per shop
    uniqueBundleCodePerShop: unique("unique_bundle_code_per_shop").on(
      table.shop,
      table.bundle_code,
    ),
  }),
);

// Bundle plan options - payment types for bundles (one-time, prepaid, payg)
export const bundlePlanOptionTable = pgTable(
  "bundle_plan_option",
  {
    id: serial("id").primaryKey(),
    bundleId: integer("bundleId")
      .notNull()
      .references(() => bundleTable.id, { onDelete: "cascade" }),
    shop: text("shop").notNull(),
    optionCode: integer("option_code").notNull(),
    title: text("title").notNull(),
    planFreq: json("planFreq"), // { value: 1, unit: "month" } - null for one-time
    planDuration: integer("planDuration"), // Number of deliveries - null for one-time
    discount: json("discount"), // Discount for this option

    // Plan configuration
    plan_type: boolean("plan_type").default(false).notNull(), // false = one-time, true = subscription
    subtype: text("subtype"), // 'prepaid', 'pay_as_you_go', 'both'
    subtype_config: json("subtype_config"), // Subtype-specific configuration

    // Mix & Match configuration (per option)
    mix_match_config: json("mix_match_config"), // { min_products: 2, max_products: 3 }

    // Tag for display (e.g., "Best Value", "Starter")
    tag: json("tag"), // { label: string, color: string }

    // Freebies - nth order gifts
    freebies: json("freebies"), // Array of { nthOrder, productId, variantId, productTitle, productHandle, productImage }

    // Image for theme blocks (stored as { url, fileId })
    image: json("image"),

    // Custom-checkout adapter: the Shopify discount created for THIS plan option's
    // subscription discount (applied on top of the bundle discount). Shape:
    // { id, code, title, method, type, value, createdAt }. null until created.
    dummy_discount: jsonb("dummy_discount"),
  },
  (table) => ({
    // Performance indexes
    shopIdx: index("idx_bundle_plan_option_shop").on(table.shop),
    optionCodeShopIdx: index("idx_bundle_plan_option_code_shop").on(
      table.optionCode,
      table.shop,
    ),
    bundleIdShopIdx: index("idx_bundle_plan_option_bundle_shop").on(
      table.bundleId,
      table.shop,
    ),
    planTypeShopIdx: index("idx_bundle_plan_option_type_shop").on(
      table.plan_type,
      table.shop,
    ),
  }),
);

// Bundle products - products included in the bundle
export const bundleProductTable = pgTable(
  "bundle_product",
  {
    id: serial("id").primaryKey(),
    bundleId: integer("bundleId")
      .notNull()
      .references(() => bundleTable.id, { onDelete: "cascade" }),
    shop: text("shop").notNull(),
    productId: text("productId").notNull(),
    productHandle: text("productHandle").notNull(),
    productVariantId: text("productVariantId").notNull(),
    variantId: text("variantId"), // Alternative variant ID format
    quantity: integer("quantity").default(1).notNull(), // Quantity in bundle
    serialNumber: integer("serial_number"), // Display order
    required: boolean("required").default(true).notNull(), // For mix-and-match bundles
    group: text("group"), // For grouping products in mix-and-match
    // When true, the member is shown in the widget but is NOT a charged/counted
    // bundle member (excluded from selection, min/max, pricing, and cart). Nullable
    // + default false so existing production rows stay purchasable.
    display_only: boolean("display_only").default(false),

    // Shipping configuration (per product) - matches subscribe_product structure
    shopify_shipping: boolean("shopify_shipping").default(false).notNull(),
    shipping_rates: jsonb("shipping"), // Shipping rates with zones and profiles (TypeScript field: shipping_rates, DB column: shipping)
    delivery_profile: text("delivery_profile"), // Shopify delivery profile name

    // Custom-checkout adapter: this member's variant in the bundle dummy product.
    // Shopify variant GID. null until the bundle is adapted for custom checkout.
    dummy_variant_id: text("dummy_variant_id"),
  },
  (table) => ({
    // Performance indexes
    shopIdx: index("idx_bundle_product_shop").on(table.shop),
    bundleIdShopIdx: index("idx_bundle_product_bundle_shop").on(
      table.bundleId,
      table.shop,
    ),
    serialNumberShopIdx: index("idx_bundle_product_serial_shop").on(
      table.serialNumber,
      table.shop,
    ),
  }),
);

// Bundle details - customer bundle purchases
export const bundleDetailsTable = pgTable(
  "bundle_details",
  {
    id: serial("id").primaryKey(),
    bundleCode: varchar("bundle_code", { length: 10 }),
    bundleId: integer("bundleId")
      .notNull()
      .references(() => bundleTable.id),
    plan_option_code: integer("plan_option_code"), // Selected payment/delivery option
    shop: text("shop").notNull(),
    customer: text("customer").notNull(),
    customerEmail: text("customerEmail").notNull(),
    parent_order_id: text("parent_order_id").notNull(), // Original order ID
    status: varchar("status", { length: 16 }).default("completed"),

    // Link to customer table
    shopify_customer_id: text("shopify_customer_id").references(
      () => customerTable.shopify_customer_id,
    ),

    // Selected products (for mix-and-match bundles)
    selected_products: json("selected_products"), // Array of selected variant IDs

    // Timeline details for subscription bundles (JSON array like subscriptions)
    // For one-time bundles, this will be null
    // For subscription bundles, stores array of delivery objects with all bundle products
    details: text("details"),

    // Active status and pause tracking for PAYG bundles
    active: boolean("active").default(true).notNull(),
    paused_at: text("paused_at"), // ISO timestamp when bundle was paused
    pause_reason: text("pause_reason"), // Reason for pausing

    // Cancellation request tracking
    cancellation_requested_at: timestamp("cancellation_requested_at", {
      mode: "date",
    }),
    cancellation_reason: text("cancellation_reason"),

    // Shipping address
    shipping_address_line1: text("shipping_address_line1"),
    shipping_address_line2: text("shipping_address_line2"),
    shipping_city: text("shipping_city"),
    shipping_state: text("shipping_state"),
    shipping_postal_code: text("shipping_postal_code"),
    shipping_country: text("shipping_country"),
    shipping_phone: text("shipping_phone"),

    createdAt: timestamp("createdAt", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    // Performance indexes
    shopIdx: index("idx_bundle_details_shop").on(table.shop),
    customerShopIdx: index("idx_bundle_details_customer_shop").on(
      table.shopify_customer_id,
      table.shop,
    ),
    bundleIdIdx: index("idx_bundle_details_bundle_id").on(table.bundleId),
    statusIdx: index("idx_bundle_details_status").on(table.status),
    createdAtIdx: index("idx_bundle_details_created_at").on(table.createdAt),
    // Unique constraint to prevent duplicate bundles from same order
    uniqueOrderShopBundle: unique("unique_parent_order_shop_bundle").on(
      table.parent_order_id,
      table.shop,
      table.bundleId,
    ),
  }),
);

// ========== UPDATED SETTINGS TABLE WITH SETUP TRACKING ==========
export const settingsTable = pgTable("settings", {
  id: serial("id").primaryKey(),
  shop: text("shop").notNull().unique(),
  dummy_product_id: text("dummy_product_id"),
  dummy_variant_id: text("dummy_variant_id"),
  order_edits_product_id: text("order_edits_product_id"),
  order_edits_variant_id: text("order_edits_variant_id"),

  // Enhanced scheduling fields
  order_placement_time: text("order_placement_time").default("09:00:00"),
  order_placement_mode: text("order_placement_mode").default("individual"), // NEW
  order_placement_timezone: text("order_placement_timezone").default(
    "Asia/Kolkata",
  ),
  order_placement_enabled: boolean("order_placement_enabled").default(true),
  last_order_run_date: text("last_order_run_date"),
  last_manual_run: timestamp("last_manual_run", { mode: "date" }),

  // Cancellation policy (rich text HTML)
  cancellation_policy: text("cancellation_policy"),

  // Timing configurations for various features
  // Format: { time_to_delivery: {measure: 7, unit: "days"}, payg_reminder: {measure: 24, unit: "hours"} }
  timing_configs: jsonb("timing_configs"),

  // Shopify shipping sync — cached blob of { markets, activeCountryCodes, totalRegions, profiles }
  // Populated by refreshShippingSync (admin/settings Refresh button)
  shipping_sync: jsonb("shipping_sync"),
  shipping_sync_fetched_at: timestamp("shipping_sync_fetched_at", { mode: "date" }),

  // Per-country include/exclude rules for ZIP codes and states.
  // Shape: { [countryCode]: { zipCodes?: {mode, entries[]}, states?: {mode, codes[]} } }
  // User-editable overlay on top of shipping_sync, consumed by the widget.
  shipping_rules: jsonb("shipping_rules"),

  // ===== NEW: SETUP TRACKING FIELDS =====
  // App lifecycle tracking
  installed_at: timestamp("installed_at", { mode: "date" }),
  uninstalled_at: timestamp("uninstalled_at", { mode: "date" }),

  // Setup process tracking
  setup_attempted_at: timestamp("setup_attempted_at", { mode: "date" }),
  setup_completed_at: timestamp("setup_completed_at", { mode: "date" }),
  last_setup_attempt: timestamp("last_setup_attempt", { mode: "date" }),
  setup_errors: text("setup_errors"), // JSON string of setup errors

  // Validation tracking
  last_validation_at: timestamp("last_validation_at", { mode: "date" }),
  validation_errors: text("validation_errors"), // JSON string of validation errors

  // ===== ONBOARDING STATUS =====
  // Tracks manual onboarding steps that can't be auto-detected
  // Format: { theme_widget_done: boolean, admin_blocks_done: boolean }
  onboarding_status: jsonb("onboarding_status").default({}),

  // ===== BRAND SETTINGS =====
  // Merchant info from Shopify + user-configured branding (logo, colors)
  // Format: { merchant_name, support_email, shop_domain, merchant_address_*, brand_logo_url, brand_primary_color, fetched_at }
  brand_settings: jsonb("brand_settings"),

  // ===== NOTIFICATION CHANNELS =====
  // Per-shop channel enablement for multi-channel notifications (email, SMS, WhatsApp)
  // Format: { email: { enabled: true }, sms: { enabled: false, provider: null }, whatsapp: { enabled: false, provider: null }, event_overrides: {} }
  notification_channels: jsonb("notification_channels"),

  // ===== METAOBJECT DEFINITION IDS & TYPES =====
  // Stored after initial sync to avoid repeated Shopify queries
  // Definition IDs (GIDs) - used for list.metaobject_reference validation
  subscribe_plan_option_definition_id: text("subscribe_plan_option_definition_id"), // GID of $app:subscribe_plan_option definition
  subscribe_plan_definition_id: text("subscribe_plan_definition_id"), // GID of $app:subscribe_plan definition
  // Internal type strings - used for Liquid templates (e.g., app--270384562177--subscribe_plan)
  subscribe_plan_option_type: text("subscribe_plan_option_type"), // Internal type for plan option metaobject
  subscribe_plan_type: text("subscribe_plan_type"), // Internal type for subscribe plan metaobject
  metaobject_install_id: text("metaobject_install_id"), // Unique ID per app install, appended to metaobject handles to avoid orphan collisions on reinstall

  // ===== SETUP HEALTH (truth-based) =====
  // Last result of the read-only setup health check (cart transform, Payment For product,
  // metafield↔DB sync). Written by the admin re-check / background sweep — NOT on dashboard load.
  // Shape: { status: 'ok'|'degraded'|'broken', cartTransform: {...}, dummyProduct: {...}, metafieldSync: {...}, problems: [...] }
  setup_health: jsonb("setup_health"),
  setup_health_checked_at: timestamp("setup_health_checked_at", { mode: "date" }),

  createdAt: timestamp("createdAt", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { mode: "date" }).defaultNow().notNull(),
});

// SCHEDULED JOBS TRACKING TABLE - For tracking all Redis/BullMQ jobs
export const scheduledJobsTable = pgTable(
  "scheduled_jobs",
  {
    id: serial("id").primaryKey(),

    // Job identification
    job_id: text("job_id").notNull().unique(), // BullMQ job ID (e.g., "shop-delivery-CODE-2")
    job_type: text("job_type").notNull(), // "delivery", "payg_email", "payg_reminder", "pause_check"

    // Shop and subscription context
    shop: text("shop").notNull(),
    subscription_id: integer("subscription_id"), // Can be null for cleanup jobs
    subscription_code: text("subscription_code"),
    purchase_option: text("purchase_option"), // "subscription" or "bundle"

    // Order/delivery context
    order_index: integer("order_index"), // Which delivery in the timeline (0-indexed)
    delivery_number: integer("delivery_number"), // Display number (1-indexed)
    delivery_date: timestamp("delivery_date", { mode: "date" }), // When the actual delivery should happen

    // Job scheduling
    scheduled_at: timestamp("scheduled_at", { mode: "date" }).notNull(), // When job was created
    scheduled_to_run_at: timestamp("scheduled_to_run_at", { mode: "date" }).notNull(), // When job should execute

    // Job execution
    status: text("status").notNull(), // "pending", "active", "completed", "failed", "cancelled", "rescheduled"
    started_at: timestamp("started_at", { mode: "date" }),
    completed_at: timestamp("completed_at", { mode: "date" }),
    failed_at: timestamp("failed_at", { mode: "date" }),
    cancelled_at: timestamp("cancelled_at", { mode: "date" }),

    // Job details and results
    job_data: jsonb("job_data"), // Full job payload for debugging
    result: jsonb("result"), // Job execution result
    error_message: text("error_message"),
    error_stack: text("error_stack"),

    // Retry and rescheduling
    attempt_number: integer("attempt_number").default(1).notNull(),
    max_attempts: integer("max_attempts").default(3).notNull(),
    rescheduled_from_job_id: text("rescheduled_from_job_id"), // If rescheduled, original job ID
    rescheduled_to_job_id: text("rescheduled_to_job_id"), // If rescheduled, new job ID

    // Reminder-specific fields (for PAYG emails)
    reminder_type: text("reminder_type"), // "first", "second", "pause_check"
    email_sent: boolean("email_sent").default(false),
    email_message_id: text("email_message_id"), // SES message ID

    // Email delivery tracking (from SNS events)
    email_delivered_at: timestamp("email_delivered_at", { mode: "date" }),
    email_bounced_at: timestamp("email_bounced_at", { mode: "date" }),
    email_complained_at: timestamp("email_complained_at", { mode: "date" }),
    email_opened_at: timestamp("email_opened_at", { mode: "date" }),
    email_clicked_at: timestamp("email_clicked_at", { mode: "date" }),

    // Metadata
    priority: integer("priority").default(1),
    queue_name: text("queue_name"), // BullMQ queue name

    // Redis confirmation & reconciliation
    queued_in_redis: boolean("queued_in_redis").default(false).notNull(),
    last_reconciled_at: timestamp("last_reconciled_at", { mode: "date" }),
    reconciliation_status: text("reconciliation_status"), // "confirmed" | "recovered" | "missing_data"

    // Cancellation tracking
    cancellation_reason: text("cancellation_reason"), // "subscription_paused" | "subscription_cancelled" | "payg_non_payment" | "payg_payment_received" | "edit_payment_received" | "manual"

    created_at: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    updated_at: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    // Performance indexes - Critical for job lookups
    jobIdIdx: index("idx_scheduled_jobs_job_id").on(table.job_id),
    shopIdx: index("idx_scheduled_jobs_shop").on(table.shop),
    statusIdx: index("idx_scheduled_jobs_status").on(table.status),
    jobTypeIdx: index("idx_scheduled_jobs_job_type").on(table.job_type),
    subscriptionIdIdx: index("idx_scheduled_jobs_subscription_id").on(
      table.subscription_id,
    ),
    scheduledToRunAtIdx: index("idx_scheduled_jobs_scheduled_to_run_at").on(
      table.scheduled_to_run_at,
    ),

    // Composite indexes for common queries
    shopStatusIdx: index("idx_scheduled_jobs_shop_status").on(
      table.shop,
      table.status,
    ),
    subscriptionStatusIdx: index("idx_scheduled_jobs_subscription_status").on(
      table.subscription_id,
      table.status,
    ),
    deliveryDateStatusIdx: index("idx_scheduled_jobs_delivery_date_status").on(
      table.delivery_date,
      table.status,
    ),
  }),
);

// SUBSCRIPTION USAGE TRACKING TABLE - For billing
export const subscriptionUsageTable = pgTable(
  "subscription_usage",
  {
    id: serial("id").primaryKey(),
    shop: text("shop").notNull(),
    month: date("month").notNull(), // First day of month (2024-08-01)
    subscription_count: integer("subscription_count").default(0).notNull(),
    current_tier: varchar("current_tier", { length: 50 })
      .default("STARTER")
      .notNull(),
    base_charge: decimal("base_charge", { precision: 10, scale: 2 })
      .default("0.00")
      .notNull(),
    overage_charges: decimal("overage_charges", { precision: 10, scale: 2 })
      .default("0.00")
      .notNull(),
    total_billed: decimal("total_billed", { precision: 10, scale: 2 })
      .default("0.00")
      .notNull(),
    last_billing_date: timestamp("last_billing_date", { mode: "date" }),
    is_development_store: boolean("is_development_store")
      .default(false)
      .notNull(),
    shopify_subscription_id: text("shopify_subscription_id"), // Shopify AppSubscription ID
    subscription_line_item_id: text("subscription_line_item_id"), // For usage billing

    // Subscription management fields
    subscription_status: text("subscription_status"), // PENDING, ACTIVE, CANCELLED, EXPIRED, FROZEN
    plan_name: text("plan_name"), // STARTER, GROWTH, PROFESSIONAL, ENTERPRISE
    subscription_activated_at: timestamp("subscription_activated_at", {
      mode: "date",
    }),
    subscription_cancelled_at: timestamp("subscription_cancelled_at", {
      mode: "date",
    }),

    created_at: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    updated_at: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    // Unique constraint for shop-month combination (enables upsert for usage tracking)
    shopMonthUnique: unique("unique_subscription_usage_shop_month").on(
      table.shop,
      table.month,
    ),
    shopIdx: index("idx_subscription_usage_shop").on(table.shop),
    monthIdx: index("idx_subscription_usage_month").on(table.month),
  }),
);

// CUSTOMER PORTAL TEMPLATES TABLE - For customizable portal designs
export const portalTemplatesTable = pgTable(
  "portal_templates",
  {
    id: serial("id").primaryKey(),
    template_key: text("template_key").notNull().unique(), // e.g., "modern", "classic", "minimal"
    name: text("name").notNull(), // Display name: "Modern Design", "Classic Layout"
    description: text("description"), // Brief description of the template
    preview_image: text("preview_image"), // URL to preview image
    is_system: boolean("is_system").default(false).notNull(), // System templates can't be deleted
    is_active: boolean("is_active").default(true).notNull(),

    // GLOBAL COMPONENT settings — schema + defaults only (UI owned by React portal)
    global_settings_schema: jsonb("global_settings_schema"),
    global_default_settings: jsonb("global_default_settings"),

    // DASHBOARD COMPONENT settings — schema + defaults only (UI owned by React portal)
    shop_settings_schema: jsonb("shop_settings_schema"),
    shop_default_settings: jsonb("shop_default_settings"),

    // WIDGET COMPONENT - Purchase options widget settings
    widget_settings_schema: jsonb("widget_settings_schema"),
    widget_default_settings: jsonb("widget_default_settings"),

    created_at: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    updated_at: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    templateKeyIdx: index("idx_portal_templates_key").on(table.template_key),
    activeIdx: index("idx_portal_templates_active").on(table.is_active),
  }),
);

// SHOP PORTAL SETTINGS TABLE - Shop-specific portal configuration
export const shopPortalSettingsTable = pgTable(
  "shop_portal_settings",
  {
    id: serial("id").primaryKey(),
    shop: text("shop").notNull().unique(), // One config per shop
    active_template_id: integer("active_template_id"), // References portal_templates.id
    custom_settings: jsonb("custom_settings"), // Shop-specific overrides for the template settings
    custom_css: text("custom_css"), // Optional custom CSS for advanced users
    custom_domain: text("custom_domain"), // Optional custom domain for portal
    is_enabled: boolean("is_enabled").default(true).notNull(), // Master switch for portal
    metaobject_id: text("metaobject_id"), // Shopify metaobject GID for portal settings
    metaobject_handle: text("metaobject_handle"), // Metaobject handle (derived from shop domain)
    created_at: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    updated_at: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    shopIdx: index("idx_shop_portal_settings_shop").on(table.shop),
    templateIdx: index("idx_shop_portal_settings_template").on(
      table.active_template_id,
    ),
  }),
);

// LANDING PAGE TEMPLATES TABLE - Global template library for standalone landing pages
export const landingTemplatesTable = pgTable(
  "landing_templates",
  {
    id: serial("id").primaryKey(),
    template_key: text("template_key").notNull().unique(), // e.g., "og-subscription"
    type: text("type"), // e.g., "single_product_subscription" | "bundle_builder" — TODO: notNull once backfilled
    name: text("name").notNull(),
    description: text("description"),
    preview_image: text("preview_image"),
    is_system: boolean("is_system").default(false).notNull(),
    is_active: boolean("is_active").default(true).notNull(),

    settings_schema: jsonb("settings_schema"),
    default_settings: jsonb("default_settings"),

    created_at: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    updated_at: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    templateKeyIdx: index("idx_landing_templates_key").on(table.template_key),
    activeIdx: index("idx_landing_templates_active").on(table.is_active),
  }),
);

// SHOP LANDING PAGES TABLE - Per-shop landing page instances (many per shop)
export const shopLandingPagesTable = pgTable(
  "shop_landing_pages",
  {
    id: serial("id").primaryKey(),
    shop: text("shop").notNull(),
    slug: text("slug").notNull(), // URL segment, e.g. "whey-protein"
    template_id: integer("template_id").notNull(),
    type: text("type"), // denormalized from landing_templates.type — TODO: notNull once backfilled
    title: text("title").notNull(),
    product_gid: text("product_gid"), // Shopify product GID this page subscribes to
    product_handle: text("product_handle"), // Shopify product handle for URL resolution
    custom_settings: jsonb("custom_settings"),
    custom_css: text("custom_css"),
    is_active: boolean("is_active").default(true).notNull(),
    created_at: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    updated_at: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    uniqShopSlug: unique("unique_shop_landing_slug").on(table.shop, table.slug),
    shopIdx: index("idx_shop_landing_pages_shop").on(table.shop),
    templateIdx: index("idx_shop_landing_pages_template").on(table.template_id),
  }),
);

// ============================================================================
// WIDGETS — PDP purchase widgets (categories → widget types → instances → activations)
// Categories are code (app/constants/widget-categories.ts). These tables hold the widget TYPE
// catalog, per-shop instances, and the entities each instance is activated on.
// ============================================================================

// WIDGET TEMPLATES — the catalog of widget TYPES. A type is mapped to one or more categories
// (`categories` array). A category can have many types. Holds the appearance schema + defaults.
export const widgetTemplatesTable = pgTable(
  "widget_templates",
  {
    id: serial("id").primaryKey(),
    template_key: text("template_key").notNull().unique(), // e.g. "purchase-options"
    name: text("name").notNull(),
    description: text("description"),
    preview_image: text("preview_image"),
    category: text("category"), // the single selling-format category this widget is made for
    settings_schema: jsonb("settings_schema"),
    default_settings: jsonb("default_settings"),
    is_system: boolean("is_system").default(false).notNull(),
    is_active: boolean("is_active").default(true).notNull(),
    created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    keyIdx: index("idx_widget_templates_key").on(table.template_key),
  }),
);

// SHOP WIDGETS — a shop's configured INSTANCE of a widget type, used in a specific category.
// Many instances per category. Holds settings/theme overrides. Rendering is gated by its
// activated entities (shop_widget_entities), not by this row alone.
export const shopWidgetsTable = pgTable(
  "shop_widgets",
  {
    id: serial("id").primaryKey(),
    shop: text("shop").notNull(),
    slug: text("slug").notNull(), // unique per shop, e.g. "subscription-purchase-options-1"
    template_id: integer("template_id").notNull(), // → widget_templates.id (the widget type)
    category: text("category").notNull(), // selling-format key (drives scope + which block renders it)
    title: text("title").notNull(),
    custom_settings: jsonb("custom_settings"),
    position: integer("position").default(0).notNull(), // render order / first-match tiebreak
    is_active: boolean("is_active").default(true).notNull(),
    created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    uniqShopSlug: unique("unique_shop_widget_slug").on(table.shop, table.slug),
    shopIdx: index("idx_shop_widgets_shop").on(table.shop),
    categoryIdx: index("idx_shop_widgets_category").on(table.shop, table.category),
  }),
);

// SHOP WIDGET ENTITIES — the products | plans | bundles an instance is activated on.
// entity_ref: product GID (product) | subscribe_code (plan) | bundle_code (bundle). product_handle
// is cached for product entities; for plan/bundle the covered handles are resolved at query time.
export const shopWidgetEntitiesTable = pgTable(
  "shop_widget_entities",
  {
    id: serial("id").primaryKey(),
    shop: text("shop").notNull(),
    widget_id: integer("widget_id")
      .notNull()
      .references(() => shopWidgetsTable.id, { onDelete: "cascade" }),
    entity_type: text("entity_type").notNull(), // "product" | "plan" | "bundle"
    entity_ref: text("entity_ref").notNull(),
    product_handle: text("product_handle"),
    is_active: boolean("is_active").default(true).notNull(),
    created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updated_at: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    uniqWidgetEntity: unique("unique_widget_entity").on(table.widget_id, table.entity_type, table.entity_ref),
    widgetIdx: index("idx_shop_widget_entities_widget").on(table.shop, table.widget_id),
    refIdx: index("idx_shop_widget_entities_ref").on(table.shop, table.entity_type, table.entity_ref),
  }),
);

// EMAIL TEMPLATES TABLE - For customizable email notifications
// Pattern: Global templates (shop=NULL) + shop-specific customizations
export const emailTemplatesTable = pgTable(
  "email_templates",
  {
    id: serial("id").primaryKey(),
    template_key: text("template_key").unique(), // Unique identifier for global templates (e.g., "order_confirmed")
    shop: text("shop"), // NULL for global templates, specific shop for customized templates
    template_type: text("template_type").notNull(), // order_confirmed, order_shipped, order_delivered, order_rescheduled, subscription_cancelled
    name: text("name").notNull(), // Display name for the template
    description: text("description"), // What this template is used for
    subject: text("subject").notNull(), // Email subject line with variable support
    html_content: text("html_content").notNull(), // HTML email content
    text_content: text("text_content").notNull(), // Plain text fallback
    variables: json("variables"), // Available variables for this template type
    variables_schema: json("variables_schema"), // Schema defining available variables and their types
    is_active: boolean("is_active").default(true).notNull(),
    is_default: boolean("is_default").default(false).notNull(), // System default templates
    is_system: boolean("is_system").default(false).notNull(), // System templates cannot be deleted
    created_at: timestamp("created_at", { mode: "date" })
      .defaultNow()
      .notNull(),
    updated_at: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    // Performance indexes
    shopIdx: index("idx_email_templates_shop").on(table.shop),
    templateTypeIdx: index("idx_email_templates_type").on(table.template_type),
    activeIdx: index("idx_email_templates_active").on(table.is_active),
    templateKeyIdx: index("idx_email_templates_key").on(table.template_key),
  }),
);

// EMAIL LOGS TABLE - Track all sent emails
export const emailLogsTable = pgTable(
  "email_logs",
  {
    id: serial("id").primaryKey(),
    shop: text("shop").notNull(),
    template_id: integer("template_id"), // Reference to email_templates table
    template_type: text("template_type").notNull(),
    recipient_email: text("recipient_email").notNull(),
    subject: text("subject").notNull(),
    status: text("status").notNull(), // sent, delivered, failed, bounced, complained
    ses_message_id: text("ses_message_id"), // AWS SES Message ID
    error_message: text("error_message"),
    metadata: json("metadata"), // Additional context (order number, customer name, etc.)
    sent_at: timestamp("sent_at", { mode: "date" }).defaultNow().notNull(),
    // ✅ Email tracking timestamps
    delivered_at: timestamp("delivered_at", { mode: "date" }),
    bounced_at: timestamp("bounced_at", { mode: "date" }),
    complained_at: timestamp("complained_at", { mode: "date" }),
    opened_at: timestamp("opened_at", { mode: "date" }),
    clicked_at: timestamp("clicked_at", { mode: "date" }),
    updated_at: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    // Performance indexes
    shopIdx: index("idx_email_logs_shop").on(table.shop),
    recipientIdx: index("idx_email_logs_recipient").on(table.recipient_email),
    statusIdx: index("idx_email_logs_status").on(table.status),
    sentAtIdx: index("idx_email_logs_sent_at").on(table.sent_at),
    templateIdIdx: index("idx_email_logs_template_id").on(table.template_id),
  }),
);

// ADMIN NOTIFICATIONS TABLE
export const adminNotificationsTable = pgTable(
  "admin_notifications",
  {
    id: serial("id").primaryKey(),
    shop: text("shop").notNull(),
    template_key: text("template_key").notNull(),
    category: text("category").notNull(),
    severity: text("severity").notNull().default("info"),
    title: text("title").notNull(),
    subline: text("subline"),
    redirect_url: text("redirect_url"),
    entity_type: text("entity_type"),
    entity_id: text("entity_id"),
    metadata: jsonb("metadata"),
    is_read: boolean("is_read").default(false).notNull(),
    read_at: timestamp("read_at", { mode: "date" }),
    action_required: boolean("action_required").default(false).notNull(),
    created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    shopCreatedIdx: index("idx_admin_notif_shop_created").on(table.shop, table.created_at),
    shopCategoryIdx: index("idx_admin_notif_shop_category").on(table.shop, table.category),
    shopReadIdx: index("idx_admin_notif_shop_read").on(table.shop, table.is_read),
  }),
);

// ============================================================================
// WHATSAPP — per-shop config, template mappings, message log, opt-ins
// Each merchant sends from their OWN WABA. Credentials only here; the enable
// flag lives in settingsTable.notification_channels.whatsapp.enabled.
// ============================================================================

export const whatsappConfigs = pgTable("whatsapp_configs", {
  id: serial("id").primaryKey(),
  shop: text("shop").notNull().unique(),
  provider: text("provider").notNull(), // 'cloud_api' | 'wati' | 'interakt' | 'gupshup'
  credentials: text("credentials").notNull(), // AES-256-GCM blob: base64(iv|tag|ciphertext)
  phone_number_id: text("phone_number_id"),
  waba_id: text("waba_id"),
  default_language: text("default_language").default("en").notNull(),
  default_country_code: text("default_country_code").default("IN").notNull(),
  created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
}, (t) => ({
  wabaIdx: index("idx_wa_configs_waba").on(t.waba_id), // cloud_api webhook: resolve shop by WABA id
}));

// Centralised WhatsApp template CONTENT, seeded like email: global rows
// (shop = NULL, identified by template_key) + per-shop customizations created
// lazily on edit. Holds the canonical copy a human pastes into Meta/BSP, plus
// the send-time config (provider_template_name, variable_order, button_url_var).
// Meta approval state lives per-shop in whatsappTemplateStatus (status is per-WABA,
// while most rows here are global).
export const whatsappTemplates = pgTable("whatsapp_templates", {
  id: serial("id").primaryKey(),
  template_key: text("template_key").unique(), // global identifier; NULL on shop rows
  shop: text("shop"), // NULL = global template, set = per-shop customization
  event_key: text("event_key").notNull(), // matches dispatcher event keys
  // Content (for humans to copy into Meta / a BSP)
  name: text("name").notNull(),
  header: text("header"),
  body: text("body").notNull(), // copy with positional {{1}}, {{2}}, ...
  category: text("category").default("Utility").notNull(),
  cta_label: text("cta_label"),
  cta_url_type: text("cta_url_type"), // 'portal_subscription' | 'payment' | 'shopify_order'
  variables_schema: jsonb("variables_schema"), // variable legend {field: {type, example}}
  // Send-time config
  provider_template_name: text("provider_template_name").notNull(),
  language: text("language").default("en").notNull(),
  variable_order: jsonb("variable_order").notNull(), // ordered context field names → body vars
  header_media_type: text("header_media_type"),
  // Context field name whose value fills the template's dynamic URL button
  // suffix (e.g. "pay_url_suffix"). NULL = template has no dynamic CTA button.
  button_url_var: text("button_url_var"),
  is_enabled: boolean("is_enabled").default(true).notNull(),
  is_active: boolean("is_active").default(true).notNull(),
  is_default: boolean("is_default").default(false).notNull(),
  is_system: boolean("is_system").default(false).notNull(),
  created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
}, (t) => ({
  shopEventLangUnq: uniqueIndex("wt_shop_event_lang_unq").on(t.shop, t.event_key, t.language),
}));

// Per-shop WhatsApp template approval state (per WABA). Keyed by the Meta
// template name + language, written by both the template_status_update webhook
// and the "Sync from Meta" action (adapter.listTemplates). Separate from
// whatsapp_templates because status is per-shop while most rows are global.
export const whatsappTemplateStatus = pgTable("whatsapp_template_status", {
  id: serial("id").primaryKey(),
  shop: text("shop").notNull(),
  provider_template_name: text("provider_template_name").notNull(),
  language: text("language").default("en").notNull(),
  status: text("status").notNull(), // APPROVED | PENDING | REJECTED | PAUSED | DISABLED
  last_synced_at: timestamp("last_synced_at", { mode: "date" }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
}, (t) => ({
  shopNameLangUnq: uniqueIndex("wts_shop_name_lang_unq").on(t.shop, t.provider_template_name, t.language),
}));

// EVENT → CHANNEL → TEMPLATE MAPPING
// Single DB-driven selection surface: maps a notification event to the template
// that should fire for a given channel, so content can be swapped per event
// without code changes. Resolved at dispatch (email-templates.server.ts /
// whatsapp/config.server.ts) with fallback to the legacy convention when absent.
//   shop NULL      → global default mapping
//   channel        → 'email' | 'whatsapp'
//   template_id    → email_templates.id (email) | whatsapp_templates.id (whatsapp)
export const notificationTemplateMap = pgTable("notification_template_map", {
  id: serial("id").primaryKey(),
  shop: text("shop"), // NULL = global default
  event_key: text("event_key").notNull(),
  channel: text("channel").notNull(), // 'email' | 'whatsapp'
  template_id: integer("template_id").notNull(),
  is_enabled: boolean("is_enabled").default(true).notNull(),
  created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { mode: "date" }).defaultNow().notNull(),
}, (t) => ({
  shopEventChannelUnq: uniqueIndex("ntm_shop_event_channel_unq").on(t.shop, t.event_key, t.channel),
  eventChannelIdx: index("ntm_event_channel_idx").on(t.event_key, t.channel),
}));

export const whatsappMessageEvents = pgTable("whatsapp_message_events", {
  id: serial("id").primaryKey(),
  shop: text("shop").notNull(),
  event_key: text("event_key"),
  direction: text("direction").notNull(), // 'outbound' | 'inbound'
  provider_message_id: text("provider_message_id"),
  to_phone: text("to_phone"),
  from_phone: text("from_phone"),
  // sent|delivered|read|failed|skipped_no_config|skipped_no_phone|skipped_no_mapping|skipped_opted_out
  status: text("status"),
  error_code: text("error_code"),
  error_message: text("error_message"),
  template_name: text("template_name"),
  raw_payload: jsonb("raw_payload"),
  created_at: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
}, (t) => ({
  shopCreatedIdx: index("wme_shop_created_idx").on(t.shop, t.created_at),
  msgIdIdx: index("wme_msg_id_idx").on(t.provider_message_id),
}));

export const whatsappOptIns = pgTable("whatsapp_opt_ins", {
  id: serial("id").primaryKey(),
  shop: text("shop").notNull(),
  customer_phone: text("customer_phone").notNull(), // E.164 without '+'
  opted_in_at: timestamp("opted_in_at", { mode: "date" }).defaultNow().notNull(),
  opted_in_source: text("opted_in_source"),
  opted_out_at: timestamp("opted_out_at", { mode: "date" }),
}, (t) => ({
  shopPhoneUnq: uniqueIndex("woi_shop_phone_unq").on(t.shop, t.customer_phone),
}));
