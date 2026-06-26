import { buildWidgetCSSVars } from "~/portal/utils/widget-theme";
import type { WidgetTheme } from "~/portal/context/PortalContext";

const ALERT_DEFAULTS: Record<string, string> = {
  reward: "#b45309",
  rewardSubtle: "#fffbeb",
  rewardBorder: "#fde68a",
  warning: "#d97706",
  warningSubtle: "#fef3c7",
  warningBorder: "#fde68a",
  tagPopular: "#2563eb",
  tagFlexible: "#7c3aed",
};

export function buildLandingCSSVars(
  widgetTheme?: WidgetTheme,
  alerts?: Record<string, string>,
): Record<string, string> {
  const base = buildWidgetCSSVars(widgetTheme);
  const a = { ...ALERT_DEFAULTS, ...alerts };
  return {
    ...base,
    "--sb-alert-reward": a.reward,
    "--sb-alert-reward-subtle": a.rewardSubtle,
    "--sb-alert-reward-border": a.rewardBorder,
    "--sb-alert-warning": a.warning,
    "--sb-alert-warning-subtle": a.warningSubtle,
    "--sb-alert-warning-border": a.warningBorder,
    "--sb-alert-tag-popular": a.tagPopular,
    "--sb-alert-tag-flexible": a.tagFlexible,
    "--sb-alert-tag-popular-subtle": a.tagPopular + "1A",
    "--sb-alert-tag-flexible-subtle": a.tagFlexible + "1A",
  };
}
