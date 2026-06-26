import { Mail, Package } from "lucide-react";
import { useTemplate, usePageConfig } from "~/portal/context/PortalContext";
import styles from "./WelcomeBanner.module.css";

interface Props {
  customerName: string;
  email: string;
  subscriptionCount: number;
}

export default function WelcomeBanner({ customerName, email, subscriptionCount }: Props) {
  const config = usePageConfig();
  const { colors } = useTemplate();

  if (config.show_welcome_banner === false) return null;

  const primary = colors.primary_brand_color || "#041101";
  const bgColor = `color-mix(in srgb, ${primary} 8%, white)`;
  const borderColor = `color-mix(in srgb, ${primary} 15%, white)`;
  const title = (config.welcome_title || "Hey {{customer_name}}! Welcome Back,").replace("{{customer_name}}", customerName);
  const subtitle = config.welcome_subtitle || "Manage your subscriptions and scheduled deliveries below.";

  return (
    <>
      {/* Desktop */}
      <div className={styles.bannerDesktop} style={{ backgroundColor: bgColor }}>
        <div className={styles.bannerInner}>
          <div>
            <h2 className={styles.title}>{title}</h2>
            <p className={styles.subtitle}>{subtitle}</p>
          </div>
          <div className={styles.chipGroup}>
            <div className={styles.chip} style={{ borderColor }}>
              <Mail size={13} className={styles.chipIcon} />
              <span className={styles.chipText}>{email}</span>
            </div>
            <div className={styles.chip} style={{ borderColor }}>
              <Package size={13} className={styles.activeIcon} />
              <span className={styles.chipText}>{subscriptionCount} Active</span>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile */}
      <div className={styles.bannerMobile} style={{ backgroundColor: bgColor }}>
        <div className={styles.bannerMobileInner}>
          <div className={styles.mobileTextWrap}>
            <h2 className={styles.mobileTitle}>Welcome Back, {customerName}!</h2>
            <p className={styles.mobileEmail}>{email}</p>
          </div>
          <span className={styles.mobilePill} style={{ borderColor }}>
            <Package size={11} className={styles.activeIcon} />
            <span className={styles.mobilePillText}>{subscriptionCount} Active</span>
          </span>
        </div>
      </div>
    </>
  );
}
