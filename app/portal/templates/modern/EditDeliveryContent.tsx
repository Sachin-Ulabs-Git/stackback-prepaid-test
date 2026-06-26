import { useState, useEffect, useCallback } from "react";
import { api } from "~/portal/api/client";
import EditSwapTab from "./EditSwapTab";
import EditAddTab from "./EditAddTab";
import StatusBadge from "~/portal/components/shared/StatusBadge";
import { formatPrice } from "~/portal/utils/format";
import styles from "./EditDeliveryContent.module.css";

export interface EditState {
  subscriptionId: number;
  subscriptionType: "subscription" | "bundle";
  deliveryIndex: number;
  timelineEntry: any;
  productSwap: any | null;
  bundleSwaps: Record<number, any>;
  additionalProducts: any[];
  removedProducts: string[];
  quantityChanges: Record<string, number>;
  shippingChange: any | null;
  taxChange: any | null;
  calculatedResult: any | null;
  initiatedBy?: "merchant" | "customer" | null;
}

interface Props {
  subscription: any;
  deliveryIndex: number;
  initialTab?: "swap" | "add";
  currency: string;
  onEditStateChanged?: (editState: EditState) => void;
}

type TabId = "swap" | "add";

export default function EditDeliveryContent({ subscription, deliveryIndex, initialTab = "swap", currency, onEditStateChanged }: Props) {
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [loading, setLoading] = useState(true);

  const timelineEntry = subscription?.timeline?.[deliveryIndex];
  const isBundle = subscription?.type === "bundle";

  const [editState, setEditState] = useState<EditState>({
    subscriptionId: subscription?.id,
    subscriptionType: subscription?.type || "subscription",
    deliveryIndex,
    timelineEntry,
    productSwap: null,
    bundleSwaps: {},
    additionalProducts: [],
    removedProducts: [],
    quantityChanges: {},
    shippingChange: null,
    taxChange: null,
    calculatedResult: null,
  });

  // On mount: check for pending edit state
  useEffect(() => {
    if (!subscription?.id || deliveryIndex === undefined) { setLoading(false); return; }

    api.getPendingEditState({
      subscriptionId: subscription.id,
      subscriptionType: subscription.type,
      deliveryIndex,
    })
      .then((data: any) => {
        if (data.hasPendingUpdate && data.pendingState) {
          setEditState(prev => ({
            ...prev,
            productSwap: data.pendingState.productSwap || null,
            bundleSwaps: data.pendingState.bundleSwaps || {},
            additionalProducts: data.pendingState.additionalProducts || [],
            removedProducts: data.pendingState.removedProducts || [],
            quantityChanges: data.pendingState.quantityChanges || {},
            shippingChange: data.pendingState.shippingChange || null,
            taxChange: data.pendingState.taxChange || null,
            calculatedResult: data.pendingState.calculatedResult || null,
            initiatedBy: data.pendingState.initiatedBy || null,
          }));
        }
      })
      .catch((err: any) => console.error("[EditDeliveryContent] Failed to load pending state:", err))
      .finally(() => setLoading(false));
  }, [subscription?.id, deliveryIndex]);

  // Change count badges — total count (new + pending) so customer sees what's on each tab
  const swapCount = (editState.productSwap ? 1 : 0)
    + Object.keys(editState.bundleSwaps || {}).length;
  const addCount = (editState.additionalProducts || []).length;
  const tabs: { id: TabId; label: string; count: number }[] = [
    { id: "swap", label: "Swap", count: swapCount },
    { id: "add", label: "Add", count: addCount },
  ];

  const handleEditStateChange = useCallback((updates: Partial<EditState>) => {
    setEditState(prev => ({ ...prev, ...updates }));
  }, []);

  // Notify parent of editState changes (for EditSummary in footer)
  useEffect(() => {
    onEditStateChanged?.(editState);
  }, [editState, onEditStateChanged]);

  if (loading) {
    return <div className={styles.loading}>Loading edit state...</div>;
  }

  return (
    <div className={styles.container}>
      {/* Info bar */}
      <div className={styles.infoBar}>
        <div className={styles.infoBarLeft}>
          <span className={styles.infoBarTitle}>{subscription?.planTitle || "Subscription"}</span>
          <span className={styles.infoBarSub}>
            {(subscription?.timeline || []).filter(Boolean).length} deliveries
            {editState.initiatedBy === "merchant" && <span className={styles.adminBadge}>Edited by merchant</span>}
            {editState.initiatedBy === "customer" && <span className={styles.portalBadge}>Pending edit</span>}
          </span>
        </div>
        <div className={styles.infoBarRight}>
          <span className={styles.infoBarPrice}>{formatPrice(parseFloat(timelineEntry?.totalAmount) || 0, currency)}</span>
          <StatusBadge status={timelineEntry?.status === 0 ? "scheduled" : "fulfilled"} />
        </div>
      </div>

      {/* Tab bar */}
      <div className={styles.tabBar}>
        {tabs.map(tab => (
          <button
            key={tab.id}
            className={`${styles.tab} ${activeTab === tab.id ? styles.tabActive : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
            {tab.count > 0 && <span className={styles.badge}>{tab.count}</span>}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className={styles.tabContent}>
        {activeTab === "swap" && (
          <EditSwapTab
            timelineEntry={editState.timelineEntry}
            subscriptionType={editState.subscriptionType}
            editState={editState}
            onEditStateChange={handleEditStateChange}
            currency={currency}
          />
        )}
        {activeTab === "add" && (
          <EditAddTab
            editState={editState}
            onEditStateChange={handleEditStateChange}
            currency={currency}
          />
        )}
      </div>
    </div>
  );
}
