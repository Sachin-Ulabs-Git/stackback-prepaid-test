import { formatPrice } from "~/portal/utils/format";
import styles from "./ProductPickerCard.module.css";

interface Props {
  image: string | null;
  title: string;
  price: number;
  currency: string;
  compareAtPrice?: number | null;
  discountPercent?: number;
  soldOut?: boolean;
  unavailableLabel?: string;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export default function ProductPickerCard({
  image, title, price, currency, compareAtPrice,
  discountPercent, soldOut, unavailableLabel, selected, disabled, onClick,
}: Props) {
  const cardClass = [
    styles.card,
    disabled ? styles.cardDisabled : "",
    selected ? styles.cardSelected : "",
  ].filter(Boolean).join(" ");

  return (
    <button className={cardClass} onClick={onClick}>
      {image ? (
        <img src={image} alt={title} className={styles.image} loading="lazy" />
      ) : (
        <div className={styles.placeholder} />
      )}
      {!!discountPercent && discountPercent > 0 && (
        <span className={styles.discountBadge}>-{discountPercent}%</span>
      )}
      {soldOut && <span className={styles.statusBadge}>Sold Out</span>}
      {unavailableLabel && !soldOut && (
        <span className={styles.statusBadge}>{unavailableLabel}</span>
      )}
      {selected && (
        <div className={styles.checkOverlay}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M2 6l3 3 5-5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      )}
      <p className={styles.title}>{title}</p>
      <div className={styles.priceRow}>
        {compareAtPrice && compareAtPrice > price && (
          <span className={styles.comparePrice}>{formatPrice(compareAtPrice, currency)}</span>
        )}
        <span className={styles.price}>{formatPrice(price, currency)}</span>
      </div>
    </button>
  );
}
