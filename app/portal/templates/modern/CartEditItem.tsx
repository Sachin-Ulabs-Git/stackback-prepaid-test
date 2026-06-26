import { formatPrice } from "~/portal/utils/format";
import styles from "./CartEditItem.module.css";

interface Props {
  editData: {
    subscriptionId: string;
    subscriptionType: string;
    deliveryIndex: number;
    totalCharge: number;
    swaps: Array<{ originalTitle: string; originalPrice: number; newTitle: string; newPrice: number; priceDiff: number }>;
    adds: Array<{ title: string; price: number; quantity: number }>;
    shipping?: { service: string; price: number };
    reschedule?: { originalDate: string; newDate: string };
  };
  deliveryNumber: number;
  currency: string;
  onRemove: () => void;
}

export default function CartEditItem({ editData, deliveryNumber, currency, onRemove }: Props) {
  return (
    <div className={styles.card}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.deliveryBadge}>
          <span className={styles.deliveryNum}>#{deliveryNumber}</span>
        </div>
        <div className={styles.headerInfo}>
          <span className={styles.headerTitle}>Delivery #{deliveryNumber}</span>
        </div>
        <button className={styles.removeBtn} onClick={onRemove}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M3 4h10M5.5 4V3a1 1 0 011-1h3a1 1 0 011 1v1M6.5 7v4M9.5 7v4M4 4l.5 8a2 2 0 002 2h3a2 2 0 002-2L12 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {/* Swaps */}
      {editData.swaps.length > 0 && (
        <div className={styles.section}>
          <span className={styles.sectionLabel}>Swaps</span>
          {editData.swaps.map((swap, idx) => (
            <div key={idx} className={styles.swapRow}>
              <span className={styles.swapProduct}>{swap.originalTitle}</span>
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" className={styles.swapArrow}>
                <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className={styles.swapProduct}>{swap.newTitle}</span>
              <span className={swap.priceDiff >= 0 ? styles.priceDiffUp : styles.priceDiffDown}>
                {swap.priceDiff >= 0 ? "+" : ""}{formatPrice(Math.abs(swap.priceDiff), currency)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Adds */}
      {editData.adds.length > 0 && (
        <div className={styles.section}>
          <span className={styles.sectionLabel}>Added</span>
          {editData.adds.map((add, idx) => (
            <div key={idx} className={styles.addRow}>
              <span className={styles.addTitle}>{add.title} ×{add.quantity}</span>
              <span className={styles.addPrice}>{formatPrice(add.price * add.quantity, currency)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Reschedule */}
      {editData.reschedule && (
        <div className={styles.rescheduleRow}>
          <svg width="10" height="10" viewBox="0 0 16 16" fill="none" className={styles.rescheduleIcon}>
            <rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
            <path d="M5 1v3M11 1v3M2 7h12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <span className={styles.rescheduleText}>{editData.reschedule.originalDate} → {editData.reschedule.newDate}</span>
        </div>
      )}

      {/* Shipping & Tax delta */}
      {editData.shipping && (editData.shipping.price !== 0 || editData.shipping.tax !== 0) && (
        <div className={styles.footer}>
          {editData.shipping.price !== 0 && (
            <div className={styles.shippingRow}>
              <span className={styles.shippingLabel}>
                <svg width="10" height="10" viewBox="0 0 16 16" fill="none" style={{ display: "inline", marginRight: 4 }}>
                  <path d="M1 3h9v7H1zM10 6h3l2 3v4h-5V6z" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx="4" cy="13" r="1.5" stroke="currentColor" strokeWidth="1.2" />
                  <circle cx="12" cy="13" r="1.5" stroke="currentColor" strokeWidth="1.2" />
                </svg>
                Shipping change
              </span>
              <span className={editData.shipping.price > 0 ? styles.priceDiffUp : styles.priceDiffDown}>
                {editData.shipping.price > 0 ? "+" : ""}{formatPrice(editData.shipping.price, currency)}
              </span>
            </div>
          )}
          {editData.shipping.tax !== 0 && (
            <div className={styles.shippingRow}>
              <span className={styles.shippingLabel}>Tax change</span>
              <span className={editData.shipping.tax > 0 ? styles.priceDiffUp : styles.priceDiffDown}>
                {editData.shipping.tax > 0 ? "+" : ""}{formatPrice(editData.shipping.tax, currency)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Subtotal */}
      <div className={styles.subtotalRow}>
        <span className={styles.subtotalLabel}>Subtotal</span>
        <span className={styles.subtotalPrice}>{formatPrice(editData.totalCharge, currency)}</span>
      </div>
    </div>
  );
}
