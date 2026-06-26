ALTER TABLE "scheduled_jobs" ADD COLUMN "queued_in_redis" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "scheduled_jobs" ADD COLUMN "last_reconciled_at" timestamp;--> statement-breakpoint
ALTER TABLE "scheduled_jobs" ADD COLUMN "reconciliation_status" text;