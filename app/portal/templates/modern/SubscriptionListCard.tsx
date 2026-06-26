import { useState, useRef, useCallback, useEffect } from "react";
import { ChevronLeft, ChevronRight, AlertCircle, Gift } from "lucide-react";
import StatusBadge from "~/portal/components/shared/StatusBadge";
import { formatPrice } from "~/portal/utils/format";
import styles from "./SubscriptionListCard.module.css";

interface Product {
  title: string;
  variant?: string;
  qty: number;
  originalPrice: number;
  price: number;
  discount: number | null;
  image: string | null;
}

interface SubscriptionCardData {
  id: number;
  type: "subscription" | "bundle";
  subscriptionId: string;
  statuses: string[];
  orderType: string;
  planType: string | null;
  freebiesIncluded: boolean;
  orderLabel: string;
  upcomingOrder: string | null;
  paymentLink?: string | null;
  paymentAmount?: number | null;
  frequency: string;
  currency: string;
  products: Product[];
}

interface Props {
  sub: SubscriptionCardData;
  onViewDetails: (id: string, type: string) => void;
}

export default function SubscriptionListCard({ sub, onViewDetails }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const hasCarousel = sub.products.length > 2;

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
  }, []);

  useEffect(() => {
    if (hasCarousel) setTimeout(checkScroll, 100);
  }, [hasCarousel, checkScroll]);

  const scroll = (dir: number) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 260, behavior: "smooth" });
    setTimeout(checkScroll, 350);
  };

  const hasPaymentIssue = sub.statuses.some(s => ["payment_pending", "payment_due", "upcoming_payment"].includes(s));
  const isPaused = sub.statuses.includes("paused");
  const isComplete = sub.statuses.includes("complete");
  const isCancelled = sub.statuses.includes("cancelled");

  const accentMap: Record<string, string> = {
    payment: "border-amber-400",
    paused: "border-orange-300",
    cancelled: "border-red-300",
    complete: "border-slate-300",
    default: "border-emerald-300",
  };
  const accentKey = hasPaymentIssue ? "payment" : isPaused ? "paused" : isCancelled ? "cancelled" : isComplete ? "complete" : "default";

  return (
    <div className={`${styles.card} ${accentMap[accentKey]}`}>
      {hasPaymentIssue && (
        <div className={styles.paymentBanner}>
          <div className={styles.paymentBannerLeft}>
            <AlertCircle size={16} className={styles.paymentIcon} />
            <span className={styles.paymentText}>
              Payment of <span className={styles.paymentAmount}>{formatPrice(sub.paymentAmount || 0, sub.currency)}</span> is due
            </span>
          </div>
          <button className={styles.payNowBtn} onClick={() => { if (sub.paymentLink) window.open(sub.paymentLink, "_blank"); }}>Pay Now</button>
        </div>
      )}

      <div className={styles.headerRow}>
        <div className={styles.headerLeft}>
          <span className={styles.subId}>{sub.subscriptionId}</span>
          {sub.statuses.filter(s => s && ["active", "paused", "cancelled", "complete"].includes(s)).map((s, i) => (
            <StatusBadge key={i} status={s} />
          ))}
        </div>
        <button onClick={() => onViewDetails(String(sub.id), sub.type)} className={styles.viewBtn}>
          View Details
        </button>
      </div>

      <div className={styles.badgeRow}>
        {sub.statuses.filter(s => s && !["active", "paused", "cancelled", "complete"].includes(s)).map((s, i) => (
          <StatusBadge key={`s-${i}`} status={s} />
        ))}
        {sub.orderType && <span className={styles.tagBadge}>{sub.orderType}</span>}
        {sub.planType && <span className={styles.tagBadge}>{sub.planType}</span>}
        {sub.freebiesIncluded && (
          <span className={styles.freebieBadge}><Gift size={8} /> Freebies Included</span>
        )}
      </div>

      {sub.upcomingOrder && (
        <p className={styles.orderInfo}>
          {sub.orderLabel} : <span className={styles.orderValue}>{sub.upcomingOrder}</span>
        </p>
      )}
      {sub.frequency && <p className={styles.frequency}>{sub.frequency}</p>}

      {sub.products.length > 0 && (
        hasCarousel ? (
          <div className={styles.carouselWrap}>
            {canScrollLeft && (
              <button onClick={() => scroll(-1)} className={`${styles.carouselBtn} ${styles.carouselBtnLeft}`}>
                <ChevronLeft size={14} />
              </button>
            )}
            <div ref={scrollRef} onScroll={checkScroll} className={styles.carouselScroll}>
              {sub.products.map((product, idx) => (
                <ProductItem key={idx} product={product} currency={sub.currency} carousel />
              ))}
            </div>
            {canScrollRight && (
              <button onClick={() => scroll(1)} className={`${styles.carouselBtn} ${styles.carouselBtnRight}`}>
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        ) : (
          <div className={styles.productGrid}>
            {sub.products.map((product, idx) => (
              <ProductItem key={idx} product={product} currency={sub.currency} />
            ))}
          </div>
        )
      )}
    </div>
  );
}

function ProductItem({ product, currency, carousel }: { product: Product; currency: string; carousel?: boolean }) {
  const placeholder = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56"><rect width="56" height="56" fill="#f1f5f9" rx="8"/><text x="28" y="32" text-anchor="middle" font-size="10" fill="#94a3b8">No img</text></svg>'
  );

  return (
    <div className={`${styles.productItem} ${carousel ? styles.productItemCarousel : ""}`}>
      <img
        src={product.image || placeholder}
        alt={product.title}
        className={styles.productImg}
        onError={(e) => { (e.target as HTMLImageElement).src = placeholder; }}
      />
      <div className={styles.productInfo}>
        <p className={styles.productTitle}>{product.title}</p>
        {product.variant && <p className={styles.productVariant}>{product.variant}</p>}
        {product.qty > 0 && <p className={styles.productQty}>Qty : {product.qty}</p>}
        <div className={styles.priceRow}>
          {product.discount && product.discount > 0 && (
            <span className={styles.priceOriginal}>{formatPrice(product.originalPrice, currency)}</span>
          )}
          <span className={styles.priceCurrent}>{formatPrice(product.price, currency)}</span>
          {product.discount && product.discount > 0 && (
            <span className={styles.discountBadge}>{product.discount}% Off</span>
          )}
        </div>
      </div>
    </div>
  );
}
