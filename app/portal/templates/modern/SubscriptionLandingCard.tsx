import { Repeat, Star } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import { widgetFormatPriceNoDecimals } from "~/portal/utils/widget-utils";
import styles from "./SubscriptionLandingCard.module.css";

export interface SubscriptionLandingCardProps {
  title: string;
  image: string | null;
  mrp: number; // minor units (cents/paise) — already scaled by upstream
  currency: string;
  maxPlanDiscount?: number;
  rating?: number;
  reviewCount?: number;
  onClick: () => void;
}

export default function SubscriptionLandingCard({
  title,
  image,
  mrp,
  maxPlanDiscount,
  rating,
  reviewCount,
  onClick,
}: SubscriptionLandingCardProps) {
  const portal = usePortal();
  const moneyFormat = portal.shop?.moneyFormat || "${{amount}}";
  const shopCurrency = portal.localization?.currency || "USD";
  const mrpCents = Math.round(mrp);

  const hasDiscount = typeof maxPlanDiscount === "number" && maxPlanDiscount > 0;
  const showRating = typeof rating === "number" && rating > 0;

  return (
    <button className={styles.card} onClick={onClick}>
      <div className={styles.imageWrap}>
        {image ? (
          <img src={image} alt="" className={styles.image} />
        ) : (
          <div className={styles.imagePlaceholder} aria-hidden="true">
            <Repeat size={24} />
          </div>
        )}
        {hasDiscount && (
          <span className={styles.discountPill}>Up to {maxPlanDiscount}% OFF</span>
        )}
        {showRating && (
          <span className={styles.ratingPill}>
            <Star size={9} fill="#f59e0b" stroke="#f59e0b" />
            <span className={styles.ratingValue}>{rating!.toFixed(1)}</span>
            {typeof reviewCount === "number" && reviewCount > 0 && (
              <span className={styles.reviewCount}>({reviewCount})</span>
            )}
          </span>
        )}
      </div>
      <div className={styles.body}>
        <div className={styles.title}>{title}</div>
        <div className={styles.priceBlock}>
          <div className={styles.mrp}>MRP {widgetFormatPriceNoDecimals(mrpCents, moneyFormat, shopCurrency)}</div>
          {hasDiscount && (
            <div className={styles.savings}>
              <Repeat size={11} />
              <span className={styles.savingsText}>Save up to {maxPlanDiscount}% per delivery</span>
            </div>
          )}
        </div>
      </div>
      <div className={styles.ctaWrap}>
        <div className={styles.cta}>Subscribe</div>
      </div>
    </button>
  );
}
