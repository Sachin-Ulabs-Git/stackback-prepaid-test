/**
 * Login-click handler used everywhere the portal initiates a Shopify login flow.
 * Clears the KwikPass / GoKwik "isCustomAccountPage" flag so the storefront theme
 * routes through Shopify's native /account/login instead of hijacking the flow.
 *
 * Use as an onClick on the login link alongside `href={portal.loginUrl}`.
 */
export function handleLoginClick(): void {
  try {
    sessionStorage.setItem("isCustomAccountPage", "false");
    localStorage.setItem("isCustomAccountPage", "false");
  } catch {}
}

