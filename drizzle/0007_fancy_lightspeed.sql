CREATE TABLE "scheduled_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" text NOT NULL,
	"job_type" text NOT NULL,
	"shop" text NOT NULL,
	"subscription_id" integer,
	"subscription_code" text,
	"purchase_option" text,
	"order_index" integer,
	"delivery_number" integer,
	"delivery_date" timestamp,
	"scheduled_at" timestamp NOT NULL,
	"scheduled_to_run_at" timestamp NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp,
	"completed_at" timestamp,
	"failed_at" timestamp,
	"cancelled_at" timestamp,
	"job_data" jsonb,
	"result" jsonb,
	"error_message" text,
	"error_stack" text,
	"attempt_number" integer DEFAULT 1 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"rescheduled_from_job_id" text,
	"rescheduled_to_job_id" text,
	"reminder_type" text,
	"email_sent" boolean DEFAULT false,
	"email_message_id" text,
	"priority" integer DEFAULT 1,
	"queue_name" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "scheduled_jobs_job_id_unique" UNIQUE("job_id")
);
--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_job_id" ON "scheduled_jobs" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_shop" ON "scheduled_jobs" USING btree ("shop");--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_status" ON "scheduled_jobs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_job_type" ON "scheduled_jobs" USING btree ("job_type");--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_subscription_id" ON "scheduled_jobs" USING btree ("subscription_id");--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_scheduled_to_run_at" ON "scheduled_jobs" USING btree ("scheduled_to_run_at");--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_shop_status" ON "scheduled_jobs" USING btree ("shop","status");--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_subscription_status" ON "scheduled_jobs" USING btree ("subscription_id","status");--> statement-breakpoint
CREATE INDEX "idx_scheduled_jobs_delivery_date_status" ON "scheduled_jobs" USING btree ("delivery_date","status");