ALTER TABLE "subscribe" ADD COLUMN "subscribe_code" integer;--> statement-breakpoint
CREATE INDEX "idx_subscribe_code" ON "subscribe" USING btree ("subscribe_code");