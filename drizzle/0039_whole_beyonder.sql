ALTER TABLE "subscribe" ADD COLUMN "shipping_type" text;--> statement-breakpoint
ALTER TABLE "subscribe" ADD COLUMN "shipping_static_overrides" jsonb;