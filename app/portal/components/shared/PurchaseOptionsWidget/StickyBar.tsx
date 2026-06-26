import { useState } from "react";
import styles from "./StickyBar.module.css";

interface BreakdownRow {
  l: string;
  v: string;
  bold?: boolean;
  strike?: boolean;
  green?: boolean;
  amber?: boolean;
  red?: boolean;
  divider?: boolean;
  multiplier?: boolean;
}

export interface StickyBarConfig {
  label: string;
  line: string;
  amount: string;
  breakdown: BreakdownRow[] | null;
  active: boolean;
  isBundle?: boolean;
}

interface Props {
  config: StickyBarConfig;
  onCta: () => void;
}

export default function StickyBar({ config, onCta }: Props) {
  const [open, setOpen] = useState(false);
  const { label, line, amount, breakdown, active, isBundle } = config;

  return (
    <div className={styles.container}>
      {open && breakdown && (
        <div className={styles.breakdown}>
          {breakdown.map((row, i) => {
            if (row.divider) return <div key={i} className={styles.divider} />;
            if (row.multiplier) return <div key={i} className={styles.multiplier}>{row.l}</div>;
            return (
              <div key={i} className={`${styles.breakdownRow} ${row.bold ? styles.breakdownRowBold : ""}`}>
                <span className={row.bold ? styles.rowLabelBold : styles.rowLabel}>{row.l}</span>
                <span className={`${styles.rowValue} ${row.bold ? styles.rowValueBold : ""} ${row.strike ? styles.rowValueStrike : ""} ${row.green ? styles.rowValueGreen : ""} ${row.amber ? styles.rowValueAmber : ""} ${row.red ? styles.rowValueRed : ""}`}>
                  {row.v}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <div className={styles.bar}>
        {amount ? (
          <button
            className={`${styles.amountBtn} ${!breakdown ? styles.amountBtnDefault : ""}`}
            onClick={() => breakdown && setOpen(v => !v)}
          >
            <div className={styles.sublabel}>{line}</div>
            <div className={styles.amountRow}>
              <span className={styles.amount}>{amount}</span>
              {breakdown && <span className={styles.chevron}>{open ? "▼" : "▲"}</span>}
            </div>
          </button>
        ) : (
          <div className={styles.info}>{line}</div>
        )}
        <button
          className={`${styles.cta} ${active ? (isBundle ? styles.ctaBundle : styles.ctaActive) : styles.ctaDisabled}`}
          onClick={() => active && onCta()}
        >
          {label}
        </button>
      </div>
    </div>
  );
}
