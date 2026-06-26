CREATE TABLE "portal_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"template_key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"preview_image" text,
	"is_system" boolean DEFAULT false NOT NULL,
	"settings_schema" jsonb,
	"default_settings" jsonb,
	"css_template" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "portal_templates_template_key_unique" UNIQUE("template_key")
);
--> statement-breakpoint
CREATE TABLE "shop_portal_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"active_template_id" integer,
	"custom_settings" jsonb,
	"custom_css" text,
	"custom_domain" text,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "shop_portal_settings_shop_unique" UNIQUE("shop")
);
--> statement-breakpoint
CREATE INDEX "idx_portal_templates_key" ON "portal_templates" USING btree ("template_key");--> statement-breakpoint
CREATE INDEX "idx_portal_templates_active" ON "portal_templates" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "idx_shop_portal_settings_shop" ON "shop_portal_settings" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_shop_portal_settings_template" ON "shop_portal_settings" USING btree ("active_template_id");