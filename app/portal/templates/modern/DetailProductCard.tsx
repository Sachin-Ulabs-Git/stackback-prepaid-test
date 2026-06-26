import styles from "./DetailProductCard.module.css";

interface Props {
  title: string;
  image?: string | null;
  variant?: string;
  qty: number;
  originalPrice: number;
  price: number;
  discount?: number | null;
  currency: string;
  action?: string;
  actionLabel?: string;
  unpaid?: boolean;
  isFreebie?: boolean;
  showRemoveBtn?: boolean;
  onRemove?: () => void;
  originalProduct?: { title: string; price: number } | null;
  onCancelSwap?: () => void;
}

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export default function DetailProductCard({
  title, image, variant, qty, originalPrice, price, discount, currency,
  action, actionLabel, unpaid, isFreebie, showRemoveBtn, onRemove,
  originalProduct, onCancelSwap,
}: Props) {
  const totalPrice = price * qty;
  const totalOriginalPrice = originalPrice * qty;
  const discountPercent = discount || (originalPrice > price ? Math.round((1 - price / originalPrice) * 100) : 0);
  const showDiscount = discountPercent > 0;

  const isSwappedComplete = action === "swapped_complete";
  const isSwappedPending = action === "swapped_pending";
  const hasSwap = isSwappedComplete || isSwappedPending;

  // Action badge styles (from design reference)
  const actionStyles: Record<string, string> = {
    swap: styles.actionSwap,
    swap_pending: styles.actionSwapPending,
    swap_with: styles.actionSwapWith,
    current: styles.actionCurrent,
    swapped_pending: styles.actionSwappedPending,
    swapped_complete: styles.actionSwappedComplete,
  };

  return (
    <div className={`${styles.card} ${isFreebie ? styles.cardFreebie : ""} ${unpaid ? styles.cardUnpaid : ""} ${hasSwap ? styles.cardSwapped : ""}`}>
      <div className={styles.cardMain}>
        <div className={styles.thumbnail}>
          {image ? (
            <img src={image} alt={title} onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
          ) : (
            <div className={styles.thumbnailPlaceholder} />
          )}
        </div>
        <div className={styles.info}>
          <div className={styles.header}>
            <div className={styles.titleRow}>
              <span className={styles.title}>{title}</span>
              {isSwappedComplete && (
                <span className={`${styles.actionBadge} ${styles.actionSwappedComplete}`}>
                  <svg width="8" height="8" viewBox="0 0 10 8" fill="none"><path d="M3.333 1.333H8.333M8.333 1.333L6.667 0M8.333 1.333L6.667 2.667M6.667 6.667H1.667M1.667 6.667L3.333 8M1.667 6.667L3.333 5.333" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  Swapped
                </span>
              )}
              {isSwappedPending && (
                <span className={`${styles.actionBadge} ${styles.actionSwappedPending}`}>
                  <svg width="8" height="8" viewBox="0 0 10 8" fill="none"><path d="M3.333 1.333H8.333M8.333 1.333L6.667 0M8.333 1.333L6.667 2.667M6.667 6.667H1.667M1.667 6.667L3.333 8M1.667 6.667L3.333 5.333" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  Pending
                </span>
              )}
            </div>
            {isSwappedPending && onCancelSwap ? (
              <button className={styles.cancelSwapBtn} onClick={onCancelSwap}>
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><path d="M1 1L10 10M10 1L1 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                Swap
              </button>
            ) : action && actionLabel && !hasSwap ? (
              <span className={`${styles.actionBadge} ${actionStyles[action] || ""}`}>{actionLabel}</span>
            ) : null}
            {showRemoveBtn && (
              <button className={styles.removeBtn} onClick={onRemove}>
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                  <path d="M1 1L10 10M10 1L1 10" stroke="#dc2626" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>
          {variant && <div className={styles.variant}>{variant}</div>}
          {qty > 0 && <div className={styles.qty}>Qty : {qty}</div>}
          <div className={styles.priceRow}>
            <div className={styles.prices}>
              {showDiscount && (
                <span className={styles.priceOriginal}>{formatCurrency(originalPrice, currency)}</span>
              )}
              <span className={isFreebie ? styles.priceFree : styles.priceCurrent}>
                {isFreebie ? "Free" : formatCurrency(price, currency)}
              </span>
            </div>
            {showDiscount && !isFreebie && (
              <span className={styles.discountBadge}>{discountPercent}% Off</span>
            )}
          </div>
          {unpaid && <span className={styles.unpaidBadge}>Unpaid</span>}
        </div>
      </div>

      {/* Original product strip for swapped states */}
      {hasSwap && originalProduct && (
        <div className={`${styles.originalStrip} ${isSwappedComplete ? styles.originalStripGreen : styles.originalStripAmber}`}>
          <svg width="9" height="9" viewBox="0 0 10 8" fill="none"><path d="M3.333 1.333H8.333M8.333 1.333L6.667 0M8.333 1.333L6.667 2.667M6.667 6.667H1.667M1.667 6.667L3.333 8M1.667 6.667L3.333 5.333" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span className={styles.originalLabel}>Original</span>
          <span className={styles.originalTitle}>{originalProduct.title}</span>
          <span className={styles.originalPrice}>{formatCurrency(originalProduct.price, currency)}</span>
        </div>
      )}
    </div>
  );
}
