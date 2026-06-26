import { useRef, useEffect } from "react";
import styles from "./TierProgress.module.css";

interface Tier {
  min: number;
  discount: number;
}

interface ConfettiHandle {
  ref: React.RefObject<HTMLCanvasElement>;
  fire: () => void;
}

interface Props {
  tiers: Tier[];
  totalQty: number;
  compact?: boolean;
  confettiRef?: ConfettiHandle;
}

function pluralise(n: number, w: string) {
  return `${n} ${w}${n !== 1 ? "s" : ""}`;
}

export function useConfetti(): ConfettiHandle & { reset: () => void } {
  const ref = useRef<HTMLCanvasElement>(null);
  const firedRef = useRef(false);

  const fire = () => {
    if (firedRef.current) return;
    firedRef.current = true;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * 2;
    canvas.height = rect.height * 2;
    ctx.scale(2, 2);
    const W = rect.width, H = rect.height;

    const colors = ["#16a34a", "#22c55e", "#fbbf24", "#f97316", "#8b5cf6", "#ec4899", "#06b6d4"];
    const pieces = Array.from({ length: 40 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * W * 0.3,
      y: H / 2,
      vx: (Math.random() - 0.5) * 8,
      vy: -(Math.random() * 6 + 3),
      r: Math.random() * 3 + 2,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * 360,
      vr: (Math.random() - 0.5) * 12,
      shape: Math.random() > 0.5 ? "circle" : "rect" as "circle" | "rect",
      life: 1,
    }));

    let frame: number;
    const animate = () => {
      ctx.clearRect(0, 0, W, H);
      let alive = false;
      pieces.forEach(p => {
        if (p.life <= 0) return;
        alive = true;
        p.x += p.vx;
        p.vy += 0.18;
        p.y += p.vy;
        p.rot += p.vr;
        p.life -= 0.015;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rot * Math.PI) / 180);
        ctx.fillStyle = p.color;
        if (p.shape === "circle") {
          ctx.beginPath();
          ctx.arc(0, 0, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
        }
        ctx.restore();
      });
      ctx.globalAlpha = 1;
      if (alive) frame = requestAnimationFrame(animate);
      else ctx.clearRect(0, 0, W, H);
    };
    frame = requestAnimationFrame(animate);
  };

  const reset = () => { firedRef.current = false; };
  return { ref, fire, reset };
}

export default function TierProgress({ tiers, totalQty, compact = false, confettiRef }: Props) {
  if (!tiers || tiers.length === 0) return null;

  const maxTier = tiers[tiers.length - 1];
  const tier = [...tiers].reverse().find(t => totalQty >= t.min) || null;
  const nextTier = tiers.find(t => totalQty < t.min) || null;
  const isMaxed = totalQty >= maxTier.min;

  // Fire confetti when max tier reached
  const prevMax = useRef(false);
  useEffect(() => {
    if (isMaxed && !prevMax.current && confettiRef?.fire) confettiRef.fire();
    prevMax.current = isMaxed;
  }, [isMaxed, confettiRef]);

  const statusText = (() => {
    if (isMaxed) return <><strong>{maxTier.discount}% off</strong> applied</>;
    if (tier && nextTier) return <><strong>{tier.discount}% off</strong> · add {pluralise(nextTier.min - totalQty, "more")} for {nextTier.discount}%</>;
    if (tier) return <><strong>{tier.discount}% off</strong> applied</>;
    return <>Add {pluralise(tiers[0].min - totalQty, "item")} to unlock {tiers[0].discount}% off</>;
  })();

  // ── Compact (mobile strip) ──
  if (compact) {
    return (
      <div className={`${styles.container} ${styles.compact} ${tier ? styles.active : ""}`}>
        <div className={styles.statusRow}>
          <div className={`${styles.statusText} ${tier ? styles.statusActive : ""}`}>
            {isMaxed && "🎉 "}{statusText}
          </div>
        </div>
        <div className={styles.segmentedBar}>
          {tiers.map((t, idx) => {
            const prevMin = idx === 0 ? 0 : tiers[idx - 1].min;
            const segmentFill = Math.max(0, Math.min(1, (totalQty - prevMin) / (t.min - prevMin)));
            const reached = totalQty >= t.min;
            return (
              <div key={t.min} className={styles.segment} style={{ flex: t.min - prevMin }}>
                <div className={styles.segmentTrack}>
                  <div
                    className={`${styles.segmentFill} ${reached ? styles.fillReached : segmentFill > 0 ? styles.fillPartial : ""}`}
                    style={{ width: `${segmentFill * 100}%` }}
                  />
                </div>
                <div className={`${styles.segmentLabel} ${reached ? styles.labelReached : ""}`}>
                  {t.min} items · {t.discount}%
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── Full (sidebar / above grid) ──
  return (
    <div className={`${styles.container} ${styles.full} ${tier ? styles.active : ""}`}>
      {confettiRef?.ref && (
        <canvas ref={confettiRef.ref} className={styles.confettiCanvas} />
      )}
      <div className={styles.inner}>
        <div className={styles.statusRow}>
          <div className={`${styles.statusText} ${tier ? styles.statusActive : ""}`}>
            {isMaxed && "🎉 "}{statusText}
          </div>
          <div className={styles.itemCount}>{totalQty} item{totalQty !== 1 ? "s" : ""}</div>
        </div>

        {/* Segmented bar with milestone dots */}
        <div className={styles.barRow}>
          {tiers.map((t, idx) => {
            const prevMin = idx === 0 ? 0 : tiers[idx - 1].min;
            const segmentFill = Math.max(0, Math.min(1, (totalQty - prevMin) / (t.min - prevMin)));
            const reached = totalQty >= t.min;
            return (
              <div key={t.min} className={styles.barSegment} style={{ flex: t.min - prevMin }}>
                <div className={`${styles.barTrack} ${idx === 0 ? styles.barFirst : ""} ${idx === tiers.length - 1 ? styles.barLast : ""}`}>
                  <div
                    className={`${styles.barFill} ${reached ? styles.barFillReached : segmentFill > 0 ? styles.barFillPartial : ""}`}
                    style={{ width: `${segmentFill * 100}%` }}
                  />
                </div>
                <div className={`${styles.milestone} ${reached ? styles.milestoneReached : ""}`}>
                  {reached
                    ? <span className={styles.milestoneCheck}>✓</span>
                    : <span className={styles.milestoneNum}>{t.min}</span>
                  }
                </div>
              </div>
            );
          })}
        </div>

        {/* Tier labels */}
        <div className={styles.tierLabels}>
          {tiers.map((t, idx) => {
            const prevMin = idx === 0 ? 0 : tiers[idx - 1].min;
            const reached = totalQty >= t.min;
            return (
              <div key={t.min} className={styles.tierLabel} style={{ flex: t.min - prevMin }}>
                <div className={`${styles.tierDiscount} ${reached ? styles.tierReached : ""}`}>
                  {t.discount}% off
                </div>
                <div className={styles.tierItems}>{t.min}+ items</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
