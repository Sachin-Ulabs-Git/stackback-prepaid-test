import styles from "./BreakdownRows.module.css";

export interface BreakdownRow {
  l?: string;
  v?: string;
  bold?: boolean;
  strike?: boolean;
  green?: boolean;
  amber?: boolean;
  red?: boolean;
  divider?: boolean;
  multiplier?: boolean;
}

interface Props {
  rows: BreakdownRow[] | null;
}

export default function BreakdownRows({ rows }: Props) {
  if (!rows || rows.length === 0) return null;
  return (
    <>
      {rows.map((row, i) => {
        if (row.divider) return <div key={i} className={styles.divider} />;
        if (row.multiplier) return <div key={i} className={styles.multiplier}>{row.l}</div>;
        return (
          <div key={i} className={`${styles.row} ${row.bold ? styles.bold : ""}`}>
            <span className={row.bold ? styles.labelBold : styles.label}>{row.l}</span>
            <span className={`${row.bold ? styles.valueBold : styles.value} ${row.strike ? styles.strike : ""} ${row.green ? styles.green : ""} ${row.amber ? styles.amber : ""} ${row.red ? styles.red : ""}`}>
              {row.v}
            </span>
          </div>
        );
      })}
    </>
  );
}
