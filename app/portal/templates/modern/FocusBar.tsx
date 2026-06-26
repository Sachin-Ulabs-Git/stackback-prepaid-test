import StatusBadge from "~/portal/components/shared/StatusBadge";
import { formatPrice } from "~/portal/utils/format";
import styles from "./FocusBar.module.css";

interface Pricing {
  label: string;
  originalPrice: number;
  price: number;
}

interface FocusBarProps {
  subscriptionCode: string;
  statuses: string[];
  type: "subscription" | "bundle";
  paymentMethod: string | null;
  isPaused: boolean;
  upcomingOrder: string | null;
  itemCount: number;
  frequency: string;
  pricing: Pricing | null;
  hasPaymentIssue: boolean;
  paymentAmount: number | null;
  paymentLink: string | null;
  currency: string;
  onBack: () => void;
  onResume?: () => void;
  onAdd: () => void;
  onSwap: () => void;
  onReschedule: () => void;
}

export default function FocusBar({
  subscriptionCode,
  statuses,
  type,
  paymentMethod,
  isPaused,
  upcomingOrder,
  itemCount,
  frequency,
  pricing,
  hasPaymentIssue,
  paymentAmount,
  paymentLink,
  currency,
  onBack,
  onResume,
  onAdd,
  onSwap,
  onReschedule,
}: FocusBarProps) {
  // Tag chips: type + payment method (skips when merchant hasn't set payment
  // method yet, e.g. brand-new PAYG sub).
  const tagChips = [
    type === "bundle" ? "Bundle" : "Subscription",
    ...(paymentMethod === "prepaid" ? ["Prepaid"] : paymentMethod === "pay_as_you_go" ? ["Pay as you go"] : []),
  ];

  // Shared stat renderer used by both desktop and mobile layouts.
  const nextDeliveryStat = (
    <div className={styles.stat}>
      <span className={styles.statLabel}>Next delivery</span>
      <span className={styles.statValue}>{upcomingOrder || "None"}</span>
    </div>
  );
  const itemsStat = (
    <div className={styles.stat}>
      <span className={styles.statLabel}>Items</span>
      <span className={styles.statValue}>{itemCount} products</span>
    </div>
  );
  const frequencyStat = (
    <div className={styles.stat}>
      <span className={styles.statLabel}>Frequency</span>
      <span className={styles.statValue}>{frequency}</span>
    </div>
  );
  const pricingStat = pricing ? (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{pricing.label}</span>
      <div className={styles.pricingRow}>
        <span className={styles.pricingOriginal}>{formatPrice(pricing.originalPrice, currency)}</span>
        <span className={styles.statValue}>{formatPrice(pricing.price, currency)}</span>
      </div>
    </div>
  ) : null;

  return (
    <div className={styles.focusBar}>
      {/* Row 1: Back, code, statuses, type + payment tags, resume */}
      <div className={styles.row}>
        <button className={styles.backBtn} onClick={onBack}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back
        </button>
        <span className={styles.divider} />
        <span className={styles.code}>{subscriptionCode}</span>
        {statuses.map((s) => (
          <StatusBadge key={s} status={s} />
        ))}
        {tagChips.map((t) => (
          <span key={t} className={styles.tag}>
            {t}
          </span>
        ))}
        {isPaused && onResume && (
          <button className={styles.resumeBtn} onClick={onResume}>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path d="M5 3L13 8L5 13V3Z" fill="currentColor" />
            </svg>
            Resume
          </button>
        )}
      </div>

      {/* Row 2 — Desktop: single row with dividers; Mobile: 2 rows of 2. */}
      <div className={styles.statsRowDesktop}>
        {nextDeliveryStat}
        {itemsStat}
        {frequencyStat}
        {pricingStat}
      </div>
      <div className={styles.statsGridMobile}>
        <div className={styles.statsGridRow}>
          {nextDeliveryStat}
          {itemsStat}
        </div>
        <div className={styles.statsGridRow}>
          {frequencyStat}
          {pricingStat}
        </div>
      </div>

      {/* Row 3: Actions */}
      <div className={styles.actionsRow}>
        <button className={styles.actionBtn} onClick={onAdd}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M8 2V14M2 8H14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Add
        </button>
        <button className={styles.actionBtn} onClick={onSwap}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M3 8H13M13 8L10 5M13 8L10 11M13 8H3M3 8L6 5M3 8L6 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Swap
        </button>
        <button className={styles.actionBtn} onClick={onReschedule}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M2 5H14M4 2V4M12 2V4M2 4H14V14H2V4Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Reschedule
        </button>
        {hasPaymentIssue && paymentAmount != null && (
          <a href={paymentLink || "#"} className={styles.payBtn} target="_blank" rel="noopener noreferrer">
            Pay {formatPrice(paymentAmount, currency)}
          </a>
        )}
      </div>
    </div>
  );
}
