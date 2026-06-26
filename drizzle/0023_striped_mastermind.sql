ALTER TABLE "email_templates" ADD COLUMN "template_key" text;--> statement-breakpoint
ALTER TABLE "email_templates" ADD COLUMN "variables_schema" json;--> statement-breakpoint
ALTER TABLE "email_templates" ADD COLUMN "is_system" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_email_templates_key" ON "email_templates" USING btree ("template_key");--> statement-breakpoint
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_template_key_unique" UNIQUE("template_key");