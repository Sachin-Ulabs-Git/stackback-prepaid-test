CREATE TABLE "admin_notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"template_key" text NOT NULL,
	"category" text NOT NULL,
	"severity" text DEFAULT 'info' NOT NULL,
	"title" text NOT NULL,
	"subline" text,
	"redirect_url" text,
	"entity_type" text,
	"entity_id" text,
	"metadata" jsonb,
	"is_read" boolean DEFAULT false NOT NULL,
	"read_at" timestamp,
	"action_required" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_admin_notif_shop_created" ON "admin_notifications" USING btree ("shop","created_at");--> statement-breakpoint
CREATE INDEX "idx_admin_notif_shop_category" ON "admin_notifications" USING btree ("shop","category");--> statement-breakpoint
CREATE INDEX "idx_admin_notif_shop_read" ON "admin_notifications" USING btree ("shop","is_read");