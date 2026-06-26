/**
 * Widget Template (the widgets themselves) constants.
 *
 * Each widget is MADE for exactly one category and seeded that way. A category can hold many widgets
 * (many rows with the same `category`). Adding a widget = add an entry here + re-run
 * `npm run seed:widget-templates`. Appearance schema/defaults for `purchase-options` are reused from
 * the portal widget tab (single source of truth). Render scope comes from the CATEGORY.
 */

import { MODERN_TEMPLATE } from "./portal-templates";

export interface WidgetTemplateDefinition {
  template_key: string;
  name: string;
  description: string;
  preview_image: string | null;
  category: string; // the single category this widget belongs to
  settings_schema: any;
  default_settings: any;
  is_system: boolean;
  is_active: boolean;
}

export const DEFAULT_WIDGET_TEMPLATES: WidgetTemplateDefinition[] = [
  {
    template_key: "purchase-options",
    name: "Purchase Options",
    description:
      "Subscription / bundle / one-time purchase picker with plan selector, shipping estimator and sticky CTA. Mounts on the product page.",
    preview_image: null,
    category: "master",
    settings_schema: MODERN_TEMPLATE.widget_settings_schema,
    default_settings: MODERN_TEMPLATE.widget_default_settings,
    is_system: true,
    is_active: true,
  },
];
