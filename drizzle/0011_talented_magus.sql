ALTER TABLE "scheduled_jobs" ADD COLUMN "email_delivered_at" timestamp;--> statement-breakpoint
ALTER TABLE "scheduled_jobs" ADD COLUMN "email_bounced_at" timestamp;--> statement-breakpoint
ALTER TABLE "scheduled_jobs" ADD COLUMN "email_complained_at" timestamp;--> statement-breakpoint
ALTER TABLE "scheduled_jobs" ADD COLUMN "email_opened_at" timestamp;--> statement-breakpoint
ALTER TABLE "scheduled_jobs" ADD COLUMN "email_clicked_at" timestamp;