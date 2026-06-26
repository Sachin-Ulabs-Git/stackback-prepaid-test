import { useState, useEffect } from "react";
import { fetchCart, classifyCartItem, parseEditItemProperties, removeEditItem, removeCartItem } from "~/portal/utils/cart";
import { formatPrice } from "~/portal/utils/format";
import { usePortal } from "~/portal/context/PortalContext";
import CartEditItem from "./CartEditItem";
import CartPurchaseItem from "./CartPurchaseItem";
import styles from "./CartDrawerContent.module.css";

interface Props {
  onClose: () => void;
  onCartChanged?: () => void;
}

export default function CartDrawerContent({ onClose, onCartChanged }: Props) {
  const { localization } = usePortal();
  const currency = localization.currency || "USD";
  const [cart, setCart] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [removing, setRemoving] = useState<string | null>(null);

  const loadCart = async () => {
    try {
      const data = await fetchCart();
      setCart(data);
    } catch (err) {
      console.error("[CartDrawerContent] Failed to fetch cart:", err);
    }
    setLoading(false);
  };

  useEffect(() => { loadCart(); }, []);

  const handleRemoveItem = async (item: any) => {
    const key = item.key;
    setRemoving(key);

    try {
      const { type } = classifyCartItem(item);
      if (type === "delivery_edit") {
        await removeEditItem(item);
      } else {
        await removeCartItem(key);
      }
      await loadCart();
      onCartChanged?.();
    } catch (err) {
      console.error("[CartDrawerContent] Remove failed:", err);
    }

    setRemoving(null);
  };

  if (loading) {
    return <div className={styles.loading}>Loading cart...</div>;
  }

  const items = cart?.items || [];

  if (items.length === 0) {
    return (
      <div className={styles.empty}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" className={styles.emptyIcon}>
          <circle cx="9" cy="21" r="1" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="20" cy="21" r="1" stroke="currentColor" strokeWidth="1.5" />
          <path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className={styles.emptyTitle}>Your cart is empty</span>
        <span className={styles.emptyDesc}>Browse products or edit deliveries to add items</span>
        <button className={styles.emptyBtn} onClick={onClose}>Continue Shopping</button>
      </div>
    );
  }

  // Classify items
  const classified = items.map((item: any) => ({
    item,
    ...classifyCartItem(item),
  }));

  const editItems = classified.filter((c: any) => c.type === "delivery_edit");
  const purchaseItems = classified.filter((c: any) => c.type !== "delivery_edit");

  // Calculate total — edit items use totalCharge from properties; everything
  // else is already correctly aggregated by Shopify into item.price × quantity.
  // Cart-transform sets quantity=duration for prepaid (so price × qty is the
  // upfront total) and quantity=1 for PAYG / one-time / bundle lines. No
  // additional × deliveries multiplier — that would double-count prepaid.
  const total = classified.reduce((sum: number, c: any) => {
    if (c.type === "delivery_edit") {
      const editData = parseEditItemProperties(c.props);
      return sum + (editData.totalCharge || 0);
    }
    return sum + (c.item.price * c.item.quantity) / 100;
  }, 0);

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        {/* Delivery Edits */}
        {editItems.length > 0 && (
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className={styles.sectionIconEdit}>
                <path d="M11.334 2C11.509 1.825 11.717 1.686 11.946 1.591C12.175 1.497 12.42 1.448 12.667 1.448C12.915 1.448 13.168 1.497 13.389 1.591C13.618 1.686 13.826 1.825 14.001 2C14.176 2.175 14.315 2.383 14.409 2.612C14.504 2.841 14.553 3.086 14.553 3.333C14.553 3.581 14.504 3.826 14.409 4.055C14.315 4.284 14.176 4.492 14.001 4.667L5.001 13.667L1.334 14.667L2.334 11L11.334 2Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className={styles.sectionTitle}>Delivery Edits</span>
              <span className={styles.sectionCount}>{editItems.length}</span>
            </div>
            <div className={styles.sectionItems}>
              {editItems.map(({ item, props }: any) => {
                const editData = parseEditItemProperties(props);
                return (
                  <CartEditItem
                    key={item.key}
                    editData={editData}
                    deliveryNumber={editData.deliveryIndex}
                    currency={currency}
                    onRemove={() => handleRemoveItem(item)}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* New Purchases */}
        {purchaseItems.length > 0 && (
          <div className={`${styles.section} ${editItems.length > 0 ? styles.sectionBorder : ""}`}>
            <div className={styles.sectionHeader}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className={styles.sectionIconCart}>
                <circle cx="9" cy="21" r="1" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="20" cy="21" r="1" stroke="currentColor" strokeWidth="1.5" />
                <path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className={styles.sectionTitle}>New Purchases</span>
              <span className={styles.sectionCountGrey}>{purchaseItems.length}</span>
            </div>
            <div className={styles.sectionItems}>
              {purchaseItems.map(({ item, type }: any) => (
                <CartPurchaseItem
                  key={item.key}
                  item={item}
                  itemType={type}
                  currency={currency}
                  onRemove={() => handleRemoveItem(item)}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className={styles.footer}>
        <div className={styles.totalRow}>
          <span className={styles.totalLabel}>Total</span>
          <span className={styles.totalPrice}>{formatPrice(total, currency)}</span>
        </div>
        <a href="/checkout" className={styles.checkoutBtn}>
          Checkout · {formatPrice(total, currency)}
        </a>
        <button className={styles.continueBtn} onClick={onClose}>Continue Shopping</button>
      </div>
    </div>
  );
}
