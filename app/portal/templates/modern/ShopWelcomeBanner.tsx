import { Mail, Receipt } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import styles from "./ShopWelcomeBanner.module.css";

interface Props {
  orderCount: number;
}

export default function ShopWelcomeBanner({ orderCount }: Props) {
  const portal = usePortal();
  const customerName = portal.customer.name || "there";
  const email = portal.customer.email || "";

  return (
    <>
      <div className={styles.bannerDesktop}>
        <div className={styles.bannerInner}>
          <div>
            <h2 className={styles.title}>Hey {customerName}! Welcome Back,</h2>
            <p className={styles.subtitle}>Discover curated bundles and shop your favorites below.</p>
          </div>
          <div className={styles.chipGroup}>
            {email ? (
              <div className={styles.chip}>
                <Mail size={13} className={styles.chipIcon} />
                <span className={styles.chipText}>{email}</span>
              </div>
            ) : null}
            <div className={styles.chip}>
              <Receipt size={13} className={styles.activeIcon} />
              <span className={styles.chipText}>{orderCount} Orders</span>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.bannerMobile}>
        <div className={styles.bannerMobileInner}>
          <div className={styles.mobileTextWrap}>
            <h2 className={styles.mobileTitle}>Welcome Back, {customerName}!</h2>
            {email ? <p className={styles.mobileEmail}>{email}</p> : null}
          </div>
          <span className={styles.mobilePill}>
            <Receipt size={11} className={styles.activeIcon} />
            <span className={styles.mobilePillText}>{orderCount} Orders</span>
          </span>
        </div>
      </div>
    </>
  );
}
