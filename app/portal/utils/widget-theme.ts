import type { WidgetTheme } from "../context/PortalContext";

const DEFAULT_THEME: WidgetTheme = {
  colors: { primary: "#0f172a", subscriptionAccent: "#7c3aed", savings: "#16a34a" },
  surfaces: { widgetBackground: "#ffffff", mutedSurface: "#f8fafc", inputBackground: "#ffffff" },
  borders: { default: "#e2e8f0", strong: "#0f172a" },
  text: { primary: "#0f172a", secondary: "#64748b", muted: "#94a3b8" },
  shape: { radius: 12 },
  chrome: { borderVisible: true, borderColor: "#e2e8f0", shadow: "subtle" },
  components: { ctaButton: "solid", discountBadge: "filled", selectedCardState: "border-and-fill", tabStyle: "pill" },
  typography: { fontScale: 100 },
};

export function buildWidgetCSSVars(theme?: WidgetTheme): Record<string, string> {
  const t = theme || DEFAULT_THEME;
  const c = t.colors || DEFAULT_THEME.colors;
  const s = t.surfaces || DEFAULT_THEME.surfaces;
  const b = t.borders || DEFAULT_THEME.borders;
  const tx = t.text || DEFAULT_THEME.text;
  const sh = t.shape || DEFAULT_THEME.shape;
  const ch = t.chrome || DEFAULT_THEME.chrome;

  return {
    // Colors
    "--sb-primary": c.primary,
    "--sb-accent": c.subscriptionAccent,
    "--sb-savings": c.savings,
    // Derived
    "--sb-primary-subtle": c.primary + "14",
    "--sb-accent-subtle": c.subscriptionAccent + "14",
    "--sb-savings-subtle": c.savings + "1A",
    // Surfaces
    "--sb-bg": s.widgetBackground,
    "--sb-muted": s.mutedSurface,
    "--sb-input-bg": s.inputBackground,
    // Borders
    "--sb-border": b.default,
    "--sb-border-strong": b.strong,
    // Text
    "--sb-text": tx.primary,
    "--sb-text-secondary": tx.secondary,
    "--sb-text-muted": tx.muted,
    // Shape — master radius + derived scale per spec (bundle-builder spec
    // lines 94–102). Clamps match the spec: R_BTN min 6, R_IN min 4, R_SM min 4.
    "--sb-radius": sh.radius + "px",
    "--sb-radius-btn": Math.max(6, sh.radius - 2) + "px",
    "--sb-radius-in": Math.max(4, sh.radius - 4) + "px",
    "--sb-radius-sm": Math.max(4, Math.floor(sh.radius / 2)) + "px",
    // Chrome
    "--sb-chrome-border": ch.borderVisible ? ch.borderColor : "transparent",
    "--sb-shadow": ch.shadow === "none" ? "none"
      : ch.shadow === "elevated" ? "0 8px 40px rgba(0,0,0,0.12)"
      : "0 4px 20px rgba(0,0,0,0.07)",
    // Typography — merchant stores percent (e.g. 100), CSS consumes unitless
    // multiplier so module rules can wrap their literal px in calc(... * var).
    "--sb-font-scale": String((t.typography?.fontScale ?? DEFAULT_THEME.typography!.fontScale) / 100),
  };
}
