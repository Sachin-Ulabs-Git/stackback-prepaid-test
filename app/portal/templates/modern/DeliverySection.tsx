import { useState } from "react";
import StatusBadge from "~/portal/components/shared/StatusBadge";
import DetailProductCard from "./DetailProductCard";
import styles from "./DeliverySection.module.css";

interface Props {
  delivery: any; // Raw timeline entry
  deliveryIndex: number; // 1-based delivery number
  timelineIndex: number; // index in timeline array, used for anchor id
  editable?: boolean;
  isActive?: boolean;
  currency: string;
  isExpanded: boolean;
  onToggle: () => void;
  onAdd?: (deliveryIndex: number) => void;
  onSwap?: (deliveryIndex: number) => void;
  onReschedule?: (deliveryIndex: number) => void;
}

function formatDate(dateStr: string): string {
  if (!dateStr) return "Not set";
  try {
    return new Date(dateStr).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "Not set";
  }
}

export default function DeliverySection({
  delivery, deliveryIndex, timelineIndex, editable = false, isActive = false, currency, isExpanded, onToggle,
  onAdd, onSwap, onReschedule,
}: Props) {
  const isPending = delivery.status === 0;
  const isFulfilled = delivery.status === 1;

  // Status badges (mirrors old component _renderDeliveryCard lines 840-848)
  const statuses: string[] = [];
  if (isPending) {
    statuses.push("pending");
    if (delivery.payment_method === "pay_as_you_go" && delivery.draft_order_status !== "completed") {
      statuses.push("payment_pending");
    }
    // Check for pending edit charges
    const hasPendingEdit = (delivery.updates || []).some(
      (u: any) => u.payment_status === "pending" && u.total_charge > 0
    );
    if (hasPendingEdit && !statuses.includes("payment_pending")) {
      statuses.push("payment_pending");
    }
  } else if (isFulfilled) {
    statuses.push("fulfilled");
    if (delivery.orderInfo || delivery.orderNumber) statuses.push("paid");
  }

  // Products (mirrors old component lines 850-863)
  const products: any[] = delivery.products || [];
  const additionalProducts: any[] = delivery.additionalProducts || [];
  const freebieIds: string[] = delivery.freebieIds || [];

  // Separate freebies from main products
  const mainProducts = products.filter((p: any) => {
    if (freebieIds.length > 0 && freebieIds.includes(p.variantId)) return false;
    if (parseFloat(p.price) === 0 && parseFloat(p.originalPrice) > 0) return false;
    return true;
  });
  const freebieProducts = products.filter((p: any) => {
    if (freebieIds.length > 0 && freebieIds.includes(p.variantId)) return true;
    if (parseFloat(p.price) === 0 && parseFloat(p.originalPrice) > 0) return true;
    return false;
  });
  // Also check delivery.freebies array
  const freebiesFromField = delivery.freebies || [];
  const allFreebies = [...freebieProducts, ...freebiesFromField];

  // Swap pending detection (mirrors old component lines 1002-1048)
  const updates = delivery.updates || [];
  const pendingUpdate = updates.find(
    (u: any) => u.payment_status === "pending" || u.payment_status === "pending_refund"
  );
  const pendingSwapChange = pendingUpdate?.changes?.find(
    (c: any) => c.type === "product_swap"
  );
  const isSwapPending = !!pendingSwapChange;

  // Locked state label
  const lockedLabel = isFulfilled ? "Delivered — no changes" : "Locked until active";

  return (
    <div id={`delivery-${timelineIndex}`} className={`${styles.card} ${isFulfilled ? styles.cardFulfilled : ""} ${isActive ? styles.cardActive : ""}`}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <div className={styles.headerRow}>
            <span className={styles.deliveryNo}>Delivery No. #{deliveryIndex}</span>
            <div className={styles.badges}>
              {statuses.map((s, i) => <StatusBadge key={i} status={s} />)}
            </div>
          </div>
          <div className={styles.headerInfo}>
            <span>Order no.: <strong>{delivery.orderName || delivery.orderNumber || "—"}</strong></span>
          </div>
          <div className={styles.headerInfo}>
            <span>Delivery Schedule: <strong>{formatDate(delivery.datetime)}</strong></span>
          </div>
        </div>
        <div className={styles.headerRight}>
          <button className={`${styles.viewDetails} ${isExpanded ? styles.viewDetailsExpanded : ""}`} onClick={onToggle}>
            View Details
            <svg className={styles.chevron} width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* Action buttons */}
      <div className={styles.actions}>
        {!editable && (
          <span className={styles.lockedLabel}>{lockedLabel}</span>
        )}
        {editable ? (
          <div className={styles.actionBtnGroup}>
            <button className={styles.actionBtn} onClick={() => onAdd?.(deliveryIndex)}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M8 2V14M2 8H14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
              Add
            </button>
            <button className={styles.actionBtn} onClick={() => onSwap?.(deliveryIndex)}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M4 10H14M14 10L11 7M14 10L11 13M12 6H2M2 6L5 3M2 6L5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Swap
            </button>
            <button className={`${styles.actionBtn} ${styles.actionBtnPrimary}`} onClick={() => onReschedule?.(deliveryIndex)}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2 6H14M4 2V4M12 2V4M3 4H13C13.552 4 14 4.448 14 5V13C14 13.552 13.552 14 13 14H3C2.448 14 2 13.552 2 13V5C2 4.448 2.448 4 3 4Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Reschedule
            </button>
          </div>
        ) : (
          <div className={styles.actionBtnGroup}>
            <button className={styles.actionBtn} disabled>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M8 2V14M2 8H14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
              Add
            </button>
            <button className={styles.actionBtn} disabled>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M4 10H14M14 10L11 7M14 10L11 13M12 6H2M2 6L5 3M2 6L5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Swap
            </button>
            <button className={`${styles.actionBtn} ${styles.actionBtnPrimary}`} disabled>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2 6H14M4 2V4M12 2V4M3 4H13C13.552 4 14 4.448 14 5V13C14 13.552 13.552 14 13 14H3C2.448 14 2 13.552 2 13V5C2 4.448 2.448 4 3 4Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Reschedule
            </button>
          </div>
        )}
      </div>

      {/* Expanded content */}
      {isExpanded && (
        <div className={styles.content}>
          {/* Swap pending state */}
          {isSwapPending && pendingSwapChange && (
            <SwapPendingSection
              currentProduct={mainProducts[0]}
              swapChange={pendingSwapChange}
              currency={currency}
            />
          )}

          {/* Main Products */}
          {!isSwapPending && mainProducts.length > 0 && (
            <div className={styles.section}>
              <h4 className={styles.sectionTitle}>Main Product{mainProducts.length > 1 ? "s" : ""}</h4>
              <div className={styles.productsGrid}>
                {mainProducts.map((p: any, idx: number) => (
                  <DetailProductCard
                    key={idx}
                    title={p.productTitle || "Product"}
                    image={p.productImage || null}
                    variant=""
                    qty={p.quantity || 1}
                    originalPrice={parseFloat(p.originalPrice) || 0}
                    price={parseFloat(p.price) || 0}
                    currency={currency}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Additional Products */}
          {additionalProducts.length > 0 && (
            <div className={styles.section}>
              <h4 className={styles.sectionTitle}>Additional Products</h4>
              <div className={styles.productsGrid}>
                {additionalProducts.map((p: any, idx: number) => (
                  <DetailProductCard
                    key={idx}
                    title={p.title || p.productTitle || "Product"}
                    image={p.image || p.productImage || null}
                    variant=""
                    qty={p.quantity || 1}
                    originalPrice={parseFloat(p.originalPrice || p.price) || 0}
                    price={parseFloat(p.price) || 0}
                    currency={currency}
                    unpaid={!!p.unpaid}
                    showRemoveBtn={isPending}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Freebies */}
          {allFreebies.length > 0 && (
            <div className={styles.section}>
              <h4 className={styles.sectionTitle}>Freebies</h4>
              <div className={styles.productsGrid}>
                {allFreebies.map((p: any, idx: number) => (
                  <DetailProductCard
                    key={idx}
                    title={p.title || p.productTitle || "Freebie"}
                    image={p.image || p.productImage || null}
                    variant=""
                    qty={p.quantity || 1}
                    originalPrice={parseFloat(p.originalPrice || p.price) || 0}
                    price={0}
                    currency={currency}
                    isFreebie
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Swap pending sub-component (mirrors old _generateSwapPendingContainer)
function SwapPendingSection({ currentProduct, swapChange, currency }: { currentProduct: any; swapChange: any; currency: string }) {
  const [expanded, setExpanded] = useState(false);
  const swappedProduct = swapChange.to_product;
  const originalProduct = swapChange.from_product;

  return (
    <div className={styles.section}>
      <h4 className={styles.sectionTitle}>Main Product</h4>
      <div className={styles.swapContainer}>
        <button className={styles.swapBadge} onClick={() => setExpanded(v => !v)}>
          <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
            <path d="M3.333 1.333H8.333M8.333 1.333L6.667 0M8.333 1.333L6.667 2.667M6.667 6.667H1.667M1.667 6.667L3.333 8M1.667 6.667L3.333 5.333" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>Pending Swap</span>
          <svg className={`${styles.swapChevron} ${expanded ? styles.swapChevronOpen : ""}`} width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        {/* Current product (always visible) */}
        <DetailProductCard
          title={(originalProduct?.title) || currentProduct?.productTitle || "Current Product"}
          image={(originalProduct?.image) || currentProduct?.productImage || null}
          variant=""
          qty={currentProduct?.quantity || 1}
          originalPrice={parseFloat(originalProduct?.price || currentProduct?.originalPrice) || 0}
          price={parseFloat(originalProduct?.price || currentProduct?.price) || 0}
          currency={currency}
          action="current"
          actionLabel="Current Product"
        />

        {/* Swap target (expandable) */}
        {expanded && (
          <>
            <div className={styles.swapDivider}>
              <div className={styles.swapDividerLine} />
              <div className={styles.swapDividerLabel}>
                <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                  <path d="M3.333 1.333H8.333M8.333 1.333L6.667 0M8.333 1.333L6.667 2.667M6.667 6.667H1.667M1.667 6.667L3.333 8M1.667 6.667L3.333 5.333" stroke="#777" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>Swap With</span>
              </div>
              <div className={styles.swapDividerLine} />
            </div>
            <DetailProductCard
              title={swappedProduct?.title || swappedProduct?.productTitle || "New Product"}
              image={swappedProduct?.image || swappedProduct?.productImage || null}
              variant=""
              qty={swappedProduct?.quantity || 1}
              originalPrice={parseFloat(swappedProduct?.originalPrice || swappedProduct?.price) || 0}
              price={parseFloat(swappedProduct?.price) || 0}
              currency={currency}
              action="swap"
              actionLabel="Swap Product"
            />
          </>
        )}
      </div>
    </div>
  );
}
