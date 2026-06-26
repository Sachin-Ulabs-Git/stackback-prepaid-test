import { useState } from "react";
import { usePageConfig } from "~/portal/context/PortalContext";
import styles from "./PromoOfferCard.module.css";

interface DiscountCode {
  name?: string;
  badge_text?: string;
  expires_on?: string;
  title_callout?: string;
  subtitle?: string;
  discount_code?: string;
}

/**
 * Single discount coupon widget. Reads pageConfig.shop.special_discount_code
 * (v2: collapsed from an array to a single object).
 *
 * Hidden when the setting is null, an empty object, or has no discount_code.
 * Component name kept for call-site compatibility.
 */
export default function PromoOfferCard() {
  const config = usePageConfig();
  const discount = config.special_discount_code as DiscountCode | null | undefined;

  if (!discount || !discount.discount_code) return null;

  return <DiscountCard discount={discount} />;
}

function DiscountCard({ discount }: { discount: DiscountCode }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (discount.discount_code) {
      navigator.clipboard?.writeText(discount.discount_code).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        {discount.badge_text && <span className={styles.badge}>{discount.badge_text}</span>}
        {discount.expires_on && <span className={styles.expiry}>Expires on : {discount.expires_on}</span>}
      </div>
      {discount.name && <p className={styles.name}>{discount.name}</p>}
      {discount.title_callout && <h3 className={styles.callout}>{discount.title_callout}</h3>}
      {discount.subtitle && <p className={styles.subtitle}>{discount.subtitle}</p>}
      <div className={styles.codeWrapper}>
        <code className={styles.code}>{discount.discount_code}</code>
        <button className={styles.copyIconBtn} onClick={handleCopy} title="Copy code">
          {copied ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="1.5"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" /></svg>
          )}
        </button>
      </div>
      <button className={styles.copyBtn} onClick={handleCopy}>
        {copied ? "Copied!" : "Copy Code"}
      </button>
    </div>
  );
}
