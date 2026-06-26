CREATE TABLE "shop_widget_entities" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"widget_id" integer NOT NULL,
	"entity_type" text NOT NULL,
	"entity_ref" text NOT NULL,
	"product_handle" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "unique_widget_entity" UNIQUE("widget_id","entity_type","entity_ref")
);
--> statement-breakpoint
CREATE TABLE "shop_widgets" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"slug" text NOT NULL,
	"template_id" integer NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"custom_settings" jsonb,
	"position" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "unique_shop_widget_slug" UNIQUE("shop","slug")
);
--> statement-breakpoint
CREATE TABLE "widget_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"template_key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"preview_image" text,
	"categories" jsonb,
	"settings_schema" jsonb,
	"default_settings" jsonb,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "widget_templates_template_key_unique" UNIQUE("template_key")
);
--> statement-breakpoint
ALTER TABLE "shop_widget_entities" ADD CONSTRAINT "shop_widget_entities_widget_id_shop_widgets_id_fk" FOREIGN KEY ("widget_id") REFERENCES "public"."shop_widgets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_shop_widget_entities_widget" ON "shop_widget_entities" USING btree ("shop","widget_id");--> statement-breakpoint
CREATE INDEX "idx_shop_widget_entities_ref" ON "shop_widget_entities" USING btree ("shop","entity_type","entity_ref");--> statement-breakpoint
CREATE INDEX "idx_shop_widgets_shop" ON "shop_widgets" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_shop_widgets_category" ON "shop_widgets" USING btree ("shop","category");--> statement-breakpoint
CREATE INDEX "idx_widget_templates_key" ON "widget_templates" USING btree ("template_key");