import { useState, useEffect } from "react";
import { usePortal } from "~/portal/context/PortalContext";
import type { BundlePricingResult } from "../../../../utils/bundle-pricing-calculator";
import type { NormalizedBundle } from "./use-bundle-data";
import type { Schedule } from "~/portal/components/shared/PurchaseOptionsWidget/ScheduleCard";
import ShippingEstimator from "~/portal/components/shared/PurchaseOptionsWidget/ShippingEstimator";
import styles from "./SubscriptionSection.module.css";

interface Props {
  bundle: NormalizedBundle;
  pricingResult: BundlePricingResult | null;
  bundleMode: string;
  onBundleModeChange: (mode: string) => void;
  paymentType: string;
  onPaymentTypeChange: (pt: string) => void;
  selectedSchedule: Schedule | null;
  onScheduleSelect: (s: Schedule) => void;
  customDeliveries: number | null;
  onCustomDeliveriesChange: (val: number | ((v: number) => number)) => void;
  schedules: Schedule[];
  shipVisible: boolean;
  shippingResult: any;
  onShippingResolved: (result: any) => void;
  onShippingInvalidated: (err: string | null) => void;
  forceShipOpen: boolean;
  onForceShipConsumed: () => void;
  shippingRequestParams: any;
  perDeliveryValue: number;
  shippingConfig: any;
  moneyFormat: string;
  shopCurrency: string;
  formatPrice: (dollars: number) => string;
  compact?: boolean;
  taxesIncluded?: boolean;
  variant?: "bundle" | "flash";
  onShippingLoadingChange?: (loading: boolean) => void;
}

export default function SubscriptionSection({
  bundle, pricingResult, bundleMode, onBundleModeChange,
  paymentType, onPaymentTypeChange, selectedSchedule, onScheduleSelect,
  customDeliveries, onCustomDeliveriesChange, schedules,
  shipVisible, shippingResult, onShippingResolved, onShippingInvalidated,
  forceShipOpen, onForceShipConsumed, shippingRequestParams, perDeliveryValue, shippingConfig,
  moneyFormat, shopCurrency, formatPrice, compact, taxesIncluded = false,
  variant = "bundle",
  onShippingLoadingChange,
}: Props) {
  const portal = usePortal();
  const presets = portal.landing?.settings?.components ?? {};
  const discountBadge = presets.discountBadge ?? "filled";
  const selectedCardState = presets.selectedCardState ?? "border-and-fill";
  const badgeModifier = discountBadge === "pill-outline"
    ? styles.savingsBadgePillOutline
    : discountBadge === "minimal"
      ? styles.savingsBadgeMinimal
      : "";
  const borderOnlyModifier = selectedCardState === "border-only" ? styles.cardSelectedBorderOnly : "";

  const isFlash = variant === "flash";
  const subscribeTitle = isFlash ? "Subscribe & Lock Price" : "Subscribe & Save";
  const subscribeSub = isFlash
    ? "Flash price locked for all deliveries"
    : "Bundle price locked for all deliveries";
  const lockedCopy = isFlash ? "flash price locked" : "price locked";
  const [rewardOpen, setRewardOpen] = useState<Record<string, boolean>>({});

  if (!bundle.hasSubscription) return null;

  const maxSubDisc = schedules.length > 0 ? Math.max(...schedules.map((s: any) => s.discount || 0)) : 0;
  const hasBothPt = schedules.some((s: any) => s.paymentTypes?.includes("prepaid")) && schedules.some((s: any) => s.paymentTypes?.includes("payg"));
  const effectivePt = paymentType === "pay_as_you_go" ? "payg" : "prepaid";
  const visibleSch = schedules.filter((s: any) => s.paymentTypes?.includes(effectivePt));
  const isPrepaid = effectivePt === "prepaid";

  const hasItems = (pricingResult?.totalQty || 0) > 0;
  const finalPrice = pricingResult?.discountedTotal ?? 0;
  const subtotal = pricingResult?.subtotal ?? 0;
  const discountAmt = pricingResult?.discountAmount ?? 0;

  return (
    <div>
      <div className={compact ? styles.titleCompact : styles.title}>Choose how to buy</div>

      {/* One-time card */}
      <div
        className={`${styles.card} ${bundleMode === "onetime" ? styles.cardSelected : ""} ${borderOnlyModifier}`}
        onClick={() => onBundleModeChange("onetime")}
      >
        <div className={styles.cardRow}>
          <div className={styles.cardLeft}>
            <div className={`${styles.radio} ${bundleMode === "onetime" ? styles.radioOn : ""}`} />
            <div>
              <div className={styles.cardTitle}>One-time purchase</div>
              <div className={styles.cardSub}>No commitment</div>
            </div>
          </div>
          <div className={styles.cardRight}>
            {hasItems ? (
              <>
                <div className={styles.cardPrice}>{formatPrice(finalPrice)}</div>
                {discountAmt > 0 && <div className={styles.cardStrike}>{formatPrice(subtotal)}</div>}
              </>
            ) : (
              <div className={styles.cardMuted}>Select items</div>
            )}
          </div>
        </div>
      </div>

      {/* Subscribe card */}
      <div
        className={`${styles.card} ${bundleMode === "subscribe" ? styles.cardSelected : ""} ${styles.subscribeCard} ${borderOnlyModifier}`}
        onClick={() => onBundleModeChange("subscribe")}
      >
        <div className={`${styles.accentBar} ${bundleMode === "subscribe" ? styles.accentBarVisible : ""}`} />
        <div className={styles.cardRow}>
          <div className={styles.cardLeft}>
            <div className={`${styles.radio} ${bundleMode === "subscribe" ? styles.radioOn : ""}`} />
            <div>
              <div className={styles.cardTitle}>{subscribeTitle}</div>
              <div className={styles.cardSub}>{subscribeSub}</div>
            </div>
          </div>
          {maxSubDisc > 0 && (
            <div className={`${styles.savingsBadge} ${badgeModifier}`}>Extra {maxSubDisc}% off</div>
          )}
        </div>
      </div>

      {/* Expanded subscribe section */}
      {bundleMode === "subscribe" && (
        <div className={styles.expandedSection}>
          {/* Payment type toggle */}
          {hasBothPt && (
            <div className={styles.paymentToggle}>
              {(["prepaid", "payg"] as const).map(p => (
                <button
                  key={p}
                  className={`${styles.paymentBtn} ${effectivePt === p ? styles.paymentBtnActive : ""}`}
                  onClick={() => onPaymentTypeChange(p)}
                >
                  {p === "prepaid" ? "Prepaid" : "Pay as you go"}
                </button>
              ))}
            </div>
          )}

          <div className={styles.scheduleLabel}>Pick your schedule</div>

          {/* Schedule cards */}
          {visibleSch.map((s: any) => {
            const isSelected = selectedSchedule?.id === s.id;
            const hasRewards = !s.customerChoice && s.rewards && s.rewards.length > 0;
            const rewardLabel = hasRewards
              ? s.rewards.length === 1 ? `Free gift on delivery ${s.rewards[0].nthOrder || s.rewards[0].trigger}` : `${s.rewards.length} free gifts across deliveries`
              : null;

            return (
              <div
                key={s.id}
                className={`${styles.schedCard} ${isSelected ? styles.schedCardSelected : ""} ${borderOnlyModifier}`}
                onClick={() => {
                  onScheduleSelect(s);
                  if (s.customerChoice && onCustomDeliveriesChange) onCustomDeliveriesChange(s.minDeliveries || 2);
                }}
              >
                {s.tag && <div className={styles.schedTag}>{s.tag}</div>}
                <div className={styles.cardRow}>
                  <div className={styles.cardLeft}>
                    <div className={`${styles.radio} ${isSelected ? styles.radioOn : ""}`} />
                    <div>
                      <div className={styles.schedFreq}>{s.frequency}</div>
                      <div className={styles.schedMeta}>
                        {s.customerChoice ? "You choose how many" : `${s.deliveries} deliveries`} · <span className={styles.priceLocked}>{lockedCopy}</span>
                      </div>
                    </div>
                  </div>
                  {s.discount > 0 && (
                    <div className={`${styles.savingsBadge} ${badgeModifier}`}>{s.discount}% OFF</div>
                  )}
                </div>

                {/* Customer choice stepper */}
                {s.customerChoice && isSelected && (
                  <div className={styles.choiceStepper} onClick={e => e.stopPropagation()}>
                    <div className={styles.choiceLabel}>
                      How many deliveries?
                      <span className={styles.choiceRange}>{s.minDeliveries}–{s.maxDeliveries}</span>
                    </div>
                    <div className={styles.stepper}>
                      <button
                        className={styles.stepBtn}
                        onClick={() => onCustomDeliveriesChange((v: any) => Math.max(s.minDeliveries, (v || s.minDeliveries) - 1))}
                        disabled={!customDeliveries || customDeliveries <= s.minDeliveries}
                      >−</button>
                      <div className={styles.stepVal}>{customDeliveries || s.minDeliveries}</div>
                      <button
                        className={styles.stepBtn}
                        onClick={() => onCustomDeliveriesChange((v: any) => Math.min(s.maxDeliveries, (v || s.minDeliveries) + 1))}
                        disabled={!!customDeliveries && customDeliveries >= s.maxDeliveries}
                      >+</button>
                    </div>
                  </div>
                )}

                {/* Reward pill */}
                {hasRewards && (
                  <div
                    className={`${styles.rewardPill} ${isSelected ? styles.rewardPillActive : ""}`}
                    onClick={e => { e.stopPropagation(); if (isSelected) setRewardOpen(prev => ({ ...prev, [s.id]: !prev[s.id] })); }}
                  >
                    🎁 {rewardLabel}
                    {isSelected && <span className={styles.rewardChevron}>{rewardOpen[s.id] ? "▲" : "▼"}</span>}
                  </div>
                )}

                {/* Reward details */}
                {isSelected && rewardOpen[s.id] && hasRewards && (
                  <div className={styles.rewardDetails}>
                    {s.rewards.map((r: any, ri: number) => (
                      <div key={ri} className={styles.rewardRow}>
                        <div className={styles.rewardImg}>
                          {r.productImage ? <img src={r.productImage} alt={r.productTitle} /> : r.img || "🎁"}
                        </div>
                        <div className={styles.rewardInfo}>
                          <div className={styles.rewardName}>{r.productTitle || r.name}</div>
                        </div>
                        <div className={styles.rewardTrigger}>Delivery {r.nthOrder || r.trigger}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {/* Shipping estimator — required for both prepaid and PAYG */}
          <ShippingEstimator
            visible={shipVisible}
            result={shippingResult}
            onResolved={onShippingResolved}
            onInvalidated={onShippingInvalidated}
            forceOpen={forceShipOpen}
            onForceConsumed={onForceShipConsumed}
            requestParams={shippingRequestParams}
            perDeliveryValue={perDeliveryValue}
            shippingConfig={shippingConfig}
            moneyFormat={moneyFormat}
            shopCurrency={shopCurrency}
            taxesIncluded={taxesIncluded}
            onLoadingChange={onShippingLoadingChange}
          />

          {/* Info note */}
          <div className={styles.infoNote}>
            <span className={styles.infoIcon}>🔄</span>
            <div className={styles.infoText}>Cancel, pause, or change your schedule anytime from your portal.</div>
          </div>
        </div>
      )}
    </div>
  );
}
