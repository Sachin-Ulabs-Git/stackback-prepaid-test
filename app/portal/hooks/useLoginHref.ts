import { useCallback, useEffect, useState } from "react";
import { usePortal } from "~/portal/context/PortalContext";

/**
 * The bootstrap's `loginUrl` has a `return_to` baked in at page-load time.
 * Once the user navigates via pushState (nav clicks), that baked-in value is
 * stale — clicking LOGIN would return them to whichever path the page
 * originally loaded on, not the current one.
 *
 * This hook rebuilds the login URL against `window.location.pathname` every
 * time the URL changes (popstate + portal:navchange), so the anchor's `href`
 * is always accurate — including for right-click / middle-click / copy-link.
 */
export function useLoginHref(): string {
  const portal = usePortal();
  const base = portal.loginUrl || "/account/login";

  const compute = useCallback(() => {
    if (typeof window === "undefined") return base;
    try {
      const url = new URL(base, window.location.origin);
      url.searchParams.set(
        "return_to",
        window.location.pathname + window.location.search,
      );
      return url.toString();
    } catch {
      return base;
    }
  }, [base]);

  const [href, setHref] = useState(compute);

  useEffect(() => {
    const sync = () => setHref(compute());
    sync();
    window.addEventListener("popstate", sync);
    document.addEventListener("portal:navchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      document.removeEventListener("portal:navchange", sync);
    };
  }, [compute]);

  return href;
}
