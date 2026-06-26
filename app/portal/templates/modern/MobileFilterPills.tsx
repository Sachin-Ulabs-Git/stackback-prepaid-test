import { Flame } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import { usePortalNav, type NavKey } from "~/portal/hooks/usePortalNav";
import styles from "./MobileFilterPills.module.css";

// v2 nav taxonomy. Matches LeftSidebar — same visibility gating rules.
const NAV_ITEMS: Array<{ key: NavKey; label: string }> = [
  { key: "shop", label: "Shop" },
  { key: "subscriptions_orders", label: "Your Subscriptions & Orders" },
  { key: "all_bundles", label: "All Bundles" },
  { key: "all_subscriptions", label: "Subscriptions" },
  { key: "flash_sale", label: "Flash Sale" },
];

export default function MobileFilterPills() {
  const portal = usePortal();
  const { activeNav, navigateToNav, navHref } = usePortalNav();
  const navVisibility = portal.template?.nav_visibility;
  const flashSaleNavHandle = portal.flashSaleNavHandle;

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (navVisibility && navVisibility[item.key] === false) return false;
    if (item.key === "flash_sale" && !flashSaleNavHandle) return false;
    return true;
  });

  return (
    <div className={styles.container}>
      {visibleItems.map((item) => {
        const isActive = activeNav === item.key;
        const isFlash = item.key === "flash_sale";
        const cls = isActive
          ? isFlash
            ? styles.flashActive
            : styles.active
          : isFlash
            ? styles.flashInactive
            : styles.inactive;
        return (
          <a
            key={item.key}
            href={navHref(item.key)}
            onClick={(e) => {
              e.preventDefault();
              navigateToNav(item.key);
            }}
            className={`${styles.pill} ${cls}`}
          >
            {isFlash ? <Flame size={10} className={styles.flameIcon} /> : null}
            {item.label}
          </a>
        );
      })}
    </div>
  );
}
