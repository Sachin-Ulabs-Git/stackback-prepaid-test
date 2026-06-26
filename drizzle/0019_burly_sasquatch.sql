ALTER TABLE "bundle_details" ADD COLUMN "cancellation_requested_at" timestamp;--> statement-breakpoint
ALTER TABLE "bundle_details" ADD COLUMN "cancellation_reason" text;