import { useState } from "react";

// ╔══════════════════════════════════════════════════════════════════╗
// ║  SUBSCRIPTION PRODUCT CARD                                       ║
// ║  Listing card for a subscription-first customer portal.          ║
// ║  Each card = one product available on subscription.              ║
// ║  Tap → opens subscription purchase journey (page or drawer).     ║
// ║                                                                  ║
// ║  Layout (top → bottom):                                          ║
// ║    1. Product image (1:1)                                        ║
// ║       • Discount pill — top-left                                 ║
// ║       • Rating pill — bottom-right (frosted glass)               ║
// ║    2. Title — 14px bold                                          ║
// ║    3. MRP + savings line                                         ║
// ║    4. CTA — full-width dark filled "Subscribe"                   ║
// ╚══════════════════════════════════════════════════════════════════╝

// ─── Design tokens (Slate · Inter — aligned with bundle cards) ───────────────
const BG       = "#ffffff";
const FG       = "#0f172a";   // slate-900
const PRI      = "#0f172a";   // slate-900
const PRI_FG   = "#ffffff";
const MUTED    = "#f8fafc";   // slate-50
const MUTED_FG = "#64748b";   // slate-500
const BORDER   = "#e2e8f0";   // slate-200
const SAVE     = "#059669";   // emerald-600

const R = 12;

// ─── SVG Placeholder ─────────────────────────────────────────────────────────
const makeProductSvg = (label, bgColor, fgColor) => {
  const encoded = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">` +
    `<rect width="200" height="200" fill="${bgColor}" rx="12"/>` +
    `<rect x="55" y="50" width="90" height="70" rx="10" fill="${fgColor}" opacity="0.18"/>` +
    `<circle cx="100" cy="78" r="14" fill="${fgColor}" opacity="0.22"/>` +
    `<text x="100" y="148" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="600" fill="${fgColor}">${label}</text>` +
    `</svg>`
  );
  return `data:image/svg+xml,${encoded}`;
};

// ─── Icons (inline SVG) ──────────────────────────────────────────────────────
const IconRepeat = ({ size = 14, color = MUTED_FG }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" />
  </svg>
);
const IconStar = ({ size = 12, color = "#f59e0b" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color} stroke={color} strokeWidth="1">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
  </svg>
);

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmt = (n) => `₹${n.toLocaleString("en-IN")}`;

// ─── Mock subscription products ──────────────────────────────────────────────
const PRODUCTS = [
  {
    id: "vit-c-serum",
    title: "Vitamin C Brightening Serum",
    image: makeProductSvg("Vit C", "#fef3c7", "#92400e"),
    mrp: 1299,
    maxDiscount: 23,
    rating: 4.7,
    reviewCount: 342,
  },
  {
    id: "collagen-powder",
    title: "Collagen Peptide Powder",
    image: makeProductSvg("Collagen", "#fce7f3", "#9d174d"),
    mrp: 2499,
    maxDiscount: 25,
    rating: 4.5,
    reviewCount: 189,
  },
  {
    id: "omega3",
    title: "Omega-3 Deep Sea Fish Oil",
    image: makeProductSvg("Omega3", "#dbeafe", "#1e40af"),
    mrp: 899,
    maxDiscount: 20,
    rating: 4.8,
    reviewCount: 521,
  },
  {
    id: "probiotic",
    title: "Probiotic Complex 50B CFU",
    image: makeProductSvg("Probiotic", "#d1fae5", "#065f46"),
    mrp: 1599,
    maxDiscount: 25,
    rating: 4.3,
    reviewCount: 87,
  },
];

// ═════════════════════════════════════════════════════════════════════════════
// SUBSCRIPTION PRODUCT CARD
// ═════════════════════════════════════════════════════════════════════════════
const SubscriptionProductCard = ({ product, onClick }) => {
  const { title, image, mrp, maxDiscount, rating, reviewCount } = product;
  return (
    <button onClick={onClick} style={{
      width: "100%", textAlign: "left", background: BG, borderRadius: R,
      border: `1px solid ${BORDER}`, overflow: "hidden", cursor: "pointer",
      fontFamily: "'Inter', system-ui, sans-serif", transition: "border-color 0.15s, box-shadow 0.15s",
      display: "flex", flexDirection: "column",
    }}
    onMouseEnter={e => { e.currentTarget.style.borderColor = "#cbd5e1"; e.currentTarget.style.boxShadow = "0 4px 20px rgba(0,0,0,0.06)"; }}
    onMouseLeave={e => { e.currentTarget.style.borderColor = BORDER; e.currentTarget.style.boxShadow = "none"; }}>

      {/* 1. Image with discount pill (top-left) + rating pill (bottom-right) */}
      <div style={{ position: "relative", aspectRatio: "1", background: MUTED, overflow: "hidden" }}>
        <img src={image} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        <div style={{
          position: "absolute", top: 8, left: 8,
          fontSize: 11, fontWeight: 800,
          padding: "4px 10px", borderRadius: 99,
          background: "#fff", color: SAVE,
          border: `1.5px solid ${SAVE}`,
          boxShadow: "0 1px 3px rgba(0,0,0,0.08)",
        }}>Up to {maxDiscount}% OFF</div>
        {rating && (
          <div style={{
            position: "absolute", bottom: 8, right: 8,
            display: "flex", alignItems: "center", gap: 3,
            fontSize: 11, fontWeight: 600, color: FG,
            padding: "3px 7px", borderRadius: 99,
            background: "rgba(255,255,255,0.92)",
            backdropFilter: "blur(4px)",
            boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
          }}>
            <IconStar size={9} />
            <span>{rating}</span>
            <span style={{ color: MUTED_FG, fontWeight: 500 }}>({reviewCount})</span>
          </div>
        )}
      </div>

      {/* 2. Title + 3. MRP & savings */}
      <div style={{ padding: "12px 12px 8px", display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: FG, lineHeight: 1.3 }}>{title}</div>
        <div style={{ marginTop: "auto" }}>
          <div style={{ fontSize: 11, color: MUTED_FG, marginBottom: 4 }}>
            MRP {fmt(mrp)}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <IconRepeat size={11} color={SAVE} />
            <span style={{ fontSize: 13, fontWeight: 800, color: SAVE, letterSpacing: -0.2 }}>
              Save up to {maxDiscount}% per delivery
            </span>
          </div>
        </div>
      </div>

      {/* 4. CTA */}
      <div style={{ padding: "0 12px 12px" }}>
        <div style={{
          width: "100%", padding: "10px 0", borderRadius: 8,
          background: PRI, textAlign: "center",
          fontSize: 12, fontWeight: 700, color: PRI_FG,
          transition: "background 0.15s",
        }}>
          Subscribe
        </div>
      </div>
    </button>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// SHOWCASE PAGE
// ═════════════════════════════════════════════════════════════════════════════
export default function SubscriptionProductShowcase() {
  const [selected, setSelected] = useState(null);
  const handleClick = (product) => setSelected(product.id === selected ? null : product.id);

  return (
    <div style={{
      background: MUTED, minHeight: "100vh", padding: "32px 16px",
      fontFamily: "'Inter', system-ui, sans-serif", color: FG,
    }}>
      <div style={{ maxWidth: 720, margin: "0 auto" }}>

        {/* Heading */}
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: FG, letterSpacing: -0.3 }}>
            Subscription Product Cards
          </div>
          <div style={{ fontSize: 13, color: MUTED_FG, marginTop: 4, lineHeight: 1.5 }}>
            Listing cards for subscription-first customer portal. Discount badge on image, green savings hook, black CTA.
          </div>
        </div>

        {/* Card grid */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 14 }}>
          {PRODUCTS.map(p => (
            <SubscriptionProductCard key={p.id} product={p} onClick={() => handleClick(p)} />
          ))}
        </div>

        {/* Selected indicator */}
        {selected && (
          <div style={{
            position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
            padding: "10px 20px", borderRadius: 99,
            background: PRI, color: PRI_FG, fontSize: 12, fontWeight: 700,
            boxShadow: "0 4px 20px rgba(0,0,0,0.2)",
            fontFamily: "'Inter', system-ui, sans-serif",
          }}>
            Selected: {PRODUCTS.find(p => p.id === selected)?.title} → Opens purchase journey
          </div>
        )}
      </div>
    </div>
  );
}
