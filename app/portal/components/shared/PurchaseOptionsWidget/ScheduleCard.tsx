import { useState, useEffect } from "react";
import styles from "./ScheduleCard.module.css";
import { effectiveDiscountPct } from "./discount-display";

// Title format mirrors og-subscription/PlanPicker.tsx getDurationText:
// "<frequency × deliveries normalised> plan", e.g. "12 months plan",
// "4 weeks plan". Falls back to "<n> deliveries" if frequency string
// has no recognisable unit. Customer-choice plans use a fixed label
// upstream; this helper is only called for fixed schedules.
function getDurationText(s: Schedule, currentDel: number): string {
  const del = s.customerChoice ? currentDel : (s.deliveries || 1);
  // Match optional digit + week|month|day. Frequency strings may be
  // "Every 1 month" or "Every month" — treat the latter as 1.
  const match = s.frequency.match(/(?:(\d+)\s*)?(week|month|day)/i);
  if (!match) return `${del} deliveries`;
  const num = match[1] ? parseInt(match[1], 10) : 1;
  const unit = match[2].toLowerCase();
  const totalUnits = num * del;
  if (unit === "week") {
    if (totalUnits >= 4) return `${Math.round(totalUnits / 4.33)} months`;
    return `${totalUnits} weeks`;
  }
  if (unit === "day") return `${totalUnits} days`;
  return `${totalUnits} month${totalUnits !== 1 ? "s" : ""}`;
}

interface Reward {
  productId: string;
  variantId: string;
  productTitle: string;
  productHandle: string;
  productImage: string;
  nthOrder?: number;
}

export interface Schedule {
  id: number | string;
  frequency: string;
  deliveries?: number;
  discount: number;
  tag?: string | null;
  tagColor?: string;
  paymentTypes: string[];
  rewards?: Reward[];
  customerChoice?: boolean;
  minDeliveries?: number;
  maxDeliveries?: number;
  // Passthrough fields from data
  optionCode?: any;
  planFreq?: any;
  discount_obj?: any;
  plan_type?: any;
  duration_min?: number;
  duration_max?: number;
}

interface Props {
  schedule: Schedule;
  selected: boolean;
  onClick: () => void;
  customDeliveries: number | null;
  setCustomDeliveries: (val: number | ((v: number) => number)) => void;
  productPrice?: number;
  compareAtPrice?: number | null;
  useCompareAtPriceForDiscountLabel?: boolean;
}

export default function ScheduleCard({
  schedule: s, selected, onClick, customDeliveries, setCustomDeliveries,
  productPrice, compareAtPrice, useCompareAtPriceForDiscountLabel,
}: Props) {
  const [rewardsOpen, setRewardsOpen] = useState(false);
  useEffect(() => { if (!selected) setRewardsOpen(false); }, [selected]);

  const hasRewards = !s.customerChoice && s.rewards && s.rewards.length > 0;
  const rewardLabel = hasRewards
    ? s.rewards!.length === 1
      ? `Free gift included`
      : `${s.rewards!.length} free gifts included`
    : null;

  const min = s.minDeliveries || 2;
  const max = s.maxDeliveries || 24;
  const currentDel = customDeliveries || min;

  return (
    <div className={`${styles.card} ${selected ? styles.cardSelected : ""}`} onClick={onClick}>
      {s.tag && (
        <div className={styles.tag} style={{ background: s.tagColor || "#16a34a" }}>{s.tag}</div>
      )}

      <div className={styles.mainRow}>
        <div className={styles.leftSide}>
          <div className={`${styles.radio} ${selected ? styles.radioChecked : ""}`} />
          <div>
            <div className={styles.title}>
              {s.customerChoice ? "Build your own plan" : `${getDurationText(s, currentDel)} plan`}
            </div>
            <div className={styles.freq}>
              {s.frequency} · {s.customerChoice ? "You choose how many" : `${s.deliveries} deliveries`}
            </div>
          </div>
        </div>
        {s.discount > 0 && (
          <div className={styles.discount}>
            {effectiveDiscountPct(s.discount, productPrice, compareAtPrice, useCompareAtPriceForDiscountLabel)}% OFF
          </div>
        )}
      </div>

      {s.customerChoice && selected && (
        <div className={styles.stepper} onClick={e => e.stopPropagation()}>
          <div className={styles.stepperLabel}>
            How many deliveries?
            <span className={styles.stepperRange}>{min}–{max}</span>
          </div>
          <div className={styles.stepperWrap}>
            <button
              className={`${styles.stepperBtn} ${currentDel > min ? styles.stepperBtnActive : styles.stepperBtnDisabled}`}
              onClick={() => setCustomDeliveries(v => Math.max(min, v - 1))}
            >−</button>
            <div className={styles.stepperVal}>{currentDel}</div>
            <button
              className={`${styles.stepperBtn} ${currentDel < max ? styles.stepperBtnActive : styles.stepperBtnDisabled}`}
              onClick={() => setCustomDeliveries(v => Math.min(max, v + 1))}
            >+</button>
          </div>
        </div>
      )}

      {hasRewards && (
        <div
          onClick={e => { e.stopPropagation(); if (selected) setRewardsOpen(v => !v); }}
          className={`${styles.rewardPill} ${selected ? styles.rewardPillActive : styles.rewardPillInactive}`}
        >
          <span>🎁</span>
          <span>{rewardLabel}</span>
          {selected && <span style={{ fontSize: "calc(10px * var(--sb-font-scale, 1))" }}>{rewardsOpen ? "▲" : "▼"}</span>}
        </div>
      )}

      {selected && rewardsOpen && hasRewards && (
        <div className={styles.rewardDetails}>
          {s.rewards!.map((r, i) => (
            <div key={i} className={styles.rewardRow}>
              {r.productImage ? (
                <img src={r.productImage} alt={r.productTitle} className={styles.rewardImg} />
              ) : (
                <div className={styles.rewardImg} />
              )}
              <div style={{ flex: 1 }}>
                <div className={styles.rewardName}>{r.productTitle}</div>
              </div>
              {r.nthOrder != null && (
                <div className={styles.rewardTrigger}>Delivery {r.nthOrder}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
