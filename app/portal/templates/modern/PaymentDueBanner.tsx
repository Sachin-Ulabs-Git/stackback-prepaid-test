import { formatPrice } from "~/portal/utils/format";
import styles from "./PaymentDueBanner.module.css";

interface PaymentDueBannerProps {
  amount: number;
  currency: string;
  deliveryNumber: number;
  paymentLink?: string | null;
}

export default function PaymentDueBanner({
  amount,
  currency,
  deliveryNumber,
  paymentLink,
}: PaymentDueBannerProps) {
  const formatted = formatPrice(amount, currency);

  const payLabel = `Pay ${formatted}`;

  const payButton = paymentLink ? (
    <a href={paymentLink} className={styles.payBtn} target="_blank" rel="noopener noreferrer">
      {payLabel}
    </a>
  ) : (
    <button className={styles.payBtn}>{payLabel}</button>
  );

  return (
    <div className={styles.banner}>
      <div className={styles.left}>
        <div className={styles.alertIcon}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M8 5V8.5M8 11H8.01M2.5 13H13.5L8 3L2.5 13Z"
              stroke="#d97706"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div className={styles.textGroup}>
          <span className={styles.title}>
            Payment of {formatted} is due for Delivery #{deliveryNumber}
          </span>
          <span className={styles.subtitle}>
            Complete payment to ensure uninterrupted delivery
          </span>
        </div>
      </div>
      {payButton}
    </div>
  );
}
