import { buildWidgetCSSVars } from "~/portal/utils/widget-theme";
import type { BundleBuilderIncentives, WidgetTheme } from "~/portal/context/PortalContext";

const INCENTIVE_DEFAULTS: Required<BundleBuilderIncentives> = {
  tier: "#16a34a",
  tierSubtle: "#f0fdf4",
  tierBorder: "#bbf7d0",
  gift: "#b45309",
  giftSubtle: "#fffbeb",
  giftBorder: "#fde68a",
  warning: "#d97706",
  warningSubtle: "#fef3c7",
  warningBorder: "#fde68a",
};

export function buildBundleBuilderCSSVars(
  widgetTheme?: WidgetTheme,
  incentives?: BundleBuilderIncentives,
): Record<string, string> {
  const base = buildWidgetCSSVars(widgetTheme);
  const i = { ...INCENTIVE_DEFAULTS, ...incentives };
  return {
    ...base,
    "--sb-tier": i.tier,
    "--sb-tier-subtle": i.tierSubtle,
    "--sb-tier-border": i.tierBorder,
    "--sb-gift": i.gift,
    "--sb-gift-subtle": i.giftSubtle,
    "--sb-gift-border": i.giftBorder,
    "--sb-warning": i.warning,
    "--sb-warning-subtle": i.warningSubtle,
    "--sb-warning-border": i.warningBorder,
    // Derived — 12% opacity via 8-digit hex suffix, matching widget-theme.ts
    // convention (+"14" ≈ 8%, +"1A" ≈ 10%, +"1F" ≈ 12%).
    "--sb-tier-at12": i.tier + "1F",
    "--sb-gift-at12": i.gift + "1F",
  };
}
