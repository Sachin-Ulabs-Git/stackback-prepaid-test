ALTER TABLE "settings" RENAME COLUMN "active_markets" TO "shipping_sync";--> statement-breakpoint
ALTER TABLE "settings" RENAME COLUMN "markets_fetched_at" TO "shipping_sync_fetched_at";