import { Receipt } from "lucide-react";
import StatusBadge from "~/portal/components/shared/StatusBadge";
import OrderTagPills from "~/portal/components/shared/OrderTagPills";
import { formatPrice } from "~/portal/utils/format";
import type { OrderListItem } from "~/portal/api/types";
import styles from "./OrderListCard.module.css";

interface Props {
  order: OrderListItem;
  onViewDetails: (id: string) => void;
}

function formatOrderDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "";
  }
}

export default function OrderListCard({ order, onViewDetails }: Props) {
  const placeholder =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56"><rect width="56" height="56" fill="#f1f5f9" rx="8"/><text x="28" y="32" text-anchor="middle" font-size="10" fill="#94a3b8">No img</text></svg>'
    );

  const total = parseFloat(order.totalAmount) || 0;
  const visibleProducts = order.products.slice(0, 3);
  const remaining = Math.max(0, order.products.length - 3);

  return (
    <div className={styles.card}>
      {/* Header row: order number + View Details */}
      <div className={styles.headerRow}>
        <div className={styles.headerLeft}>
          <Receipt size={14} className={styles.headerIcon} />
          <span className={styles.orderId}>{order.orderNumber}</span>
        </div>
        <button onClick={() => onViewDetails(order.id)} className={styles.viewBtn}>
          View Details
        </button>
      </div>

      {/* Status badges — 4 dimensions: financial, fulfillment, orderState
          (only cancelled renders), shipment (latest fulfillment's status). */}
      <div className={styles.badgeRow}>
        {order.financial && <StatusBadge status={order.financial.toLowerCase()} />}
        {order.fulfillment && <StatusBadge status={order.fulfillment.toLowerCase()} />}
        {order.orderState && <StatusBadge status={order.orderState} />}
        {order.shipment && <StatusBadge status={order.shipment} />}
      </div>

      {/* Tag pills — orderType + derived tags + linked subscription */}
      <OrderTagPills
        orderType={order.orderType}
        tags={order.tags}
        linkedSubscriptionId={order.linkedSubscriptionId}
        linkedType={order.linkedType}
      />

      {/* Ordered-on date + total */}
      <p className={styles.orderInfo}>
        Ordered on : <span className={styles.orderValue}>{formatOrderDate(order.createdAt)}</span>
      </p>
      <p className={styles.totalText}>Total: {formatPrice(total, order.currencyCode)}</p>

      {/* Products — first 3 + "N more" badge */}
      {order.products.length > 0 && (
        <div className={styles.productGrid}>
          {visibleProducts.map((item, idx) => {
            const orig = parseFloat(item.originalUnitPrice) || 0;
            const disc = parseFloat(item.discountedUnitPrice) || 0;
            const hasDiscount = orig > disc;
            const discountPct = hasDiscount ? Math.round(((orig - disc) / orig) * 100) : 0;
            return (
              <div key={idx} className={styles.productItem}>
                <img
                  src={item.image || placeholder}
                  alt=""
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = placeholder;
                  }}
                  className={styles.productImg}
                />
                <div className={styles.productInfo}>
                  <p className={styles.productTitle}>{item.title}</p>
                  {item.variantTitle && <p className={styles.productVariant}>{item.variantTitle}</p>}
                  {item.quantity > 0 && <p className={styles.productQty}>Qty : {item.quantity}</p>}
                  <div className={styles.priceRow}>
                    {hasDiscount && (
                      <span className={styles.priceOriginal}>{formatPrice(orig, item.currencyCode)}</span>
                    )}
                    <span className={styles.priceCurrent}>{formatPrice(disc, item.currencyCode)}</span>
                    {hasDiscount && discountPct > 0 && (
                      <span className={styles.discountBadge}>{discountPct}% Off</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          {remaining > 0 && (
            <div className={styles.moreCard}>
              <span className={styles.moreText}>
                +{remaining} more item{remaining > 1 ? "s" : ""}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
