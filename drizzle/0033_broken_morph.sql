CREATE TABLE "landing_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"template_key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"preview_image" text,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"settings_schema" jsonb,
	"default_settings" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "landing_templates_template_key_unique" UNIQUE("template_key")
);
--> statement-breakpoint
CREATE TABLE "shop_landing_pages" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"slug" text NOT NULL,
	"template_id" integer NOT NULL,
	"title" text NOT NULL,
	"product_gid" text,
	"custom_settings" jsonb,
	"custom_css" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "unique_shop_landing_slug" UNIQUE("shop","slug")
);
--> statement-breakpoint
CREATE INDEX "idx_landing_templates_key" ON "landing_templates" USING btree ("template_key");--> statement-breakpoint
CREATE INDEX "idx_landing_templates_active" ON "landing_templates" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "idx_shop_landing_pages_shop" ON "shop_landing_pages" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_shop_landing_pages_template" ON "shop_landing_pages" USING btree ("template_id");