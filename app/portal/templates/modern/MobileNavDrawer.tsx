import { X, ChevronRight, Plus, Globe, User, LogOut, Store, Package, Grid3X3, RotateCcw, Flame } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import { useDrawer } from "~/portal/context/DrawerContext";
import { handleLoginClick } from "~/portal/utils/login";
import { useLoginHref } from "~/portal/hooks/useLoginHref";
import { usePortalNav, type NavKey } from "~/portal/hooks/usePortalNav";
import styles from "./MobileNavDrawer.module.css";

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: typeof Store }> = [
  { key: "shop", label: "Shop", icon: Store },
  { key: "subscriptions_orders", label: "Your Subscriptions & Orders", icon: Package },
  { key: "all_bundles", label: "All Bundles", icon: Grid3X3 },
  { key: "all_subscriptions", label: "All Subscriptions", icon: RotateCcw },
  { key: "flash_sale", label: "Flash Sale", icon: Flame },
];

/**
 * Self-contained mobile nav drawer. Rendered by PortalHeader, so it mounts on
 * every portal surface (list, detail, landing) — hamburger works everywhere.
 *
 * Reads nav from usePortalNav (URL-driven) and openDrawer from DrawerContext
 * for the New Bundle / New Subscription CTAs — no props needed beyond open
 * state and close callback.
 */
export default function MobileNavDrawer({ isOpen, onClose }: Props) {
  const portal = usePortal();
  const { openDrawer } = useDrawer();
  const { activeNav, navigateToNav, navHref } = usePortalNav();
  const loginHref = useLoginHref();
  if (!isOpen) return null;

  const navVisibility = portal.template?.nav_visibility;
  const ctaVisibility = portal.template?.cta_visibility;
  const flashSaleNavHandle = portal.flashSaleNavHandle;
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (navVisibility && navVisibility[item.key] === false) return false;
    if (item.key === "flash_sale" && !flashSaleNavHandle) return false;
    return true;
  });
  const showNewBundle = ctaVisibility?.new_bundle !== false;
  const showNewSubscription = ctaVisibility?.new_subscription !== false;

  const shopUrl = portal.shop.domain ? `https://${portal.shop.domain}` : "/";

  const handleNewBundle = () => {
    openDrawer("new_bundle");
    onClose();
  };
  const handleNewSubscription = () => {
    openDrawer("browse_products", { mode: "subscription" });
    onClose();
  };

  return (
    <div className={styles.overlay}>
      <div className={styles.backdrop} onClick={onClose} />
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <div className={styles.headerRow}>
            <h3 className={styles.heading}>CUSTOMER PORTAL</h3>
            <button className={styles.closeBtn} onClick={onClose} aria-label="Close menu">
              <X size={18} />
            </button>
          </div>
          <p className={styles.subtext}>Discover bundles and manage subscriptions</p>
        </div>

        <nav className={styles.nav}>
          {visibleItems.map((item) => {
            const isActive = activeNav === item.key;
            const isFlash = item.key === "flash_sale";
            const itemCls = isActive
              ? isFlash
                ? styles.navItemFlashActive
                : styles.navItemActive
              : isFlash
                ? styles.navItemFlashInactive
                : styles.navItemInactive;
            const Icon = item.icon;
            return (
              <a
                key={item.key}
                href={navHref(item.key)}
                className={`${styles.navItem} ${itemCls}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigateToNav(item.key);
                  onClose();
                }}
              >
                <Icon size={16} />
                <span className={styles.navLabel}>{item.label}</span>
                <ChevronRight size={14} className={styles.navChevron} />
              </a>
            );
          })}
        </nav>

        <div className={styles.ctaSection}>
          <a href={shopUrl} className={styles.goToStoreBtn} onClick={onClose}>
            <Globe size={15} /> Go to Store
          </a>
          {showNewBundle ? (
            <button className={styles.newBundleBtn} onClick={handleNewBundle}>
              <Plus size={14} strokeWidth={2.5} /> New Bundle
            </button>
          ) : null}
          {showNewSubscription ? (
            <button className={styles.newSubBtn} onClick={handleNewSubscription}>
              <Plus size={14} strokeWidth={2.5} /> New Subscription
            </button>
          ) : null}
        </div>

        <div className={styles.authSection}>
          <div className={styles.divider} />
          {portal.loggedIn ? (
            <a href={portal.logoutUrl} className={styles.authBtn}>
              <LogOut size={15} /> Logout
            </a>
          ) : (
            <a href={loginHref} onClick={handleLoginClick} className={styles.authBtn}>
              <User size={15} /> Login
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
