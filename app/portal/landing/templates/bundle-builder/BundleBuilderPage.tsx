import { useEffect } from "react";
import { ChevronLeft } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import { buildBundleBuilderCSSVars } from "~/portal/landing/utils/bundle-builder-theme";
import { useBundleData } from "./use-bundle-data";
import BundleBuilderContent from "./BundleBuilderContent";
import styles from "./BundleBuilderPage.module.css";

export default function BundleBuilderPage() {
  const portal = usePortal();
  const settings = portal.landing?.settings ?? {};
  const themeVars = buildBundleBuilderCSSVars(portal.widgetConfig?.theme, settings?.incentives);
  // TODO: wire settings.components.bundleSelectorStyle when multi-bundle UI lands.
  const { bundle } = useBundleData();

  useEffect(() => {
    const el = document.querySelector("[data-bundle-page]") as HTMLElement | null;
    if (el) {
      const top = el.getBoundingClientRect().top;
      el.style.setProperty("--header-h", `${top}px`);
    }
  }, []);

  return (
    <div className={styles.page} data-bundle-page style={themeVars as React.CSSProperties}>
      <a href="/apps/stackback-portal" className={styles.backLink}>
        <ChevronLeft size={14} />
        <span>Back to dashboard</span>
      </a>
      {bundle ? (
        <BundleBuilderContent />
      ) : (
        <div className={styles.notFound}>
          Bundle not found — activate the landing page and ensure the bundle metaobject is synced.
        </div>
      )}
    </div>
  );
}
