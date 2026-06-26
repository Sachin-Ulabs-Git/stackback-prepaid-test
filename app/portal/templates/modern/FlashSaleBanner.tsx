import { useEffect, useMemo, useState } from "react";
import { Flame, ArrowRight } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import styles from "./FlashSaleBanner.module.css";

interface Window {
  label?: string;
  date?: string;
  window_start: number;
  window_end: number;
  bundle_code?: number;
}

function pad(n: number) {
  return n.toString().padStart(2, "0");
}

/**
 * Shop-tab flash-sale banner. Merchant's uploaded desktop/mobile banner image
 * fills the card; a left-weighted orange gradient sits on top so the LIVE
 * pill, countdown, title, subtitle, and CTA chip all read cleanly while the
 * image peeks through on the right.
 *
 * Countdown target: the end of the currently-active window, or the start of
 * the next upcoming window if no window is live. Hidden entirely once all
 * windows have ended.
 */
export default function FlashSaleBanner() {
  const portal = usePortal();
  const banner = portal.flashSaleBanner;
  const windows = useMemo<Window[]>(
    () => (Array.isArray(portal.flashSaleWindows) ? portal.flashSaleWindows : []),
    [portal.flashSaleWindows],
  );
  const handle = portal.flashSaleHandle;

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const countdown = useMemo(() => {
    if (windows.length === 0) return null;
    const active = windows.find((w) => now >= w.window_start && now < w.window_end);
    if (active) return { target: active.window_end, label: "Ends in" };
    const upcoming = windows
      .filter((w) => w.window_start > now)
      .sort((a, b) => a.window_start - b.window_start)[0];
    if (upcoming) return { target: upcoming.window_start, label: "Starts in" };
    return null;
  }, [windows, now]);

  if (!banner) return null;

  const ctaHref = banner.ctaLink?.trim()
    ? banner.ctaLink
    : handle
      ? `/apps/stackback-portal/lp/flash-sale/${handle}`
      : null;
  const ctaText = banner.ctaText?.trim() || "Shop Flash Sale";

  const desktopImage = banner.desktopImage || "";
  const mobileImage = banner.mobileImage || desktopImage;

  const remaining = countdown ? Math.max(0, Math.floor((countdown.target - now) / 1000)) : 0;
  const days = Math.floor(remaining / 86400);
  const hours = Math.floor((remaining % 86400) / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const seconds = remaining % 60;

  return (
    <a
      className={styles.banner}
      href={ctaHref || "#"}
      onClick={(e) => {
        if (!ctaHref) e.preventDefault();
      }}
    >
      {/* Image layer — desktop/mobile swap via CSS; falls back gracefully to
          the gradient overlay only when no image is set. */}
      {desktopImage ? (
        <div
          className={styles.desktopImg}
          style={{ backgroundImage: `url(${desktopImage})` }}
          aria-hidden="true"
        />
      ) : null}
      {mobileImage ? (
        <div
          className={styles.mobileImg}
          style={{ backgroundImage: `url(${mobileImage})` }}
          aria-hidden="true"
        />
      ) : null}

      <div className={styles.inner}>
        <div className={styles.topRow}>
          <div className={styles.leftStatus}>
            <span className={styles.livePill}>
              <Flame size={10} />
              <span>LIVE</span>
            </span>
            {countdown ? (
              <span className={styles.endsInText}>
                {countdown.label} {days}d {pad(hours)}h {pad(minutes)}m
              </span>
            ) : null}
          </div>
          {countdown ? (
            <div className={styles.tiles}>
              <Tile value={pad(days)} label="Days" />
              <Tile value={pad(hours)} label="Hrs" />
              <Tile value={pad(minutes)} label="Min" />
              <Tile value={pad(seconds)} label="Sec" />
            </div>
          ) : null}
        </div>
        {banner.title ? <h3 className={styles.title}>{banner.title}</h3> : null}
        {banner.subtitle ? <p className={styles.subtitle}>{banner.subtitle}</p> : null}
        {ctaHref ? (
          <span className={styles.ctaChip}>
            {ctaText} <ArrowRight size={12} />
          </span>
        ) : null}
      </div>
    </a>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className={styles.tile}>
      <span className={styles.tileValue}>{value}</span>
      <span className={styles.tileLabel}>{label}</span>
    </div>
  );
}
