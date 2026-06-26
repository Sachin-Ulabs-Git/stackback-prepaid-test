import { useRef, useState, useCallback, useEffect } from "react";
import { formatDateShort } from "~/portal/utils/format";
import styles from "./DeliveryTimeline.module.css";

interface TimelineNode {
  deliveryNumber: number;
  datetime: string;
  status: number; // 0=upcoming, 1=completed
  freebieCount: number;
  timelineIndex: number;
}

interface DeliveryTimelineProps {
  nodes: TimelineNode[];
  activeIndex: number | null;
  onNodeClick: (timelineIndex: number) => void;
}

/* ---------- inline SVG icons ---------- */

function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function ClockIcon({ color = "#ffffff" }: { color?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

function ChevronLeftIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 6 15 12 9 18" />
    </svg>
  );
}

function GiftIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#15803d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 12 20 22 4 22 4 12" />
      <rect x="2" y="7" width="20" height="5" />
      <line x1="12" y1="22" x2="12" y2="7" />
      <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
      <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
    </svg>
  );
}

/* ---------- helpers ---------- */

/** Determine visual status: "completed" | "inProgress" | "scheduled" */
function getNodeVisual(node: TimelineNode, firstUpcomingIdx: number): "completed" | "inProgress" | "scheduled" {
  if (node.status === 1) return "completed";
  if (node.timelineIndex === firstUpcomingIdx) return "inProgress";
  return "scheduled";
}

/* ---------- component ---------- */

export default function DeliveryTimeline({ nodes, activeIndex, onNodeClick }: DeliveryTimelineProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  // Find first upcoming node index (for "in progress" ring)
  const firstUpcomingIdx = nodes.find((n) => n.status === 0)?.timelineIndex ?? -1;

  // Progress line width
  const lastCompletedNodeOrder = nodes.reduce<number>((acc, n, i) => (n.status === 1 ? i : acc), -1);
  const progressPct =
    lastCompletedNodeOrder >= 0 ? ((lastCompletedNodeOrder + 0.5) / nodes.length) * 100 : 0;

  // Inner track min-width
  const trackMinWidth = Math.max(nodes.length * 110, 500);

  /* scroll detection */
  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 1);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollState();
    el.addEventListener("scroll", updateScrollState, { passive: true });
    const ro = new ResizeObserver(updateScrollState);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", updateScrollState);
      ro.disconnect();
    };
  }, [updateScrollState, nodes.length]);

  const scroll = useCallback((direction: "left" | "right") => {
    scrollRef.current?.scrollBy({ left: direction === "left" ? -200 : 200, behavior: "smooth" });
  }, []);

  return (
    <div className={styles.wrapper}>
      {/* top bar */}
      <div className={styles.topBar}>
        <div className={styles.scrollButtons}>
          <button
            className={`${styles.scrollBtn} ${!canScrollLeft ? styles.scrollBtnDisabled : ""}`}
            onClick={() => scroll("left")}
            aria-label="Scroll left"
          >
            <ChevronLeftIcon />
          </button>
          <button
            className={`${styles.scrollBtn} ${!canScrollRight ? styles.scrollBtnDisabled : ""}`}
            onClick={() => scroll("right")}
            aria-label="Scroll right"
          >
            <ChevronRightIcon />
          </button>
        </div>

        <div className={styles.legend}>
          <span className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.legendDotCompleted}`} />
            Delivered
          </span>
          <span className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.legendDotInProgress}`} />
            In Progress
          </span>
          <span className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.legendDotScheduled}`} />
            Scheduled
          </span>
        </div>
      </div>

      {/* scrollable area */}
      <div className={styles.scrollContainer} ref={scrollRef}>
        <div className={styles.track} style={{ minWidth: trackMinWidth }}>
          {/* background line */}
          <div className={styles.lineBg} />
          {/* progress line */}
          {progressPct > 0 && (
            <div className={styles.lineProgress} style={{ width: `${progressPct * 0.84}%` }} />
          )}

          {nodes.map((node) => {
            const visual = getNodeVisual(node, firstUpcomingIdx);
            const isActive = activeIndex === node.timelineIndex;

            const circleClass = [
              styles.circle,
              visual === "completed" ? styles.circleCompleted : "",
              visual === "inProgress" ? styles.circleInProgress : "",
              visual === "scheduled" ? styles.circleScheduled : "",
            ]
              .filter(Boolean)
              .join(" ");

            const statusClass = [
              styles.statusLabel,
              visual === "completed" ? styles.statusCompleted : "",
              visual === "inProgress" ? styles.statusInProgress : "",
              visual === "scheduled" ? styles.statusScheduled : "",
            ]
              .filter(Boolean)
              .join(" ");

            const statusText =
              visual === "completed" ? "Delivered" : visual === "inProgress" ? "In Progress" : "Scheduled";

            return (
              <div
                key={node.timelineIndex}
                className={`${styles.node} ${isActive ? styles.nodeActive : ""}`}
                onClick={() => onNodeClick(node.timelineIndex)}
              >
                <div className={circleClass}>
                  {visual === "completed" && <CheckIcon />}
                  {visual === "inProgress" && <ClockIcon />}
                  {visual === "scheduled" && <ClockIcon color="#64748b" />}
                </div>

                <span className={statusClass}>{statusText}</span>
                <span className={styles.deliveryLabel}>#{node.deliveryNumber} DELIVERY</span>
                <span className={styles.dateLabel}>{formatDateShort(node.datetime)}</span>

                {node.freebieCount > 0 ? (
                  <span className={styles.freebieBadge}>
                    <GiftIcon />
                    {node.freebieCount}x Freebies
                  </span>
                ) : (
                  <span className={styles.noFreebies}>No freebies</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
