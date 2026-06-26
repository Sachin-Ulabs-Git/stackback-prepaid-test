import { useState, useEffect, useMemo, useRef } from "react";
import { ChevronDown, Gift } from "lucide-react";
import { usePortal, useWidgetConfig } from "~/portal/context/PortalContext";
import { calculatePaymentSummary, formatAmount } from "~/portal/utils/widget-utils";
import { effectiveDiscountPct } from "~/portal/components/shared/PurchaseOptionsWidget/discount-display";
import styles from "./PlanPicker.module.css";

// ==========================================
// TYPES
// ==========================================

interface NormalizedSchedule {
  id: number;
  optionCode: string;
  frequency: string;
  frequencyShort: string;
  deliveries: number;
  discount: number;
  discountType: string;
  tag: { label: string; color: string } | null;
  paymentTypes: ("prepaid" | "payg")[];
  customerChoice: boolean;
  minDeliveries: number;
  maxDeliveries: number;
  rewards: Array<{ name: string; variant?: string; qty: number; trigger: number; img?: string }>;
}

interface NormalizedPlan {
  id: string;
  name: string;
  subscribeCode: string;
  serialNumber?: string;
  shippingConfig?: any;
  schedules: NormalizedSchedule[];
}

export interface PlanConfig {
  planName: string;
  subscribeCode: string;
  serialNumber?: string;
  optionCode: string;
  paymentType: "prepaid" | "payg";
  schedule: NormalizedSchedule | null;
  customDeliveries: number;
  discount: number;
  discountType: string;
  shippingConfig?: any;
}

interface Props {
  purchaseOptions: Record<string, any>;
  selectedVariantId: string;
  productPrice: number;
  compareAtPrice?: number | null;
  moneyFormat: string;
  qty: number;
  onConfigChange?: (config: PlanConfig) => void;
}

// ==========================================
// NORMALIZER — raw /product-fragment → render-friendly
// ==========================================

function normalizePlans(purchaseOptions: Record<string, any>, variantId: string): NormalizedPlan[] {
  const entry = purchaseOptions[variantId];
  if (!entry?.subscriptions?.length) return [];

  return entry.subscriptions.map((sub: any, subIdx: number) => {
    const options: any[] = sub.options || [];
    const schedules: NormalizedSchedule[] = options.map((opt: any, idx: number) => {
      const freqValue = opt.planFreq?.value ?? opt.planFreq ?? 1;
      const freqUnit = opt.planFreq?.unit ?? "months";
      const unitLabel = freqUnit === "weeks" ? "week" : freqUnit === "days" ? "day" : "month";
      const frequency = freqValue === 1 ? `Every ${unitLabel}` : `Every ${freqValue} ${unitLabel}s`;
      const frequencyShort = freqValue === 1 ? `1 ${unitLabel}` : `${freqValue} ${unitLabel}s`;

      const discountRaw = typeof opt.discount === "object" ? opt.discount.value : opt.discount;
      const discount = Number(discountRaw) || 0;
      const discountType = typeof opt.discount === "object" ? (opt.discount.type || "percentage") : "percentage";

      const prepaid = opt.subtype_config?.prepaid === true;
      const payg = opt.subtype_config?.pay_as_you_go === true;
      const paymentTypes: ("prepaid" | "payg")[] = [];
      if (prepaid) paymentTypes.push("prepaid");
      if (payg) paymentTypes.push("payg");
      if (paymentTypes.length === 0) paymentTypes.push("payg");

      const isCustomerChoice = opt.plan_type === true || opt.plan_type === "true";

      const freebies = (opt.freebies || []).map((fb: any) => ({
        name: fb.productTitle || fb.name || "Gift",
        variant: fb.variant || "",
        qty: fb.qty || 1,
        trigger: fb.nthOrder ?? null,
        img: fb.productImage || fb.img || "",
      }));

      return {
        id: idx,
        optionCode: String(opt.optionCode ?? idx),
        frequency,
        frequencyShort,
        deliveries: isCustomerChoice ? (opt.duration_min ?? 2) : (opt.planDuration ?? 1),
        discount,
        discountType,
        tag: opt.tag?.label ? { label: opt.tag.label, color: opt.tag.color || "#64748b" } : null,
        paymentTypes,
        customerChoice: isCustomerChoice,
        minDeliveries: opt.duration_min ?? 2,
        maxDeliveries: opt.duration_max ?? 12,
        rewards: freebies,
      };
    });

    return {
      id: String(sub.plan_id ?? subIdx),
      name: sub.title || `Plan ${subIdx + 1}`,
      subscribeCode: String(sub.subscribe_code ?? ""),
      serialNumber: entry.variant?.serialNumber,
      shippingConfig: sub.shipping || null,
      schedules,
    };
  });
}

function getDurationText(s: NormalizedSchedule, customDel: number): string {
  const del = s.customerChoice ? customDel : s.deliveries;
  const match = s.frequencyShort.match(/(\d+)\s*(week|month|day)/i);
  if (!match) return `${del} deliveries`;
  const num = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  const totalUnits = num * del;
  if (unit === "week") {
    if (totalUnits >= 52) return `${Math.round(totalUnits / 4.33)} months`;
    if (totalUnits >= 4) return `${Math.round(totalUnits / 4.33)} months`;
    return `${totalUnits} weeks`;
  }
  if (unit === "day") return `${totalUnits} days`;
  return `${totalUnits} month${totalUnits !== 1 ? "s" : ""}`;
}

function maxDiscount(schedules: NormalizedSchedule[]): number {
  return Math.max(0, ...schedules.map((s) => s.discount));
}

// ==========================================
// COMPONENT
// ==========================================

export default function PlanPicker({ purchaseOptions, selectedVariantId, productPrice, compareAtPrice, moneyFormat, qty, onConfigChange }: Props) {
  const portal = usePortal();
  const widgetConfig = useWidgetConfig();
  const useFlag = !!widgetConfig.use_compare_at_price_for_discount_label;
  const compareAtBase = compareAtPrice != null ? compareAtPrice / 100 : null;
  const planCardLayout = portal.landing?.settings?.components?.planCardLayout ?? "compact";
  const plans = useMemo(
    () => normalizePlans(purchaseOptions, selectedVariantId),
    [purchaseOptions, selectedVariantId],
  );

  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [paymentType, setPaymentType] = useState<"prepaid" | "payg">("prepaid");
  const [selectedScheduleId, setSelectedScheduleId] = useState<number | null>(null);
  const [customDeliveries, setCustomDeliveries] = useState(6);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Reset state when plans change (variant switch)
  useEffect(() => {
    if (plans.length === 0) return;
    const first = plans[0];
    setSelectedPlanId(first.id);
    const firstSchedule = first.schedules[0];
    if (firstSchedule) {
      setSelectedScheduleId(firstSchedule.id);
      if (firstSchedule.paymentTypes.includes("prepaid")) setPaymentType("prepaid");
      else setPaymentType("payg");
      if (firstSchedule.customerChoice) setCustomDeliveries(firstSchedule.minDeliveries);
    }
  }, [plans]);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setDropdownOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  if (plans.length === 0) return null;

  const activePlan = plans.find((p) => p.id === selectedPlanId) ?? plans[0];
  const allSchedules = activePlan.schedules;
  const hasBothPaymentTypes =
    allSchedules.some((s) => s.paymentTypes.includes("prepaid")) &&
    allSchedules.some((s) => s.paymentTypes.includes("payg"));
  const visibleSchedules = allSchedules.filter((s) => s.paymentTypes.includes(paymentType));
  const selectedSchedule = visibleSchedules.find((s) => s.id === selectedScheduleId) ?? visibleSchedules[0];

  // Auto-select first visible schedule when switching payment type or plan
  useEffect(() => {
    if (selectedSchedule && !visibleSchedules.find((s) => s.id === selectedSchedule.id)) {
      const first = visibleSchedules[0];
      if (first) setSelectedScheduleId(first.id);
    }
  }, [paymentType, selectedPlanId]);

  // Notify parent of current selection
  useEffect(() => {
    if (!onConfigChange || !selectedSchedule) return;
    onConfigChange({
      planName: activePlan.name,
      subscribeCode: activePlan.subscribeCode,
      serialNumber: activePlan.serialNumber,
      optionCode: selectedSchedule.optionCode,
      paymentType,
      schedule: selectedSchedule,
      customDeliveries,
      discount: selectedSchedule.discount,
      discountType: selectedSchedule.discountType,
      shippingConfig: activePlan.shippingConfig,
    });
  }, [selectedPlanId, paymentType, selectedScheduleId, customDeliveries, selectedSchedule]);

  const basePrice = productPrice / 100; // convert paise → decimal for calculatePaymentSummary
  const isPrepaid = paymentType === "prepaid";

  // Display % shown on plan-card / dropdown badges. Falls back to raw plan %
  // when the merchant flag is off or compareAt is missing/<= price.
  const maxDisplayPct = (schedules: NormalizedSchedule[]) =>
    Math.max(0, ...schedules.map((s) => effectiveDiscountPct(s.discount, basePrice, compareAtBase, useFlag)));
  const useCompareAt = useFlag && !!compareAtBase && compareAtBase > basePrice;

  const selDel = selectedSchedule
    ? selectedSchedule.customerChoice ? customDeliveries : selectedSchedule.deliveries
    : 0;

  const selSummary = selectedSchedule ? calculatePaymentSummary({
    type: "subscription",
    basePrice,
    quantity: qty,
    planDiscount: { type: selectedSchedule.discountType, value: selectedSchedule.discount },
    paymentMethod: isPrepaid ? "prepaid" : "pay_as_you_go",
    deliveries: selDel,
  }) : null;

  return (
    <div>
      {/* Step header */}
      <div className={styles.stepHeader}>
        <div className={styles.stepCircle}>2</div>
        <span className={styles.stepLabel}>Choose your plan</span>
      </div>

      {/* Plan dropdown (if multiple plans) */}
      {plans.length > 1 && (
        <div className={styles.dropdownWrap} ref={dropdownRef}>
          <button
            className={`${styles.dropdownBtn} ${dropdownOpen ? styles.dropdownBtnOpen : ""}`}
            onClick={() => setDropdownOpen((v) => !v)}
          >
            <span className={styles.dropdownPlanName}>{activePlan.name}</span>
            <div className={styles.dropdownRight}>
              {maxDisplayPct(activePlan.schedules) > 0 && (
                <span className={styles.discountBadge}>Upto {maxDisplayPct(activePlan.schedules)}% OFF</span>
              )}
              <ChevronDown size={14} className={`${styles.dropdownChevron} ${dropdownOpen ? styles.dropdownChevronOpen : ""}`} />
            </div>
          </button>
          {dropdownOpen && (
            <div className={styles.dropdownList}>
              {plans.filter((p) => p.id !== activePlan.id).map((p) => {
                const pMax = maxDisplayPct(p.schedules);
                return (
                  <div
                    key={p.id}
                    className={styles.dropdownItem}
                    onClick={() => { setSelectedPlanId(p.id); setDropdownOpen(false); }}
                  >
                    <span className={styles.dropdownItemName}>{p.name}</span>
                    {pMax > 0 && <span className={styles.discountBadge}>Upto {pMax}% OFF</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Payment toggle */}
      {hasBothPaymentTypes && (
        <div className={styles.paymentToggle}>
          {(["prepaid", "payg"] as const).map((pt) => (
            <button
              key={pt}
              className={`${styles.paymentBtn} ${paymentType === pt ? styles.paymentBtnActive : ""}`}
              onClick={() => setPaymentType(pt)}
            >
              {pt === "prepaid" ? "Prepaid" : "Pay as you go"}
            </button>
          ))}
        </div>
      )}

      {/* Schedule cards */}
      <div className={styles.cardsGrid}>
        {visibleSchedules.map((s, idx) => {
          const isSel = selectedScheduleId === s.id;
          const del = s.customerChoice ? customDeliveries : s.deliveries;
          const durText = getDurationText(s, customDeliveries);
          const cardSummary = calculatePaymentSummary({
            type: "subscription",
            basePrice,
            quantity: qty,
            planDiscount: { type: s.discountType, value: s.discount },
            paymentMethod: isPrepaid ? "prepaid" : "pay_as_you_go",
            deliveries: del,
          });
          const showPrice = cardSummary.subtotal;
          const showOriginal = useCompareAt
            ? (compareAtBase as number) * qty * (isPrepaid ? del : 1)
            : cardSummary.originalPrice;
          const cardLabelPct = effectiveDiscountPct(s.discount, basePrice, compareAtBase, useFlag);
          const isLastOdd = idx === visibleSchedules.length - 1 && visibleSchedules.length % 2 === 1;

          return (
            <div
              key={s.id}
              className={[
                styles.card,
                isSel ? styles.cardSelected : "",
                isLastOdd ? styles.cardLastOdd : "",
                planCardLayout === "comfortable" ? styles.cardComfortable : "",
              ].filter(Boolean).join(" ")}
              onClick={() => {
                setSelectedScheduleId(s.id);
                if (s.customerChoice && !isSel) setCustomDeliveries(s.minDeliveries);
              }}
              role="button"
              tabIndex={0}
            >
              {/* Line 1 */}
              <div className={styles.cardHeader}>
                <p className={styles.cardTitle}>
                  {s.customerChoice ? "Build your own plan" : `${durText} plan`}
                </p>
                {s.tag && (
                  <span
                    className={styles.cardTag}
                    style={{ background: s.tag.color + "18", color: s.tag.color }}
                  >
                    {s.tag.label}
                  </span>
                )}
              </div>

              {/* Line 2 */}
              {planCardLayout === "comfortable" ? (
                <>
                  <p className={styles.cardFreq}>{s.frequency}</p>
                  <p className={styles.cardFreq}>{s.customerChoice ? "You choose how many" : `${del} deliveries`}</p>
                </>
              ) : (
                <p className={styles.cardFreq}>
                  {s.frequency} · {s.customerChoice ? "You choose how many" : `${del} deliveries`}
                </p>
              )}

              {/* Line 3 */}
              <div className={styles.cardPriceRow}>
                <div className={styles.cardPrices}>
                  <span className={styles.cardPrice}>{formatAmount(showPrice, moneyFormat)}</span>
                  {showOriginal > showPrice && (
                    <span className={styles.cardOriginal}>{formatAmount(showOriginal, moneyFormat)}</span>
                  )}
                  {s.discount > 0 && (
                    <span className={`${styles.cardDiscount} ${isSel ? styles.cardDiscountSelected : ""}`}>
                      {cardLabelPct}% OFF
                    </span>
                  )}
                </div>
                {s.rewards.length > 0 && (
                  <span className={styles.cardGift}>
                    <Gift size={10} /> {s.rewards.length}
                  </span>
                )}
              </div>

              {/* Customer choice stepper */}
              {s.customerChoice && isSel && (
                <div className={styles.choiceStepper} onClick={(e) => e.stopPropagation()}>
                  <div className={styles.choiceLabel}>
                    <p className={styles.choiceLabelTitle}>How many deliveries?</p>
                    <p className={styles.choiceLabelRange}>{s.minDeliveries}–{s.maxDeliveries} deliveries</p>
                  </div>
                  <div className={styles.choiceButtons}>
                    <button
                      className={styles.choiceBtn}
                      disabled={customDeliveries <= s.minDeliveries}
                      onClick={() => setCustomDeliveries(Math.max(s.minDeliveries, customDeliveries - 1))}
                    >−</button>
                    <span className={styles.choiceCount}>{customDeliveries}</span>
                    <button
                      className={styles.choiceBtn}
                      disabled={customDeliveries >= s.maxDeliveries}
                      onClick={() => setCustomDeliveries(Math.min(s.maxDeliveries, customDeliveries + 1))}
                    >+</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Summary nudge */}
      {selSummary && selectedSchedule && (() => {
        const saveAmount = useCompareAt
          ? ((compareAtBase as number) * qty - selSummary.perDeliveryPrice) * (isPrepaid ? selDel : 1)
          : selSummary.discountAmount;
        return (
          <div className={styles.summary}>
            <div className={styles.summaryLine} />
            <span>{isPrepaid ? "Total" : "Per delivery"}: <span className={styles.summaryBold}>{formatAmount(isPrepaid ? selSummary.subtotal : selSummary.perDeliveryPrice, moneyFormat)}</span></span>
            <span>·</span>
            <span>Save <span className={styles.summaryGreen}>{formatAmount(saveAmount, moneyFormat)}</span></span>
            <span>·</span>
            <span>{selDel} deliveries</span>
            <div className={styles.summaryLine} />
          </div>
        );
      })()}

      {/* Rewards */}
      {selectedSchedule?.rewards?.length > 0 && (
        <div className={styles.rewards}>
          <p className={styles.rewardsTitle}><Gift size={13} /> Subscriber Rewards</p>
          {selectedSchedule.rewards.map((r, i) => (
            <div key={i} className={styles.rewardRow}>
              {r.img && (
                r.img.includes("/")
                  ? <img src={r.img.startsWith("//") ? `https:${r.img}` : r.img} alt={r.name} className={styles.rewardImg} />
                  : <span className={styles.rewardEmoji}>{r.img}</span>
              )}
              <div className={styles.rewardInfo}>
                <p className={styles.rewardName}>{r.name}</p>
                {r.variant && <p className={styles.rewardMeta}>{r.variant} · Qty {r.qty}</p>}
              </div>
              {r.trigger != null && <span className={styles.rewardTrigger}>Delivery {r.trigger}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
