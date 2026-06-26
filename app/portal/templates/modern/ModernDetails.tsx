import { useState, useEffect } from "react";
import { api } from "~/portal/api/client";
import { useDrawer } from "~/portal/context/DrawerContext";
import FocusBar from "./FocusBar";
import PaymentDueBanner from "./PaymentDueBanner";
import DeliveryTimeline from "./DeliveryTimeline";
import DeliverySection from "./DeliverySection";
import TransactionHistorySection from "./TransactionHistorySection";
import InfoSection from "./InfoSection";
import ActionsSection from "./ActionsSection";
import DetailsFooter from "./DetailsFooter";
import styles from "./ModernDetails.module.css";

interface Props {
  subscriptionId: string;
  subscriptionType: string;
  onBack: () => void;
}

export default function ModernDetails({ subscriptionId, subscriptionType, onBack }: Props) {
  const { openDrawer } = useDrawer();
  const [subscription, setSubscription] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedDeliveries, setExpandedDeliveries] = useState<Record<number, boolean>>({});
  const [activeDeliveryIndex, setActiveDeliveryIndex] = useState<number | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    api.getSubscription(subscriptionId, subscriptionType)
      .then((data) => {
        setSubscription(data.subscription);

        // Auto-expand first upcoming delivery
        const timeline = data.subscription?.timeline || [];
        const firstUpcomingIdx = timeline.findIndex((d: any) => d && d.status === 0);
        if (firstUpcomingIdx >= 0) {
          setExpandedDeliveries({ [firstUpcomingIdx]: true });
        }
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [subscriptionId, subscriptionType]);

  if (loading) return <div className={styles.loading}>Loading details...</div>;
  if (error) return <div className={styles.error}>Error: {error}</div>;
  if (!subscription) return <div className={styles.error}>Subscription not found</div>;

  const timeline: any[] = subscription.timeline || [];
  const currency = subscription.currency || "USD";

  // Split into upcoming (status 0) and past (status 1), filter nulls
  const entries = timeline
    .map((entry: any, idx: number) => entry ? { entry, idx } : null)
    .filter(Boolean) as { entry: any; idx: number }[];

  const upcoming = entries.filter(({ entry }) => entry.status === 0);
  const past = entries.filter(({ entry }) => entry.status === 1);

  // First upcoming delivery for FocusBar data
  const firstUpcoming = upcoming[0]?.entry;
  const firstUpcomingIdx = upcoming[0]?.idx;
  const itemCount = firstUpcoming
    ? (firstUpcoming.products || []).length + (firstUpcoming.additionalProducts || []).length
    : 0;

  // Payment state
  const hasPaymentIssue = (subscription.statuses || []).includes("payment_pending");

  // Timeline nodes for DeliveryTimeline
  const timelineNodes = entries.map(({ entry, idx }) => ({
    deliveryNumber: entry.deliveryNumber ?? idx,
    datetime: entry.datetime || "",
    status: entry.status as number,
    freebieCount: (entry.freebieIds || []).length,
    timelineIndex: idx,
  }));

  // Info section data from first upcoming or latest past delivery
  const infoDelivery = firstUpcoming || past[past.length - 1]?.entry;

  // Handlers
  const toggleDelivery = (idx: number) => {
    setExpandedDeliveries(prev => ({ ...prev, [idx]: !prev[idx] }));
  };

  const handleAdd = (deliveryIndex: number) => {
    openDrawer("edit", { subscription, deliveryIndex, initialTab: "add", currency });
  };

  const handleSwap = (deliveryIndex: number) => {
    openDrawer("edit", { subscription, deliveryIndex, initialTab: "swap", currency });
  };

  const handleReschedule = (deliveryIndex: number) => {
    openDrawer("reschedule", { subscription, deliveryIndex, currency });
  };

  const handleTimelineNodeClick = (timelineIndex: number) => {
    setActiveDeliveryIndex(timelineIndex);
    const el = document.getElementById(`delivery-${timelineIndex}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handlePauseResume = async () => {
    const isPaused = subscription.planStatus === "paused" || subscription.isPaused;
    const action = isPaused ? "resume" : "pause";
    const label = isPaused ? "Resume" : "Pause";

    if (!isPaused && !window.confirm(`Are you sure you want to pause this subscription? All upcoming deliveries will be put on hold.`)) {
      return;
    }

    setActionLoading(true);
    try {
      const data = { subscriptionId: String(subscription.id), subscriptionType: subscription.type || subscriptionType };
      const result = isPaused
        ? await api.resumeSubscription(data)
        : await api.pauseSubscription(data);

      if (result.success) {
        // Refresh subscription data
        const refreshed = await api.getSubscription(subscriptionId, subscriptionType);
        setSubscription(refreshed.subscription);
      } else {
        alert(result.error || `Failed to ${action} subscription`);
      }
    } catch (err: any) {
      alert(err.message || `Failed to ${action} subscription`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancel = () => {
    openDrawer("cancel", {
      subscriptionId: String(subscription.id),
      subscriptionType: subscription.type || subscriptionType,
    });
  };

  // First upcoming delivery index for FocusBar quick actions
  const focusDeliveryIndex = firstUpcoming?.deliveryNumber ?? firstUpcomingIdx ?? 1;

  return (
    <div className={styles.page}>
      {/* Sticky Focus Bar */}
      <FocusBar
        subscriptionCode={subscription.subscriptionCode || `#${subscription.id}`}
        statuses={(subscription.statuses || []).filter(Boolean)}
        type={subscription.type || subscriptionType as "subscription" | "bundle"}
        paymentMethod={subscription.paymentMethod || null}
        isPaused={!!subscription.isPaused}
        upcomingOrder={subscription.upcomingOrder || null}
        itemCount={itemCount}
        frequency={subscription.frequency || ""}
        pricing={subscription.pricing || null}
        hasPaymentIssue={hasPaymentIssue}
        paymentAmount={subscription.paymentAmount || null}
        paymentLink={subscription.paymentLink || null}
        currency={currency}
        onBack={onBack}
        onResume={handlePauseResume}
        onAdd={() => handleAdd(focusDeliveryIndex)}
        onSwap={() => handleSwap(focusDeliveryIndex)}
        onReschedule={() => handleReschedule(focusDeliveryIndex)}
      />

      {/* Content below focus bar */}
      <div className={styles.content}>
        {/* Payment Due Banner */}
        {hasPaymentIssue && subscription.paymentAmount > 0 && (
          <PaymentDueBanner
            amount={subscription.paymentAmount}
            currency={currency}
            deliveryNumber={firstUpcoming?.deliveryNumber ?? 1}
            paymentLink={subscription.paymentLink}
          />
        )}

        {/* Delivery Timeline Stepper */}
        {timelineNodes.length > 0 && (
          <DeliveryTimeline
            nodes={timelineNodes}
            activeIndex={activeDeliveryIndex}
            onNodeClick={handleTimelineNodeClick}
          />
        )}

        {/* Upcoming Deliveries */}
        {upcoming.length > 0 && (
          <div className={styles.deliveryGroup}>
            <h3 className={styles.groupTitle}>
              <span className={styles.dotGreen} /> UPCOMING DELIVERIES
            </h3>
            {upcoming.map(({ entry, idx }, i) => (
              <DeliverySection
                key={idx}
                delivery={entry}
                deliveryIndex={entry.deliveryNumber ?? idx}
                timelineIndex={idx}
                editable={i === 0}
                isActive={activeDeliveryIndex === idx}
                currency={currency}
                isExpanded={!!expandedDeliveries[idx]}
                onToggle={() => toggleDelivery(idx)}
                onAdd={handleAdd}
                onSwap={handleSwap}
                onReschedule={handleReschedule}
              />
            ))}
          </div>
        )}

        {/* Past Deliveries */}
        {past.length > 0 && (
          <div className={styles.deliveryGroup}>
            <h3 className={`${styles.groupTitle} ${styles.groupTitlePast}`}>
              <span className={styles.dotGrey} /> PAST DELIVERIES
            </h3>
            {past.map(({ entry, idx }) => (
              <DeliverySection
                key={idx}
                delivery={entry}
                deliveryIndex={entry.deliveryNumber ?? idx}
                timelineIndex={idx}
                editable={false}
                isActive={activeDeliveryIndex === idx}
                currency={currency}
                isExpanded={!!expandedDeliveries[idx]}
                onToggle={() => toggleDelivery(idx)}
              />
            ))}
          </div>
        )}

        {entries.length === 0 && (
          <div className={styles.empty}>No deliveries found for this subscription.</div>
        )}

        {/* Transaction History */}
        <TransactionHistorySection transactions={subscription.transactions || []} />

        {/* Customer & Delivery Info */}
        <InfoSection
          customer={subscription.customer || ""}
          customerEmail={subscription.customerEmail || ""}
          shippingAddress={subscription.shippingAddress || null}
          subscriptionType={subscription.type || subscriptionType as "subscription" | "bundle"}
          paymentMethod={subscription.paymentMethod || null}
          subtotalAmount={subscription.summary?.subtotalAmount || 0}
          shippingCost={subscription.summary?.shippingCost || 0}
          taxAmount={subscription.summary?.taxAmount || 0}
          totalAmount={subscription.summary?.totalAmount || 0}
          taxesIncluded={!!subscription.summary?.taxesIncluded}
          currency={currency}
        />

        {/* Actions (Pause/Cancel) */}
        <ActionsSection
          isPaused={!!subscription.isPaused}
          planStatus={subscription.planStatus || "active"}
          cancellationRequestedAt={subscription.cancellationRequestedAt || null}
          actionLoading={actionLoading}
          onPauseResume={handlePauseResume}
          onCancel={handleCancel}
        />

        {/* Footer */}
        <DetailsFooter />
      </div>
    </div>
  );
}
