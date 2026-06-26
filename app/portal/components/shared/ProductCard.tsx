import { formatPrice } from "~/portal/utils/format";
import styles from "./ProductCard.module.css";

export interface ProductCardData {
  variantId: string;
  handle: string;
  title: string;
  image: string | null;
  price: number;
  compareAtPrice?: number | null;
  currency: string;
  availableForSale: boolean;
}

interface Props extends ProductCardData {
  onAddToCart?: (product: ProductCardData) => void;
  adding?: boolean;
  className?: string;
}

export default function ProductCard({
  title, image, price, compareAtPrice, currency,
  availableForSale, variantId, handle, onAddToCart, adding, className,
}: Props) {
  const soldOut = !availableForSale;
  const hasDiscount = compareAtPrice && compareAtPrice > price;
  const discountPct = hasDiscount ? Math.round(((compareAtPrice - price) / compareAtPrice) * 100) : 0;

  return (
    <div className={`${styles.card} ${soldOut ? styles.cardDisabled : ""} ${className || ""}`}>
      <div className={styles.imageWrap}>
        {image ? (
          <img src={image} alt={title} className={styles.image} />
        ) : (
          <div className={styles.image} style={{ backgroundColor: "#f1f5f9", borderRadius: 6 }} />
        )}
        {soldOut && <span className={styles.soldOutBadge}>Sold Out</span>}
      </div>
      <div className={styles.body}>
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
        <button
          className={`${styles.addBtn} ${soldOut ? styles.addBtnDisabled : ""}`}
          disabled={soldOut || adding}
          onClick={() => !soldOut && onAddToCart?.({ variantId, handle, title, image, price, compareAtPrice, currency, availableForSale })}
        >
          {soldOut ? "Sold Out" : adding ? "Adding..." : "Add To Cart"}
        </button>
      </div>
    </div>
  );
}
