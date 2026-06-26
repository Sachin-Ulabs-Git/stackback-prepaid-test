ALTER TABLE "bundle_details" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "bundle_details" ADD COLUMN "paused_at" text;--> statement-breakpoint
ALTER TABLE "bundle_details" ADD COLUMN "pause_reason" text;--> statement-breakpoint
ALTER TABLE "subscription_details" ADD COLUMN "paused_at" text;--> statement-breakpoint
ALTER TABLE "subscription_details" ADD COLUMN "pause_reason" text;