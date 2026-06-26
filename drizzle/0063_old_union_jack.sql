CREATE TABLE "plan_suggestor_dataset" (
	"shop" text PRIMARY KEY NOT NULL,
	"fetched_at" timestamp DEFAULT now() NOT NULL,
	"lookback_months" integer NOT NULL,
	"order_count" integer NOT NULL,
	"payload" jsonb NOT NULL
);
