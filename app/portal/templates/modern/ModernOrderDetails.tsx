import { useEffect, useState } from "react";
import { ArrowLeft, Receipt, X, ShoppingCart } from "lucide-react";
import { api } from "~/portal/api/client";
import DetailProductCard from "./DetailProductCard";
import DetailsFooter from "./DetailsFooter";
import StatusBadge from "~/portal/components/shared/StatusBadge";
import OrderTagPills from "~/portal/components/shared/OrderTagPills";
import { formatPrice } from "~/portal/utils/format";
import type { OrderDetail, OrderLineItem, OrderAddress } from "~/portal/api/types";
import styles from "./ModernOrderDetails.module.css";

interface Props {
  orderId: string;
  onBack: () => void;
}

function formatOrderDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "";
  }
}

function AddressLines({ addr, includeName }: { addr: OrderAddress; includeName?: boolean }) {
  const cityLine = [addr.city, addr.province, addr.zip].filter(Boolean).join(", ");
  const lines = [
    includeName ? addr.name : null,
    addr.address1,
    addr.address2,
    cityLine,
    addr.country,
  ].filter(Boolean) as string[];
  return (
    <>
      {lines.map((line, i) => (
        <p key={i} className={styles.addressLine}>
          {line}
        </p>
      ))}
    </>
  );
}

export default function ModernOrderDetails({ orderId, onBack }: Props) {
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api.getOrder(orderId)
      .then((data) => setOrder(data.order))
      .catch((err: any) => setError(err.message))
      .finally(() => setLoading(false));
  }, [orderId]);

  if (loading) return <div className={styles.loading}>Loading order...</div>;
  if (error) return <div className={styles.error}>Error: {error}</div>;
  if (!order) return <div className={styles.error}>Order not found</div>;

  const hasMixed = (order.onetimeProducts || []).length > 0;
  const primaryItems: OrderLineItem[] = hasMixed
    ? order.subscriptionProducts
    : order.products;
  const primaryHeading = hasMixed ? "SUBSCRIPTION ITEMS" : "ORDER ITEMS";
  const itemCount =
    order.subscriptionProducts.length + order.onetimeProducts.length ||
    order.products.length;
  const isCancelled = order.orderState === "cancelled";
  const total = parseFloat(order.totalAmount) || 0;
  const currency = order.currencyCode;

  const hasRightCol =
    !!order.contactInfo ||
    !!order.shippingAddress ||
    !!order.billingAddress ||
    !!order.shippingMethod;
  const hasSummary = !!order.orderSummary;

  return (
    <div className={styles.page}>
      {/* ── Sticky Focus Bar ── */}
      <div className={styles.focusBar}>
        <div className={styles.focusInner}>
          {/* Row 1: Back + id + 4-dim status badges */}
          <div className={styles.row1}>
            <button onClick={onBack} className={styles.backBtn}>
              <ArrowLeft size={14} /> Back
            </button>
            <span className={styles.divider} />
            <Receipt size={16} className={styles.receiptIcon} />
            <span className={styles.orderId}>{order.orderNumber}</span>
            {order.financial && <StatusBadge status={order.financial.toLowerCase()} />}
            {order.fulfillment && <StatusBadge status={order.fulfillment.toLowerCase()} />}
            {order.orderState && !["open", "closed"].includes(order.orderState) && (
              <StatusBadge status={order.orderState} />
            )}
            {order.shipment && <StatusBadge status={order.shipment} />}
          </div>

          {/* Row 2: Tag pills — linkedSubscriptionId hidden here; shown as stat below */}
          {(order.orderType || order.tags.length > 0) && (
            <div className={styles.row2}>
              <OrderTagPills
                orderType={order.orderType}
                tags={order.tags}
                linkedSubscriptionId={null}
                linkedType={null}
              />
            </div>
          )}

          {/* Row 3: Key stats */}
          <div className={styles.statsRow}>
            <div className={styles.stat}>
              <span className={styles.statLabel}>Ordered on</span>
              <span className={styles.statValue}>{formatOrderDate(order.createdAt)}</span>
            </div>
            <div className={styles.statDivider} />
            <div className={styles.stat}>
              <span className={styles.statLabel}>Items</span>
              <span className={styles.statValue}>{itemCount} products</span>
            </div>
            <div className={styles.statDivider} />
            <div className={styles.stat}>
              <span className={styles.statLabel}>Total</span>
              <span className={styles.statValue}>
                {formatPrice(order.orderSummary?.total ?? total, currency)}
              </span>
            </div>
            {order.linkedSubscriptionId && (
              <>
                <div className={styles.statDivider} />
                <div className={styles.stat}>
                  <span className={styles.statLabel}>Subscription</span>
                  <span className={styles.statValueLink}>#{order.linkedSubscriptionId}</span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className={styles.content}>
        {/* ── Cancelled banner ── */}
        {isCancelled && (
          <div className={styles.cancelledBanner}>
            <div className={styles.cancelledIcon}>
              <X size={16} />
            </div>
            <div>
              <p className={styles.cancelledTitle}>This order has been cancelled</p>
              {order.financial?.toLowerCase() === "refunded" && (
                <p className={styles.cancelledSubtitle}>
                  A refund has been processed to your original payment method
                </p>
              )}
            </div>
          </div>
        )}

        {/* ── Primary items (Subscription or Order) ── */}
        {primaryItems.length > 0 && (
          <section className={styles.itemsSection}>
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>
                <span className={styles.dotBlue} /> {primaryHeading}
              </h3>
            </div>
            <div className={styles.itemsGrid}>
              {primaryItems.map((item, idx) => (
                <DetailProductCard
                  key={idx}
                  title={item.title}
                  image={item.image}
                  variant={item.variantTitle || undefined}
                  qty={item.quantity}
                  originalPrice={parseFloat(item.originalUnitPrice) || 0}
                  price={parseFloat(item.discountedUnitPrice) || 0}
                  currency={item.currencyCode}
                />
              ))}
            </div>
          </section>
        )}

        {/* ── One-time items (mixed orders) ── */}
        {hasMixed && (
          <section className={styles.itemsSection}>
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>
                <span className={styles.dotPurple} /> ONE-TIME ITEMS
              </h3>
            </div>
            <div className={styles.onetimeBanner}>
              <ShoppingCart size={11} />
              <span>These items were purchased alongside your subscription in the same checkout</span>
            </div>
            <div className={styles.itemsGrid}>
              {order.onetimeProducts.map((item, idx) => (
                <DetailProductCard
                  key={idx}
                  title={item.title}
                  image={item.image}
                  variant={item.variantTitle || undefined}
                  qty={item.quantity}
                  originalPrice={parseFloat(item.originalUnitPrice) || 0}
                  price={parseFloat(item.discountedUnitPrice) || 0}
                  currency={item.currencyCode}
                />
              ))}
            </div>
          </section>
        )}

        {/* ── Payment Summary + Contact/Addresses ── */}
        {(hasSummary || hasRightCol) && (
          <div className={styles.twoColGrid}>
            {hasSummary && order.orderSummary && (
              <div className={styles.infoCard}>
                <div className={styles.summaryRow}>
                  <span className={styles.summaryLabel}>
                    Subtotal · {order.orderSummary.subtotalItems} items
                  </span>
                  <span className={styles.summaryValue}>
                    {formatPrice(order.orderSummary.subtotal, order.orderSummary.currency)}
                  </span>
                </div>
                <div className={styles.summaryRow}>
                  <span className={styles.summaryLabel}>Shipping</span>
                  <span className={styles.summaryValue}>
                    {formatPrice(order.orderSummary.shipping, order.orderSummary.currency)}
                  </span>
                </div>
                <div className={styles.summaryRow}>
                  <span className={styles.summaryLabel}>Taxes</span>
                  <span className={styles.summaryValue}>
                    {formatPrice(order.orderSummary.tax, order.orderSummary.currency)}
                  </span>
                </div>
                <div className={styles.summaryTotalRow}>
                  <span className={styles.summaryTotalLabel}>Total</span>
                  <span className={styles.summaryTotalValue}>
                    {formatPrice(order.orderSummary.total, order.orderSummary.currency)}
                  </span>
                </div>
                {order.payment && (
                  <div className={styles.paymentBlock}>
                    <h4 className={styles.infoHeading}>Payment</h4>
                    <p className={styles.infoBody}>{order.payment.method}</p>
                    <p className={styles.infoSub}>
                      {formatPrice(order.payment.amount, order.orderSummary.currency)}
                    </p>
                    <p className={styles.infoMeta}>{formatOrderDate(order.payment.date)}</p>
                  </div>
                )}
              </div>
            )}
            {hasRightCol && (
              <div className={styles.infoCard}>
                {order.contactInfo && (
                  <div className={styles.infoSection}>
                    <h4 className={styles.infoHeading}>Contact information</h4>
                    {order.contactInfo.name && (
                      <p className={styles.infoBody}>{order.contactInfo.name}</p>
                    )}
                    {order.contactInfo.email && (
                      <p className={styles.infoSub}>{order.contactInfo.email}</p>
                    )}
                  </div>
                )}
                {order.shippingAddress && (
                  <div className={styles.infoSection}>
                    <h4 className={styles.infoHeading}>Shipping address</h4>
                    <AddressLines addr={order.shippingAddress} includeName />
                  </div>
                )}
                {order.shippingMethod && (
                  <div className={styles.infoSection}>
                    <h4 className={styles.infoHeading}>Shipping method</h4>
                    <p className={styles.infoBody}>{order.shippingMethod}</p>
                  </div>
                )}
                {order.billingAddress && (
                  <div className={styles.infoSection}>
                    <h4 className={styles.infoHeading}>Billing address</h4>
                    <AddressLines addr={order.billingAddress} includeName />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <DetailsFooter />
      </div>
    </div>
  );
}
