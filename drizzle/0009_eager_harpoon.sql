ALTER TABLE "email_logs" ADD COLUMN "delivered_at" timestamp;--> statement-breakpoint
ALTER TABLE "email_logs" ADD COLUMN "bounced_at" timestamp;--> statement-breakpoint
ALTER TABLE "email_logs" ADD COLUMN "complained_at" timestamp;--> statement-breakpoint
ALTER TABLE "email_logs" ADD COLUMN "opened_at" timestamp;--> statement-breakpoint
ALTER TABLE "email_logs" ADD COLUMN "clicked_at" timestamp;--> statement-breakpoint
ALTER TABLE "email_logs" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;