import { formatPrice } from "~/portal/utils/format";
import styles from "./CartPurchaseItem.module.css";

interface Props {
  item: any; // Shopify cart item
  itemType: "onetime_single" | "subscription_single" | "onetime_bundle" | "subscription_bundle";
  currency: string;
  onRemove: () => void;
}

export default function CartPurchaseItem({ item, itemType, currency, onRemove }: Props) {

  const props = item.properties || {};
  const isSubscription = itemType === "subscription_single" || itemType === "subscription_bundle";
  const isBundle = itemType === "onetime_bundle" || itemType === "subscription_bundle";

  // Parse subscription plan info from properties
  let sb: any = null;
  try { sb = props._sb ? JSON.parse(props._sb) : null; } catch {}

  const planType = sb?.pay === "prepaid" ? "prepaid" : sb?.pay === "pay_as_you_go" ? "payg" : null;
  const isPrepaid = planType === "prepaid";

  // Parse bundle products from properties
  let bundleProducts: any[] = [];
  if (isBundle && props._selected_products) {
    try {
      const selected = JSON.parse(props._selected_products);
      bundleProducts = Object.entries(selected).map(([variantId, data]: [string, any]) => ({
        variantId,
        title: Array.isArray(data) ? (data[2] || variantId) : (data.title || variantId),
        variantTitle: Array.isArray(data) ? (data[3] || "") : (data.variantTitle || ""),
        quantity: Array.isArray(data) ? data[0] : (data.quantity || 1),
        price: Array.isArray(data) ? data[1] : (data.price || 0),
      }));
    } catch {}
  }

  // /cart.js collapses the cart-transform expansion. For subscriptions:
  //   Prepaid: item.price = full upfront total (cents), item.quantity = 1.
  //            Duration is read from sb.cd, which the widget sets to the
  //            resolved delivery count (customer choice on flex plans, the
  //            plan's planDuration on fixed plans).
  //   PAYG:    item.price = per-delivery price (cents), item.quantity = 1.
  // Non-subscription items are untransformed: price × qty = line total.
  let perDelivery: number;
  let deliveries: number;
  let itemPrice: number;
  if (isSubscription) {
    if (isPrepaid) {
      deliveries = Number(sb?.cd) || 1;
      itemPrice = (item.price / 100) * item.quantity;
      perDelivery = deliveries > 0 ? itemPrice / deliveries : itemPrice;
    } else {
      perDelivery = (item.price / 100) * item.quantity;
      deliveries = 1;
      itemPrice = perDelivery;
    }
  } else {
    perDelivery = (item.price / 100) * item.quantity;
    deliveries = 1;
    itemPrice = perDelivery;
  }

  return (
    <div className={styles.card}>
      {/* Main product row */}
      <div className={styles.mainRow}>
        {item.image && <img src={item.image} alt={item.title} className={styles.image} />}
        <div className={styles.info}>
          <div className={styles.titleRow}>
            <span className={styles.title}>{item.product_title || item.title}</span>
            {isSubscription && (
              <span className={isPrepaid ? styles.badgePrepaid : styles.badgePayg}>
                <svg width="7" height="7" viewBox="0 0 10 10" fill="none">
                  <path d="M5 1L6.5 4H9L7 6L8 9L5 7L2 9L3 6L1 4H3.5L5 1Z" fill="currentColor" />
                </svg>
                {isPrepaid ? "Prepaid" : "PAYG"}
              </span>
            )}
          </div>
          <span className={styles.meta}>
            {item.variant_title && item.variant_title !== "Default Title" ? `${item.variant_title} · ` : ""}
            {isBundle ? `${bundleProducts.length} items` : `Qty: ${item.quantity}`}
          </span>
          {!isSubscription && !isBundle && (
            <span className={styles.typeBadge}>One-time Purchase</span>
          )}
          {isBundle && !isSubscription && (
            <span className={styles.typeBadge}>One-time Bundle</span>
          )}
        </div>
        {!isSubscription && (
          <div className={styles.priceCol}>
            <span className={styles.price}>{formatPrice(itemPrice, currency)}</span>
          </div>
        )}
        <button className={styles.removeBtn} onClick={onRemove}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M3 4h10M5.5 4V3a1 1 0 011-1h3a1 1 0 011 1v1M6.5 7v4M9.5 7v4M4 4l.5 8a2 2 0 002 2h3a2 2 0 002-2L12 4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {/* Bundle contents — always shown */}
      {isBundle && bundleProducts.length > 0 && (
        <div className={styles.bundleSection}>
          <span className={styles.bundleLabel}>Bundle Contents</span>
          <div className={styles.bundleContents}>
            {bundleProducts.map((p, i) => (
              <div key={i} className={styles.bundleItem}>
                <span className={styles.bundleItemTitle}>
                  {p.title}
                  {p.variantTitle && p.variantTitle !== "Default Title" && (
                    <span className={styles.bundleItemVariant}> · {p.variantTitle}</span>
                  )}
                  {p.quantity > 1 && <span className={styles.bundleItemQty}> ×{p.quantity}</span>}
                </span>
                {p.price > 0 && <span className={styles.bundleItemPrice}>{formatPrice(p.price * (p.quantity || 1), currency)}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Subscription plan details */}
      {isSubscription && sb && (
        <div className={isPrepaid ? styles.planPrepaid : styles.planPayg}>
          <div className={styles.planHeader}>
            <span className={styles.planLabel}>{isPrepaid ? "Prepaid" : "Pay As You Go"}</span>
          </div>
          <div className={styles.planPrice}>
            <span className={styles.planPriceLabel}>
              {formatPrice(perDelivery, currency)}/delivery
              {isPrepaid && deliveries > 1 ? ` × ${deliveries}` : ""}
            </span>
            <span className={styles.planTotal}>
              {formatPrice(itemPrice, currency)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
