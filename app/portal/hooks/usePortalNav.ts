import { useCallback, useEffect, useState } from "react";
import { usePortal } from "~/portal/context/PortalContext";

const NAV_CHANGE_EVENT = "portal:navchange";
const PORTAL_BASE = "/apps/stackback-portal";

export type NavKey =
  | "shop"
  | "subscriptions_orders"
  | "all_bundles"
  | "all_subscriptions"
  | "flash_sale";

// URL slug per nav key. Flash sale redirects externally and has no in-portal
// slug — it navigates out to a flash-sale landing page.
const NAV_PATHS: Record<Exclude<NavKey, "flash_sale">, string> = {
  shop: "shop",
  subscriptions_orders: "subscriptions-orders",
  all_bundles: "all-bundles",
  all_subscriptions: "all-subscriptions",
};

const PATH_TO_NAV: Record<string, NavKey> = Object.fromEntries(
  Object.entries(NAV_PATHS).map(([key, slug]) => [slug, key as NavKey]),
);

function deriveActiveNav(pathname: string): NavKey {
  const rest =
    pathname.replace(PORTAL_BASE, "").replace(/^\//, "").split("/")[0] || "";
  return PATH_TO_NAV[rest] || "shop";
}

/**
 * URL-driven portal nav. `activeNav` is derived from `location.pathname`, so
 * LeftSidebar, MobileFilterPills, and MobileNavDrawer can call this hook
 * independently and stay in sync without prop plumbing.
 *
 * `navigateToNav(key)` uses `history.pushState` + a custom `portal:navchange`
 * event — no full page reload. All consumers re-read on both popstate (browser
 * back/forward) and the custom event (in-app clicks).
 *
 * `navHref(key)` returns the canonical URL for a nav — used as the `href`
 * of the anchor so right-click / middle-click / open-in-new-tab all work.
 */
export function usePortalNav() {
  const portal = usePortal();
  const [activeNav, setActiveNav] = useState<NavKey>(() =>
    typeof window === "undefined" ? "shop" : deriveActiveNav(window.location.pathname),
  );

  useEffect(() => {
    const sync = () => setActiveNav(deriveActiveNav(window.location.pathname));
    window.addEventListener("popstate", sync);
    document.addEventListener(NAV_CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      document.removeEventListener(NAV_CHANGE_EVENT, sync);
    };
  }, []);

  const navHref = useCallback(
    (key: NavKey): string => {
      if (key === "flash_sale") {
        const handle = portal.flashSaleNavHandle;
        return handle ? `${PORTAL_BASE}/lp/flash-sale/${handle}` : "#";
      }
      return `${PORTAL_BASE}/${NAV_PATHS[key]}`;
    },
    [portal.flashSaleNavHandle],
  );

  const navigateToNav = useCallback(
    (key: NavKey) => {
      // Flash sale is an external redirect to the landing — no in-app update.
      if (key === "flash_sale") {
        const handle = portal.flashSaleNavHandle;
        if (handle) window.location.href = `${PORTAL_BASE}/lp/flash-sale/${handle}`;
        return;
      }
      history.pushState(null, "", `${PORTAL_BASE}/${NAV_PATHS[key]}`);
      document.dispatchEvent(new CustomEvent(NAV_CHANGE_EVENT));
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [portal.flashSaleNavHandle],
  );

  return { activeNav, navigateToNav, navHref };
}
