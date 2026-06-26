CREATE TABLE "notification_template_map" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text,
	"event_key" text NOT NULL,
	"channel" text NOT NULL,
	"template_id" integer NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "button_url_var" text;--> statement-breakpoint
CREATE UNIQUE INDEX "ntm_shop_event_channel_unq" ON "notification_template_map" USING btree ("shop","event_key","channel");--> statement-breakpoint
CREATE INDEX "ntm_event_channel_idx" ON "notification_template_map" USING btree ("event_key","channel");