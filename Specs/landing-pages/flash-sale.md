import { useState, useEffect, useRef } from "react";

// ─── Design tokens — widget v2 language ─────────────────────────────────────
const BG       = "#ffffff";
const FG       = "#0f172a";
const PRI      = "#0f172a";  // widget primary
const PRI_FG   = "#ffffff";
const MUTED    = "#f8fafc";  // widget muted surface
const MUTED_FG = "#64748b";  // widget secondary text
const BORDER   = "#e2e8f0";  // widget border
const ACC      = "#f8fafc";  // selected card fill
const ACC_FG   = "#0f172a";
const CHART1   = "#22c55e";
const CHART2   = "#16a34a";  // savings green
const CHART3   = "#16a34a";

// Dark header — kept intentional for flash sale urgency
const DARK_HDR = "#1c1917";
const DARK_BDR = "#292524";
const DARK_DIM = "#44403c";

// Flash/urgency — timer, LIVE dot, price badges only
const FLASH   = "#ea580c";
const FLASH_L = "#fff7ed";
const FLASH_B = "#fed7aa";

// Radius scale — widget v2 language
const R     = 12;  // cards, containers, plan cards
const R_BTN = 10;  // CTA buttons, payment toggle container
const R_IN  = 8;   // inputs, toggle buttons, steppers, timer digits, tabs
const R_SM  = 6;   // small badges, chips, LIVE badge

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmt       = (n) => n.toLocaleString("en-IN");
const pad2      = (n) => String(n).padStart(2, "0");
const pluralise = (n, w) => `${n} ${w}${n !== 1 ? "s" : ""}`;
const toTitle   = (s) => s.replace(/\w\S*/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());

function useNow() {
  const [now, set] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => set(Date.now()), 1000); return () => clearInterval(t); }, []);
  return now;
}
function useWindowWidth() {
  const [w, set] = useState(typeof window !== "undefined" ? window.innerWidth : 1200);
  useEffect(() => { const h = () => set(window.innerWidth); window.addEventListener("resize", h, { passive: true }); return () => window.removeEventListener("resize", h); }, []);
  return w;
}
function getDayState(day, now) {
  if (now >= day.window.start && now <= day.window.end) return "live";
  if (now < day.window.start) return "upcoming";
  return "ended";
}
function getSaleDisplay(days, now) {
  const live = days.find(d => now >= d.window.start && now <= d.window.end);
  if (live) return { state: "live", activeDayId: live.id, target: live.window.end, label: "Closes in" };
  const next = [...days].filter(d => d.window.start > now).sort((a, b) => a.window.start - b.window.start)[0];
  if (next) return { state: "gap", activeDayId: next.id, target: next.window.start, label: `${next.label} opens in` };
  return { state: "ended", activeDayId: days.at(-1).id, target: null, label: "Sale has ended" };
}
function getActivePrice(product, selectedVariants) {
  if (!selectedVariants) return product.mrp;
  for (let i = 0; i < (product.variantLevels || []).length; i++) {
    const lvl = product.variantLevels[i];
    if (lvl.prices) { const chosen = selectedVariants[i] ?? lvl.options[0]; return lvl.prices[chosen] ?? product.mrp; }
  }
  return product.mrp;
}
function computePrice(day, qtys, variants = {}) {
  const totalQty = Object.values(qtys).reduce((a, b) => a + b, 0);
  const totalMRP = day.products.reduce((s, p) => s + getActivePrice(p, variants[p.id]) * (qtys[p.id] || 0), 0);
  if (day.pricingMode === "sum")        return { totalQty, totalMRP, finalPrice: totalMRP, discountAmt: 0, tier: null, nextTier: null };
  if (day.pricingMode === "percentage") return { totalQty, totalMRP, finalPrice: Math.round(totalMRP * (1 - day.percentageOff / 100)), discountAmt: Math.round(totalMRP * day.percentageOff / 100), tier: null, nextTier: null };
  if (day.pricingMode === "static")     return { totalQty, totalMRP, finalPrice: day.staticPrice, discountAmt: Math.max(0, totalMRP - day.staticPrice), tier: null, nextTier: null };
  const tiers = day.tiers || [];
  const tier     = [...tiers].reverse().find(t => totalQty >= t.min) || null;
  const nextTier = tiers.find(t => totalQty < t.min) || null;
  const disc     = tier?.discount || 0;
  return { totalQty, totalMRP, finalPrice: Math.round(totalMRP * (1 - disc / 100)), discountAmt: Math.round(totalMRP * disc / 100), tier, nextTier };
}
function initVariants(products) {
  const v = {};
  products.forEach(p => { v[p.id] = {}; (p.variantLevels || []).forEach((lvl, i) => { v[p.id][i] = lvl.options[0]; }); });
  return v;
}

// ─── Inline SVG product image ─────────────────────────────────────────────────
function ProductImage({ visual, name }) {
  const { bg1, bg2, icon } = visual;
  const id = `g-${name.replace(/\W/g, "")}`;
  return (
    <svg viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg" style={{ width: "100%", height: "100%", display: "block" }}>
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={bg1} /><stop offset="100%" stopColor={bg2} />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${id})`} />
      <circle cx="320" cy="80"  r="90"  fill="rgba(255,255,255,0.05)" />
      <circle cx="60"  cy="340" r="110" fill="rgba(255,255,255,0.04)" />
      <text x="200" y="232" textAnchor="middle" fontSize="130" fontFamily="serif">{icon}</text>
    </svg>
  );
}

// ─── Sale data ────────────────────────────────────────────────────────────────
const H = 3600000, T = Date.now();
const SALE = {
  name: "Harvest Flash Sale",
  days: [
    {
      id: 1, label: "Day 1", date: "Today",
      window: { start: T - H * 0.5, end: T + H * 1.5 },
      pricingMode: "tiered",
      tiers: [{ min: 2, discount: 10 }, { min: 4, discount: 20 }, { min: 6, discount: 30 }],
      minQty: 1, maxQty: null, hasSubscription: true,
      schedules: [
        { id: 1, frequency: "Every month", deliveries: 6, discount: 15, tag: "Most Popular", paymentTypes: ["prepaid","payg"],
          rewards: [{ name: "Harvest Tote Bag", variant: "Natural Cotton", qty: 1, trigger: 3, img: "🎒" }] },
        { id: 2, frequency: "Every 2 months", customerChoice: true, minDeliveries: 2, maxDeliveries: 12, discount: 10, tag: null, paymentTypes: ["prepaid","payg"], rewards: [] },
      ],
      products: [
        { id: 1, name: "Arabica Blend Coffee",    visual: { bg1:"#2c1a0e", bg2:"#5c3317", icon:"☕" }, mrp: 599, variantLevels: [{ name:"Size",    options:["250g","500g","1kg"],         prices:{"250g":599,"500g":999,"1kg":1799} }, { name:"Grind", options:["Whole Bean","Coarse","Fine"] }] },
        { id: 2, name: "Desi Cow Ghee Bilona",    visual: { bg1:"#fef3c7", bg2:"#fbbf24", icon:"🫙" }, mrp: 699, variantLevels: [{ name:"Size",    options:["500g","1kg"],                prices:{"500g":699,"1kg":1299} }] },
        { id: 3, name: "Forest Honey Raw",         visual: { bg1:"#92400e", bg2:"#d97706", icon:"🍯" }, mrp: 399, variantLevels: [{ name:"Variety", options:["Wild","Acacia","Eucalyptus"], prices:{"Wild":399,"Acacia":449,"Eucalyptus":479} }] },
        { id: 4, name: "Cold Pressed Coconut Oil", visual: { bg1:"#d1fae5", bg2:"#6ee7b7", icon:"🥥" }, mrp: 299, variantLevels: [{ name:"Size",    options:["500ml","1L"],                prices:{"500ml":299,"1L":549} }] },
        { id: 5, name: "Moringa Leaf Powder",      visual: { bg1:"#14532d", bg2:"#16a34a", icon:"🌿" }, mrp: 249, variantLevels: [{ name:"Pack",    options:["100g","200g","300g"],        prices:{"100g":249,"200g":449,"300g":599} }] },
        { id: 6, name: "A2 Turmeric Powder",       visual: { bg1:"#78350f", bg2:"#f59e0b", icon:"🌾" }, mrp: 199, variantLevels: [{ name:"Size",    options:["100g","250g"],               prices:{"100g":199,"250g":429} }] },
        { id: 7, name: "Groundnut Oil",            visual: { bg1:"#fffbeb", bg2:"#fcd34d", icon:"🫒" }, mrp: 349, variantLevels: [{ name:"Size",    options:["1L","2L","5L"],              prices:{"1L":349,"2L":649,"5L":1499} }] },
        { id: 8, name: "Khapli Wheat Flour",       visual: { bg1:"#d4b896", bg2:"#a07850", icon:"🌾" }, mrp: 189, variantLevels: [{ name:"Weight",  options:["1kg","5kg","10kg"],          prices:{"1kg":189,"5kg":849,"10kg":1599} }] },
      ],
    },
    {
      id: 2, label: "Day 2", date: "Tomorrow",
      window: { start: T + H * 22, end: T + H * 46 },
      pricingMode: "percentage", percentageOff: 25,
      minQty: 1, maxQty: null, hasSubscription: false, schedules: [],
      products: [
        { id: 9,  name: "Sesame Oil",              visual: { bg1:"#fef9c3", bg2:"#ca8a04", icon:"🌻" }, mrp: 329, variantLevels: [{ name:"Size", options:["500ml","1L"],        prices:{"500ml":329,"1L":599} }] },
        { id: 10, name: "Jaggery Powder",           visual: { bg1:"#7c2d12", bg2:"#c2410c", icon:"🟫" }, mrp: 179, variantLevels: [{ name:"Pack", options:["250g","500g","1kg"], prices:{"250g":179,"500g":329,"1kg":599} }] },
        { id: 11, name: "Rock Salt",                visual: { bg1:"#f0f9ff", bg2:"#bae6fd", icon:"🧂" }, mrp: 129, variantLevels: [{ name:"Size", options:["250g","500g"],       prices:{"250g":129,"500g":229} }] },
        { id: 12, name: "Raw Cacao Powder",         visual: { bg1:"#1c0a00", bg2:"#451a03", icon:"🍫" }, mrp: 299, variantLevels: [{ name:"Size", options:["150g","300g"],       prices:{"150g":299,"300g":549} }] },
        { id: 13, name: "Flaxseed Powder",          visual: { bg1:"#c8b89a", bg2:"#78604a", icon:"🌱" }, mrp: 179, variantLevels: [{ name:"Pack", options:["250g","500g"],       prices:{"250g":179,"500g":329} }] },
        { id: 14, name: "Cold Pressed Mustard Oil", visual: { bg1:"#713f12", bg2:"#ca8a04", icon:"🫗" }, mrp: 249, variantLevels: [{ name:"Size", options:["500ml","1L"],        prices:{"500ml":249,"1L":449} }] },
      ],
    },
    {
      id: 3, label: "Day 3", date: "In 2 days",
      window: { start: T + H * 46, end: T + H * 70 },
      pricingMode: "static", staticPrice: 999,
      minQty: 3, maxQty: 3, hasSubscription: true,
      schedules: [
        { id: 3, frequency: "Every month", deliveries: 6, discount: 15, tag: "Most Popular", paymentTypes: ["prepaid"], rewards: [] },
      ],
      products: [
        { id: 15, name: "Premium Arabica Coffee", visual: { bg1:"#1c0a00", bg2:"#7c2d12", icon:"☕" }, mrp: 799, variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":799,"500g":1499} }, { name:"Grind", options:["Whole Bean","Fine"] }] },
        { id: 16, name: "Hazelnut Blend",          visual: { bg1:"#3b1f0a", bg2:"#92400e", icon:"🌰" }, mrp: 649, variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":649,"500g":1199} }] },
        { id: 17, name: "Espresso Pods",           visual: { bg1:"#111827", bg2:"#374151", icon:"⚡" }, mrp: 549, variantLevels: [{ name:"Count", options:["20 pods","40 pods"], prices:{"20 pods":549,"40 pods":999} }] },
        { id: 18, name: "Cold Brew Kit",           visual: { bg1:"#0c1445", bg2:"#1e3a8a", icon:"🧊" }, mrp: 449, variantLevels: [{ name:"Volume", options:["1L","2L"], prices:{"1L":449,"2L":799} }] },
        { id: 19, name: "Dark Roast Beans",        visual: { bg1:"#0a0a0a", bg2:"#3f1f0a", icon:"🫘" }, mrp: 399, variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":399,"500g":749} }] },
        { id: 20, name: "Green Tea Blend",         visual: { bg1:"#052e16", bg2:"#15803d", icon:"🍵" }, mrp: 299, variantLevels: [{ name:"Flavour", options:["Classic","Mint","Ginger"], prices:{"Classic":299,"Mint":329,"Ginger":349} }] },
      ],
    },
  ],
};

// ─── Shipping ────────────────────────────────────────────────────────────────
const COUNTRIES = ["India", "United States", "UAE", "Singapore"];
const STATES_IN = ["Maharashtra", "Karnataka", "Delhi", "Tamil Nadu", "Gujarat", "Rajasthan"];

function ShippingEstimator({ visible, result, onResolved }) {
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState("India");
  const [state, setState] = useState("");
  const [pin, setPin] = useState("");
  if (!visible) return null;
  const resolved = !!result;
  const sel = { width:"100%", padding:"9px 12px", borderRadius: R_IN, border:`1.5px solid ${BORDER}`, fontSize:13, outline:"none", background: BG, fontFamily:"inherit", color: FG };
  return (
    <div style={{ borderTop:`1px solid ${BORDER}`, marginTop:12, paddingTop:12 }}>
      <button onClick={() => setOpen(v => !v)} style={{ display:"flex", alignItems:"center", gap:6, background:"none", border:"none", cursor:"pointer", padding:0, width:"100%", textAlign:"left", fontFamily:"inherit" }}>
        <span>📍</span>
        <span style={{ fontSize:12.5, fontWeight:500, color: resolved ? CHART2 : MUTED_FG }}>
          {resolved ? `${state || country} · ₹${fmt(result.fee)} shipping/delivery` : "Add location for shipping & tax"}
        </span>
        {!resolved && <span style={{ fontSize:10, fontWeight:700, padding:"2px 6px", borderRadius:4, background:"#fef3c7", color:"#d97706", border:"1px solid #fde68a" }}>Required</span>}
        <span style={{ marginLeft:"auto", fontSize:11, color: MUTED_FG }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ marginTop:10, display:"flex", flexDirection:"column", gap:8 }}>
          <select value={country} onChange={e => { setCountry(e.target.value); setState(""); }} style={sel}>
            {COUNTRIES.map(c => <option key={c}>{c}</option>)}
          </select>
          {country === "India" && (
            <select value={state} onChange={e => setState(e.target.value)} style={{ ...sel, color: state ? FG : MUTED_FG }}>
              <option value="">Select state</option>
              {STATES_IN.map(s => <option key={s}>{s}</option>)}
            </select>
          )}
          <div style={{ display:"flex", gap:8 }}>
            <input placeholder="Pincode / ZIP" value={pin} onChange={e => setPin(e.target.value)} style={{ ...sel, flex:1 }} />
            <button onClick={() => { if (pin.length >= 4) { onResolved({ fee: 99, tax: 45 }); setOpen(false); } }}
              style={{ padding:"9px 14px", borderRadius: R_IN, border:"none", background: PRI, color: PRI_FG, fontSize:12.5, fontWeight:700, cursor:"pointer", fontFamily:"inherit", whiteSpace:"nowrap" }}>
              Get Rates
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Timer ────────────────────────────────────────────────────────────────────
function Timer({ target, now, small = false, onDark = false }) {
  if (!target) return null;
  const ms = Math.max(0, target - now);
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
  const fs = small ? 13 : 17, pad = small ? "3px 6px" : "4px 9px", mw = small ? 22 : 30;
  const tileBg    = onDark ? DARK_BDR : MUTED;
  const tileColor = onDark ? BG       : FG;
  const tileBord  = onDark ? DARK_DIM : BORDER;
  const unitColor = onDark ? "rgba(255,255,255,0.35)" : MUTED_FG;
  return (
    <div style={{ display:"flex", alignItems:"center", gap: small ? 2 : 3 }}>
      {[[h,"h"],[m,"m"],[s,"s"]].map(([val, unit], i) => (
        <div key={unit} style={{ display:"flex", alignItems:"center", gap: small ? 2 : 3 }}>
          <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:2 }}>
            <div style={{ background: tileBg, color: tileColor, border:`1px solid ${tileBord}`, borderRadius: R_IN, padding: pad, fontSize: fs, fontWeight:800, fontVariantNumeric:"tabular-nums", minWidth: mw, textAlign:"center", lineHeight:1.4 }}>{pad2(val)}</div>
            <span style={{ fontSize:7.5, fontWeight:700, color: unitColor, letterSpacing:0.5, textTransform:"uppercase" }}>{unit}</span>
          </div>
          {i < 2 && <span style={{ color: FLASH, fontWeight:900, fontSize: small ? 11 : 14, marginBottom: small ? 10 : 12 }}>:</span>}
        </div>
      ))}
    </div>
  );
}

// ─── Day Tabs ─────────────────────────────────────────────────────────────────
function DayTabs({ days, activeDayId, onSelect, now }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const btn = el.querySelector("[data-active='true']");
    if (btn) btn.scrollIntoView({ behavior:"smooth", inline:"nearest", block:"nearest" });
  }, [activeDayId]);
  return (
    <div ref={ref} style={{ display:"flex", gap:6, overflowX:"auto", scrollbarWidth:"none" }}>
      {days.map(day => {
        const state = getDayState(day, now), isActive = day.id === activeDayId, isLive = state === "live";
        const ended = state === "ended";
        return (
          <button key={day.id} data-active={isActive} onClick={() => onSelect(day.id)} style={{
            flexShrink:0, display:"flex", alignItems:"center", gap:6, padding:"5px 14px", borderRadius: R_IN,
            border:`1.5px solid ${isActive ? (isLive ? FLASH : BORDER) : BORDER}`,
            background: isActive ? (isLive ? FLASH_L : MUTED) : "transparent",
            cursor:"pointer", fontFamily:"inherit", transition:"all 0.15s",
          }}>
            {isLive && <span style={{ width:6, height:6, borderRadius:"50%", background: FLASH, flexShrink:0 }} />}
            {state === "upcoming" && <span style={{ fontSize:9 }}>🔒</span>}
            {ended && <span style={{ fontSize:10, color: PRI }}>✓</span>}
            <span style={{ fontSize:12.5, fontWeight: isActive ? 700 : 500, color: isActive ? (isLive ? FLASH : FG) : MUTED_FG }}>{day.label}</span>
            {isLive && <span style={{ fontSize:9, fontWeight:800, color: FLASH, background:"rgba(234,88,12,0.12)", border:`1px solid ${FLASH_B}`, padding:"1px 6px", borderRadius: R_SM, letterSpacing:0.3 }}>LIVE</span>}
          </button>
        );
      })}
    </div>
  );
}

// ─── Product Card ─────────────────────────────────────────────────────────────
function ProductCard({ product, day, qty, variants, onVariantChange, onQtyChange, maxReached }) {
  const isSelected = qty > 0, canInc = !maxReached;
  const activeMRP  = getActivePrice(product, variants);
  const flashPrice = day.pricingMode === "percentage" ? Math.round(activeMRP * (1 - day.percentageOff / 100)) : null;
  const selStyle   = { width:"100%", padding:"5px 8px", border:`1.5px solid ${BORDER}`, borderRadius: R_IN, fontSize:11.5, fontWeight:500, color: FG, background: BG, fontFamily:"inherit", cursor:"pointer", outline:"none", marginTop:1 };

  return (
    <div style={{
      gridRow: "span 4",
      display: "grid",
      gridTemplateRows: "subgrid",
      border:`${isSelected ? 2 : 1.5}px solid ${isSelected ? PRI : BORDER}`,
      borderRadius: R,
      background: isSelected ? ACC : BG,
      overflow:"hidden", transition:"border-color 0.15s, background 0.15s",
    }}>
      {/* Row 1 — Image */}
      <div style={{ position:"relative", paddingTop:"100%", background: MUTED, overflow:"hidden" }}>
        <div style={{ position:"absolute", inset:0 }}>
          <ProductImage visual={product.visual} name={product.name} />
        </div>
        {flashPrice && (
          <div style={{ position:"absolute", top:8, left:8, background: FLASH, color: BG, fontSize:9.5, fontWeight:800, padding:"2px 8px", borderRadius: R_SM }}>
            {day.percentageOff}% OFF
          </div>
        )}
        {day.pricingMode === "tiered" && (
          <div style={{ position:"absolute", top:8, left:8, background: "#f0fdf4", color: "#166534", border:"1px solid #bbf7d0", fontSize:9.5, fontWeight:800, padding:"2px 8px", borderRadius: R_SM }}>
            Up to {day.tiers.at(-1).discount}% off
          </div>
        )}
        {day.pricingMode === "static" && (
          <div style={{ position:"absolute", top:8, left:8, background: "#f0fdf4", color: "#166534", border:"1px solid #bbf7d0", fontSize:9.5, fontWeight:800, padding:"2px 8px", borderRadius: R_SM }}>
            3 for ₹{fmt(day.staticPrice)}
          </div>
        )}
      </div>

      {/* Row 2 — Name + Price */}
      <div style={{ padding:"0 10px 2px" }}>
        <div style={{
          fontSize:12.5, fontWeight:600, color: FG, lineHeight:1.35,
          display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden",
          marginBottom:4,
        }}>{toTitle(product.name)}</div>
        <div style={{ display:"flex", alignItems:"baseline", gap:5 }}>
          {flashPrice ? (
            <>
              <span style={{ fontSize:13.5, fontWeight:800, color: FLASH }}>₹{fmt(flashPrice)}</span>
              <span style={{ fontSize:11, color: MUTED_FG, textDecoration:"line-through" }}>₹{fmt(activeMRP)}</span>
            </>
          ) : (
            <span style={{ fontSize:13, fontWeight:700, color: MUTED_FG }}>₹{fmt(activeMRP)}</span>
          )}
        </div>
      </div>

      {/* Row 3 — Variants (unconstrained — grows with content) */}
      <div style={{ padding:"0 10px" }}>
        {(product.variantLevels || []).map((lvl, idx) => (
          <select key={idx} value={variants?.[idx] ?? lvl.options[0]} onChange={e => onVariantChange(idx, e.target.value)} style={{ ...selStyle, marginTop: idx === 0 ? 0 : 4 }}>
            {lvl.options.map(opt => <option key={opt} value={opt}>{lvl.name}: {opt}</option>)}
          </select>
        ))}
      </div>

      {/* Row 4 — Stepper (paddingBottom provides inter-row card spacing) */}
      <div style={{ padding:"0 10px 10px" }}>
        <div style={{ display:"flex", border:`1.5px solid ${isSelected ? PRI : BORDER}`, borderRadius: R_IN, overflow:"hidden", transition:"border-color 0.15s" }}>
          <button onClick={() => onQtyChange(Math.max(0, qty - 1))} style={{ flex:1, padding:"7px 0", border:"none", background: isSelected ? PRI : MUTED, color: isSelected ? PRI_FG : MUTED_FG, fontSize:15, fontWeight:700, cursor: isSelected ? "pointer" : "default", transition:"all 0.15s", fontFamily:"inherit" }}>−</button>
          <div style={{ flex:1, textAlign:"center", fontSize:13, fontWeight:700, color: isSelected ? FG : MUTED_FG, background: BG, lineHeight:"33px", borderLeft:`1px solid ${BORDER}`, borderRight:`1px solid ${BORDER}` }}>{qty}</div>
          <button onClick={() => canInc && onQtyChange(qty + 1)} style={{ flex:1, padding:"7px 0", border:"none", background: canInc ? MUTED : BORDER, color: canInc ? FG : MUTED_FG, fontSize:15, fontWeight:700, cursor: canInc ? "pointer" : "not-allowed", transition:"all 0.15s", fontFamily:"inherit" }}>+</button>
        </div>
        {maxReached && qty === 0 && <div style={{ fontSize:10.5, color: MUTED_FG, textAlign:"center", marginTop:2 }}>Limit reached</div>}
      </div>
    </div>
  );
}

// ─── Locked Day ───────────────────────────────────────────────────────────────
function LockedDay({ day, now }) {
  const ms = Math.max(0, day.window.start - now);
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
  // Show real product images from this day as blurred teasers — up to 6
  const teasers = day.products.slice(0, 6);
  return (
    <div style={{ position:"relative", height:340, overflow:"hidden", borderRadius: R }}>

      {/* ── Blurred product teasers — real images, actual colors ── */}
      <div style={{
        display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:8,
        filter:"blur(6px)", opacity:0.35,
        pointerEvents:"none", userSelect:"none",
        transform:"scale(1.04)", // slightly oversized so blur edges don't show gaps
      }}>
        {teasers.map((p, i) => (
          <div key={i} style={{ borderRadius: R, overflow:"hidden", border:`1.5px solid ${BORDER}` }}>
            {/* Real product image — colorful, recognisable even blurred */}
            <div style={{ paddingTop:"85%", position:"relative", overflow:"hidden" }}>
              <div style={{ position:"absolute", inset:0 }}>
                <ProductImage visual={p.visual} name={p.name} />
              </div>
            </div>
            {/* Skeleton content rows below image */}
            <div style={{ padding:"8px 8px 10px", background: BG, display:"flex", flexDirection:"column", gap:5 }}>
              <div style={{ height:9, background: BORDER, borderRadius: R, width:"75%" }} />
              <div style={{ height:7, background: BORDER, borderRadius: R, width:"40%" }} />
            </div>
          </div>
        ))}
      </div>

      {/* ── Frosted overlay — light scrim so card pops without going full dark ── */}
      <div style={{ position:"absolute", inset:0, background:"rgba(250,250,249,0.72)", backdropFilter:"blur(2px)" }} />

      {/* ── Timer card — shadcn light language ── */}
      <div style={{ position:"absolute", inset:0, display:"flex", alignItems:"center", justifyContent:"center" }}>
        <div style={{
          background: BG,
          border:`1.5px solid ${BORDER}`,
          borderRadius: R,
          boxShadow:"0 4px 24px rgba(0,0,0,0.08), 0 1px 4px rgba(0,0,0,0.04)",
          width: 220,
          overflow:"hidden",
        }}>
          {/* PRI accent bar — matches header pattern */}
          <div style={{ height:3, background: PRI }} />

          <div style={{ padding:"18px 20px 20px", textAlign:"center" }}>
            {/* Flash Sale badge */}
            <div style={{ display:"inline-flex", alignItems:"center", gap:4, background: FLASH_L, border:`1px solid ${FLASH_B}`, borderRadius: R_SM, padding:"2px 8px", marginBottom:10 }}>
              <span style={{ fontSize:9, fontWeight:800, color: FLASH, letterSpacing:1.1, textTransform:"uppercase" }}>⚡ {day.label}</span>
            </div>

            {/* Heading */}
            <div style={{ fontSize:13, fontWeight:700, color: FG, marginBottom:4, lineHeight:1.3 }}>Opens in</div>
            <div style={{ fontSize:11, color: MUTED_FG, marginBottom:14 }}>{day.date}</div>

            {/* Timer digits — MUTED tiles, FG text, BORDER border — matches header timer */}
            <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:3 }}>
              {[[h,"h"],[m,"m"],[s,"s"]].map(([val, unit], i) => (
                <div key={unit} style={{ display:"flex", alignItems:"center", gap:3 }}>
                  <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:2 }}>
                    <div style={{ background: MUTED, color: FG, border:`1.5px solid ${BORDER}`, borderRadius: R_IN, padding:"5px 10px", fontSize:18, fontWeight:800, fontVariantNumeric:"tabular-nums", minWidth:34, textAlign:"center", lineHeight:1.3 }}>{pad2(val)}</div>
                    <span style={{ fontSize:8, fontWeight:700, color: MUTED_FG, letterSpacing:0.5, textTransform:"uppercase" }}>{unit}</span>
                  </div>
                  {i < 2 && <span style={{ color: FLASH, fontWeight:900, fontSize:14, marginBottom:12 }}>:</span>}
                </div>
              ))}
            </div>

            {/* Teaser hint */}
            <div style={{ marginTop:14, fontSize:11, color: MUTED_FG, lineHeight:1.5 }}>
              {day.pricingMode === "percentage" && <><strong style={{color:FG}}>{day.percentageOff}% off</strong> everything</>}
              {day.pricingMode === "static"     && <>Any {day.minQty} items for <strong style={{color:FG}}>₹{fmt(day.staticPrice)}</strong></>}
              {day.pricingMode === "tiered"     && <>Up to <strong style={{color:FG}}>{day.tiers.at(-1).discount}% off</strong> — add more, save more</>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Tier Progress ────────────────────────────────────────────────────────────
function TierProgress({ tiers, totalQty }) {
  const maxTier  = tiers.at(-1);
  const tier     = [...tiers].reverse().find(t => totalQty >= t.min) || null;
  const nextTier = tiers.find(t => totalQty < t.min) || null;
  const pct      = Math.min(100, (totalQty / maxTier.min) * 100);
  return (
    <div style={{ background: tier ? "#f0fdf4" : MUTED, border:`1.5px solid ${tier ? "#16a34a" : BORDER}`, borderRadius: R, padding:"12px 14px", marginBottom:16, transition:"background 0.3s, border-color 0.3s" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
        <div style={{ fontSize:12.5, fontWeight:600, color: tier ? CHART2 : MUTED_FG }}>
          {tier
            ? <>🎉 <strong>{tier.discount}% off</strong> unlocked{nextTier ? ` — add ${pluralise(nextTier.min - totalQty,"more")} for ${nextTier.discount}%` : " — max discount!"}</>
            : <>Add {pluralise(tiers[0].min - totalQty,"item")} to unlock {tiers[0].discount}% off</>}
        </div>
        <div style={{ fontSize:11, fontWeight:700, color: MUTED_FG }}>{totalQty}/{maxTier.min}</div>
      </div>
      {/* Bar fill = --primary */}
      <div style={{ background: BORDER, borderRadius:99, height:6, overflow:"hidden", marginBottom:6 }}>
        <div style={{ height:"100%", borderRadius:99, width:`${pct}%`, background: tier ? "linear-gradient(90deg,#16a34a,#22c55e)" : MUTED_FG, transition:"width 0.35s cubic-bezier(0.4,0,0.2,1), background 0.3s" }} />
      </div>
      <div style={{ position:"relative", height:16 }}>
        {tiers.map((t, idx) => {
          const isFirst = idx === 0, isLast = idx === tiers.length - 1, reached = totalQty >= t.min;
          return (
            <div key={t.min} style={{ position:"absolute", left: isLast ? "auto" : isFirst ? 0 : `${(t.min / maxTier.min) * 100}%`, right: isLast ? 0 : "auto", transform:(!isFirst && !isLast) ? "translateX(-50%)" : "none", fontSize:9.5, fontWeight:700, color: reached ? CHART2 : MUTED_FG, whiteSpace:"nowrap", transition:"color 0.2s" }}>{t.discount}% off</div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Plan Selector ────────────────────────────────────────────────────────────
function PlanSelector({ day, pricing, purchaseMode, setPurchaseMode, paymentType, setPaymentType, schedule, setSchedule, showTier = true, customDeliveries, setCustomDeliveries, shipResult, onShipResolved }) {
  const { totalQty, totalMRP, finalPrice, discountAmt, tier } = pricing;
  const hasItems   = totalQty > 0;
  const hasBothPt  = day.schedules.some(s => s.paymentTypes.includes("prepaid")) && day.schedules.some(s => s.paymentTypes.includes("payg"));
  const visibleSch = day.schedules.filter(s => s.paymentTypes.includes(paymentType));
  const maxSubDisc = day.schedules.length > 0 ? Math.max(...day.schedules.map(s => s.discount)) : 0;
  const isPrepaid  = paymentType === "prepaid";
  const [rewardOpen, setRewardOpen] = useState({});

  useEffect(() => {
    if (visibleSch.length && (!schedule || !visibleSch.find(s => s.id === schedule.id))) setSchedule(visibleSch[0]);
  }, [paymentType, day.id]);

  const pill = (() => {
    if (day.pricingMode === "percentage") return { bg: FLASH_L, border: FLASH_B, color: FLASH, icon:"⚡", text:`${day.percentageOff}% off everything today` };
    if (day.pricingMode === "static")     return { bg: ACC,     border: CHART2,  color: PRI,   icon:"🎯", text:`Pick ${day.minQty} items · flat ₹${fmt(day.staticPrice)}` };
    return null;
  })();

  const cardSel  = (on) => ({ border:`${on ? 2 : 1.5}px solid ${on ? PRI : BORDER}`, background: on ? ACC : BG });
  const radio    = (on) => ({ width:18, height:18, borderRadius:"50%", border: on ? `5px solid ${PRI}` : `2px solid ${MUTED_FG}`, flexShrink:0, transition:"border 0.15s" });

  return (
    <div>
      <div style={{ fontSize:15, fontWeight:700, color: FG, marginBottom:12, letterSpacing:-0.2 }}>Choose how to buy</div>

      {pill && (
        <div style={{ display:"inline-flex", alignItems:"center", gap:6, background: pill.bg, border:`1.5px solid ${pill.border}`, borderRadius: R_SM, padding:"5px 12px", marginBottom:16 }}>
          <span style={{ fontSize:12 }}>{pill.icon}</span>
          <span style={{ fontSize:12, fontWeight:600, color: pill.color }}>{pill.text}</span>
        </div>
      )}

      {showTier && day.pricingMode === "tiered" && <TierProgress tiers={day.tiers} totalQty={totalQty} />}

      {/* One-time card */}
      <div onClick={() => setPurchaseMode("onetime")} style={{ ...cardSel(purchaseMode === "onetime"), borderRadius: R, padding:"14px 16px", cursor:"pointer", marginBottom:10, transition:"border-color 0.15s, background 0.15s" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <div style={radio(purchaseMode === "onetime")} />
            <div>
              <div style={{ fontSize:13.5, fontWeight:600, color: FG }}>One-time purchase</div>
              <div style={{ fontSize:11.5, color: MUTED_FG, marginTop:2 }}>No commitment</div>
            </div>
          </div>
          <div style={{ textAlign:"right" }}>
            {hasItems ? (
              <>
                <div style={{ fontSize:14, fontWeight:800, color: FG }}>₹{fmt(finalPrice)}</div>
                {discountAmt > 0 && <div style={{ fontSize:11, color: MUTED_FG, textDecoration:"line-through" }}>₹{fmt(totalMRP)}</div>}
              </>
            ) : (
              <div style={{ fontSize:12, color: MUTED_FG }}>{day.pricingMode === "static" ? `Pick ${day.minQty} items` : "Select items"}</div>
            )}
          </div>
        </div>
      </div>

      {/* Subscribe card */}
      {day.hasSubscription && (
        <>
          <div onClick={() => setPurchaseMode("subscribe")} style={{ ...cardSel(purchaseMode === "subscribe"), borderRadius: R, padding:"14px 16px", cursor:"pointer", marginBottom: purchaseMode === "subscribe" ? 10 : 16, position:"relative", overflow:"hidden", transition:"border-color 0.15s, background 0.15s" }}>
            <div style={{ position:"absolute", top:0, left:0, right:0, height:3, background: "linear-gradient(90deg,#7c3aed,#a855f7)", opacity: purchaseMode === "subscribe" ? 1 : 0, transition:"opacity 0.15s" }} />
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <div style={radio(purchaseMode === "subscribe")} />
                <div>
                  <div style={{ fontSize:13.5, fontWeight:600, color: FG }}>Subscribe & Lock Price</div>
                  <div style={{ fontSize:11.5, color: MUTED_FG, marginTop:2 }}>Flash price locked for all deliveries</div>
                </div>
              </div>
              <div style={{ background: "#f0fdf4", color: "#16a34a", border:"1px solid #bbf7d0", fontSize:11.5, fontWeight:700, padding:"3px 9px", borderRadius: R_SM, whiteSpace:"nowrap" }}>
                Extra {maxSubDisc}% off
              </div>
            </div>
          </div>

          {purchaseMode === "subscribe" && (
            <div style={{ marginBottom:16 }}>
              {hasBothPt && (
                <div style={{ display:"flex", background: MUTED, border:`1.5px solid ${BORDER}`, borderRadius: R_BTN, padding:3, marginBottom:12 }}>
                  {["prepaid","payg"].map(p => (
                    <button key={p} onClick={() => setPaymentType(p)} style={{ flex:1, padding:"9px 0", border:"none", borderRadius: R_IN, cursor:"pointer", fontSize:12.5, fontWeight: paymentType === p ? 700 : 500, background: paymentType === p ? PRI : "transparent", color: paymentType === p ? PRI_FG : MUTED_FG, fontFamily:"inherit", transition:"all 0.15s" }}>
                      {p === "prepaid" ? "Prepaid" : "Pay as you go"}
                    </button>
                  ))}
                </div>
              )}
              <div style={{ fontSize:10.5, fontWeight:700, color: MUTED_FG, letterSpacing:0.6, textTransform:"uppercase", marginBottom:10 }}>Pick your schedule</div>
              {visibleSch.map(s => {
                const isSelected = schedule?.id === s.id;
                const effDel = s.customerChoice ? (customDeliveries || s.minDeliveries) : s.deliveries;
                const hasRewards = !s.customerChoice && s.rewards && s.rewards.length > 0;
                const rewardLabel = hasRewards
                  ? s.rewards.length === 1 ? `Free gift on delivery ${s.rewards[0].trigger}` : `${s.rewards.length} free gifts across deliveries`
                  : null;
                return (
                  <div key={s.id} onClick={() => { setSchedule(s); if (s.customerChoice && setCustomDeliveries) setCustomDeliveries(s.minDeliveries); }}
                    style={{ ...cardSel(isSelected), borderRadius: R, padding:"12px 14px", cursor:"pointer", marginBottom:8, position:"relative", transition:"border-color 0.15s" }}>
                    {s.tag && <div style={{ position:"absolute", top:-1, right:12, background: PRI, color: PRI_FG, fontSize:9.5, fontWeight:700, padding:"3px 8px", borderRadius:"0 0 5px 5px" }}>{s.tag}</div>}
                    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
                      <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                        <div style={radio(isSelected)} />
                        <div>
                          <div style={{ fontSize:13.5, fontWeight:600, color: FG }}>{s.frequency}</div>
                          <div style={{ fontSize:11.5, color: MUTED_FG, marginTop:2 }}>
                            {s.customerChoice ? "You choose how many" : `${s.deliveries} deliveries`} · <span style={{ color: CHART2, fontWeight:600 }}>flash price locked</span>
                          </div>
                        </div>
                      </div>
                      <div style={{ background: "#f0fdf4", color: "#16a34a", border:"1px solid #bbf7d0", fontSize:12, fontWeight:700, padding:"3px 8px", borderRadius: R_SM }}>{s.discount}% OFF</div>
                    </div>
                    {/* Customer choice stepper */}
                    {s.customerChoice && isSelected && (
                      <div onClick={e => e.stopPropagation()} style={{ marginTop:12, display:"flex", alignItems:"center", gap:10 }}>
                        <div style={{ flex:1, fontSize:12, color: MUTED_FG }}>
                          How many deliveries?
                          <span style={{ display:"block", fontSize:10.5, color:"#94a3b8", marginTop:1 }}>{s.minDeliveries}–{s.maxDeliveries}</span>
                        </div>
                        <div style={{ display:"flex", alignItems:"center", border:`1.5px solid ${BORDER}`, borderRadius: R_IN, overflow:"hidden" }}>
                          <button onClick={() => setCustomDeliveries(v => Math.max(s.minDeliveries, v - 1))}
                            style={{ width:34, height:34, border:"none", fontSize:16, fontWeight:700, cursor: customDeliveries > s.minDeliveries ? "pointer" : "default", background: customDeliveries > s.minDeliveries ? MUTED : "transparent", color: customDeliveries > s.minDeliveries ? FG : BORDER, fontFamily:"inherit" }}>−</button>
                          <div style={{ width:32, textAlign:"center", fontSize:14, fontWeight:800, color: FG }}>{customDeliveries}</div>
                          <button onClick={() => setCustomDeliveries(v => Math.min(s.maxDeliveries, v + 1))}
                            style={{ width:34, height:34, border:"none", fontSize:16, fontWeight:700, cursor: customDeliveries < s.maxDeliveries ? "pointer" : "default", background: customDeliveries < s.maxDeliveries ? MUTED : "transparent", color: customDeliveries < s.maxDeliveries ? FG : BORDER, fontFamily:"inherit" }}>+</button>
                        </div>
                      </div>
                    )}
                    {/* Reward pill — clickable to expand product details */}
                    {hasRewards && (
                      <div
                        onClick={e => { e.stopPropagation(); if (isSelected) setRewardOpen(prev => ({ ...prev, [s.id]: !prev[s.id] })); }}
                        style={{ marginTop:10, display:"inline-flex", alignItems:"center", gap:6, fontSize:11.5, fontWeight:600, padding:"5px 8px", borderRadius: R_SM, cursor: isSelected ? "pointer" : "default", background: isSelected ? "#fffbeb" : MUTED, color: isSelected ? "#b45309" : MUTED_FG, border:`1px solid ${isSelected ? "#fde68a" : BORDER}` }}>
                        🎁 {rewardLabel}
                        {isSelected && <span style={{ fontSize:10 }}>{rewardOpen[s.id] ? "▲" : "▼"}</span>}
                      </div>
                    )}
                    {/* Reward detail rows — expanded product cards */}
                    {isSelected && rewardOpen[s.id] && hasRewards && (
                      <div style={{ marginTop:8, borderTop:`1px dashed ${BORDER}`, paddingTop:8, display:"flex", flexDirection:"column", gap:8 }}>
                        {s.rewards.map((r, ri) => (
                          <div key={ri} style={{ display:"flex", alignItems:"center", gap:8 }}>
                            <div style={{ width:36, height:36, borderRadius:7, background: MUTED, border:`1px solid ${BORDER}`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:20, flexShrink:0 }}>{r.img}</div>
                            <div style={{ flex:1 }}>
                              <div style={{ fontSize:11.5, fontWeight:600, color: FG }}>{r.name}</div>
                              <div style={{ fontSize:11, color: MUTED_FG }}>{r.variant} · Qty {r.qty}</div>
                            </div>
                            <div style={{ fontSize:10, fontWeight:700, color:"#b45309", background:"#fffbeb", padding:"2px 6px", borderRadius:5, border:"1px solid #fde68a", whiteSpace:"nowrap" }}>Delivery {r.trigger}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Shipping estimator — prepaid only */}
              <ShippingEstimator visible={isPrepaid && purchaseMode === "subscribe"} result={shipResult} onResolved={onShipResolved} />

              <div style={{ display:"flex", alignItems:"flex-start", gap:8, padding:"9px 12px", background: MUTED, borderRadius: R, border:`1px solid ${BORDER}`, marginTop:10 }}>
                <span style={{ fontSize:13, flexShrink:0 }}>🔄</span>
                <div style={{ fontSize:11.5, color: MUTED_FG, lineHeight:1.45 }}>Cancel, pause, or change your schedule anytime from your portal.</div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── CTA Bar ─────────────────────────────────────────────────────────────────
function CtaBar({ day, pricing, purchaseMode, paymentType, schedule, isMobile, customDeliveries, shipResult }) {
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const { totalQty, totalMRP, finalPrice, discountAmt, tier } = pricing;
  const hasItems = totalQty > 0, minMet = totalQty >= day.minQty;

  const effDel = schedule?.customerChoice ? (customDeliveries || schedule?.minDeliveries || 1) : (schedule?.deliveries || 1);
  const subDisc = schedule?.discount || 0;
  const subFinal = purchaseMode === "subscribe" && schedule ? Math.round(finalPrice * (1 - subDisc / 100)) : null;
  const isPrepaid = paymentType === "prepaid";
  const fee = shipResult?.fee || 0;
  const tax = shipResult?.tax || 0;

  // ── Build per-delivery-first breakdown rows ──
  const breakdown = (() => {
    if (!hasItems) return null;
    const rows = [];

    // One-time breakdown
    if (purchaseMode === "onetime") {
      if (day.pricingMode === "tiered") {
        rows.push({ l: `${pluralise(totalQty,"item")} subtotal`, v: `₹${fmt(totalMRP)}`, strike: true });
        if (tier) rows.push({ l: `${tier.discount}% flash discount`, v: `−₹${fmt(discountAmt)}`, green: true });
        rows.push({ l: "Total", v: `₹${fmt(finalPrice)}`, bold: true });
      } else if (day.pricingMode === "percentage") {
        rows.push({ l: `${pluralise(totalQty,"item")} subtotal`, v: `₹${fmt(totalMRP)}`, strike: true });
        rows.push({ l: `${day.percentageOff}% flash discount`, v: `−₹${fmt(discountAmt)}`, green: true });
        rows.push({ l: "Total", v: `₹${fmt(finalPrice)}`, bold: true });
      } else if (day.pricingMode === "static") {
        rows.push({ l: `${pluralise(totalQty,"item")} MRP`, v: `₹${fmt(totalMRP)}`, strike: true });
        rows.push({ l: "Flash bundle price", v: `₹${fmt(day.staticPrice)}`, bold: true });
      } else {
        rows.push({ l: "Total", v: `₹${fmt(finalPrice)}`, bold: true });
      }
      return rows;
    }

    // Subscribe breakdown — per delivery first
    if (purchaseMode === "subscribe" && subFinal !== null) {
      // Step 1: MRP
      rows.push({ l: "MRP", v: `₹${fmt(totalMRP)}`, strike: true });

      // Step 2: Flash discount (separate from sub discount)
      if (day.pricingMode === "tiered" && tier) {
        rows.push({ l: `${tier.discount}% flash discount`, v: `−₹${fmt(discountAmt)}`, green: true });
      } else if (day.pricingMode === "percentage") {
        rows.push({ l: `${day.percentageOff}% flash discount`, v: `−₹${fmt(discountAmt)}`, green: true });
      } else if (day.pricingMode === "static") {
        rows.push({ l: "Flash bundle price", v: `₹${fmt(finalPrice)}`, green: true });
      }

      // Step 3: Subscription discount (separate layer)
      if (day.pricingMode !== "static") {
        rows.push({ l: `${subDisc}% subscription discount`, v: `−₹${fmt(finalPrice - subFinal)}`, green: true });
      } else {
        const staticSubFinal = Math.round(day.staticPrice * (1 - subDisc / 100));
        rows.push({ l: `${subDisc}% subscription discount`, v: `−₹${fmt(day.staticPrice - staticSubFinal)}`, green: true });
      }

      // Step 4: Per delivery price (anchor)
      rows.push({ l: "Per delivery", v: `₹${fmt(subFinal)}`, bold: true });

      // Step 5: Prepaid multiplier + shipping/tax
      if (isPrepaid) {
        rows.push({ divider: true });
        rows.push({ multiplier: true, l: `× ${effDel} deliveries` });
        if (shipResult) {
          rows.push({ l: `Shipping (₹${fmt(fee)}/delivery)`, v: `₹${fmt(fee * effDel)}` });
          rows.push({ l: `Est. Tax (₹${fmt(tax)}/delivery)`, v: `₹${fmt(tax * effDel)}` });
          rows.push({ l: "Total", v: `₹${fmt((subFinal + fee + tax) * effDel)}`, bold: true });
        } else {
          rows.push({ l: "Shipping", v: "Add location", amber: true });
          rows.push({ l: "Est. Tax", v: "Add location", amber: true });
          rows.push({ l: "Total", v: "Pending", amber: true, bold: true });
        }
      }
      return rows;
    }

    return null;
  })();

  // ── Amount display ──
  const amount = (() => {
    if (!hasItems) return "";
    if (purchaseMode === "subscribe" && subFinal !== null) {
      if (isPrepaid) {
        if (shipResult) return `₹${fmt((subFinal + fee + tax) * effDel)}`;
        return `₹${fmt(subFinal * effDel)} + shipping`;
      }
      return `₹${fmt(subFinal)}/delivery`;
    }
    return `₹${fmt(finalPrice)}`;
  })();

  const amountNote = (() => {
    if (!hasItems) return "";
    if (purchaseMode === "subscribe" && subFinal !== null) {
      if (isPrepaid) return `${pluralise(effDel,"delivery")} prepaid · flash price locked 🔒`;
      return "per delivery · flash price locked 🔒";
    }
    if (purchaseMode === "onetime") {
      if (day.pricingMode === "tiered" && tier) return `${tier.discount}% off · ${pluralise(totalQty,"item")}`;
      if (day.pricingMode === "percentage") return `${day.percentageOff}% flash discount`;
      if (day.pricingMode === "static") return `${totalQty}/${day.maxQty} items`;
      return pluralise(totalQty, "item");
    }
    return "";
  })();

  // CTA active — for prepaid subscribe, require shipping
  const ctaActive = hasItems && minMet && (
    purchaseMode === "onetime" ||
    (purchaseMode === "subscribe" && !!schedule && (!isPrepaid || !!shipResult))
  );
  const ctaLabel = !hasItems ? "Select items"
    : !minMet ? (day.pricingMode === "static" ? `Pick ${day.minQty - totalQty} more` : `Add ${day.minQty - totalQty} more`)
    : purchaseMode === "subscribe" && !schedule ? "Choose a schedule"
    : purchaseMode === "subscribe" && isPrepaid && !shipResult ? "Add location to proceed"
    : purchaseMode === "subscribe" ? "Subscribe Now"
    : "Add to Cart";
  const ctaBg    = ctaActive ? PRI    : MUTED;
  const ctaColor = ctaActive ? PRI_FG : MUTED_FG;

  // Mobile tier strip
  const tiers   = day.pricingMode === "tiered" ? (day.tiers || []) : [];
  const maxTier = tiers.at(-1);
  const tierNow = tiers.length ? ([...tiers].reverse().find(t => totalQty >= t.min) || null) : null;
  const nextTier= tiers.length ? (tiers.find(t => totalQty < t.min) || null) : null;
  const tierPct = maxTier ? Math.min(100, (totalQty / maxTier.min) * 100) : 0;

  return (
    <div style={{ background: BG, borderTop:`1.5px solid ${BORDER}`, boxShadow:"0 -4px 20px rgba(0,0,0,0.06)" }}>

      {/* Mobile tier strip */}
      {isMobile && day.pricingMode === "tiered" && (
        <div style={{ padding:"8px 16px 7px", borderBottom:`1px solid ${BORDER}`, background: tierNow ? "#f0fdf4" : BG, transition:"background 0.4s" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:5 }}>
            <div style={{ fontSize:11.5, fontWeight:600, color: tierNow ? CHART2 : MUTED_FG, lineHeight:1.3 }}>
              {tierNow
                ? <>🎉 <strong>{tierNow.discount}% off</strong> unlocked{nextTier ? ` · add ${pluralise(nextTier.min - totalQty,"more")} for ${nextTier.discount}%` : " · max discount!"}</>
                : tiers.length ? <>Add {pluralise(tiers[0].min - totalQty,"item")} to unlock {tiers[0].discount}% off</> : null}
            </div>
            {maxTier && <div style={{ fontSize:10.5, fontWeight:700, color: MUTED_FG, flexShrink:0, marginLeft:8 }}>{totalQty}/{maxTier.min}</div>}
          </div>
          <div style={{ background: BORDER, borderRadius:99, height:4, overflow:"hidden" }}>
            <div style={{ height:"100%", borderRadius:99, width:`${tierPct}%`, background: tierNow ? "linear-gradient(90deg,#16a34a,#22c55e)" : MUTED_FG, transition:"width 0.35s cubic-bezier(0.4,0,0.2,1)" }} />
          </div>
        </div>
      )}

      {/* Breakdown */}
      {breakdownOpen && breakdown && (
        <div style={{ padding:"10px 16px 6px", borderBottom:`1px solid ${BORDER}`, background: MUTED }}>
          {breakdown.map((row, i) => {
            if (row.divider) return <div key={i} style={{ borderTop:"1px dashed #e2e8f0", margin:"8px 0 6px" }} />;
            if (row.multiplier) return <div key={i} style={{ textAlign:"center", fontSize:11, fontWeight:600, color: MUTED_FG, marginBottom:6, letterSpacing:0.2 }}>{row.l}</div>;
            return (
              <div key={i} style={{ display:"flex", justifyContent:"space-between", fontSize:12.5, marginBottom:4, borderTop: row.bold ? `1px solid ${BORDER}` : "none", paddingTop: row.bold ? 5 : 0 }}>
                <span style={{ color: row.bold ? FG : MUTED_FG, fontWeight: row.bold ? 600 : 400 }}>{row.l}</span>
                <span style={{ fontWeight: row.bold ? 700 : 400, textDecoration: row.strike ? "line-through" : "none", color: row.green ? CHART2 : row.amber ? "#d97706" : row.bold ? FG : MUTED_FG }}>{row.v}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Price + CTA */}
      <div style={{ display:"flex", alignItems:"center", padding: isMobile ? "12px 16px" : "14px 20px", gap:12 }}>
        <button onClick={() => breakdown && setBreakdownOpen(v => !v)} style={{ flex:1, background:"none", border:"none", padding:0, textAlign:"left", cursor: breakdown ? "pointer" : "default", fontFamily:"inherit" }}>
          {amount ? (
            <>
              <div style={{ fontSize:11.5, color: MUTED_FG, marginBottom:2 }}>
                {amountNote} {breakdown && <span style={{ fontSize:11, fontWeight:700, color: FG, background: MUTED, border:`1px solid ${BORDER}`, borderRadius:4, padding:"1px 5px", marginLeft:4, display:"inline-block", lineHeight:1.3 }}>{breakdownOpen ? "▾" : "▴"}</span>}
              </div>
              <div style={{ fontSize:17, fontWeight:800, color: FG, lineHeight:1.1 }}>{amount}</div>
            </>
          ) : (
            <div style={{ fontSize:13, color: MUTED_FG }}>{day.pricingMode === "static" ? `Pick ${day.minQty} items · flat ₹${fmt(day.staticPrice)}` : "Select products from the grid"}</div>
          )}
        </button>
        <button onClick={() => ctaActive && alert("✅ Proceeding to checkout!")} style={{ padding: isMobile ? "12px 22px" : "13px 26px", borderRadius: R_BTN, border:"none", background: ctaBg, color: ctaColor, fontSize:13.5, fontWeight:700, cursor: ctaActive ? "pointer" : "not-allowed", flexShrink:0, whiteSpace:"nowrap", fontFamily:"inherit", transition:"background 0.2s", letterSpacing:-0.1 }}>
          {ctaLabel}
        </button>
      </div>
    </div>
  );
}

// ─── Subscribe Nudge Pill ─────────────────────────────────────────────────────
// Slides up above the CTA bar on mobile once first item is added.
// Tap → switches to subscribe mode + scrolls to plan selector.
// ✕ → dismisses for this day session.
function SubscribeNudgePill({ day, onAccept, onDismiss, visible }) {
  const maxDisc = day.schedules.length > 0 ? Math.max(...day.schedules.map(s => s.discount)) : 0;
  return (
    <div style={{
      // Slide in/out via transform + opacity
      transform: visible ? "translateY(0)" : "translateY(100%)",
      opacity:   visible ? 1 : 0,
      transition: "transform 0.28s cubic-bezier(0.34,1.56,0.64,1), opacity 0.22s ease",
      // Layout
      display: "flex", alignItems: "center", gap: 10,
      padding: "10px 14px 10px 14px",
      background: PRI,           // --primary dark olive
      borderTop: `1px solid rgba(255,255,255,0.15)`,
    }}>
      {/* Lock icon */}
      <span style={{ fontSize: 15, flexShrink: 0 }}>🔒</span>
      {/* Copy */}
      <button onClick={onAccept} style={{ flex: 1, background: "none", border: "none", padding: 0, textAlign: "left", cursor: "pointer", fontFamily: "inherit" }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: PRI_FG, lineHeight: 1.35 }}>
          Lock this flash price forever
        </div>
        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.65)", marginTop: 1 }}>
          Subscribe & save an extra {maxDisc}% on every order →
        </div>
      </button>
      {/* Dismiss ✕ */}
      <button onClick={(e) => { e.stopPropagation(); onDismiss(); }} style={{ background: "rgba(255,255,255,0.12)", border: "none", color: "rgba(255,255,255,0.7)", width: 24, height: 24, borderRadius: R_SM, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, cursor: "pointer", flexShrink: 0, fontFamily: "inherit", lineHeight: 1 }}>
        ✕
      </button>
    </div>
  );
}

// ─── Scroll Down Pill ────────────────────────────────────────────────────────
// Floats above product grid on mobile — fades out once user scrolls to purchase section
function ScrollDownPill({ visible, onClick }) {
  return (
    <div style={{
      position:"fixed", bottom:140, left:"50%", transform: visible ? "translateX(-50%) translateY(0)" : "translateX(-50%) translateY(20px)",
      opacity: visible ? 1 : 0, pointerEvents: visible ? "auto" : "none",
      transition:"opacity 0.3s, transform 0.3s",
      zIndex:45,
    }}>
      {/* Fade glow behind pill */}
      <div style={{ position:"absolute", inset:"-30px -40px", background:"radial-gradient(ellipse at center, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.7) 40%, transparent 70%)", pointerEvents:"none" }} />
      <button onClick={onClick} style={{
        position:"relative",
        display:"flex", alignItems:"center", gap:6,
        padding:"10px 18px",
        background: PRI, color: PRI_FG,
        border:"none", borderRadius:99,
        fontSize:12.5, fontWeight:700,
        cursor:"pointer", fontFamily:"inherit",
        boxShadow:"0 4px 20px rgba(0,0,0,0.15), 0 1px 4px rgba(0,0,0,0.1)",
      }}>
        <span>Subscribe & save more</span>
        <span style={{ fontSize:14, lineHeight:1 }}>↓</span>
      </button>
    </div>
  );
}

// ─── Flash Sale Page ──────────────────────────────────────────────────────────
export default function FlashSalePage() {
  const now      = useNow();
  const width    = useWindowWidth();
  const isMobile = width < 768;

  const saleDisplay = getSaleDisplay(SALE.days, now);
  const [activeDayId,  setActiveDayId]  = useState(() => getSaleDisplay(SALE.days, Date.now()).activeDayId);
  const [qtys,         setQtys]         = useState({});
  const [variants,     setVariants]     = useState(() => initVariants(SALE.days[0].products));
  const [purchaseMode, setPurchaseMode] = useState("onetime");
  const [paymentType,  setPaymentType]  = useState("prepaid");
  const [schedule,     setSchedule]     = useState(null);
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [customDeliveries, setCustomDeliveries] = useState(4);
  const [shipResult, setShipResult] = useState(null);
  const [scrollPillVisible, setScrollPillVisible] = useState(false);

  // Ref to the plan selector card on mobile — for scroll-to on nudge tap
  const planSelectorRef = useRef(null);

  useEffect(() => {
    const d = SALE.days.find(d => d.id === activeDayId);
    if (d && getDayState(d, now) === "ended") setActiveDayId(getSaleDisplay(SALE.days, now).activeDayId);
  }, [now]);
  useEffect(() => {
    const d = SALE.days.find(d => d.id === activeDayId); if (!d) return;
    setQtys({}); setVariants(initVariants(d.products)); setPurchaseMode("onetime"); setSchedule(null);
    setNudgeDismissed(false); setCustomDeliveries(4); setShipResult(null);
  }, [activeDayId]);

  const activeDay = SALE.days.find(d => d.id === activeDayId);
  const isLocked  = getDayState(activeDay, now) !== "live";
  const pricing   = computePrice(activeDay, qtys, variants);
  const totalQty  = pricing.totalQty;

  // Nudge: visible on mobile once ≥1 item added, subscribe available, not yet on subscribe, not dismissed
  const showNudge = isMobile
    && totalQty > 0
    && activeDay.hasSubscription
    && purchaseMode !== "subscribe"
    && !nudgeDismissed;

  const handleNudgeAccept = () => {
    setPurchaseMode("subscribe");
    // Scroll plan selector into view with a brief delay (let state update render first)
    setTimeout(() => {
      if (planSelectorRef.current) {
        planSelectorRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 80);
  };

  const handleVariantChange = (pid, lvlIdx, opt) => setVariants(p => ({ ...p, [pid]: { ...(p[pid] || {}), [lvlIdx]: opt } }));
  const handleQtyChange = (pid, newQty) => {
    const total = Object.values(qtys).reduce((a, b) => a + b, 0);
    if (newQty > (qtys[pid] || 0) && activeDay.maxQty !== null && total >= activeDay.maxQty) return;
    setQtys(p => ({ ...p, [pid]: Math.max(0, newQty) }));
  };
  // If user switches to subscribe manually, treat nudge as resolved
  const handleSetPurchaseMode = (mode) => {
    setPurchaseMode(mode);
    if (mode === "subscribe") setNudgeDismissed(true);
  };

  // Scroll pill: show once items added, hide once plan selector is in viewport
  useEffect(() => {
    if (!isMobile || totalQty === 0) { setScrollPillVisible(false); return; }
    const el = planSelectorRef.current;
    if (!el) { setScrollPillVisible(true); return; }
    const obs = new IntersectionObserver(([e]) => setScrollPillVisible(!e.isIntersecting), { threshold: 0.1 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [isMobile, totalQty]);

  const handleScrollPillClick = () => {
    if (planSelectorRef.current) planSelectorRef.current.scrollIntoView({ behavior:"smooth", block:"start" });
  };

  const header = (
    <div style={{ background: BG, flexShrink:0, borderBottom:`1px solid ${BORDER}`, ...(isMobile ? { position:"sticky", top:0, zIndex:50 } : {}) }}>
      {/* Thin PRI accent bar at top — brand anchor, replaces full dark fill */}
      <div style={{ height:3, background: PRI }} />
      <div style={{ padding: isMobile ? "12px 16px 10px" : "16px 32px 12px" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
          <div>
            {/* Flash Sale label — FLASH orange, small caps */}
            <div style={{ display:"inline-flex", alignItems:"center", gap:5, background: FLASH_L, border:`1px solid ${FLASH_B}`, borderRadius: R_SM, padding:"2px 8px", marginBottom:5 }}>
              <span style={{ fontSize:9.5, fontWeight:800, color: FLASH, letterSpacing:1.2, textTransform:"uppercase" }}>⚡ Flash Sale</span>
            </div>
            <div style={{ fontSize: isMobile ? 16 : 20, fontWeight:800, color: FG, letterSpacing:-0.4, lineHeight:1.2 }}>{SALE.name}</div>
          </div>
          {/* Timer — right-aligned, label above */}
          <div style={{ textAlign:"right", flexShrink:0, marginLeft:16 }}>
            <div style={{ fontSize:10, fontWeight:600, color: MUTED_FG, marginBottom:5 }}>{saleDisplay.label}</div>
            <Timer target={saleDisplay.target} now={now} small={isMobile} />
          </div>
        </div>
        {/* Day tabs — bottom-flush, scroll within header */}
        <DayTabs days={SALE.days} activeDayId={activeDayId} onSelect={setActiveDayId} now={now} />
      </div>
    </div>
  );

  const productGrid = (
    <div style={{ padding: isMobile ? "16px 16px" : "24px 28px" }}>
      {isLocked ? <LockedDay day={activeDay} now={now} /> : (
        <div style={{ display:"grid", gridTemplateColumns: isMobile ? "repeat(2,1fr)" : "repeat(3,1fr)", columnGap: isMobile ? 10 : 16, rowGap: 12 }}>
          {activeDay.products.map(p => {
            const total      = Object.values(qtys).reduce((a, b) => a + b, 0);
            const maxReached = activeDay.maxQty !== null && total >= activeDay.maxQty && !(qtys[p.id] > 0);
            return <ProductCard key={p.id} product={p} day={activeDay} qty={qtys[p.id] || 0} variants={variants[p.id]} onVariantChange={(lvl, opt) => handleVariantChange(p.id, lvl, opt)} onQtyChange={n => handleQtyChange(p.id, n)} maxReached={maxReached} />;
          })}
        </div>
      )}
    </div>
  );

  const lockedPanel = (
    <div style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", padding:"32px 28px", textAlign:"center" }}>
      <div style={{ fontSize:32, marginBottom:14 }}>🔒</div>
      <div style={{ fontSize:16, fontWeight:700, color: FG, marginBottom:8 }}>{activeDay.label} is locked</div>
      <div style={{ fontSize:13, color: MUTED_FG, lineHeight:1.6, marginBottom:20 }}>
        {activeDay.pricingMode === "percentage" && `${activeDay.percentageOff}% off everything when this day opens.`}
        {activeDay.pricingMode === "static"     && `Pick any ${activeDay.minQty} products for a flat ₹${fmt(activeDay.staticPrice)}.`}
        {activeDay.pricingMode === "tiered"     && `Up to ${activeDay.tiers.at(-1).discount}% off — add more items to unlock bigger discounts.`}
        {activeDay.pricingMode === "sum"        && "Products at regular prices — no discount."}
      </div>
      {activeDay.hasSubscription && (
        <div style={{ display:"inline-flex", alignItems:"center", gap:6, background: "#f0fdf4", border:"1.5px solid #bbf7d0", borderRadius: R_SM, padding:"7px 14px" }}>
          <span style={{ fontSize:12 }}>🔒</span>
          <span style={{ fontSize:12, fontWeight:600, color: "#16a34a" }}>Subscribe to lock in the flash price</span>
        </div>
      )}
    </div>
  );

  if (!isMobile) {
    return (
      <div style={{ fontFamily:"'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif", height:"100vh", display:"flex", flexDirection:"column", overflow:"hidden", background: MUTED }}>
        {header}
        <div style={{ flex:1, display:"flex", overflow:"hidden", minHeight:0 }}>
          <div style={{ flex:"0 0 60%", overflowY:"auto", minHeight:0, background: MUTED }}>
            {productGrid}
          </div>
          <div style={{ flex:"0 0 40%", display:"flex", flexDirection:"column", borderLeft:`1.5px solid ${BORDER}`, background: BG, overflow:"hidden", minHeight:0 }}>
            {isLocked ? lockedPanel : (
              <>
                <div style={{ flex:1, overflowY:"auto", minHeight:0, padding:"24px 24px 8px" }}>
                  <PlanSelector day={activeDay} pricing={pricing} purchaseMode={purchaseMode} setPurchaseMode={setPurchaseMode} paymentType={paymentType} setPaymentType={setPaymentType} schedule={schedule} setSchedule={setSchedule} customDeliveries={customDeliveries} setCustomDeliveries={setCustomDeliveries} shipResult={shipResult} onShipResolved={setShipResult} />
                </div>
                <CtaBar day={activeDay} pricing={pricing} purchaseMode={purchaseMode} paymentType={paymentType} schedule={schedule} isMobile={false} customDeliveries={customDeliveries} shipResult={shipResult} />
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ fontFamily:"'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif", minHeight:"100vh", display:"flex", flexDirection:"column", background: MUTED }}>
      {header}
      <div style={{ flex:1, paddingBottom: showNudge ? 130 : 90 }}>
        {productGrid}
        {!isLocked && (
          <div ref={planSelectorRef} style={{ margin:"0 16px 24px", padding:"20px 20px 4px", background: BG, borderRadius: R, border:`1.5px solid ${BORDER}` }}>
            <PlanSelector day={activeDay} pricing={pricing} purchaseMode={purchaseMode} setPurchaseMode={handleSetPurchaseMode} paymentType={paymentType} setPaymentType={setPaymentType} schedule={schedule} setSchedule={setSchedule} showTier={false} customDeliveries={customDeliveries} setCustomDeliveries={setCustomDeliveries} shipResult={shipResult} onShipResolved={setShipResult} />
          </div>
        )}
      </div>
      {!isLocked && (
        <div style={{ position:"sticky", bottom:0, zIndex:40 }}>
          {/* Subscribe nudge — slides up above CTA once first item added */}
          {activeDay.hasSubscription && (
            <SubscribeNudgePill
              day={activeDay}
              visible={showNudge}
              onAccept={handleNudgeAccept}
              onDismiss={() => setNudgeDismissed(true)}
            />
          )}
          <CtaBar day={activeDay} pricing={pricing} purchaseMode={purchaseMode} paymentType={paymentType} schedule={schedule} isMobile customDeliveries={customDeliveries} shipResult={shipResult} />
        </div>
      )}
      <ScrollDownPill visible={scrollPillVisible && !showNudge} onClick={handleScrollPillClick} />
    </div>
  );
}
