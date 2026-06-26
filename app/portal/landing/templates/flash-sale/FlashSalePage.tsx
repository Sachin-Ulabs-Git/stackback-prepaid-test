import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { PortalLandingBundleOverride, usePortal } from "~/portal/context/PortalContext";
import { buildLandingCSSVars } from "~/portal/landing/utils/landing-theme";
import BundleBuilderContent, {
  type BundleBuilderContentHandle,
  type BundleBuilderInteractionState,
} from "~/portal/landing/templates/bundle-builder/BundleBuilderContent";
import DayTabs, { type DayTab, type WindowState } from "./DayTabs";
import Timer from "./Timer";
import LockedDay from "./LockedDay";
import SubscribeNudgePill from "./SubscribeNudgePill";
import styles from "./FlashSalePage.module.css";

function resolveWindowState(start: number, end: number, now: number): WindowState {
  if (now < start) return "upcoming";
  if (now >= end) return "ended";
  return "live";
}

type SaleDisplay =
  | { state: "live"; label: string; target: number }
  | { state: "gap"; label: string; target: number }
  | { state: "ended"; label: "Sale has ended"; target: null }
  | { state: "idle"; label: ""; target: null };

function resolveSaleDisplay(
  windows: ReadonlyArray<{ window_start: number; window_end: number; label?: string }>,
  now: number,
): SaleDisplay {
  if (windows.length === 0) return { state: "idle", label: "", target: null };
  const live = windows.find((w) => now >= w.window_start && now < w.window_end);
  if (live) return { state: "live", label: "Closes in", target: live.window_end };
  const next = [...windows]
    .filter((w) => w.window_start > now)
    .sort((a, b) => a.window_start - b.window_start)[0];
  if (next) {
    const label = next.label ? `${next.label} opens in` : "Next window in";
    return { state: "gap", label, target: next.window_start };
  }
  return { state: "ended", label: "Sale has ended", target: null };
}

// Flash-sale landing page root. Reads the pre-resolved per-window bundle data
// from `portal.landing.flashSale`, picks the active window by current time,
// and renders the bundle configurator inside a portal-context override so
// the existing `useBundleData()` hook reads the window's bundle without
// needing a signature change.
export default function FlashSalePage() {
  const portal = usePortal();
  const settings = portal.landing?.settings ?? {};
  const themeVars = buildLandingCSSVars(portal.widgetConfig?.theme, settings?.alerts);
  const flashSale = portal.landing?.flashSale ?? null;
  const windows = useMemo(() => flashSale?.windows ?? [], [flashSale]);

  // Tick every second so active window + countdown stay live.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const activeIdx = useMemo(() => {
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      if (now >= w.window_start && now < w.window_end) return i;
    }
    return -1;
  }, [windows, now]);

  // Auto-follow the active window unless the user has explicitly picked a tab.
  const userOverrodeRef = useRef(false);
  const [selectedIdx, setSelectedIdx] = useState(() => (activeIdx >= 0 ? activeIdx : 0));
  useEffect(() => {
    if (!userOverrodeRef.current && activeIdx >= 0) {
      setSelectedIdx(activeIdx);
    }
  }, [activeIdx]);

  const handleSelect = useCallback((idx: number) => {
    userOverrodeRef.current = true;
    setSelectedIdx(idx);
  }, []);

  const tabs: DayTab[] = useMemo(
    () =>
      windows.map((w) => ({
        label: w.label || "",
        date: w.date || "",
        state: resolveWindowState(w.window_start, w.window_end, now),
      })),
    [windows, now],
  );

  const selected = windows[selectedIdx];
  const selectedState: WindowState | null = selected
    ? resolveWindowState(selected.window_start, selected.window_end, now)
    : null;

  // Measure header offset so BundleBuilderContent's sidebar fills the remaining viewport.
  useEffect(() => {
    const el = document.querySelector("[data-bundle-page]") as HTMLElement | null;
    if (el) {
      const top = el.getBoundingClientRect().top;
      el.style.setProperty("--header-h", `${top}px`);
    }
  }, [selectedIdx, selectedState]);

  const heroName = flashSale?.hero?.name ?? "Flash Sale";
  const heroSub = flashSale?.hero?.subheadline ?? "";

  const saleDisplay = useMemo(() => resolveSaleDisplay(windows, now), [windows, now]);

  // ── Nudge + interaction plumbing ──
  const contentRef = useRef<BundleBuilderContentHandle>(null);
  const [interaction, setInteraction] = useState<BundleBuilderInteractionState>({
    totalQty: 0,
    bundleMode: "onetime",
    hasSubscription: false,
  });
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  useEffect(() => {
    setNudgeDismissed(false);
  }, [selectedIdx]);

  const nudgeVisible =
    selectedState === "live" &&
    interaction.totalQty > 0 &&
    interaction.hasSubscription &&
    interaction.bundleMode !== "subscribe" &&
    !nudgeDismissed;

  const handleNudgeAccept = useCallback(() => {
    contentRef.current?.setSubscribeMode();
    setNudgeDismissed(true);
    setTimeout(() => contentRef.current?.scrollPlanIntoView(), 80);
  }, []);

  const maxSubDisc = useMemo(() => {
    const opts: any[] = selected?.bundle?.options ?? [];
    if (!opts.length) return 0;
    return Math.max(0, ...opts.map((o: any) => Number(o?.discount?.value ?? 0)));
  }, [selected]);

  const nudgeSlot = nudgeVisible ? (
    <SubscribeNudgePill
      visible={nudgeVisible}
      maxDiscount={maxSubDisc}
      onAccept={handleNudgeAccept}
      onDismiss={() => setNudgeDismissed(true)}
    />
  ) : null;

  return (
    <div className={styles.page} data-bundle-page style={themeVars as React.CSSProperties}>
      <div className={styles.accentBar} />

      <a href="/apps/stackback-portal" className={styles.backLink}>
        <ChevronLeft size={14} />
        <span>Back to dashboard</span>
      </a>

      <header className={styles.hero}>
        <div className={styles.heroRow}>
          <div className={styles.heroLeft}>
            <span className={styles.flashPill}>⚡ Flash Sale</span>
            <h1 className={styles.heroTitle}>{heroName}</h1>
            {heroSub ? <p className={styles.heroSub}>{heroSub}</p> : null}
          </div>
          {saleDisplay.state !== "idle" && (
            <div className={styles.heroRight}>
              <div className={styles.heroCountdownLabel}>{saleDisplay.label}</div>
              {saleDisplay.target ? (
                <Timer targetMs={saleDisplay.target} now={now} size="md" />
              ) : null}
            </div>
          )}
        </div>

        <DayTabs tabs={tabs} selectedIdx={selectedIdx} onSelect={handleSelect} />
      </header>

      {windows.length === 0 && (
        <div className={styles.empty}>No flash-sale windows configured.</div>
      )}

      {selected && selectedState === "live" && selected.bundle ? (
        <PortalLandingBundleOverride key={selectedIdx} bundle={selected.bundle}>
          <BundleBuilderContent
            ref={contentRef}
            variant="flash"
            onStateChange={setInteraction}
            mobileBarAbove={nudgeSlot}
          />
        </PortalLandingBundleOverride>
      ) : selected && selectedState ? (
        <LockedDay
          state={selectedState as "upcoming" | "ended"}
          label={selected.label || `Day ${selectedIdx + 1}`}
          date={selected.date || ""}
          windowStart={selected.window_start}
          windowEnd={selected.window_end}
          now={now}
          bundle={selected.bundle}
        />
      ) : null}
    </div>
  );
}
