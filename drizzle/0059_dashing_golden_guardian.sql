CREATE TABLE "whatsapp_template_status" (
	"id" serial PRIMARY KEY NOT NULL,
	"shop" text NOT NULL,
	"provider_template_name" text NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"status" text NOT NULL,
	"last_synced_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "wts_shop_name_lang_unq" ON "whatsapp_template_status" USING btree ("shop","provider_template_name","language");--> statement-breakpoint
ALTER TABLE "whatsapp_templates" DROP COLUMN "approval_status";