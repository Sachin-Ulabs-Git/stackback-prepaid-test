ALTER TABLE "bundle_details" DROP CONSTRAINT "bundle_details_bundleId_bundle_id_fk";
--> statement-breakpoint
ALTER TABLE "subscription_details" DROP CONSTRAINT "subscription_details_planId_subscribe_id_fk";
--> statement-breakpoint
ALTER TABLE "bundle" ADD COLUMN "deletedAt" timestamp;--> statement-breakpoint
ALTER TABLE "subscribe" ADD COLUMN "deletedAt" timestamp;--> statement-breakpoint
ALTER TABLE "bundle_details" ADD CONSTRAINT "bundle_details_bundleId_bundle_id_fk" FOREIGN KEY ("bundleId") REFERENCES "public"."bundle"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_details" ADD CONSTRAINT "subscription_details_planId_subscribe_id_fk" FOREIGN KEY ("planId") REFERENCES "public"."subscribe"("id") ON DELETE no action ON UPDATE no action;