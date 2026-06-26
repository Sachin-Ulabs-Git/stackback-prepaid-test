import { useEffect, useMemo, useState } from "react";
import styles from "./FlashSalePage.module.css";

type TimerProps = {
  targetMs: number;
  now?: number;
  label?: string;
  size?: "sm" | "md" | "lg";
};

function segment(totalSec: number) {
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return { d, h, m, s };
}

function pad(n: number) {
  return n.toString().padStart(2, "0");
}

export default function Timer({ targetMs, now: nowProp, label, size = "md" }: TimerProps) {
  const [localNow, setLocalNow] = useState(() => Date.now());

  useEffect(() => {
    if (nowProp !== undefined) return;
    const id = setInterval(() => setLocalNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [nowProp]);

  const now = nowProp ?? localNow;
  const remaining = Math.max(0, Math.floor((targetMs - now) / 1000));
  const { d, h, m, s } = useMemo(() => segment(remaining), [remaining]);
  const showDays = d > 0;

  const sizeClass =
    size === "sm" ? styles.timerSm : size === "lg" ? styles.timerLg : styles.timerMd;

  return (
    <div className={`${styles.timer} ${sizeClass}`}>
      {label ? <span className={styles.timerLabel}>{label}</span> : null}
      <div className={styles.timerTiles}>
        {showDays && (
          <>
            <div className={styles.timerTile}>
              <span className={styles.timerValue}>{d}</span>
              <span className={styles.timerUnit}>d</span>
            </div>
            <span className={styles.timerColon}>:</span>
          </>
        )}
        <div className={styles.timerTile}>
          <span className={styles.timerValue}>{pad(h)}</span>
          <span className={styles.timerUnit}>h</span>
        </div>
        <span className={styles.timerColon}>:</span>
        <div className={styles.timerTile}>
          <span className={styles.timerValue}>{pad(m)}</span>
          <span className={styles.timerUnit}>m</span>
        </div>
        <span className={styles.timerColon}>:</span>
        <div className={styles.timerTile}>
          <span className={styles.timerValue}>{pad(s)}</span>
          <span className={styles.timerUnit}>s</span>
        </div>
      </div>
    </div>
  );
}
