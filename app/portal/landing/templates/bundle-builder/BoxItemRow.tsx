import type { BundleProduct, BundleVariant, NormalizedBundle } from "./use-bundle-data";
import styles from "./BoxItemRow.module.css";

interface Props {
  product: BundleProduct;
  variant: BundleVariant;
  qty: number;
  isFixed: boolean;
  bundle: NormalizedBundle;
  onQtyChange: (variantId: string, newQty: number) => void;
  maxReached: boolean;
  totalQty: number;
  compact?: boolean;
  formatPrice: (cents: number) => string;
}

export default function BoxItemRow({
  product, variant, qty, isFixed, bundle,
  onQtyChange, maxReached, totalQty, compact, formatPrice,
}: Props) {
  const price = variant.price;
  const isFreeGift = bundle.pricingMode === "bxgy" && product.role === "get";
  const getDiscount = bundle.bundleConfig?.free_products ? 100 : 0;
  const imgSrc = variant.image || product.image;

  return (
    <div className={`${styles.row} ${compact ? styles.compact : ""} ${isFreeGift ? styles.freeGift : ""}`}>
      <div className={compact ? styles.thumbSm : styles.thumb}>
        {imgSrc ? (
          <img src={imgSrc} alt={product.title} className={styles.thumbImg} loading="lazy" />
        ) : (
          <div className={styles.thumbPlaceholder}>{product.title.charAt(0)}</div>
        )}
      </div>

      <div className={styles.details}>
        <div className={styles.title}>{product.title}</div>
        <div className={styles.variantText}>{variant.title}</div>
      </div>

      <div className={styles.priceCol}>
        {isFreeGift && getDiscount === 100 ? (
          <>
            <div className={styles.strikePrice}>{formatPrice(price * qty)}</div>
            <div className={styles.freeLabel}>FREE</div>
          </>
        ) : (
          <>
            <div className={styles.linePrice}>{formatPrice(price * qty)}</div>
            {qty > 1 && <div className={styles.qtyNote}>×{qty}</div>}
          </>
        )}
      </div>

      {!isFixed && (
        <div className={styles.miniStepper}>
          <button
            className={styles.miniBtn}
            onClick={() => onQtyChange(variant.id, Math.max(0, qty - 1))}
          >−</button>
          <div className={styles.miniVal}>{qty}</div>
          <button
            className={styles.miniBtn}
            onClick={() => {
              if (!bundle.maxItems || totalQty < bundle.maxItems) {
                onQtyChange(variant.id, qty + 1);
              }
            }}
            disabled={!!(bundle.maxItems && bundle.maxItems !== Infinity && totalQty >= bundle.maxItems)}
          >+</button>
        </div>
      )}
    </div>
  );
}
