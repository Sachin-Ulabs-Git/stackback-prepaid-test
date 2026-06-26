ALTER TABLE "portal_templates" ADD COLUMN "cart_html_template" text;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "cart_css_template" text;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "cart_settings_schema" jsonb;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "cart_default_settings" jsonb;