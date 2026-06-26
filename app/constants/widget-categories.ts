/**
 * Widget Categories (selling formats)
 *
 * Categories are SHIPPED by us (not merchant-created), so they live in code. A category is a
 * selling-format grouping with: a render scope (`applies_to`), the entity type the merchant
 * activates (product | plan | bundle), an optional bundle-type filter, and ONE theme block
 * (data-category = key). A category can hold MANY widgets (widget_templates types mapped to it,
 * with many shop_widgets instances). Scope is owned by the CATEGORY, not the widget type.
 */

export type WidgetEntityType = "product" | "plan" | "bundle";

export interface WidgetAppliesTo {
  subscriptions: boolean;
  bundle_types: "all" | string[]; // bundle_type values: "fixed" | "mix_and_match"
  onetime: boolean;
}

export interface WidgetCategory {
  key: string; // theme-block data-category value
  label: string;
  entity: WidgetEntityType; // what the merchant activates the widget on
  applies_to: WidgetAppliesTo; // render scope (drives the storefront prune)
  bundle_type_filter?: string[]; // bundle sub-categories
}

export const WIDGET_CATEGORIES: WidgetCategory[] = [
  {
    key: "master",
    label: "Master",
    entity: "product",
    applies_to: { subscriptions: true, bundle_types: "all", onetime: true },
  },
  {
    key: "subscription",
    label: "Subscriptions",
    entity: "plan",
    applies_to: { subscriptions: true, bundle_types: [], onetime: false },
  },
  {
    key: "bundle",
    label: "Bundles",
    entity: "bundle",
    applies_to: { subscriptions: false, bundle_types: "all", onetime: false },
  },
  {
    key: "bundle-mix-and-match",
    label: "Mix & Match",
    entity: "bundle",
    applies_to: { subscriptions: false, bundle_types: ["mix_and_match"], onetime: false },
    bundle_type_filter: ["mix_and_match"],
  },
  {
    key: "bundle-fixed",
    label: "Fixed / BxGy",
    entity: "bundle",
    applies_to: { subscriptions: false, bundle_types: ["fixed"], onetime: false },
    bundle_type_filter: ["fixed"],
  },
  {
    key: "onetime",
    label: "One-time",
    entity: "product",
    applies_to: { subscriptions: false, bundle_types: [], onetime: true },
  },
];

export const MASTER_CATEGORY_KEY = "master";

const BY_KEY: Record<string, WidgetCategory> = Object.fromEntries(
  WIDGET_CATEGORIES.map((c) => [c.key, c]),
);

export function getWidgetCategory(key: string): WidgetCategory | null {
  return BY_KEY[key] ?? null;
}

export const ALL_CATEGORY_KEYS = WIDGET_CATEGORIES.map((c) => c.key);
