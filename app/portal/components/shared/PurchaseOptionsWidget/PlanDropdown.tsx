import { useState, useEffect, useRef } from "react";
import styles from "./PlanDropdown.module.css";
import { effectiveDiscountPct } from "./discount-display";

interface Plan {
  id: string;
  name: string;
  schedules: { discount: number }[];
}

interface Props {
  plans: Plan[];
  selectedPlanId: string;
  onSelect: (id: string) => void;
  productPrice?: number;
  compareAtPrice?: number | null;
  useCompareAtPriceForDiscountLabel?: boolean;
}

function maxDisplayDiscount(
  schedules: { discount: number }[],
  productPrice: number | undefined,
  compareAtPrice: number | null | undefined,
  useFlag: boolean | undefined,
): number {
  if (!schedules || schedules.length === 0) return 0;
  return Math.max(
    ...schedules.map(s => effectiveDiscountPct(s.discount, productPrice, compareAtPrice, useFlag)),
  );
}

export default function PlanDropdown({
  plans, selectedPlanId, onSelect,
  productPrice, compareAtPrice, useCompareAtPriceForDiscountLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = plans.find(p => p.id === selectedPlanId) || plans[0];
  const maxDisc = maxDisplayDiscount(selected?.schedules || [], productPrice, compareAtPrice, useCompareAtPriceForDiscountLabel);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  if (plans.length <= 1) return null;

  return (
    <div className={styles.wrapper} ref={ref}>
      <button
        className={`${styles.trigger} ${open ? styles.triggerOpen : ""}`}
        onClick={() => setOpen(v => !v)}
      >
        <span className={styles.label}>{selected?.name}</span>
        <div className={styles.rightGroup}>
          {maxDisc > 0 && <span className={styles.badge}>Upto {maxDisc}% OFF</span>}
          <svg className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`} width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M4 6l4 4 4-4" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </button>
      {open && (
        <div className={styles.list}>
          {plans.map(p => {
            const isSelected = p.id === selectedPlanId;
            const pMax = maxDisplayDiscount(p.schedules, productPrice, compareAtPrice, useCompareAtPriceForDiscountLabel);
            return (
              <div
                key={p.id}
                className={`${styles.item} ${isSelected ? styles.itemSelected : ""}`}
                onClick={() => { onSelect(p.id); setOpen(false); }}
              >
                <div className={styles.itemLeft}>
                  <div className={`${styles.radio} ${isSelected ? styles.radioChecked : ""}`} />
                  <span className={`${styles.itemName} ${isSelected ? styles.itemNameSelected : ""}`}>{p.name}</span>
                </div>
                {pMax > 0 && <span className={styles.itemDiscount}>Upto {pMax}% OFF</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
