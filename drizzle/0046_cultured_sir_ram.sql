ALTER TABLE "subscribe_product" ADD COLUMN "dummy_variants" jsonb;--> statement-breakpoint
ALTER TABLE "subscribe" ADD COLUMN "dummy_product_id" text;