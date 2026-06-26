import { useState } from "react";

// ─── shadcn CSS variable tokens (Lyra · Stone · Lime · Radius-None · Inter) ──
const BG       = "#ffffff";
const FG       = "#1c1917";
const PRI      = "#3f6212";  // dark olive — completed state
const MUTED    = "#f5f5f4";
const MUTED_FG = "#78716c";
const BORDER   = "#e7e5e4";

// Status-specific colors
const SUCCESS     = "#16a34a";  // completed green
const SUCCESS_BG  = "#f0fdf4";
const PROC        = "#2563eb";  // processing blue
const PROC_BG     = "#eff6ff";
const HOLD        = "#ea580c";  // on hold orange
const HOLD_BG     = "#fff7ed";
const HOLD_BDR    = "#fed7aa";

const R = 0;

// ─── Icons ────────────────────────────────────────────────────────────────────
const IconCheck = ({ size = 18, color = "#fff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);
const IconClock = ({ size = 18, color = "#fff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
);
const IconAlert = ({ size = 18, color = "#fff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);
const IconArrowRight = ({ size = 12, color = MUTED_FG }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ display: "inline-block", verticalAlign: "middle", marginLeft: 4 }}>
    <line x1="5" y1="12" x2="19" y2="12" />
    <polyline points="12 5 19 12 12 19" />
  </svg>
);

// ─── State config ─────────────────────────────────────────────────────────────
const STATE_CFG = {
  completed:  { label: "Completed",  color: SUCCESS, bg: SUCCESS_BG, Icon: IconCheck },
  processing: { label: "Processing", color: PROC,    bg: PROC_BG,    Icon: IconClock },
  onhold:     { label: "On Hold",    color: HOLD,    bg: HOLD_BG,    Icon: IconAlert },
  scheduled:  { label: "Scheduled",  color: MUTED_FG, bg: MUTED,     Icon: IconClock },
};

// ─── Mock data ────────────────────────────────────────────────────────────────
const deliveries = [
  { n: 1, date: "Feb 10, 2026", state: "completed",  track: true  },
  { n: 2, date: "Mar 10, 2026", state: "completed",  track: false },
  { n: 3, date: "Apr 10, 2026", state: "processing", track: true  },
  { n: 4, date: "May 10, 2026", state: "onhold",     track: false },
  { n: 5, date: "Jun 10, 2026", state: "scheduled",  track: false },
  { n: 6, date: "Jul 10, 2026", state: "scheduled",  track: false },
];

// ─── Circle ───────────────────────────────────────────────────────────────────
function StateCircle({ state }) {
  const cfg = STATE_CFG[state];
  const { Icon, color, bg } = cfg;

  // Completed & Processing & OnHold: solid filled circle with white icon
  // Scheduled: muted bg with muted icon
  const isSolid = state !== "scheduled";

  return (
    <div
      style={{
        width: 44,
        height: 44,
        borderRadius: "50%",
        background: isSolid ? color : bg,
        border: isSolid ? "none" : `1.5px solid ${BORDER}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        position: "relative",
        zIndex: 2,
      }}
    >
      <Icon size={20} color={isSolid ? "#fff" : MUTED_FG} />
    </div>
  );
}

// ─── Tertiary CTA ─────────────────────────────────────────────────────────────
function TertiaryLink({ label, color, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: "none",
        border: "none",
        padding: 0,
        margin: 0,
        color,
        fontSize: 12,
        fontWeight: 500,
        fontFamily: "Inter, sans-serif",
        textDecoration: "underline",
        textUnderlineOffset: 2,
        cursor: "pointer",
        display: "inline-flex",
        alignItems: "center",
        lineHeight: 1.2,
      }}
    >
      {label}
      <IconArrowRight size={11} color={color} />
    </button>
  );
}

// ─── Timeline ─────────────────────────────────────────────────────────────────
function Timeline() {
  return (
    <div style={{ overflowX: "auto", paddingBottom: 8 }}>
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          minWidth: "min-content",
          position: "relative",
          paddingTop: 4,
        }}
      >
        {deliveries.map((d, idx) => {
          const cfg = STATE_CFG[d.state];
          const isLast = idx === deliveries.length - 1;

          // Connecting line color: if current delivery is completed AND next exists, make line solid green up to it; else muted
          const lineColor =
            d.state === "completed" && deliveries[idx + 1]?.state !== "scheduled"
              ? SUCCESS
              : BORDER;

          return (
            <div
              key={d.n}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                position: "relative",
                minWidth: 150,
                flex: 1,
              }}
            >
              {/* Connecting line — drawn from center of this circle to next */}
              {!isLast && (
                <div
                  style={{
                    position: "absolute",
                    top: 22,
                    left: "50%",
                    right: "-50%",
                    height: 2,
                    background: lineColor,
                    zIndex: 1,
                  }}
                />
              )}

              {/* Circle */}
              <StateCircle state={d.state} />

              {/* State label */}
              <div
                style={{
                  marginTop: 10,
                  fontSize: 12,
                  fontWeight: 600,
                  color: cfg.color,
                  fontFamily: "Inter, sans-serif",
                  letterSpacing: 0.1,
                }}
              >
                {cfg.label}
              </div>

              {/* Delivery label */}
              <div
                style={{
                  marginTop: 6,
                  fontSize: 11,
                  fontWeight: 700,
                  color: FG,
                  letterSpacing: 0.8,
                  fontFamily: "Inter, sans-serif",
                }}
              >
                #{d.n} DELIVERY
              </div>

              {/* Date */}
              <div
                style={{
                  marginTop: 2,
                  fontSize: 12,
                  color: MUTED_FG,
                  fontFamily: "Inter, sans-serif",
                }}
              >
                {d.date}
              </div>

              {/* Tertiary CTA */}
              <div style={{ marginTop: 6, minHeight: 18 }}>
                {d.state === "onhold" && (
                  <TertiaryLink label="Pay now" color={HOLD} onClick={() => {}} />
                )}
                {d.track && (d.state === "completed" || d.state === "processing") && (
                  <TertiaryLink label="Track" color={d.state === "completed" ? SUCCESS : PROC} onClick={() => {}} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Legend ───────────────────────────────────────────────────────────────────
function Legend() {
  const items = [
    { label: "Completed",  color: SUCCESS },
    { label: "Processing", color: PROC },
    { label: "On Hold",    color: HOLD },
    { label: "Scheduled",  color: MUTED_FG },
  ];
  return (
    <div style={{ display: "flex", gap: 18, flexWrap: "wrap", justifyContent: "flex-end" }}>
      {items.map(i => (
        <div key={i.label} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: MUTED_FG, fontFamily: "Inter, sans-serif" }}>
          <div style={{ width: 8, height: 8, borderRadius: "50%", background: i.color }} />
          {i.label}
        </div>
      ))}
    </div>
  );
}

// ─── Status notes ─────────────────────────────────────────────────────────────
const NOTES = [
  {
    state: "scheduled",
    title: "Scheduled",
    body: "Default state for every upcoming delivery until its time-to-delivery window opens. No Shopify activity yet.",
  },
  {
    state: "processing",
    title: "Processing",
    body: "Triggered when the order is punched into Shopify (time-to-delivery window has opened). The delivery is being prepared and dispatched.",
  },
  {
    state: "onhold",
    title: "On Hold  ·  PAYG only",
    body: "Time-to-delivery window has opened but payment for this cycle hasn't been received. A Pay now tertiary link sits beneath the circle. The page-level banner also nudges for payment, so this CTA stays quiet.",
  },
  {
    state: "completed",
    title: "Completed",
    body: "Triggered at the end of the time-to-delivery window. Represents a closed cycle from StackBack's side — we don't overclaim physical receipt since Shopify doesn't give us a delivered webhook reliably.",
  },
  {
    state: "track-cta",
    title: "Track Order  ·  conditional",
    body: "A tertiary underlined link with arrow, shown beneath either the Processing or Completed circle whenever a tracking URL is present on the Shopify order. If no tracking URL exists, the link doesn't render. Once shown, it persists through Completed.",
    isCta: true,
  },
];

function NoteRow({ state, title, body, isCta }) {
  const cfg = !isCta ? STATE_CFG[state] : null;
  return (
    <div style={{ display: "flex", gap: 14, padding: "14px 0", borderBottom: `1px solid ${BORDER}` }}>
      <div style={{ flexShrink: 0, paddingTop: 2 }}>
        {isCta ? (
          <div style={{ width: 10, height: 10, border: `1.5px solid ${MUTED_FG}`, borderRadius: "50%", marginTop: 4 }} />
        ) : (
          <div style={{ width: 10, height: 10, borderRadius: "50%", background: cfg.color, marginTop: 4 }} />
        )}
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: FG, fontFamily: "Inter, sans-serif", marginBottom: 3 }}>
          {title}
        </div>
        <div style={{ fontSize: 13, color: MUTED_FG, lineHeight: 1.55, fontFamily: "Inter, sans-serif" }}>
          {body}
        </div>
      </div>
    </div>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export default function TimelineStates() {
  return (
    <div
      style={{
        background: MUTED,
        minHeight: "100vh",
        padding: "32px 16px",
        fontFamily: "Inter, sans-serif",
        color: FG,
      }}
    >
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        {/* Page heading */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: MUTED_FG, letterSpacing: 0.8, marginBottom: 4 }}>
            SUBSCRIPTION DETAILS
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, color: FG }}>
            Delivery timeline — state mockup
          </div>
        </div>

        {/* Timeline card */}
        <div
          style={{
            background: BG,
            border: `1px solid ${BORDER}`,
            borderRadius: R,
            padding: "24px 20px",
            marginBottom: 28,
          }}
        >
          {/* Legend row */}
          <div style={{ marginBottom: 24 }}>
            <Legend />
          </div>

          {/* Timeline */}
          <Timeline />
        </div>

        {/* Notes section */}
        <div
          style={{
            background: BG,
            border: `1px solid ${BORDER}`,
            borderRadius: R,
            padding: "20px 24px",
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 600, color: MUTED_FG, letterSpacing: 0.8, marginBottom: 12 }}>
            STATE REFERENCE
          </div>
          <div>
            {NOTES.map((n, i) => (
              <div key={n.state} style={i === NOTES.length - 1 ? { } : {}}>
                <NoteRow {...n} />
              </div>
            ))}
          </div>

          {/* Closing principle */}
          <div
            style={{
              marginTop: 18,
              padding: "14px 16px",
              background: MUTED,
              border: `1px solid ${BORDER}`,
              fontSize: 12,
              color: MUTED_FG,
              lineHeight: 1.55,
            }}
          >
            <strong style={{ color: FG, fontWeight: 600 }}>Note.</strong> States are driven by StackBack's cycle logic, not raw Shopify order statuses. Shopify's <em>fulfilled</em> flag and tracking URL are used only to enable the conditional Track CTA — never to drive the circle state itself. &ldquo;No freebies&rdquo; labels have been removed; freebie text renders only when a freebie actually exists for that delivery.
          </div>
        </div>
      </div>
    </div>
  );
}
