CREATE TABLE "whatsapp_configs" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"provider" text NOT NULL,
	"credentials" text NOT NULL,
	"phone_number_id" text,
	"waba_id" text,
	"default_language" text DEFAULT 'en' NOT NULL,
	"default_country_code" text DEFAULT 'IN' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_configs_shop_unique" UNIQUE("shop")
);
--> statement-breakpoint
CREATE TABLE "whatsapp_message_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"event_key" text,
	"direction" text NOT NULL,
	"provider_message_id" text,
	"to_phone" text,
	"from_phone" text,
	"status" text,
	"error_code" text,
	"error_message" text,
	"template_name" text,
	"raw_payload" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_opt_ins" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"customer_phone" text NOT NULL,
	"opted_in_at" timestamp DEFAULT now() NOT NULL,
	"opted_in_source" text,
	"opted_out_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "whatsapp_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"event_key" text NOT NULL,
	"provider_template_name" text NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"variable_order" jsonb NOT NULL,
	"header_media_type" text,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_wa_configs_waba" ON "whatsapp_configs" USING btree ("waba_id");--> statement-breakpoint
CREATE INDEX "wme_shop_created_idx" ON "whatsapp_message_events" USING btree ("shop","created_at");--> statement-breakpoint
CREATE INDEX "wme_msg_id_idx" ON "whatsapp_message_events" USING btree ("provider_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "woi_shop_phone_unq" ON "whatsapp_opt_ins" USING btree ("shop","customer_phone");--> statement-breakpoint
CREATE UNIQUE INDEX "wt_shop_event_lang_unq" ON "whatsapp_templates" USING btree ("shop","event_key","language");