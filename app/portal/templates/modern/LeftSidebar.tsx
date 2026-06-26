import { Package, ChevronRight, Plus, Store, Grid3X3, RotateCcw, Flame, ArrowLeft } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import { usePortalNav, type NavKey } from "~/portal/hooks/usePortalNav";
import styles from "./LeftSidebar.module.css";

interface Props {
  onNewSubscription: () => void;
  onNewBundle: () => void;
}

type StandardKey = Exclude<NavKey, "flash_sale">;

const STANDARD_ITEMS: Array<{ key: StandardKey; label: string; icon: typeof Package }> = [
  { key: "shop", label: "Shop", icon: Store },
  { key: "subscriptions_orders", label: "Your Subscriptions & Orders", icon: Package },
  { key: "all_bundles", label: "All Bundles", icon: Grid3X3 },
  { key: "all_subscriptions", label: "All Subscriptions", icon: RotateCcw },
];

export default function LeftSidebar({ onNewSubscription, onNewBundle }: Props) {
  const portal = usePortal();
  const { activeNav, navigateToNav, navHref } = usePortalNav();
  const navVisibility = portal.template?.nav_visibility;
  const ctaVisibility = portal.template?.cta_visibility;
  const flashSaleNavHandle = portal.flashSaleNavHandle;

  const visibleStandard = STANDARD_ITEMS.filter((item) => {
    if (navVisibility && navVisibility[item.key] === false) return false;
    return true;
  });

  const showFlash = navVisibility?.flash_sale !== false && !!flashSaleNavHandle;
  const showNewBundle = ctaVisibility?.new_bundle !== false;
  const showNewSubscription = ctaVisibility?.new_subscription !== false;

  const handleClick = (e: React.MouseEvent, key: NavKey) => {
    e.preventDefault();
    navigateToNav(key);
  };

  return (
    <div className={styles.sidebar}>
      <h3 className={styles.heading}>CUSTOMER PORTAL</h3>
      <p className={styles.subtext}>Discover bundles and manage subscriptions</p>
      <nav className={styles.nav}>
        {visibleStandard.map((item) => (
          <a
            key={item.key}
            href={navHref(item.key)}
            onClick={(e) => handleClick(e, item.key)}
            className={`${styles.navItem} ${activeNav === item.key ? styles.navItemActive : styles.navItemInactive}`}
          >
            <span>{item.label}</span>
            <ChevronRight size={14} />
          </a>
        ))}
        {showFlash ? (
          <a
            href={navHref("flash_sale")}
            onClick={(e) => handleClick(e, "flash_sale")}
            className={`${styles.navItem} ${
              activeNav === "flash_sale" ? styles.navItemFlashActive : styles.navItemFlashInactive
            }`}
          >
            <span className={styles.flashLabel}>
              <Flame size={13} /> Flash Sale
            </span>
            <ChevronRight size={14} />
          </a>
        ) : null}
      </nav>
      {showNewBundle || showNewSubscription ? (
        <div className={styles.ctaSection}>
          {showNewBundle ? (
            <button onClick={onNewBundle} className={styles.ctaButtonPrimary}>
              <Plus size={14} strokeWidth={2.5} />
              <span>New Bundle</span>
            </button>
          ) : null}
          {showNewSubscription ? (
            <button onClick={onNewSubscription} className={styles.ctaButtonSecondary}>
              <Plus size={14} strokeWidth={2.5} />
              <span>New Subscription</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {portal.loggedIn ? (
        <div className={styles.logoutSection}>
          <a href={portal.logoutUrl} className={styles.logoutButton}>
            <ArrowLeft size={13} />
            <span>Logout</span>
          </a>
        </div>
      ) : null}
    </div>
  );
}
