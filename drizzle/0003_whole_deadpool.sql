ALTER TABLE "portal_templates" RENAME COLUMN "html_template" TO "global_html_template";--> statement-breakpoint
ALTER TABLE "portal_templates" RENAME COLUMN "css_template" TO "global_css_template";--> statement-breakpoint
ALTER TABLE "portal_templates" RENAME COLUMN "default_settings" TO "global_settings_schema";--> statement-breakpoint
ALTER TABLE "portal_templates" RENAME COLUMN "settings_schema" TO "global_default_settings";--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "dashboard_html_template" text;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "dashboard_css_template" text;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "dashboard_settings_schema" jsonb;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "dashboard_default_settings" jsonb;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "details_html_template" text;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "details_css_template" text;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "details_settings_schema" jsonb;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "details_default_settings" jsonb;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "drawer_html_template" text;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "drawer_css_template" text;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "drawer_settings_schema" jsonb;--> statement-breakpoint
ALTER TABLE "portal_templates" ADD COLUMN "drawer_default_settings" jsonb;