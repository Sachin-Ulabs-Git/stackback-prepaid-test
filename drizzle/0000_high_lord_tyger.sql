CREATE TABLE "bundle_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"bundle_code" varchar(10),
	"bundleId" integer NOT NULL,
	"plan_option_code" integer,
	"shop" text NOT NULL,
	"customer" text NOT NULL,
	"customerEmail" text NOT NULL,
	"parent_order_id" text NOT NULL,
	"status" varchar(16) DEFAULT 'completed',
	"shopify_customer_id" text,
	"selected_products" json,
	"details" text,
	"shipping_address_line1" text,
	"shipping_address_line2" text,
	"shipping_city" text,
	"shipping_state" text,
	"shipping_postal_code" text,
	"shipping_country" text,
	"shipping_phone" text,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bundle_plan_option" (
	"id" serial PRIMARY KEY NOT NULL,
	"bundleId" integer NOT NULL,
	"shop" text NOT NULL,
	"option_code" integer NOT NULL,
	"title" text NOT NULL,
	"planFreq" json,
	"planDuration" integer,
	"discount" json,
	"plan_type" boolean DEFAULT false NOT NULL,
	"subtype" text,
	"subtype_config" json,
	"mix_match_config" json
);
--> statement-breakpoint
CREATE TABLE "bundle_product" (
	"id" serial PRIMARY KEY NOT NULL,
	"bundleId" integer NOT NULL,
	"shop" text NOT NULL,
	"productId" text NOT NULL,
	"productHandle" text NOT NULL,
	"productVariantId" text NOT NULL,
	"variantId" text,
	"quantity" integer DEFAULT 1 NOT NULL,
	"serial_number" integer,
	"required" boolean DEFAULT true NOT NULL,
	"group" text,
	"shopify_shipping" boolean DEFAULT false NOT NULL,
	"shipping" jsonb,
	"delivery_profile" text
);
--> statement-breakpoint
CREATE TABLE "bundle" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"internal_title" text,
	"shop" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"bundle_type" text DEFAULT 'fixed' NOT NULL,
	"bundle_code" integer,
	"bundle_config" jsonb,
	"show_on_pdp" boolean DEFAULT true NOT NULL,
	"shopify_selling_plan_group_id" text,
	CONSTRAINT "unique_bundle_code_per_shop" UNIQUE("shop","bundle_code")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"shopify_customer_id" text PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"first_name" text,
	"last_name" text,
	"email" text,
	"phone" text,
	"number_of_subscriptions" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"supabase_user_id" text,
	"last_magic_link_sent" timestamp,
	"magic_link_requests_count" integer DEFAULT 0 NOT NULL,
	"last_login_at" timestamp,
	"is_authenticated" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"template_id" integer,
	"template_type" text NOT NULL,
	"recipient_email" text NOT NULL,
	"subject" text NOT NULL,
	"status" text NOT NULL,
	"ses_message_id" text,
	"error_message" text,
	"metadata" json,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text,
	"template_type" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"subject" text NOT NULL,
	"html_content" text NOT NULL,
	"text_content" text NOT NULL,
	"variables" json,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"state" text NOT NULL,
	"isOnline" boolean DEFAULT false NOT NULL,
	"scope" text,
	"expires" timestamp,
	"accessToken" text,
	"userId" bigint,
	"firstName" text,
	"lastName" text,
	"email" text,
	"accountOwner" boolean DEFAULT false NOT NULL,
	"locale" text,
	"collaborator" boolean DEFAULT false,
	"emailVerified" boolean DEFAULT false
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"dummy_product_id" text,
	"dummy_variant_id" text,
	"order_placement_time" text DEFAULT '09:00:00',
	"order_placement_mode" text DEFAULT 'individual',
	"order_placement_timezone" text DEFAULT 'Asia/Kolkata',
	"order_placement_enabled" boolean DEFAULT true,
	"last_order_run_date" text,
	"last_manual_run" timestamp,
	"cancellation_policy" text,
	"active_markets" jsonb,
	"markets_fetched_at" timestamp,
	"installed_at" timestamp,
	"uninstalled_at" timestamp,
	"setup_attempted_at" timestamp,
	"setup_completed_at" timestamp,
	"last_setup_attempt" timestamp,
	"setup_errors" text,
	"last_validation_at" timestamp,
	"validation_errors" text,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "settings_shop_unique" UNIQUE("shop")
);
--> statement-breakpoint
CREATE TABLE "subscribe_plan_option" (
	"id" serial PRIMARY KEY NOT NULL,
	"subscribeId" integer NOT NULL,
	"shop" text NOT NULL,
	"option_code" integer NOT NULL,
	"title" text NOT NULL,
	"planFreq" json NOT NULL,
	"planDuration" integer,
	"tag" json,
	"discount" json,
	"freebies" json,
	"plan_type" boolean DEFAULT false NOT NULL,
	"subtype" text,
	"subtype_config" json
);
--> statement-breakpoint
CREATE TABLE "subscribe_product" (
	"id" serial PRIMARY KEY NOT NULL,
	"subscribeId" integer NOT NULL,
	"shop" text NOT NULL,
	"productId" text NOT NULL,
	"productHandle" text NOT NULL,
	"productVariantId" text NOT NULL,
	"shopify_shipping" boolean DEFAULT false NOT NULL,
	"shipping" jsonb,
	"serial_number" integer
);
--> statement-breakpoint
CREATE TABLE "subscribe" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"internal_title" text,
	"shop" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"subscription_api" boolean DEFAULT false NOT NULL,
	"shopify_selling_plan_group_id" text
);
--> statement-breakpoint
CREATE TABLE "subscription_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"subscription_code" varchar(10),
	"planId" integer NOT NULL,
	"plan_option_code" integer,
	"shop" text NOT NULL,
	"customer" text NOT NULL,
	"customerEmail" text NOT NULL,
	"details" text,
	"plan_status" varchar(16) DEFAULT 'active',
	"parent_order_id" text,
	"variant_id" text,
	"cancellation_requested_at" timestamp,
	"cancellation_reason" text,
	"shopify_customer_id" text,
	"shopify_contract_id" text,
	"shipping_address_line1" text,
	"shipping_address_line2" text,
	"shipping_city" text,
	"shipping_state" text,
	"shipping_postal_code" text,
	"shipping_country" text,
	"shipping_phone" text,
	CONSTRAINT "unique_parent_order_shop_variant" UNIQUE("parent_order_id","shop","variant_id")
);
--> statement-breakpoint
CREATE TABLE "subscription_usage" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"month" date NOT NULL,
	"subscription_count" integer DEFAULT 0 NOT NULL,
	"current_tier" varchar(50) DEFAULT 'STARTER' NOT NULL,
	"base_charge" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"overage_charges" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"total_billed" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"last_billing_date" timestamp,
	"is_development_store" boolean DEFAULT false NOT NULL,
	"shopify_subscription_id" text,
	"subscription_line_item_id" text,
	"subscription_status" text,
	"plan_name" text,
	"subscription_activated_at" timestamp,
	"subscription_cancelled_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bundle_details" ADD CONSTRAINT "bundle_details_bundleId_bundle_id_fk" FOREIGN KEY ("bundleId") REFERENCES "public"."bundle"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bundle_details" ADD CONSTRAINT "bundle_details_shopify_customer_id_customers_shopify_customer_id_fk" FOREIGN KEY ("shopify_customer_id") REFERENCES "public"."customers"("shopify_customer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bundle_plan_option" ADD CONSTRAINT "bundle_plan_option_bundleId_bundle_id_fk" FOREIGN KEY ("bundleId") REFERENCES "public"."bundle"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bundle_product" ADD CONSTRAINT "bundle_product_bundleId_bundle_id_fk" FOREIGN KEY ("bundleId") REFERENCES "public"."bundle"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscribe_plan_option" ADD CONSTRAINT "subscribe_plan_option_subscribeId_subscribe_id_fk" FOREIGN KEY ("subscribeId") REFERENCES "public"."subscribe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscribe_product" ADD CONSTRAINT "subscribe_product_subscribeId_subscribe_id_fk" FOREIGN KEY ("subscribeId") REFERENCES "public"."subscribe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_details" ADD CONSTRAINT "subscription_details_planId_subscribe_id_fk" FOREIGN KEY ("planId") REFERENCES "public"."subscribe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_details" ADD CONSTRAINT "subscription_details_shopify_customer_id_customers_shopify_customer_id_fk" FOREIGN KEY ("shopify_customer_id") REFERENCES "public"."customers"("shopify_customer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_bundle_details_shop" ON "bundle_details" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_details_customer_shop" ON "bundle_details" USING btree ("shopify_customer_id","shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_details_bundle_id" ON "bundle_details" USING btree ("bundleId");--> statement-breakpoint
CREATE INDEX "idx_bundle_details_status" ON "bundle_details" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_bundle_details_created_at" ON "bundle_details" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "idx_bundle_plan_option_shop" ON "bundle_plan_option" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_plan_option_code_shop" ON "bundle_plan_option" USING btree ("option_code","shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_plan_option_bundle_shop" ON "bundle_plan_option" USING btree ("bundleId","shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_plan_option_type_shop" ON "bundle_plan_option" USING btree ("plan_type","shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_product_shop" ON "bundle_product" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_product_bundle_shop" ON "bundle_product" USING btree ("bundleId","shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_product_serial_shop" ON "bundle_product" USING btree ("serial_number","shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_shop" ON "bundle" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_bundle_active" ON "bundle" USING btree ("active");--> statement-breakpoint
CREATE INDEX "idx_bundle_created_at" ON "bundle" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "idx_bundle_type" ON "bundle" USING btree ("bundle_type");--> statement-breakpoint
CREATE INDEX "idx_customer_shop" ON "customers" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_customer_created_at" ON "customers" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_email_logs_shop" ON "email_logs" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_email_logs_recipient" ON "email_logs" USING btree ("recipient_email");--> statement-breakpoint
CREATE INDEX "idx_email_logs_status" ON "email_logs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_email_logs_sent_at" ON "email_logs" USING btree ("sent_at");--> statement-breakpoint
CREATE INDEX "idx_email_logs_template_id" ON "email_logs" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "idx_email_templates_shop" ON "email_templates" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_email_templates_type" ON "email_templates" USING btree ("template_type");--> statement-breakpoint
CREATE INDEX "idx_email_templates_active" ON "email_templates" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "idx_subscribe_plan_option_shop" ON "subscribe_plan_option" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_plan_option_code_shop" ON "subscribe_plan_option" USING btree ("option_code","shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_plan_option_subscribe_shop" ON "subscribe_plan_option" USING btree ("subscribeId","shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_plan_option_type_shop" ON "subscribe_plan_option" USING btree ("plan_type","shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_plan_option_subtype_shop" ON "subscribe_plan_option" USING btree ("subtype","shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_product_shop" ON "subscribe_product" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_product_subscribe_shop" ON "subscribe_product" USING btree ("subscribeId","shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_product_serial_shop" ON "subscribe_product" USING btree ("serial_number","shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_shop" ON "subscribe" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_subscribe_active" ON "subscribe" USING btree ("active");--> statement-breakpoint
CREATE INDEX "idx_subscribe_created_at" ON "subscribe" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "idx_subscription_details_shop" ON "subscription_details" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_subscription_details_customer_shop" ON "subscription_details" USING btree ("shopify_customer_id","shop");--> statement-breakpoint
CREATE INDEX "idx_subscription_details_plan_id" ON "subscription_details" USING btree ("planId");--> statement-breakpoint
CREATE INDEX "idx_subscription_details_status" ON "subscription_details" USING btree ("plan_status");--> statement-breakpoint
CREATE INDEX "idx_subscription_details_id_desc" ON "subscription_details" USING btree ("id");--> statement-breakpoint
CREATE INDEX "idx_subscription_usage_shop_month" ON "subscription_usage" USING btree ("shop","month");--> statement-breakpoint
CREATE INDEX "idx_subscription_usage_shop" ON "subscription_usage" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_subscription_usage_month" ON "subscription_usage" USING btree ("month");