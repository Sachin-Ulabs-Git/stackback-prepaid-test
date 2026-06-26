import { formatPrice } from "~/portal/utils/format";
import styles from "./BundleCard.module.css";

interface Props {
  bundle: any;
  currency: string;
  onSelect: (bundle: any) => void;
}

export default function BundleCard({ bundle, currency, onSelect }: Props) {
  const isFixed = bundle.bundle_type === "fixed";
  const isMam = bundle.bundle_type === "mix_and_match";
  const products = bundle.products || [];
  const config = bundle.bundle_config || {};
  const pricingType = config.pricing_type || "";

  // Compute pricing for fixed bundles
  let origTotal = 0;
  let finalTotal = 0;
  let discountPercent = 0;

  if (isFixed && products.length > 0) {
    origTotal = products.reduce((sum: number, p: any) => sum + (p.price || 0) * (p.quantity || 1), 0);
    if (pricingType === "percentage_off" && config.discount_percent) {
      discountPercent = config.discount_percent;
      finalTotal = origTotal * (1 - discountPercent / 100);
    } else if (pricingType === "buy_x_get_y") {
      const freeCount = (config.free_products || []).length;
      discountPercent = products.length > 0 ? Math.round((freeCount / products.length) * 100) : 0;
      finalTotal = origTotal; // free products already have price=0
    } else {
      finalTotal = origTotal;
    }
  }

  // MAM discount info
  let mamDiscountLabel = "";
  if (isMam) {
    if (pricingType === "tiered" && config.tiers?.length > 0) {
      const maxTierDiscount = Math.max(...config.tiers.map((t: any) => t.discount || 0));
      mamDiscountLabel = `Up to ${maxTierDiscount}%`;
    } else if (pricingType === "sum_of_products" && config.discount_percent) {
      mamDiscountLabel = `Flat ${config.discount_percent}%`;
    }
  }

  // Display products (max 4 thumbnails)
  const displayProducts = products.slice(0, 4);
  const extraCount = Math.max(0, products.length - 4);

  return (
    <button className={styles.card} onClick={() => onSelect(bundle)}>
      <div className={styles.topRow}>
        <span className={`${styles.typeBadge} ${isFixed ? styles.typeBadgeFixed : styles.typeBadgeBYOB}`}>
          {isFixed ? "Fixed Bundle" : "Build Your Own"}
        </span>
        {isFixed && discountPercent > 0 && (
          <span className={styles.discountBadge}>{discountPercent}% OFF</span>
        )}
        {isMam && mamDiscountLabel && (
          <span className={styles.discountBadge}>{mamDiscountLabel} OFF</span>
        )}
      </div>

      <p className={styles.bundleName}>{bundle.title}</p>

      {displayProducts.length > 0 && (
        <div className={styles.thumbRow}>
          <div className={styles.thumbStack}>
            {displayProducts.map((p: any, i: number) => (
              <img
                key={p.productVariantId || i}
                src={p.image || ""}
                alt=""
                className={styles.thumb}
                style={{ zIndex: displayProducts.length - i }}
              />
            ))}
            {extraCount > 0 && (
              <div className={styles.thumbExtra} style={{ zIndex: 0 }}>+{extraCount}</div>
            )}
          </div>
          <span className={styles.thumbLabel}>
            {isFixed
              ? `${products.length} product${products.length !== 1 ? "s" : ""}`
              : `Pick ${config.min_products || 2}–${config.max_products || 5} products`}
          </span>
        </div>
      )}

      {isFixed && origTotal > 0 ? (
        <div className={styles.priceRow}>
          {discountPercent > 0 && (
            <span className={styles.priceOriginal}>{formatPrice(origTotal, currency)}</span>
          )}
          <span className={styles.priceFinal}>{formatPrice(finalTotal, currency)}</span>
        </div>
      ) : isMam ? (
        <p className={styles.tierHint}>
          {pricingType === "tiered"
            ? "Discounts unlock as you add items"
            : `Flat ${config.discount_percent || 0}% off on ${config.min_products || 2}+ items`}
        </p>
      ) : null}
    </button>
  );
}
