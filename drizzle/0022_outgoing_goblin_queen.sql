DROP INDEX "idx_subscription_usage_shop_month";--> statement-breakpoint
ALTER TABLE "subscription_usage" ADD CONSTRAINT "unique_subscription_usage_shop_month" UNIQUE("shop","month");