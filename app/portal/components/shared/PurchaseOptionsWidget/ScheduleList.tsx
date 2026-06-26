import PaymentToggle from "./PaymentToggle";
import PlanDropdown from "./PlanDropdown";
import ScheduleCard, { type Schedule } from "./ScheduleCard";

interface Plan {
  id: string;
  name: string;
  schedules: Schedule[];
}

interface Props {
  plans: Plan[];
  selectedPlanId: string;
  onPlanSelect: (id: string) => void;
  paymentType: string;
  setPaymentType: (val: string) => void;
  selectedSchedule: Schedule | null;
  setSelectedSchedule: (s: Schedule) => void;
  customDeliveries: number | null;
  setCustomDeliveries: (val: number | null | ((v: number) => number)) => void;
  productPrice?: number;
  compareAtPrice?: number | null;
  useCompareAtPriceForDiscountLabel?: boolean;
}

export default function ScheduleList({
  plans, selectedPlanId, onPlanSelect,
  paymentType, setPaymentType,
  selectedSchedule, setSelectedSchedule,
  customDeliveries, setCustomDeliveries,
  productPrice, compareAtPrice, useCompareAtPriceForDiscountLabel,
}: Props) {
  const activePlan = plans.find(p => p.id === selectedPlanId) || plans[0];
  if (!activePlan) return null;

  const schedules = activePlan.schedules || [];
  const hasBoth = schedules.some(s => s.paymentTypes.includes("prepaid")) && schedules.some(s => s.paymentTypes.includes("payg"));
  const visible = schedules.filter(s => s.paymentTypes.includes(paymentType));

  return (
    <div>
      <PlanDropdown
        plans={plans}
        selectedPlanId={selectedPlanId}
        onSelect={onPlanSelect}
        productPrice={productPrice}
        compareAtPrice={compareAtPrice}
        useCompareAtPriceForDiscountLabel={useCompareAtPriceForDiscountLabel}
      />
      {hasBoth && <PaymentToggle value={paymentType} onChange={setPaymentType} />}
      <div style={{ fontSize: "calc(10.5px * var(--sb-font-scale, 1))", fontWeight: 700, color: "#94a3b8", letterSpacing: 0.6, textTransform: "uppercase", marginBottom: 10 }}>
        Pick your schedule
      </div>
      {visible.map((s, idx) => (
        <ScheduleCard
          key={`${selectedPlanId}-${s.id}-${idx}`}
          schedule={s}
          selected={selectedSchedule?.id === s.id}
          onClick={() => { setSelectedSchedule(s); setCustomDeliveries(s.customerChoice ? (s.minDeliveries || 2) : null); }}
          customDeliveries={customDeliveries}
          setCustomDeliveries={setCustomDeliveries}
          productPrice={productPrice}
          compareAtPrice={compareAtPrice}
          useCompareAtPriceForDiscountLabel={useCompareAtPriceForDiscountLabel}
        />
      ))}
    </div>
  );
}
