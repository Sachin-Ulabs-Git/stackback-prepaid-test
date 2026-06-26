/**
 * Portal Shell — single source of truth for the Liquid HTML wrapper that both
 * portal (`/apps/stackback-portal/*`) and landing pages (`/apps/stackback-portal/lp/*`)
 * use to mount the React app inside Shopify's storefront theme.
 *
 * Both routes mount React into `#portal-root` and load `portal-entry.js`. They
 * differ only in the bootstrap JSON they inject. Anything else (theme overrides,
 * hidden header/footer rules, KwikPass workaround) is shared here so the two
 * routes never drift again.
 */

export interface PortalShellArgs {
  /** Page <title>. Caller is responsible for HTML-escaping. */
  title: string;
  /**
   * Body of the bootstrap JSON — string already containing Liquid {% %} tags
   * and ${JSON.stringify(...)} interpolations from the caller. Inserted
   * verbatim inside <script id="portal-bootstrap" type="application/json">.
   * Wrap with `{ ... }` braces in the caller; the shell does NOT add them.
   */
  bootstrapBody: string;
  /**
   * Optional Liquid assigns rendered before <script id="portal-bootstrap">.
   * Used for `{% assign portal_mo = ... %}` etc. so the bootstrap JSON can
   * reference resolved metaobject vars.
   */
  liquidPreamble?: string;
  /**
   * Optional <style> block inserted in <head> after the standard style block.
   * Used for per-page custom CSS (landing page custom_css, landing full-width reset).
   */
  customCssBlock?: string;
  /**
   * Optional body/header font names (human-readable, e.g. "Inter", "Playfair Display").
   * If provided, a Bunny Fonts stylesheet is emitted to load them. Names are
   * deduped and URL-encoded; spaces become `+`. Weights 400/500/600/700 are
   * always requested. Free & GDPR-friendly — Bunny Fonts is a drop-in for Google Fonts.
   */
  fonts?: {
    body_font?: string | null;
    header_font?: string | null;
  };
}

/**
 * Build a Bunny Fonts <link> pair (preconnect + stylesheet) for the given fonts.
 * Returns empty string when no valid font names are supplied.
 */
function renderFontLinks(fonts?: PortalShellArgs["fonts"]): string {
  const names = [fonts?.body_font, fonts?.header_font]
    .map((n) => (typeof n === "string" ? n.trim() : ""))
    .filter((n) => n.length > 0);
  const unique = Array.from(new Set(names));
  if (unique.length === 0) return "";

  const families = unique
    .map((name) => `family=${encodeURIComponent(name).replace(/%20/g, "+")}:wght@400;500;600;700`)
    .join("&");
  const href = `https://fonts.bunny.net/css2?${families}&display=swap`;

  return `
  <link rel="preconnect" href="https://fonts.bunny.net" crossorigin>
  <link rel="stylesheet" href="${href}">`;
}

export function renderPortalShell(args: PortalShellArgs): string {
  const {
    title,
    bootstrapBody,
    liquidPreamble = "",
    customCssBlock = "",
    fonts,
  } = args;

  const fontLinks = renderFontLinks(fonts);

  return `{% layout none %}
<!DOCTYPE html>
<html lang="{{ localization.language.iso_code | default: 'en' }}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <link rel="stylesheet" href="/apps/stackback-portal/assets/portal-assets.css">
  <link rel="stylesheet" href="/apps/stackback-portal/assets/portal-assets2.css">
  <link rel="stylesheet" href="/apps/stackback-portal/assets/portal-assets3.css">${fontLinks}

  ${liquidPreamble}

  <script>
    // Disable KwikPass/GoKwik custom account page hijack so Shopify's native auth flow works
    try { sessionStorage.setItem("isCustomAccountPage", "false"); } catch(e) {}
    try { localStorage.setItem("isCustomAccountPage", "false"); } catch(e) {}
  </script>

  <script id="portal-bootstrap" type="application/json">
${bootstrapBody}
  </script>

  <style>
    /* Hide Shopify theme header/footer/announcement bar (but not portal's own) */
    #shopify-section-header, .site-header, #header, .header:not(#portal-root *),
    #shopify-section-footer, .site-footer, #footer, .footer:not(#portal-root *),
    .shopify-section-group-header-group,
    .shopify-section-group-footer-group,
    .announcement-bar, #shopify-section-announcement-bar,
    [id*="announcement"]:not([id*="portal-"]),
    [class*="announcement"]:not([class*="portal-"]),
    header:not(#portal-root header),
    footer:not(#portal-root footer) {
      display: none !important;
    }

    html { font-size: 16px !important; }
    #portal-root { min-height: 100vh; font-family: system-ui, -apple-system, sans-serif; }
    .portal-loading { display: flex; justify-content: center; align-items: center; min-height: 50vh; font-size: 1rem; color: #666; }
    .portal-error { padding: 2rem; text-align: center; color: #dc2626; }
  </style>
  ${customCssBlock}
</head>
<body>
  <div id="portal-root">
    <div class="portal-loading">Loading portal...</div>
  </div>

  <script type="module" src="/apps/stackback-portal/assets/portal-entry.js"></script>
</body>
</html>
  `.trim();
}
