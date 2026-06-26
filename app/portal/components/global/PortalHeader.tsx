import { useState } from "react";
import { ShoppingCart, User, Menu } from "lucide-react";
import { usePortal, useTemplate } from "~/portal/context/PortalContext";
import { handleLoginClick } from "~/portal/utils/login";
import { useLoginHref } from "~/portal/hooks/useLoginHref";
import MobileNavDrawer from "~/portal/templates/modern/MobileNavDrawer";
import styles from "./PortalHeader.module.css";

interface Props {
  onCartClick: () => void;
  cartCount: number;
}

export default function PortalHeader({ onCartClick, cartCount }: Props) {
  const { shop, headerLogoUrl, loggedIn } = usePortal();
  const { colors } = useTemplate();
  const loginHref = useLoginHref();
  const shopUrl = shop.domain ? `https://${shop.domain}` : "/";
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          {/* Left — desktop "GO TO SHOP" text button; mobile shows a hamburger
              that opens the drawer rendered at the bottom of this component. */}
          <div className={styles.leftSlot}>
            <a href={shopUrl} className={styles.goToShopDesktop}>
              GO TO SHOP
            </a>
            <button
              type="button"
              className={styles.hamburgerBtn}
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={18} className={styles.hamburgerIcon} />
            </button>
          </div>

          {/* Center — logo links to the portal home, not the storefront. */}
          <a href="/apps/stackback-portal" className={styles.logoWrap}>
            {headerLogoUrl ? (
              <img src={headerLogoUrl} alt={shop.name || "Store"} className={styles.logoImg} />
            ) : (
              <span className={styles.logoText} style={{ color: colors.primary_brand_color }}>
                {shop.name || "StackBack"}
              </span>
            )}
          </a>

          {/* Right — login (only when logged out) + cart. Logout lives in the
              sidebar / mobile drawer, not the header. */}
          <div className={styles.actions}>
            {!loggedIn && (
              <a href={loginHref} onClick={handleLoginClick} className={styles.actionBtn}>
                <span className={styles.actionLabel}>LOGIN</span> <User size={16} />
              </a>
            )}
            <button onClick={onCartClick} className={styles.cartBtn}>
              <span className={styles.actionLabel}>CART</span> <ShoppingCart size={16} />
              {cartCount > 0 && (
                <span
                  className={styles.cartBadge}
                  style={{ backgroundColor: colors.primary_brand_color, color: colors.primary_button_text_color }}
                >
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      <MobileNavDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </>
  );
}
