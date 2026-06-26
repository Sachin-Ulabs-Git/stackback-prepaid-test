import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import BreakdownRows, { type BreakdownRow } from "./BreakdownRows";
import styles from "./PricingSummary.module.css";

interface Props {
  breakdown: BreakdownRow[] | null;
  ctaLabel: string;
  ctaActive: boolean;
  onCta: () => void;
  isLoading?: boolean;
}

export default function PricingSummary({ breakdown, ctaLabel, ctaActive, onCta, isLoading }: Props) {
  const portal = usePortal();
  const ctaButtonStyle = portal.landing?.settings?.components?.ctaButton ?? "solid";
  const [expanded, setExpanded] = useState(true);
  return (
    <div className={styles.wrap}>
      {breakdown && (
        <>
          <button
            type="button"
            className={styles.toggleRow}
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            <span className={styles.toggleLabel}>Price details</span>
            <ChevronDown
              size={16}
              className={`${styles.toggleChevron} ${expanded ? styles.toggleChevronOpen : ""}`}
            />
          </button>
          {expanded && (
            <div className={styles.breakdownWrap}>
              <BreakdownRows rows={breakdown} />
            </div>
          )}
        </>
      )}
      <div className={breakdown ? styles.ctaWrap : styles.ctaWrapOnly}>
        <button
          className={`${styles.cta} ${ctaActive ? styles.ctaActive : ""} ${ctaButtonStyle === "outline" ? styles.ctaOutline : ""}`}
          onClick={() => ctaActive && onCta()}
          disabled={!ctaActive || isLoading}
        >
          {isLoading ? "Adding..." : ctaLabel}
        </button>
      </div>
    </div>
  );
}
