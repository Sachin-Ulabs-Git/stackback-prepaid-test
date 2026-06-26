import { useMemo } from "react";
import Timer from "./Timer";
import styles from "./FlashSalePage.module.css";

type LockedDayProps = {
  state: "upcoming" | "ended";
  label: string;
  date: string;
  windowStart: number;
  windowEnd: number;
  now: number;
  bundle: any | null;
};

function teaserProducts(bundle: any | null): Array<{ id: string; image: string | null }> {
  if (!bundle) return [];
  const variants: any[] = Array.isArray(bundle.variants) ? bundle.variants : [];
  const seen = new Set<string>();
  const out: Array<{ id: string; image: string | null }> = [];
  for (const v of variants) {
    const pid = String(v?.product?.id ?? "");
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    const img = v?.product?.image || v?.image || null;
    out.push({ id: pid, image: img });
    if (out.length >= 6) break;
  }
  return out;
}

function teaserCopyFromBundle(bundle: any | null): React.ReactNode {
  if (!bundle) return null;
  const cfg = bundle.bundleConfig ?? {};
  const type = cfg.pricing_type;
  if (type === "percentage_off") {
    const v = cfg.percentage_off ?? 0;
    return (
      <>
        <strong>{v}% off</strong> everything
      </>
    );
  }
  if (type === "static") {
    const min = cfg.min_products ?? 0;
    const price = cfg.static_price ?? 0;
    return (
      <>
        Any {min} items for <strong>₹{price}</strong>
      </>
    );
  }
  if (type === "tiered") {
    const tiers = Array.isArray(cfg.tiers) ? cfg.tiers : [];
    const top = tiers[tiers.length - 1]?.discount_value ?? 0;
    return (
      <>
        Up to <strong>{top}% off</strong> — add more, save more
      </>
    );
  }
  if (type === "buy_x_get_y") return <>Free gifts inside</>;
  return null;
}

export default function LockedDay({ state, label, date, windowStart, windowEnd, now, bundle }: LockedDayProps) {
  const teasers = useMemo(() => teaserProducts(bundle), [bundle]);
  const teaserCopy = useMemo(() => teaserCopyFromBundle(bundle), [bundle]);
  const isUpcoming = state === "upcoming";

  return (
    <div className={styles.lockedShell}>
      <div className={styles.locked}>
        <div className={styles.teaserGrid} aria-hidden="true">
          {teasers.map((p, i) => (
            <div key={i} className={styles.teaserCard}>
              <div className={styles.teaserImgWrap}>
                {p.image ? (
                  <img src={p.image} alt="" className={styles.teaserImg} />
                ) : (
                  <div className={styles.teaserPlaceholder} />
                )}
              </div>
              <div className={styles.teaserBody}>
                <div className={styles.teaserLine} style={{ width: "75%" }} />
                <div className={styles.teaserLine} style={{ width: "40%" }} />
              </div>
            </div>
          ))}
          {teasers.length === 0 && (
            <>
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className={styles.teaserCard}>
                  <div className={styles.teaserImgWrap}>
                    <div className={styles.teaserPlaceholder} />
                  </div>
                  <div className={styles.teaserBody}>
                    <div className={styles.teaserLine} style={{ width: "75%" }} />
                    <div className={styles.teaserLine} style={{ width: "40%" }} />
                  </div>
                </div>
              ))}
            </>
          )}
        </div>

        <div className={styles.frost} />

        <div className={styles.timerCard}>
          <div className={styles.timerCardBody}>
            <span className={styles.dayPill}>⚡ {label || (isUpcoming ? "Upcoming" : "Ended")}</span>
            <div className={styles.timerCardHeading}>{isUpcoming ? "Opens in" : "Window ended"}</div>
            {date ? <div className={styles.timerCardDate}>{date}</div> : null}
            {isUpcoming && (
              <Timer targetMs={windowStart} now={now} size="lg" />
            )}
            {!isUpcoming && (
              <div className={styles.timerCardEndedMeta}>
                Closed {new Date(windowEnd).toLocaleString()}
              </div>
            )}
            {isUpcoming && teaserCopy && (
              <div className={styles.timerCardTeaser}>{teaserCopy}</div>
            )}
          </div>
        </div>
      </div>

      <aside className={styles.lockedPanel}>
        <div className={styles.lockedPanelIcon}>🔒</div>
        <div className={styles.lockedPanelHeading}>{label || (isUpcoming ? "Upcoming" : "Ended")} is locked</div>
        <div className={styles.lockedPanelSub}>
          {isUpcoming
            ? <>{teaserCopy ?? "Opens soon — check back when the timer runs out."}</>
            : "This window has closed."}
        </div>
      </aside>
    </div>
  );
}
