ALTER TABLE "whatsapp_templates" ALTER COLUMN "shop" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "template_key" text;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "name" text NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "header" text;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "body" text NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "category" text DEFAULT 'Utility' NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "cta_label" text;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "cta_url_type" text;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "variables_schema" jsonb;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "approval_status" text;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "is_system" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD CONSTRAINT "whatsapp_templates_template_key_unique" UNIQUE("template_key");