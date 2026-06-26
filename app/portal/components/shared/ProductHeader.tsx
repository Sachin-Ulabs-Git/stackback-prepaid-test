import { formatPrice } from "~/portal/utils/format";
import styles from "./ProductHeader.module.css";

interface Props {
  image: string | null;
  title: string;
  price: number;
  compareAtPrice?: number | null;
  currency: string;
}

export default function ProductHeader({ image, title, price, compareAtPrice, currency }: Props) {
  const hasDiscount = !!compareAtPrice && compareAtPrice > price;
  const discountPct = hasDiscount ? Math.round(((compareAtPrice - price) / compareAtPrice) * 100) : 0;

  return (
    <div className={styles.header}>
      {image && <img src={image} alt={title} className={styles.image} />}
      <div className={styles.info}>
        <p className={styles.title}>{title}</p>
        <div className={styles.priceRow}>
          {hasDiscount && (
            <span className={styles.priceOriginal}>{formatPrice(compareAtPrice, currency)}</span>
          )}
          <span className={styles.priceCurrent}>{formatPrice(price, currency)}</span>
          {hasDiscount && (
            <span className={styles.discountBadge}>{discountPct}%</span>
          )}
        </div>
      </div>
    </div>
  );
}
