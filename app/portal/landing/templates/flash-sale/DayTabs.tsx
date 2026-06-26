import { useEffect, useRef } from "react";
import { Check, Lock } from "lucide-react";
import styles from "./FlashSalePage.module.css";

export type WindowState = "live" | "upcoming" | "ended";

export interface DayTab {
  label: string;
  date: string;
  state: WindowState;
}

type DayTabsProps = {
  tabs: DayTab[];
  selectedIdx: number;
  onSelect: (idx: number) => void;
};

export default function DayTabs({ tabs, selectedIdx, onSelect }: DayTabsProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current?.querySelector<HTMLElement>("[data-active='true']");
    el?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
  }, [selectedIdx]);

  if (tabs.length === 0) return null;

  return (
    <div ref={containerRef} className={styles.tabs} role="tablist">
      {tabs.map((t, i) => {
        const isSelected = i === selectedIdx;
        const cls = [
          styles.tab,
          isSelected ? styles.tabSelected : "",
          t.state === "live" ? styles.tabLive : "",
          t.state === "upcoming" ? styles.tabUpcoming : "",
          t.state === "ended" ? styles.tabEnded : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={isSelected}
            data-active={isSelected}
            className={cls}
            onClick={() => onSelect(i)}
          >
            {t.state === "live" && <span className={styles.liveDot} aria-hidden="true" />}
            {t.state === "upcoming" && <Lock size={11} aria-hidden="true" />}
            {t.state === "ended" && <Check size={12} aria-hidden="true" />}
            <span className={styles.tabLabel}>{t.label || `Day ${i + 1}`}</span>
            {t.date ? <span className={styles.tabDate}>· {t.date}</span> : null}
            {t.state === "live" && <span className={styles.liveBadge}>LIVE</span>}
          </button>
        );
      })}
    </div>
  );
}
