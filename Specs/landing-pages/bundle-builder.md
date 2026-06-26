import { useState, useEffect, useRef } from "react";

// ╔══════════════════════════════════════════════════════════════════╗
// ║  BUNDLE BUILDER PAGE — Standalone bundle building page.         ║
// ║  Supports Fixed (curated) and BYOB (build your own box) modes.  ║
// ╚══════════════════════════════════════════════════════════════════╝

// ─── Design Tokens — widget v2 language ─────────────────────────────────────
const BG       = "#ffffff";
const FG       = "#0f172a";
const PRI      = "#0f172a";
const PRI_FG   = "#ffffff";
const MUTED    = "#f8fafc";
const MUTED_FG = "#64748b";
const SEC_FG   = "#334155"; // secondary text (darker than MUTED_FG)
const BORDER   = "#e2e8f0";
const ACC      = "#f8fafc"; // selected card fill
const SAVE     = "#16a34a"; // savings green
const SAVE_L   = "#f0fdf4";
const SAVE_B   = "#bbf7d0";
const REWARD   = "#b45309";
const REWARD_L = "#fffbeb";
const REWARD_B = "#fde68a";

const R     = 12;
const R_BTN = 10;
const R_IN  = 8;
const R_SM  = 6;

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmt       = (n) => n.toLocaleString("en-IN");
const pluralise = (n, w) => `${n} ${w}${n !== 1 ? "s" : ""}`;
const toTitle   = (s) => s.replace(/\w\S*/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());

function useWindowWidth() {
  const [w, set] = useState(typeof window !== "undefined" ? window.innerWidth : 1200);
  useEffect(() => { const h = () => set(window.innerWidth); window.addEventListener("resize", h, { passive: true }); return () => window.removeEventListener("resize", h); }, []);
  return w;
}

// ─── Location & Shipping Data ────────────────────────────────────────────────
const COUNTRIES = ["India", "United States", "UAE", "Singapore"];
const STATES_IN = ["Maharashtra", "Karnataka", "Delhi", "Tamil Nadu", "Gujarat", "Rajasthan"];
const SHIPPING_RATES = [
  { code: "standard", title: "Standard Shipping", price: 99,  estimatedDays: "5-7 business days" },
  { code: "express",  title: "Express Shipping",  price: 149, estimatedDays: "2-3 business days" },
  { code: "overnight",title: "Overnight Shipping", price: 249, estimatedDays: "Next business day" },
];

// ─── Pricing Engine ──────────────────────────────────────────────────────────
function getActivePrice(product, selectedVariants) {
  if (!selectedVariants) return product.mrp;
  for (let i = 0; i < (product.variantLevels || []).length; i++) {
    const lvl = product.variantLevels[i];
    if (lvl.prices) { const chosen = selectedVariants[i] ?? lvl.options[0]; return lvl.prices[chosen] ?? product.mrp; }
  }
  return product.mrp;
}

function computePrice(bundle, qtys, variants = {}) {
  const totalQty = Object.values(qtys).reduce((a, b) => a + b, 0);
  const totalMRP = bundle.products.reduce((s, p) => s + getActivePrice(p, variants[p.id]) * (qtys[p.id] || 0), 0);

  if (bundle.pricingMode === "sum")        return { totalQty, totalMRP, finalPrice: totalMRP, discountAmt: 0, tier: null, nextTier: null };
  if (bundle.pricingMode === "percentage") return { totalQty, totalMRP, finalPrice: Math.round(totalMRP * (1 - bundle.percentageOff / 100)), discountAmt: Math.round(totalMRP * bundle.percentageOff / 100), tier: null, nextTier: null };
  if (bundle.pricingMode === "static")     return { totalQty, totalMRP, finalPrice: bundle.staticPrice, discountAmt: Math.max(0, totalMRP - bundle.staticPrice), tier: null, nextTier: null };
  if (bundle.pricingMode === "bxgy") {
    const disc = bundle.getDiscount || 100;
    const buyTotal = bundle.products.filter(p => p.role === "buy").reduce((s, p) => s + getActivePrice(p, variants[p.id]) * (qtys[p.id] || 0), 0);
    const getMRP   = bundle.products.filter(p => p.role === "get").reduce((s, p) => s + getActivePrice(p, variants[p.id]) * (qtys[p.id] || 0), 0);
    const getAfter = Math.round(getMRP * (1 - disc / 100));
    const finalPrice = buyTotal + getAfter;
    return { totalQty, totalMRP, finalPrice, discountAmt: getMRP - getAfter, tier: null, nextTier: null, buyTotal, getMRP, getDiscount: disc };
  }

  // Tiered
  const tiers = bundle.tiers || [];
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

// ─── Shipping Estimator ─────────────────────────────────────────────────────
function ShippingEstimator({ visible, result, onResolved }) {
  const [open, setOpen] = useState(false);
  const [country, setCountry] = useState("India");
  const [state, setState] = useState("");
  const [pin, setPin] = useState("");
  const [ratesFetched, setRatesFetched] = useState(false);
  const [selectedShipping, setSelectedShipping] = useState(null);

  if (!visible) return null;
  const resolved = !!result;
  const sel = { width:"100%", padding:"9px 12px", borderRadius: R_IN, border:`1.5px solid ${BORDER}`, fontSize:13, outline:"none", background: BG, fontFamily:"inherit", color: FG };

  const handleGetRates = () => {
    if (pin.length >= 4) {
      setRatesFetched(true);
      const defaultRate = SHIPPING_RATES[0];
      setSelectedShipping(defaultRate);
      onResolved({ fee: defaultRate.price, tax: 45, title: defaultRate.title });
    }
  };

  const handleSelectShipping = (rate) => {
    setSelectedShipping(rate);
    onResolved({ fee: rate.price, tax: 45, title: rate.title });
  };

  const resetRates = () => {
    setRatesFetched(false);
    setSelectedShipping(null);
    onResolved(null);
  };

  return (
    <div style={{ borderTop:`1px solid ${BORDER}`, marginTop:12, paddingTop:12 }}>
      <button onClick={() => setOpen(v => !v)} style={{ display:"flex", alignItems:"center", gap:6, background:"none", border:"none", cursor:"pointer", padding:0, width:"100%", textAlign:"left", fontFamily:"inherit" }}>
        <span>📍</span>
        <span style={{ fontSize:12.5, fontWeight:500, color: resolved ? SAVE : MUTED_FG }}>
          {resolved ? `${state || country} · ${result.title} · ₹${fmt(result.fee)}/delivery` : "Add location for shipping & tax"}
        </span>
        {!resolved && <span style={{ fontSize:10, fontWeight:700, padding:"2px 6px", borderRadius:4, background:"#fef3c7", color:"#d97706", border:"1px solid #fde68a" }}>Required</span>}
        <span style={{ marginLeft:"auto", fontSize:11, color: MUTED_FG }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ marginTop:10, display:"flex", flexDirection:"column", gap:8 }}>
          <select value={country} onChange={e => { setCountry(e.target.value); setState(""); resetRates(); }} style={sel}>
            {COUNTRIES.map(c => <option key={c}>{c}</option>)}
          </select>
          {country === "India" && (
            <select value={state} onChange={e => { setState(e.target.value); resetRates(); }} style={{ ...sel, color: state ? FG : MUTED_FG }}>
              <option value="">Select state</option>
              {STATES_IN.map(s => <option key={s}>{s}</option>)}
            </select>
          )}
          <div style={{ display:"flex", gap:8 }}>
            <input placeholder="Pincode / ZIP" value={pin} onChange={e => { setPin(e.target.value); resetRates(); }} style={{ ...sel, flex:1 }} />
            <button onClick={handleGetRates}
              style={{ padding:"9px 14px", borderRadius: R_IN, border:"none", background: pin.length >= 4 ? PRI : MUTED, color: pin.length >= 4 ? PRI_FG : MUTED_FG, fontSize:12.5, fontWeight:700, cursor: pin.length >= 4 ? "pointer" : "not-allowed", fontFamily:"inherit", whiteSpace:"nowrap" }}>
              Get Rates
            </button>
          </div>

          {/* Shipping options — shown after Get Rates */}
          {ratesFetched && (
            <div style={{ marginTop:4, paddingTop:8, borderTop:`1px solid ${BORDER}` }}>
              <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:8 }}>
                <span style={{ fontSize:12 }}>🚚</span>
                <span style={{ fontSize:12, fontWeight:600, color: FG }}>Choose Shipping</span>
              </div>
              <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                {SHIPPING_RATES.map(rate => {
                  const isActive = selectedShipping?.code === rate.code;
                  return (
                    <label key={rate.code} onClick={() => handleSelectShipping(rate)}
                      style={{
                        display:"flex", alignItems:"center", gap:10, padding:"10px 12px", borderRadius: R,
                        cursor:"pointer", transition:"all 0.15s",
                        border: isActive ? `2px solid ${PRI}` : `1.5px solid ${BORDER}`,
                        background: isActive ? ACC : BG,
                      }}>
                      <div style={{ width:16, height:16, borderRadius:"50%", border: isActive ? `5px solid ${PRI}` : `2px solid ${MUTED_FG}`, flexShrink:0, transition:"border 0.15s" }} />
                      <div style={{ flex:1, minWidth:0 }}>
                        <span style={{ fontSize:12.5, fontWeight:500, color: FG }}>{rate.title}</span>
                        <span style={{ fontSize:11, color: MUTED_FG, marginLeft:6 }}>{rate.estimatedDays}</span>
                      </div>
                      <span style={{ fontSize:12.5, fontWeight:700, color: FG, flexShrink:0 }}>₹{fmt(rate.price)}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Inline SVG Product Image ────────────────────────────────────────────────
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

// ─── Confetti burst (canvas-based, fires once) ──────────────────────────────
function useConfetti() {
  const ref = useRef(null);
  const firedRef = useRef(false);

  const fire = () => {
    if (firedRef.current) return;
    firedRef.current = true;
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * 2;
    canvas.height = rect.height * 2;
    ctx.scale(2, 2);
    const W = rect.width, H = rect.height;

    const colors = ["#16a34a","#22c55e","#fbbf24","#f97316","#8b5cf6","#ec4899","#06b6d4"];
    const pieces = Array.from({ length: 40 }, () => ({
      x: W / 2 + (Math.random() - 0.5) * W * 0.3,
      y: H / 2,
      vx: (Math.random() - 0.5) * 8,
      vy: -(Math.random() * 6 + 3),
      r: Math.random() * 3 + 2,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * 360,
      vr: (Math.random() - 0.5) * 12,
      shape: Math.random() > 0.5 ? "circle" : "rect",
      life: 1,
    }));

    let frame;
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
    return () => cancelAnimationFrame(frame);
  };

  const reset = () => { firedRef.current = false; };

  return { ref, fire, reset };
}

// ─── Bundle Data ─────────────────────────────────────────────────────────────

const BUNDLES = [
  {
    id: "harvest-box",
    name: "Harvest Essentials Box",
    selectorLabel: "BYOB",
    description: "Curate your own box of farm-fresh pantry staples — the more you add, the more you save.",
    mode: "byob",                // "fixed" or "byob"
    pricingMode: "tiered",       // "tiered", "percentage", "static", "sum"
    tiers: [
      { min: 2, discount: 10 },
      { min: 4, discount: 20 },
      { min: 6, discount: 30 },
    ],
    minItems: 2,
    maxItems: 8,
    products: [
      { id: 1, name: "Arabica Blend Coffee",    visual: { bg1:"#2c1a0e", bg2:"#5c3317", icon:"☕" }, mrp: 599, variantLevels: [{ name:"Size", options:["250g","500g","1kg"], prices:{"250g":599,"500g":999,"1kg":1799} }, { name:"Grind", options:["Whole Bean","Coarse","Fine"] }] },
      { id: 2, name: "Desi Cow Ghee Bilona",    visual: { bg1:"#fef3c7", bg2:"#fbbf24", icon:"🫙" }, mrp: 699, variantLevels: [{ name:"Size", options:["500g","1kg"], prices:{"500g":699,"1kg":1299} }] },
      { id: 3, name: "Forest Honey Raw",         visual: { bg1:"#92400e", bg2:"#d97706", icon:"🍯" }, mrp: 399, variantLevels: [{ name:"Variety", options:["Wild","Acacia","Eucalyptus"], prices:{"Wild":399,"Acacia":449,"Eucalyptus":479} }] },
      { id: 4, name: "Cold Pressed Coconut Oil", visual: { bg1:"#d1fae5", bg2:"#6ee7b7", icon:"🥥" }, mrp: 299, variantLevels: [{ name:"Size", options:["500ml","1L"], prices:{"500ml":299,"1L":549} }] },
      { id: 5, name: "Moringa Leaf Powder",      visual: { bg1:"#14532d", bg2:"#16a34a", icon:"🌿" }, mrp: 249, variantLevels: [{ name:"Pack", options:["100g","200g","300g"], prices:{"100g":249,"200g":449,"300g":599} }] },
      { id: 6, name: "A2 Turmeric Powder",       visual: { bg1:"#78350f", bg2:"#f59e0b", icon:"🌾" }, mrp: 199, variantLevels: [{ name:"Size", options:["100g","250g"], prices:{"100g":199,"250g":429} }] },
      { id: 7, name: "Groundnut Oil",            visual: { bg1:"#fffbeb", bg2:"#fcd34d", icon:"🫒" }, mrp: 349, variantLevels: [{ name:"Size", options:["1L","2L","5L"], prices:{"1L":349,"2L":649,"5L":1499} }] },
      { id: 8, name: "Khapli Wheat Flour",       visual: { bg1:"#d4b896", bg2:"#a07850", icon:"🌾" }, mrp: 189, variantLevels: [{ name:"Weight", options:["1kg","5kg","10kg"], prices:{"1kg":189,"5kg":849,"10kg":1599} }] },
    ],
  },
  {
    id: "coffee-sampler",
    name: "Coffee Sampler Pack",
    selectorLabel: "Fixed Bundle",
    description: "Three expertly curated coffees — just pick your preferred grind for each.",
    mode: "fixed",
    pricingMode: "static",
    staticPrice: 1499,
    minItems: 3,
    maxItems: 3,
    fixedQuantities: { 15: 1, 16: 1, 17: 1 },
    products: [
      { id: 15, name: "Premium Arabica Coffee", visual: { bg1:"#1c0a00", bg2:"#7c2d12", icon:"☕" }, mrp: 799, variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":799,"500g":1499} }, { name:"Grind", options:["Whole Bean","Fine"] }] },
      { id: 16, name: "Hazelnut Blend",          visual: { bg1:"#3b1f0a", bg2:"#92400e", icon:"🌰" }, mrp: 649, variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":649,"500g":1199} }] },
      { id: 17, name: "Espresso Pods",           visual: { bg1:"#111827", bg2:"#374151", icon:"⚡" }, mrp: 549, variantLevels: [{ name:"Count", options:["20 pods","40 pods"], prices:{"20 pods":549,"40 pods":999} }] },
    ],
  },
  {
    id: "tea-treat",
    name: "Tea Lover's Treat",
    selectorLabel: "Buy X Get Y",
    description: "Buy two artisan teas and get a jar of forest honey on us — completely free.",
    mode: "fixed",
    pricingMode: "bxgy",
    getDiscount: 100,            // percentage off the "get" items (100 = free)
    minItems: 3,
    maxItems: 3,
    fixedQuantities: { 30: 1, 31: 1, 32: 1 },
    products: [
      { id: 30, name: "Darjeeling First Flush",  visual: { bg1:"#365314", bg2:"#65a30d", icon:"🍵" }, mrp: 499, role: "buy",  variantLevels: [{ name:"Size", options:["50g","100g","200g"], prices:{"50g":499,"100g":899,"200g":1699} }, { name:"Format", options:["Loose Leaf","Tea Bags"] }] },
      { id: 31, name: "Assam CTC Bold",          visual: { bg1:"#78350f", bg2:"#b45309", icon:"🫖" }, mrp: 349, role: "buy",  variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":349,"500g":649} }] },
      { id: 32, name: "Forest Honey Raw",         visual: { bg1:"#92400e", bg2:"#d97706", icon:"🍯" }, mrp: 399, role: "get", variantLevels: [{ name:"Variety", options:["Wild","Acacia","Eucalyptus"], prices:{"Wild":399,"Acacia":449,"Eucalyptus":479} }] },
    ],
  },

  // ─── Subscription variants (same products, with schedules) ────────────────
  {
    id: "harvest-box-sub",
    name: "Harvest Essentials Box",
    selectorLabel: "BYOB (Sub)",
    description: "Curate your own box of farm-fresh pantry staples — subscribe for extra savings on every delivery.",
    mode: "byob",
    pricingMode: "tiered",
    tiers: [
      { min: 2, discount: 10 },
      { min: 4, discount: 20 },
      { min: 6, discount: 30 },
    ],
    minItems: 2,
    maxItems: 8,
    hasSubscription: true,
    schedules: [
      { id: 1, frequency: "Every month", deliveries: 6, discount: 15, tag: "Most Popular", paymentTypes: ["prepaid","payg"], rewards: [{ name: "Harvest Tote Bag", variant: "Natural Cotton", qty: 1, trigger: 3, img: "🎒" }] },
      { id: 2, frequency: "Every 2 months", customerChoice: true, minDeliveries: 2, maxDeliveries: 12, discount: 10, tag: null, paymentTypes: ["prepaid","payg"], rewards: [] },
    ],
    products: [
      { id: 1, name: "Arabica Blend Coffee",    visual: { bg1:"#2c1a0e", bg2:"#5c3317", icon:"☕" }, mrp: 599, variantLevels: [{ name:"Size", options:["250g","500g","1kg"], prices:{"250g":599,"500g":999,"1kg":1799} }, { name:"Grind", options:["Whole Bean","Coarse","Fine"] }] },
      { id: 2, name: "Desi Cow Ghee Bilona",    visual: { bg1:"#fef3c7", bg2:"#fbbf24", icon:"🫙" }, mrp: 699, variantLevels: [{ name:"Size", options:["500g","1kg"], prices:{"500g":699,"1kg":1299} }] },
      { id: 3, name: "Forest Honey Raw",         visual: { bg1:"#92400e", bg2:"#d97706", icon:"🍯" }, mrp: 399, variantLevels: [{ name:"Variety", options:["Wild","Acacia","Eucalyptus"], prices:{"Wild":399,"Acacia":449,"Eucalyptus":479} }] },
      { id: 4, name: "Cold Pressed Coconut Oil", visual: { bg1:"#d1fae5", bg2:"#6ee7b7", icon:"🥥" }, mrp: 299, variantLevels: [{ name:"Size", options:["500ml","1L"], prices:{"500ml":299,"1L":549} }] },
      { id: 5, name: "Moringa Leaf Powder",      visual: { bg1:"#14532d", bg2:"#16a34a", icon:"🌿" }, mrp: 249, variantLevels: [{ name:"Pack", options:["100g","200g","300g"], prices:{"100g":249,"200g":449,"300g":599} }] },
      { id: 6, name: "A2 Turmeric Powder",       visual: { bg1:"#78350f", bg2:"#f59e0b", icon:"🌾" }, mrp: 199, variantLevels: [{ name:"Size", options:["100g","250g"], prices:{"100g":199,"250g":429} }] },
      { id: 7, name: "Groundnut Oil",            visual: { bg1:"#fffbeb", bg2:"#fcd34d", icon:"🫒" }, mrp: 349, variantLevels: [{ name:"Size", options:["1L","2L","5L"], prices:{"1L":349,"2L":649,"5L":1499} }] },
      { id: 8, name: "Khapli Wheat Flour",       visual: { bg1:"#d4b896", bg2:"#a07850", icon:"🌾" }, mrp: 189, variantLevels: [{ name:"Weight", options:["1kg","5kg","10kg"], prices:{"1kg":189,"5kg":849,"10kg":1599} }] },
    ],
  },
  {
    id: "coffee-sampler-sub",
    name: "Coffee Sampler Pack",
    selectorLabel: "Fixed (Sub)",
    description: "Three expertly curated coffees — subscribe to lock in your sampler price every month.",
    mode: "fixed",
    pricingMode: "static",
    staticPrice: 1499,
    minItems: 3,
    maxItems: 3,
    fixedQuantities: { 15: 1, 16: 1, 17: 1 },
    hasSubscription: true,
    schedules: [
      { id: 1, frequency: "Every month", deliveries: 6, discount: 10, tag: "Popular", paymentTypes: ["prepaid","payg"], rewards: [{ name: "Coffee Mug Set", variant: "Ceramic White", qty: 1, trigger: 3, img: "☕" }] },
      { id: 2, frequency: "Every 2 weeks", deliveries: 12, discount: 15, tag: "Best Value", paymentTypes: ["prepaid","payg"], rewards: [] },
    ],
    products: [
      { id: 15, name: "Premium Arabica Coffee", visual: { bg1:"#1c0a00", bg2:"#7c2d12", icon:"☕" }, mrp: 799, variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":799,"500g":1499} }, { name:"Grind", options:["Whole Bean","Fine"] }] },
      { id: 16, name: "Hazelnut Blend",          visual: { bg1:"#3b1f0a", bg2:"#92400e", icon:"🌰" }, mrp: 649, variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":649,"500g":1199} }] },
      { id: 17, name: "Espresso Pods",           visual: { bg1:"#111827", bg2:"#374151", icon:"⚡" }, mrp: 549, variantLevels: [{ name:"Count", options:["20 pods","40 pods"], prices:{"20 pods":549,"40 pods":999} }] },
    ],
  },
  {
    id: "tea-treat-sub",
    name: "Tea Lover's Treat",
    selectorLabel: "BxGy (Sub)",
    description: "Buy two artisan teas and get honey free — subscribe to receive this treat every month at an extra discount.",
    mode: "fixed",
    pricingMode: "bxgy",
    getDiscount: 100,
    minItems: 3,
    maxItems: 3,
    fixedQuantities: { 30: 1, 31: 1, 32: 1 },
    hasSubscription: true,
    schedules: [
      { id: 1, frequency: "Every month", deliveries: 6, discount: 12, tag: "Most Popular", paymentTypes: ["prepaid","payg"], rewards: [{ name: "Tea Sampler Box", variant: "6 Varieties", qty: 1, trigger: 4, img: "🎁" }] },
      { id: 2, frequency: "Every 3 months", customerChoice: true, minDeliveries: 2, maxDeliveries: 8, discount: 8, tag: null, paymentTypes: ["prepaid","payg"], rewards: [] },
    ],
    products: [
      { id: 30, name: "Darjeeling First Flush",  visual: { bg1:"#365314", bg2:"#65a30d", icon:"🍵" }, mrp: 499, role: "buy",  variantLevels: [{ name:"Size", options:["50g","100g","200g"], prices:{"50g":499,"100g":899,"200g":1699} }, { name:"Format", options:["Loose Leaf","Tea Bags"] }] },
      { id: 31, name: "Assam CTC Bold",          visual: { bg1:"#78350f", bg2:"#b45309", icon:"🫖" }, mrp: 349, role: "buy",  variantLevels: [{ name:"Size", options:["250g","500g"], prices:{"250g":349,"500g":649} }] },
      { id: 32, name: "Forest Honey Raw",         visual: { bg1:"#92400e", bg2:"#d97706", icon:"🍯" }, mrp: 399, role: "get", variantLevels: [{ name:"Variety", options:["Wild","Acacia","Eucalyptus"], prices:{"Wild":399,"Acacia":449,"Eucalyptus":479} }] },
    ],
  },
];

// ─── Product Card ────────────────────────────────────────────────────────────
function ProductCard({ product, bundle, qty, variants, onVariantChange, onQtyChange, maxReached }) {
  const isSelected = qty > 0;
  const canInc     = !maxReached;
  const activeMRP  = getActivePrice(product, variants);
  const isFixed    = bundle.mode === "fixed";

  const selStyle = {
    width: "100%", padding: "5px 8px", border: `1.5px solid ${BORDER}`,
    borderRadius: R_IN, fontSize: 11.5, fontWeight: 500, color: FG,
    background: BG, fontFamily: "inherit", cursor: "pointer", outline: "none",
  };

  return (
    <div style={{
      gridRow: "span 4",
      display: "grid",
      gridTemplateRows: "subgrid",
      border: `${isSelected ? 2 : 1.5}px solid ${isSelected ? PRI : BORDER}`,
      borderRadius: R,
      background: isSelected ? ACC : BG,
      overflow: "hidden",
      transition: "border-color 0.15s, background 0.15s",
    }}>
      {/* Row 1 — Image */}
      <div style={{ position: "relative", paddingTop: "100%", background: MUTED, overflow: "hidden" }}>
        <div style={{ position: "absolute", inset: 0 }}>
          <ProductImage visual={product.visual} name={product.name} />
        </div>
        {/* Qty badge on image when selected */}
        {isSelected && (
          <div style={{
            position: "absolute", top: 8, right: 8,
            minWidth: 24, height: 24, borderRadius: "50%",
            padding: "0 5px",
            background: PRI, color: PRI_FG,
            fontSize: 11, fontWeight: 800,
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>{isFixed ? `x${qty}` : qty}</div>
        )}
        {/* Pricing badge */}
        {bundle.pricingMode === "tiered" && (
          <div style={{ position: "absolute", top: 8, left: 8, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}`, fontSize: 9.5, fontWeight: 800, padding: "2px 8px", borderRadius: R_SM }}>
            Up to {bundle.tiers.at(-1).discount}% off
          </div>
        )}
        {bundle.pricingMode === "percentage" && (
          <div style={{ position: "absolute", top: 8, left: 8, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}`, fontSize: 9.5, fontWeight: 800, padding: "2px 8px", borderRadius: R_SM }}>
            {bundle.percentageOff}% OFF
          </div>
        )}
        {bundle.pricingMode === "static" && (
          <div style={{ position: "absolute", top: 8, left: 8, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}`, fontSize: 9.5, fontWeight: 800, padding: "2px 8px", borderRadius: R_SM }}>
            {bundle.minItems} for ₹{fmt(bundle.staticPrice)}
          </div>
        )}
        {bundle.pricingMode === "bxgy" && product.role === "get" && (
          <div style={{ position: "absolute", top: 8, left: 8, background: bundle.getDiscount === 100 ? SAVE_L : REWARD_L, color: bundle.getDiscount === 100 ? SAVE : REWARD, border: `1px solid ${bundle.getDiscount === 100 ? SAVE_B : REWARD_B}`, fontSize: 9.5, fontWeight: 800, padding: "2px 8px", borderRadius: R_SM }}>
            {bundle.getDiscount === 100 ? "FREE" : `${bundle.getDiscount}% OFF`}
          </div>
        )}
        {/* BUY badge removed — not needed for bxgy buy items */}
      </div>

      {/* Row 2 — Name + Price */}
      <div style={{ padding: "0 10px 2px" }}>
        <div style={{
          fontSize: 12.5, fontWeight: 600, color: FG, lineHeight: 1.35,
          display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
          marginBottom: 4,
        }}>{toTitle(product.name)}</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 5 }}>
          {bundle.pricingMode === "bxgy" && product.role === "get" && bundle.getDiscount === 100 ? (
            <>
              <span style={{ fontSize: 12, fontWeight: 500, color: MUTED_FG, textDecoration: "line-through" }}>₹{fmt(activeMRP)}</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: SAVE }}>FREE</span>
            </>
          ) : (
            <span style={{ fontSize: 13, fontWeight: 700, color: MUTED_FG }}>₹{fmt(activeMRP)}</span>
          )}
        </div>
      </div>

      {/* Row 3 — Variants */}
      <div style={{ padding: "0 10px" }}>
        {(product.variantLevels || []).map((lvl, idx) => (
          <select key={idx} value={variants?.[idx] ?? lvl.options[0]} onChange={e => onVariantChange(idx, e.target.value)}
            style={{ ...selStyle, marginTop: idx === 0 ? 0 : 4 }}>
            {lvl.options.map(opt => <option key={opt} value={opt}>{lvl.name}: {opt}</option>)}
          </select>
        ))}
      </div>

      {/* Row 4 — Stepper */}
      <div style={{ padding: "0 10px 10px" }}>
        {isFixed ? (
          // Fixed mode — show locked qty indicator (special label for BXGY get items)
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "7px 0", borderRadius: R_IN,
            background: SAVE_L, border: `1.5px solid ${SAVE_B}`,
            fontSize: 12, fontWeight: 600, color: SAVE,
          }}>
            {bundle.pricingMode === "bxgy" && product.role === "get"
              ? (bundle.getDiscount === 100 ? "🎁 FREE Gift" : `🎁 ${bundle.getDiscount}% Off`)
              : `✓ Included · Qty ${qty}`
            }
          </div>
        ) : (
          // BYOB mode — full stepper
          <div style={{ display: "flex", border: `1.5px solid ${isSelected ? PRI : BORDER}`, borderRadius: R_IN, overflow: "hidden", transition: "border-color 0.15s" }}>
            <button onClick={() => onQtyChange(Math.max(0, qty - 1))} style={{
              flex: 1, padding: "7px 0", border: "none",
              background: isSelected ? PRI : MUTED, color: isSelected ? PRI_FG : MUTED_FG,
              fontSize: 15, fontWeight: 700, cursor: isSelected ? "pointer" : "default",
              transition: "all 0.15s", fontFamily: "inherit",
            }}>−</button>
            <div style={{
              flex: 1, textAlign: "center", fontSize: 13, fontWeight: 700,
              color: isSelected ? FG : MUTED_FG, background: BG,
              lineHeight: "33px", borderLeft: `1px solid ${BORDER}`, borderRight: `1px solid ${BORDER}`,
            }}>{qty}</div>
            <button onClick={() => canInc && onQtyChange(qty + 1)} style={{
              flex: 1, padding: "7px 0", border: "none",
              background: canInc ? MUTED : BORDER, color: canInc ? FG : MUTED_FG,
              fontSize: 15, fontWeight: 700, cursor: canInc ? "pointer" : "not-allowed",
              transition: "all 0.15s", fontFamily: "inherit",
            }}>+</button>
          </div>
        )}
        {maxReached && qty === 0 && <div style={{ fontSize: 10.5, color: MUTED_FG, textAlign: "center", marginTop: 2 }}>Box is full</div>}
      </div>
    </div>
  );
}

// ─── Tier Progress Bar ───────────────────────────────────────────────────────
function TierProgress({ tiers, totalQty, compact = false, confettiRef }) {
  const maxTier  = tiers.at(-1);
  const tier     = [...tiers].reverse().find(t => totalQty >= t.min) || null;
  const nextTier = tiers.find(t => totalQty < t.min) || null;
  const pct      = Math.min(100, (totalQty / maxTier.min) * 100);
  const isMaxed  = totalQty >= maxTier.min;

  // Fire confetti when max tier is reached
  const prevMax = useRef(false);
  useEffect(() => {
    if (isMaxed && !prevMax.current && confettiRef?.fire) confettiRef.fire();
    prevMax.current = isMaxed;
  }, [isMaxed]);

  // Status message — purely item counts and discount %
  const statusText = (() => {
    if (isMaxed) return <><strong>{maxTier.discount}% off</strong> applied</>;
    if (tier && nextTier) return <><strong>{tier.discount}% off</strong> · add {pluralise(nextTier.min - totalQty, "more")} for {nextTier.discount}%</>;
    if (tier) return <><strong>{tier.discount}% off</strong> applied</>;
    return <>Add {pluralise(tiers[0].min - totalQty, "item")} to unlock {tiers[0].discount}% off</>;
  })();

  // ── Compact variant (mobile sticky bar strip) ──────────────────────────
  if (compact) {
    return (
      <div style={{ padding: "8px 16px 10px", borderBottom: `1px solid ${BORDER}`, background: tier ? SAVE_L : BG, transition: "background 0.4s" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: tier ? SAVE : MUTED_FG, lineHeight: 1.3 }}>
            {isMaxed && "🎉 "}{statusText}
          </div>
        </div>
        {/* Segmented bar — one segment per tier gap */}
        <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
          {tiers.map((t, idx) => {
            const prevMin = idx === 0 ? 0 : tiers[idx - 1].min;
            const segmentFill = Math.max(0, Math.min(1, (totalQty - prevMin) / (t.min - prevMin)));
            const reached = totalQty >= t.min;
            return (
              <div key={t.min} style={{ flex: t.min - prevMin, display: "flex", flexDirection: "column", gap: 3 }}>
                <div style={{ height: 4, borderRadius: 99, background: BORDER, overflow: "hidden" }}>
                  <div style={{
                    height: "100%", borderRadius: 99,
                    width: `${segmentFill * 100}%`,
                    background: reached ? SAVE : (segmentFill > 0 ? MUTED_FG : "transparent"),
                    transition: "width 0.35s cubic-bezier(0.4,0,0.2,1)",
                  }} />
                </div>
                <div style={{ fontSize: 9, fontWeight: 700, color: reached ? SAVE : MUTED_FG, textAlign: "center", transition: "color 0.2s" }}>
                  {t.min} items · {t.discount}%
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── Full variant (above grid on mobile, in sidebar on desktop) ─────────
  return (
    <div style={{ background: tier ? SAVE_L : MUTED, border: `1.5px solid ${tier ? SAVE : BORDER}`, borderRadius: R, padding: "14px 16px", marginBottom: 16, transition: "background 0.3s, border-color 0.3s", position: "relative", overflow: "hidden" }}>
      {/* Confetti canvas overlays this container */}
      {confettiRef?.ref && (
        <canvas ref={confettiRef.ref} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 2 }} />
      )}
      <div style={{ position: "relative", zIndex: 1 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: tier ? SAVE : MUTED_FG }}>
            {isMaxed && "🎉 "}{statusText}
          </div>
          <div style={{ fontSize: 11, fontWeight: 700, color: MUTED_FG }}>{totalQty} item{totalQty !== 1 ? "s" : ""}</div>
        </div>

        {/* Segmented bar — one segment per tier gap, milestone markers between */}
        <div style={{ display: "flex", alignItems: "center", gap: 0 }}>
          {tiers.map((t, idx) => {
            const prevMin = idx === 0 ? 0 : tiers[idx - 1].min;
            const segmentFill = Math.max(0, Math.min(1, (totalQty - prevMin) / (t.min - prevMin)));
            const reached = totalQty >= t.min;
            return (
              <div key={t.min} style={{ flex: t.min - prevMin, display: "flex", alignItems: "center" }}>
                {/* Bar segment */}
                <div style={{ flex: 1, height: 6, borderRadius: idx === 0 ? "99px 0 0 99px" : idx === tiers.length - 1 ? "0 99px 99px 0" : 0, background: BORDER, overflow: "hidden" }}>
                  <div style={{
                    height: "100%",
                    width: `${segmentFill * 100}%`,
                    background: reached ? `linear-gradient(90deg,${SAVE},#22c55e)` : (segmentFill > 0 ? MUTED_FG : "transparent"),
                    transition: "width 0.35s cubic-bezier(0.4,0,0.2,1), background 0.3s",
                  }} />
                </div>
                {/* Milestone dot at end of segment */}
                <div style={{
                  width: 18, height: 18, borderRadius: "50%", flexShrink: 0,
                  background: reached ? SAVE : BG,
                  border: `2.5px solid ${reached ? SAVE : BORDER}`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  transition: "all 0.3s", zIndex: 1,
                  boxShadow: reached ? `0 0 0 3px ${SAVE_L}` : "none",
                }}>
                  {reached
                    ? <span style={{ fontSize: 9, color: BG, fontWeight: 900, lineHeight: 1 }}>✓</span>
                    : <span style={{ fontSize: 8, color: MUTED_FG, fontWeight: 800, lineHeight: 1 }}>{t.min}</span>
                  }
                </div>
              </div>
            );
          })}
        </div>

        {/* Tier labels below — aligned to milestone dots */}
        <div style={{ display: "flex", alignItems: "flex-start", gap: 0, marginTop: 6 }}>
          {tiers.map((t, idx) => {
            const prevMin = idx === 0 ? 0 : tiers[idx - 1].min;
            const reached = totalQty >= t.min;
            return (
              <div key={t.min} style={{ flex: t.min - prevMin, textAlign: "right", paddingRight: 0 }}>
                <div style={{
                  fontSize: 10, fontWeight: 700,
                  color: reached ? SAVE : MUTED_FG,
                  transition: "color 0.2s",
                  transform: "translateX(9px)", // align center with the dot
                }}>
                  {t.discount}% off
                </div>
                <div style={{
                  fontSize: 9, fontWeight: 500,
                  color: MUTED_FG,
                  transform: "translateX(9px)",
                }}>
                  {t.min}+ items
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Pricing row builder (shared between mobile + desktop) ──────────────────
function buildPricingRows(bundle, pricing) {
  const { totalQty, totalMRP, finalPrice, discountAmt, tier } = pricing;
  if (totalQty === 0) return [];
  const rows = [];
  if (bundle.pricingMode === "tiered") {
    rows.push({ l: `${pluralise(totalQty, "item")} subtotal`, v: `₹${fmt(totalMRP)}`, strike: true });
    if (tier) rows.push({ l: `${tier.discount}% bundle discount`, v: `−₹${fmt(discountAmt)}`, green: true });
    rows.push({ l: "Bundle Total", v: `₹${fmt(finalPrice)}`, bold: true });
  } else if (bundle.pricingMode === "percentage") {
    rows.push({ l: `${pluralise(totalQty, "item")} subtotal`, v: `₹${fmt(totalMRP)}`, strike: true });
    rows.push({ l: `${bundle.percentageOff}% bundle discount`, v: `−₹${fmt(discountAmt)}`, green: true });
    rows.push({ l: "Bundle Total", v: `₹${fmt(finalPrice)}`, bold: true });
  } else if (bundle.pricingMode === "static") {
    rows.push({ l: `${pluralise(totalQty, "item")} MRP`, v: `₹${fmt(totalMRP)}`, strike: true });
    rows.push({ l: "Bundle price", v: `₹${fmt(bundle.staticPrice)}`, bold: true });
    if (discountAmt > 0) rows.push({ l: "You save", v: `₹${fmt(discountAmt)}`, green: true });
  } else if (bundle.pricingMode === "bxgy") {
    const { buyTotal, getMRP, getDiscount } = pricing;
    rows.push({ l: `Buy items`, v: `₹${fmt(buyTotal || 0)}` });
    if (getMRP > 0) {
      const label = getDiscount === 100 ? "Free item" : `Get item (${getDiscount}% off)`;
      rows.push({ l: label, v: getDiscount === 100 ? "FREE" : `₹${fmt(Math.round(getMRP * (1 - getDiscount / 100)))}`, green: true });
    }
    if (discountAmt > 0) rows.push({ l: "You save", v: `₹${fmt(discountAmt)}`, green: true });
    rows.push({ l: "Bundle Total", v: `₹${fmt(finalPrice)}`, bold: true });
  } else {
    rows.push({ l: "Total", v: `₹${fmt(finalPrice)}`, bold: true });
  }
  return rows;
}

function PricingRows({ rows }) {
  return rows.map((row, i) => (
    <div key={i} style={{
      display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4,
      borderTop: row.bold ? `1px solid ${BORDER}` : "none",
      paddingTop: row.bold ? 5 : 0,
    }}>
      <span style={{ color: row.bold ? FG : MUTED_FG, fontWeight: row.bold ? 600 : 400 }}>{row.l}</span>
      <span style={{
        fontWeight: row.bold ? 700 : 400,
        textDecoration: row.strike ? "line-through" : "none",
        color: row.green ? SAVE : row.bold ? FG : MUTED_FG,
      }}>{row.v}</span>
    </div>
  ));
}

// ─── Item row (shared between mobile drawer + desktop sidebar) ───────────────
function BoxItemRow({ product, qty, variants, isFixed, onQtyChange, maxItems, totalQty, compact = false, bundle }) {
  const price = getActivePrice(product, variants);
  const variantText = (product.variantLevels || []).map((lvl, i) => variants?.[i] ?? lvl.options[0]).join(" · ");
  const imgSize = compact ? 32 : 40;
  const isFreeGift = bundle?.pricingMode === "bxgy" && product.role === "get" && (bundle.getDiscount || 100) === 100;
  const isDiscountedGift = bundle?.pricingMode === "bxgy" && product.role === "get" && (bundle.getDiscount || 100) < 100;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: compact ? 8 : 10, padding: compact ? "7px 10px" : "10px 12px", background: isFreeGift ? SAVE_L : MUTED, borderRadius: R_IN, border: `1px solid ${isFreeGift ? SAVE_B : BORDER}` }}>
      <div style={{ width: imgSize, height: imgSize, borderRadius: 6, overflow: "hidden", flexShrink: 0 }}>
        <ProductImage visual={product.visual} name={product.name} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: compact ? 11.5 : 12.5, fontWeight: 600, color: FG, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{toTitle(product.name)}</div>
        <div style={{ fontSize: compact ? 10 : 11, color: MUTED_FG }}>{variantText}</div>
      </div>
      <div style={{ textAlign: "right", flexShrink: 0 }}>
        {isFreeGift ? (
          <>
            <div style={{ fontSize: compact ? 10 : 11, color: MUTED_FG, textDecoration: "line-through" }}>₹{fmt(price * qty)}</div>
            <div style={{ fontSize: compact ? 11.5 : 12.5, fontWeight: 700, color: SAVE }}>FREE</div>
          </>
        ) : isDiscountedGift ? (
          <>
            <div style={{ fontSize: compact ? 10 : 11, color: MUTED_FG, textDecoration: "line-through" }}>₹{fmt(price * qty)}</div>
            <div style={{ fontSize: compact ? 11.5 : 12.5, fontWeight: 700, color: SAVE }}>₹{fmt(Math.round(price * qty * (1 - bundle.getDiscount / 100)))}</div>
          </>
        ) : (
          <>
            <div style={{ fontSize: compact ? 11.5 : 12.5, fontWeight: 700, color: FG }}>₹{fmt(price * qty)}</div>
            {qty > 1 && <div style={{ fontSize: 10.5, color: MUTED_FG }}>×{qty}</div>}
          </>
        )}
      </div>
      {!isFixed && (
        <div style={{ display: "flex", alignItems: "center", border: `1px solid ${BORDER}`, borderRadius: R_SM, overflow: "hidden", flexShrink: 0 }}>
          <button onClick={() => onQtyChange(product.id, Math.max(0, qty - 1))} style={{ width: 24, height: 24, border: "none", background: MUTED, color: FG, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>−</button>
          <div style={{ width: 20, textAlign: "center", fontSize: 11, fontWeight: 700, color: FG, background: BG }}>{qty}</div>
          <button onClick={() => { if (!maxItems || totalQty < maxItems) onQtyChange(product.id, qty + 1); }}
            style={{ width: 24, height: 24, border: "none", background: MUTED, color: FG, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>+</button>
        </div>
      )}
    </div>
  );
}

// ─── Mobile Sticky CTA Bar (single merged drawer) ───────────────────────────
// ─── Subscription Section ────────────────────────────────────────────────────
function SubscriptionSection({ bundle, pricing, purchaseMode, setPurchaseMode, paymentType, setPaymentType, schedule, setSchedule, customDeliveries, setCustomDeliveries, shipResult, onShipResolved, compact = false }) {
  if (!bundle.hasSubscription) return null;
  const schedules = bundle.schedules || [];
  const maxSubDisc = schedules.length > 0 ? Math.max(...schedules.map(s => s.discount)) : 0;
  const hasBothPt = schedules.some(s => s.paymentTypes.includes("prepaid")) && schedules.some(s => s.paymentTypes.includes("payg"));
  const visibleSch = schedules.filter(s => s.paymentTypes.includes(paymentType));
  const isPrepaid = paymentType === "prepaid";
  const [rewardOpen, setRewardOpen] = useState({});

  // Auto-select first visible schedule when payment type changes
  useEffect(() => {
    if (visibleSch.length && (!schedule || !visibleSch.find(s => s.id === schedule.id))) setSchedule(visibleSch[0]);
  }, [paymentType, bundle.id]);

  const cardSel = (on) => ({ border: `${on ? 2 : 1.5}px solid ${on ? PRI : BORDER}`, background: on ? ACC : BG });
  const radio = (on) => ({ width: 18, height: 18, borderRadius: "50%", border: on ? `5px solid ${PRI}` : `2px solid ${MUTED_FG}`, flexShrink: 0, transition: "border 0.15s" });
  const { totalQty, finalPrice, discountAmt, totalMRP } = pricing;
  const hasItems = totalQty > 0;

  return (
    <div>
      {/* Section title */}
      <div style={{ fontSize: compact ? 13.5 : 15, fontWeight: 700, color: FG, marginBottom: 12, letterSpacing: -0.2 }}>Choose how to buy</div>

      {/* One-time card */}
      <div onClick={() => setPurchaseMode("onetime")} style={{ ...cardSel(purchaseMode === "onetime"), borderRadius: R, padding: compact ? "10px 12px" : "14px 16px", cursor: "pointer", marginBottom: 10, transition: "border-color 0.15s, background 0.15s" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={radio(purchaseMode === "onetime")} />
            <div>
              <div style={{ fontSize: compact ? 12.5 : 13.5, fontWeight: 600, color: FG }}>One-time purchase</div>
              <div style={{ fontSize: 11.5, color: MUTED_FG, marginTop: 2 }}>No commitment</div>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            {hasItems ? (
              <>
                <div style={{ fontSize: 14, fontWeight: 800, color: FG }}>₹{fmt(finalPrice)}</div>
                {discountAmt > 0 && <div style={{ fontSize: 11, color: MUTED_FG, textDecoration: "line-through" }}>₹{fmt(totalMRP)}</div>}
              </>
            ) : (
              <div style={{ fontSize: 12, color: MUTED_FG }}>Select items</div>
            )}
          </div>
        </div>
      </div>

      {/* Subscribe card */}
      <div onClick={() => setPurchaseMode("subscribe")} style={{ ...cardSel(purchaseMode === "subscribe"), borderRadius: R, padding: compact ? "10px 12px" : "14px 16px", cursor: "pointer", marginBottom: purchaseMode === "subscribe" ? 10 : 0, position: "relative", overflow: "hidden", transition: "border-color 0.15s, background 0.15s" }}>
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3, background: "linear-gradient(90deg,#7c3aed,#a855f7)", opacity: purchaseMode === "subscribe" ? 1 : 0, transition: "opacity 0.15s" }} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={radio(purchaseMode === "subscribe")} />
            <div>
              <div style={{ fontSize: compact ? 12.5 : 13.5, fontWeight: 600, color: FG }}>Subscribe & Save</div>
              <div style={{ fontSize: 11.5, color: MUTED_FG, marginTop: 2 }}>Bundle price locked for all deliveries</div>
            </div>
          </div>
          <div style={{ background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}`, fontSize: 11.5, fontWeight: 700, padding: "3px 9px", borderRadius: R_SM, whiteSpace: "nowrap" }}>
            Extra {maxSubDisc}% off
          </div>
        </div>
      </div>

      {/* Subscribe expanded section */}
      {purchaseMode === "subscribe" && (
        <div style={{ marginBottom: 0 }}>
          {/* PAYG / Prepaid toggle */}
          {hasBothPt && (
            <div style={{ display: "flex", background: MUTED, border: `1.5px solid ${BORDER}`, borderRadius: R_BTN, padding: 3, marginBottom: 12 }}>
              {["prepaid", "payg"].map(p => (
                <button key={p} onClick={() => setPaymentType(p)} style={{ flex: 1, padding: "9px 0", border: "none", borderRadius: R_IN, cursor: "pointer", fontSize: 12.5, fontWeight: paymentType === p ? 700 : 500, background: paymentType === p ? PRI : "transparent", color: paymentType === p ? PRI_FG : MUTED_FG, fontFamily: "inherit", transition: "all 0.15s" }}>
                  {p === "prepaid" ? "Prepaid" : "Pay as you go"}
                </button>
              ))}
            </div>
          )}

          <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED_FG, letterSpacing: 0.6, textTransform: "uppercase", marginBottom: 10 }}>Pick your schedule</div>

          {/* Schedule cards */}
          {visibleSch.map(s => {
            const isSelected = schedule?.id === s.id;
            const effDel = s.customerChoice ? (customDeliveries || s.minDeliveries) : s.deliveries;
            const hasRewards = !s.customerChoice && s.rewards && s.rewards.length > 0;
            const rewardLabel = hasRewards
              ? s.rewards.length === 1 ? `Free gift on delivery ${s.rewards[0].trigger}` : `${s.rewards.length} free gifts across deliveries`
              : null;
            return (
              <div key={s.id} onClick={() => { setSchedule(s); if (s.customerChoice && setCustomDeliveries) setCustomDeliveries(s.minDeliveries); }}
                style={{ ...cardSel(isSelected), borderRadius: R, padding: "12px 14px", cursor: "pointer", marginBottom: 8, position: "relative", transition: "border-color 0.15s" }}>
                {s.tag && <div style={{ position: "absolute", top: -1, right: 12, background: PRI, color: PRI_FG, fontSize: 9.5, fontWeight: 700, padding: "3px 8px", borderRadius: "0 0 5px 5px" }}>{s.tag}</div>}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={radio(isSelected)} />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: FG }}>{s.frequency}</div>
                      <div style={{ fontSize: 11.5, color: MUTED_FG, marginTop: 2 }}>
                        {s.customerChoice ? "You choose how many" : `${s.deliveries} deliveries`} · <span style={{ color: SAVE, fontWeight: 600 }}>price locked</span>
                      </div>
                    </div>
                  </div>
                  <div style={{ background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}`, fontSize: 12, fontWeight: 700, padding: "3px 8px", borderRadius: R_SM }}>{s.discount}% OFF</div>
                </div>
                {/* Customer choice stepper */}
                {s.customerChoice && isSelected && (
                  <div onClick={e => e.stopPropagation()} style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ flex: 1, fontSize: 12, color: MUTED_FG }}>
                      How many deliveries?
                      <span style={{ display: "block", fontSize: 10.5, color: "#94a3b8", marginTop: 1 }}>{s.minDeliveries}–{s.maxDeliveries}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", border: `1.5px solid ${BORDER}`, borderRadius: R_IN, overflow: "hidden" }}>
                      <button onClick={() => setCustomDeliveries(v => Math.max(s.minDeliveries, v - 1))}
                        style={{ width: 34, height: 34, border: "none", fontSize: 16, fontWeight: 700, cursor: customDeliveries > s.minDeliveries ? "pointer" : "default", background: customDeliveries > s.minDeliveries ? MUTED : "transparent", color: customDeliveries > s.minDeliveries ? FG : BORDER, fontFamily: "inherit" }}>−</button>
                      <div style={{ width: 32, textAlign: "center", fontSize: 14, fontWeight: 800, color: FG }}>{customDeliveries}</div>
                      <button onClick={() => setCustomDeliveries(v => Math.min(s.maxDeliveries, v + 1))}
                        style={{ width: 34, height: 34, border: "none", fontSize: 16, fontWeight: 700, cursor: customDeliveries < s.maxDeliveries ? "pointer" : "default", background: customDeliveries < s.maxDeliveries ? MUTED : "transparent", color: customDeliveries < s.maxDeliveries ? FG : BORDER, fontFamily: "inherit" }}>+</button>
                    </div>
                  </div>
                )}
                {/* Reward pill */}
                {hasRewards && (
                  <div
                    onClick={e => { e.stopPropagation(); if (isSelected) setRewardOpen(prev => ({ ...prev, [s.id]: !prev[s.id] })); }}
                    style={{ marginTop: 10, display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, fontWeight: 600, padding: "5px 8px", borderRadius: R_SM, cursor: isSelected ? "pointer" : "default", background: isSelected ? REWARD_L : MUTED, color: isSelected ? REWARD : MUTED_FG, border: `1px solid ${isSelected ? REWARD_B : BORDER}` }}>
                    🎁 {rewardLabel}
                    {isSelected && <span style={{ fontSize: 10 }}>{rewardOpen[s.id] ? "▲" : "▼"}</span>}
                  </div>
                )}
                {/* Reward detail rows */}
                {isSelected && rewardOpen[s.id] && hasRewards && (
                  <div style={{ marginTop: 8, borderTop: `1px dashed ${BORDER}`, paddingTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
                    {s.rewards.map((r, ri) => (
                      <div key={ri} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ width: 36, height: 36, borderRadius: 7, background: MUTED, border: `1px solid ${BORDER}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>{r.img}</div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 600, color: FG }}>{r.name}</div>
                          <div style={{ fontSize: 11, color: MUTED_FG }}>{r.variant} · Qty {r.qty}</div>
                        </div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: REWARD, background: REWARD_L, padding: "2px 6px", borderRadius: 5, border: `1px solid ${REWARD_B}`, whiteSpace: "nowrap" }}>Delivery {r.trigger}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {/* Shipping estimator — prepaid only */}
          <ShippingEstimator visible={isPrepaid && purchaseMode === "subscribe"} result={shipResult} onResolved={onShipResolved} />

          <div style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "9px 12px", background: MUTED, borderRadius: R, border: `1px solid ${BORDER}`, marginTop: 10 }}>
            <span style={{ fontSize: 13, flexShrink: 0 }}>🔄</span>
            <div style={{ fontSize: 11.5, color: MUTED_FG, lineHeight: 1.45 }}>Cancel, pause, or change your schedule anytime from your portal.</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Scroll Down Pill (mobile — floating pill to discover subscription) ──────
function ScrollDownPill({ visible, onClick, hasTierStrip }) {
  return (
    <div style={{
      position: "fixed", bottom: hasTierStrip ? 155 : 80, left: "50%",
      transform: visible ? "translateX(-50%) translateY(0)" : "translateX(-50%) translateY(20px)",
      opacity: visible ? 1 : 0, pointerEvents: visible ? "auto" : "none",
      transition: "opacity 0.3s, transform 0.3s", zIndex: 45,
    }}>
      <div style={{ position: "absolute", inset: "-30px -40px", background: "radial-gradient(ellipse at center, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.7) 40%, transparent 70%)", pointerEvents: "none" }} />
      <button onClick={onClick} style={{
        position: "relative", display: "flex", alignItems: "center", gap: 6,
        padding: "10px 18px", background: PRI, color: PRI_FG,
        border: "none", borderRadius: 99, fontSize: 12.5, fontWeight: 700,
        cursor: "pointer", fontFamily: "inherit",
        boxShadow: "0 4px 20px rgba(0,0,0,0.15), 0 1px 4px rgba(0,0,0,0.1)",
      }}>
        <span>Subscribe & save more</span>
        <span style={{ fontSize: 14, lineHeight: 1 }}>↓</span>
      </button>
    </div>
  );
}

// ─── Subscription-aware Breakdown Builder ───────────────────────────────────
function buildFullBreakdown(bundle, pricing, purchaseMode, schedule, paymentType, customDeliveries, shipResult) {
  const { totalQty, totalMRP, finalPrice, discountAmt, tier } = pricing;
  if (totalQty === 0) return null;
  const rows = [];

  const subDisc = schedule?.discount || 0;
  const subFinal = purchaseMode === "subscribe" && schedule ? Math.round(finalPrice * (1 - subDisc / 100)) : null;
  const isPrepaid = paymentType === "prepaid";
  const effDel = schedule?.customerChoice ? (customDeliveries || schedule?.minDeliveries || 1) : (schedule?.deliveries || 1);
  const fee = shipResult?.fee || 0;
  const tax = shipResult?.tax || 0;

  // ── One-time breakdown ──
  if (purchaseMode === "onetime" || !bundle.hasSubscription) {
    if (bundle.pricingMode === "tiered") {
      rows.push({ l: `${pluralise(totalQty, "item")} subtotal`, v: `₹${fmt(totalMRP)}`, strike: true });
      if (tier) rows.push({ l: `${tier.discount}% bundle discount`, v: `−₹${fmt(discountAmt)}`, green: true });
      rows.push({ l: "Total", v: `₹${fmt(finalPrice)}`, bold: true });
    } else if (bundle.pricingMode === "percentage") {
      rows.push({ l: `${pluralise(totalQty, "item")} subtotal`, v: `₹${fmt(totalMRP)}`, strike: true });
      rows.push({ l: `${bundle.percentageOff}% bundle discount`, v: `−₹${fmt(discountAmt)}`, green: true });
      rows.push({ l: "Total", v: `₹${fmt(finalPrice)}`, bold: true });
    } else if (bundle.pricingMode === "static") {
      rows.push({ l: `${pluralise(totalQty, "item")} MRP`, v: `₹${fmt(totalMRP)}`, strike: true });
      rows.push({ l: "Bundle price", v: `₹${fmt(bundle.staticPrice)}`, bold: true });
      if (discountAmt > 0) rows.push({ l: "You save", v: `₹${fmt(discountAmt)}`, green: true });
    } else if (bundle.pricingMode === "bxgy") {
      const { buyTotal, getMRP, getDiscount } = pricing;
      rows.push({ l: "Buy items", v: `₹${fmt(buyTotal || 0)}` });
      if (getMRP > 0) {
        rows.push({ l: getDiscount === 100 ? "Free item" : `Get item (${getDiscount}% off)`, v: getDiscount === 100 ? "FREE" : `₹${fmt(Math.round(getMRP * (1 - getDiscount / 100)))}`, green: true });
      }
      if (discountAmt > 0) rows.push({ l: "You save", v: `₹${fmt(discountAmt)}`, green: true });
      rows.push({ l: "Bundle Total", v: `₹${fmt(finalPrice)}`, bold: true });
    } else {
      rows.push({ l: "Total", v: `₹${fmt(finalPrice)}`, bold: true });
    }
    return rows;
  }

  // ── Subscribe breakdown ──
  if (purchaseMode === "subscribe" && subFinal !== null) {
    // Step 1: MRP
    rows.push({ l: "MRP", v: `₹${fmt(totalMRP)}`, strike: true });

    // Step 2: Bundle discount (separate from sub discount)
    if (bundle.pricingMode === "tiered" && tier) {
      rows.push({ l: `${tier.discount}% bundle discount`, v: `−₹${fmt(discountAmt)}`, green: true });
    } else if (bundle.pricingMode === "percentage") {
      rows.push({ l: `${bundle.percentageOff}% bundle discount`, v: `−₹${fmt(discountAmt)}`, green: true });
    } else if (bundle.pricingMode === "static") {
      rows.push({ l: "Bundle price", v: `₹${fmt(finalPrice)}`, green: true });
    } else if (bundle.pricingMode === "bxgy") {
      const { buyTotal, getMRP, getDiscount } = pricing;
      if (getMRP > 0 && getDiscount === 100) rows.push({ l: "Free item included", v: `−₹${fmt(getMRP)}`, green: true });
      else if (getMRP > 0) rows.push({ l: `Get item (${getDiscount}% off)`, v: `−₹${fmt(discountAmt)}`, green: true });
    }

    // Step 3: Subscription discount (separate layer on finalPrice)
    if (bundle.pricingMode !== "static") {
      rows.push({ l: `${subDisc}% subscription discount`, v: `−₹${fmt(finalPrice - subFinal)}`, green: true });
    } else {
      const staticSubFinal = Math.round(bundle.staticPrice * (1 - subDisc / 100));
      rows.push({ l: `${subDisc}% subscription discount`, v: `−₹${fmt(bundle.staticPrice - staticSubFinal)}`, green: true });
    }

    // Step 4: Per delivery price
    rows.push({ l: "Per delivery", v: `₹${fmt(subFinal)}`, bold: true });

    // Step 5: Prepaid multiplier + shipping/tax
    if (isPrepaid) {
      rows.push({ divider: true });
      rows.push({ multiplier: true, l: `× ${effDel} deliveries` });
      if (shipResult) {
        const shipTitle = shipResult?.title || "Shipping";
        rows.push({ l: `${shipTitle} (₹${fmt(fee)}/delivery)`, v: `₹${fmt(fee * effDel)}` });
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
}

// ─── Breakdown Renderer (handles dividers, multipliers, amber) ──────────────
function BreakdownRows({ rows }) {
  if (!rows) return null;
  return rows.map((row, i) => {
    if (row.divider) return <div key={i} style={{ borderTop: "1px dashed #e2e8f0", margin: "8px 0 6px" }} />;
    if (row.multiplier) return <div key={i} style={{ textAlign: "center", fontSize: 11, fontWeight: 600, color: MUTED_FG, marginBottom: 6, letterSpacing: 0.2 }}>{row.l}</div>;
    return (
      <div key={i} style={{
        display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4,
        borderTop: row.bold ? `1px solid ${BORDER}` : "none",
        paddingTop: row.bold ? 5 : 0,
      }}>
        <span style={{ color: row.bold ? FG : MUTED_FG, fontWeight: row.bold ? 600 : 400 }}>{row.l}</span>
        <span style={{
          fontWeight: row.bold ? 700 : 400,
          textDecoration: row.strike ? "line-through" : "none",
          color: row.green ? SAVE : row.amber ? "#d97706" : row.bold ? FG : MUTED_FG,
        }}>{row.v}</span>
      </div>
    );
  });
}

function MobileCtaBar({ bundle, pricing, qtys, variants, onQtyChange, purchaseMode, setPurchaseMode, paymentType, setPaymentType, schedule, setSchedule, customDeliveries, setCustomDeliveries, shipResult, onShipResolved }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { totalQty, totalMRP, finalPrice, discountAmt, tier } = pricing;
  const hasItems = totalQty > 0;
  const minMet   = totalQty >= bundle.minItems;
  const isFixed  = bundle.mode === "fixed";
  const items    = bundle.products.filter(p => (qtys[p.id] || 0) > 0);

  // Subscription-aware pricing
  const subDisc  = schedule?.discount || 0;
  const subFinal = purchaseMode === "subscribe" && schedule ? Math.round(finalPrice * (1 - subDisc / 100)) : null;
  const isPrepaid = paymentType === "prepaid";
  const effDel   = schedule?.customerChoice ? (customDeliveries || schedule?.minDeliveries || 1) : (schedule?.deliveries || 1);
  const fee = shipResult?.fee || 0;
  const tax = shipResult?.tax || 0;

  const breakdown = buildFullBreakdown(bundle, pricing, purchaseMode, schedule, paymentType, customDeliveries, shipResult);

  const amountParts = (() => {
    if (!hasItems) return { main: "", suffix: "" };
    if (purchaseMode === "subscribe" && subFinal !== null) {
      if (isPrepaid) {
        if (shipResult) return { main: `₹${fmt((subFinal + fee + tax) * effDel)}`, suffix: "" };
        return { main: `₹${fmt(subFinal * effDel)}`, suffix: "+ shipping" };
      }
      return { main: `₹${fmt(subFinal)}`, suffix: "/delivery" };
    }
    return { main: `₹${fmt(finalPrice)}`, suffix: "" };
  })();

  const amountNote = (() => {
    if (!hasItems) return "";
    if (purchaseMode === "subscribe" && subFinal !== null) {
      if (isPrepaid) return `${pluralise(effDel, "delivery")} prepaid · price locked 🔒`;
      return "per delivery · price locked 🔒";
    }
    if (bundle.pricingMode === "tiered" && tier) return `${tier.discount}% off · ${pluralise(totalQty, "item")}`;
    if (bundle.pricingMode === "percentage") return `${bundle.percentageOff}% off · ${pluralise(totalQty, "item")}`;
    if (bundle.pricingMode === "static") return `${totalQty}/${bundle.minItems} items`;
    if (bundle.pricingMode === "bxgy") return bundle.getDiscount === 100 ? `Includes free gift` : `Get items ${bundle.getDiscount}% off`;
    return pluralise(totalQty, "item");
  })();

  const ctaActive = hasItems && minMet && (
    purchaseMode === "onetime" || !bundle.hasSubscription ||
    (purchaseMode === "subscribe" && !!schedule && (!isPrepaid || !!shipResult))
  );
  const ctaLabel = !hasItems
    ? (isFixed ? "Customize variants" : "Add items to your box")
    : !minMet ? `Add ${bundle.minItems - totalQty} more`
    : purchaseMode === "subscribe" && !schedule ? "Choose a schedule"
    : purchaseMode === "subscribe" && isPrepaid && !shipResult ? "Add location to proceed"
    : purchaseMode === "subscribe" ? "Subscribe Now"
    : "Add to Cart";

  /* Chevron component — rotates smoothly to signal open/close */
  const Chevron = ({ open }) => (
    <svg width="18" height="18" viewBox="0 0 18 18" style={{
      transform: open ? "rotate(180deg)" : "rotate(0deg)",
      transition: "transform 0.25s cubic-bezier(0.4,0,0.2,1)",
      flexShrink: 0,
    }}>
      <polyline points="4,11 9,6 14,11" fill="none" stroke={MUTED_FG} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );

  return (
    <>
      {/* Backdrop — dims content and closes drawer on tap */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          style={{
            position: "fixed", inset: 0, zIndex: 998,
            background: "rgba(0,0,0,0.25)",
            animation: "fadeIn 0.2s ease",
          }}
        />
      )}

      <div style={{
        position: "relative", zIndex: 999,
        background: BG, borderTop: `1.5px solid ${BORDER}`,
        boxShadow: drawerOpen ? "0 -8px 30px rgba(0,0,0,0.12)" : "0 -4px 20px rgba(0,0,0,0.06)",
        transition: "box-shadow 0.25s",
      }}>
        {/* Grab handle — universal bottom-sheet affordance */}
        {hasItems && (
          <div
            onClick={() => setDrawerOpen(v => !v)}
            style={{
              display: "flex", justifyContent: "center", padding: "8px 0 4px",
              cursor: "pointer",
            }}>
            <div style={{
              width: 36, height: 4, borderRadius: 2,
              background: drawerOpen ? PRI : BORDER,
              transition: "background 0.2s",
            }} />
          </div>
        )}

        {/* Tier strip */}
        {bundle.pricingMode === "tiered" && (
          <TierProgress tiers={bundle.tiers} totalQty={totalQty} compact />
        )}

        {/* Merged drawer — items + pricing in one panel */}
        <div style={{
          maxHeight: drawerOpen ? "70vh" : 0,
          overflow: drawerOpen ? "auto" : "hidden",
          transition: "max-height 0.3s cubic-bezier(0.4,0,0.2,1)",
          borderBottom: drawerOpen ? `1px solid ${BORDER}` : "none",
        }}>
          <div style={{ padding: "12px 16px" }}>
            {/* Header */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: FG }}>
                Your Box ({totalQty}/{bundle.maxItems || "∞"})
              </div>
              {items.length > 0 && !isFixed && (
                <button onClick={() => { bundle.products.forEach(p => onQtyChange(p.id, 0)); }}
                  style={{ fontSize: 11, color: MUTED_FG, background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", textDecoration: "underline" }}>
                  Clear all
                </button>
              )}
            </div>

            {/* Item list */}
            {items.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 220, overflowY: "auto", marginBottom: 10 }}>
                {items.map(p => (
                  <BoxItemRow key={p.id} product={p} qty={qtys[p.id]} variants={variants[p.id]}
                    isFixed={isFixed} onQtyChange={onQtyChange} maxItems={bundle.maxItems} totalQty={totalQty} compact bundle={bundle} />
                ))}
              </div>
            )}

            {/* Pricing breakdown */}
            {breakdown && (
              <div style={{ borderTop: `1px dashed ${BORDER}`, paddingTop: 8 }}>
                <BreakdownRows rows={breakdown} />
              </div>
            )}
          </div>
        </div>

        {/* Main bar row — full-width tap target */}
        <div
          onClick={() => hasItems && setDrawerOpen(v => !v)}
          style={{
            display: "flex", alignItems: "center",
            padding: hasItems ? "10px 16px" : "12px 16px",
            gap: 12, cursor: hasItems ? "pointer" : "default",
          }}>
          {/* Box pill — visual indicator, no longer the sole toggle */}
          {hasItems && (
            <div style={{
              display: "flex", alignItems: "center", gap: 5,
              padding: "6px 10px", borderRadius: R_IN,
              background: drawerOpen ? PRI : MUTED, color: drawerOpen ? PRI_FG : FG,
              border: `1.5px solid ${drawerOpen ? PRI : BORDER}`,
              fontSize: 11.5, fontWeight: 700,
              transition: "all 0.15s", flexShrink: 0,
            }}>
              <span style={{ fontSize: 13 }}>📦</span>
              <span>{totalQty}</span>
            </div>
          )}

          {/* Price area */}
          <div style={{ flex: 1, textAlign: "left", minWidth: 0 }}>
            {amountParts.main ? (
              <>
                <div style={{ fontSize: 11.5, color: MUTED_FG, marginBottom: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{amountNote}</div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 4, flexWrap: "nowrap" }}>
                  <span style={{ fontSize: 17, fontWeight: 800, color: FG, lineHeight: 1.1, whiteSpace: "nowrap" }}>{amountParts.main}</span>
                  {amountParts.suffix && <span style={{ fontSize: 11, fontWeight: 600, color: MUTED_FG, whiteSpace: "nowrap" }}>{amountParts.suffix}</span>}
                </div>
              </>
            ) : (
              <div style={{ fontSize: 13, color: MUTED_FG }}>
                {isFixed ? "Customize your bundle below" : `Pick ${bundle.minItems}+ items to build your box`}
              </div>
            )}
          </div>

          {/* Chevron — clear directional cue */}
          {hasItems && <Chevron open={drawerOpen} />}

          {/* CTA */}
          <button onClick={(e) => { e.stopPropagation(); ctaActive && alert("✅ Bundle added to cart!"); }}
            style={{
              padding: "12px 22px", borderRadius: R_BTN, border: "none",
              background: ctaActive ? PRI : MUTED, color: ctaActive ? PRI_FG : MUTED_FG,
              fontSize: 13.5, fontWeight: 700,
              cursor: ctaActive ? "pointer" : "not-allowed",
              flexShrink: 0, whiteSpace: "nowrap", fontFamily: "inherit",
              transition: "background 0.2s", letterSpacing: -0.1,
            }}>
            {ctaLabel}
          </button>
        </div>
      </div>
    </>
  );
}

// ─── Bundle Selector (when multiple bundles exist) ───────────────────────────
function BundleSelector({ bundles, activeBundleId, onSelect }) {
  if (bundles.length <= 1) return null;
  return (
    <div style={{ display: "flex", gap: 8, padding: "0 16px", overflowX: "auto", scrollbarWidth: "none" }}>
      {bundles.map(b => {
        const isActive = b.id === activeBundleId;
        return (
          <button key={b.id} onClick={() => onSelect(b.id)} style={{
            flexShrink: 0, padding: "8px 16px", borderRadius: R_IN,
            border: `1.5px solid ${isActive ? PRI : BORDER}`,
            background: isActive ? ACC : "transparent",
            cursor: "pointer", fontFamily: "inherit", transition: "all 0.15s",
          }}>
            <span style={{ fontSize: 12.5, fontWeight: isActive ? 700 : 500, color: isActive ? FG : MUTED_FG }}>{b.selectorLabel || b.name}</span>
          </button>
        );
      })}
    </div>
  );
}

// ─── Header ──────────────────────────────────────────────────────────────────
function Header({ bundle }) {
  return (
    <div style={{ background: BG, borderBottom: `1px solid ${BORDER}`, flexShrink: 0 }}>
      <div style={{ height: 3, background: PRI }} />
      <div style={{ padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ width: 28, height: 28, borderRadius: 7, background: `linear-gradient(135deg, ${SAVE}, #22c55e)`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ fontSize: 14, filter: "brightness(0) invert(1)" }}>📦</span>
          </div>
          <span style={{ fontSize: 15, fontWeight: 800, color: FG }}>StackBack</span>
        </div>
        <button style={{ padding: "6px 14px", fontSize: 11, fontWeight: 600, border: `1px solid ${BORDER}`, borderRadius: R_IN, background: BG, color: MUTED_FG, cursor: "pointer", fontFamily: "inherit" }}>
          GO TO SHOP
        </button>
      </div>
    </div>
  );
}

// ─── Bundle Page ─────────────────────────────────────────────────────────────
export default function BundleBuilderPage() {
  const width    = useWindowWidth();
  const isMobile = width < 768;

  const [activeBundleId, setActiveBundleId] = useState(BUNDLES[0].id);
  const [qtys, setQtys]         = useState({});
  const [variants, setVariants] = useState({});

  // Subscription state
  const [purchaseMode, setPurchaseMode]       = useState("onetime");
  const [paymentType, setPaymentType]         = useState("prepaid");
  const [schedule, setSchedule]               = useState(null);
  const [customDeliveries, setCustomDeliveries] = useState(4);
  const [shipResult, setShipResult]           = useState(null);
  const [scrollPillVisible, setScrollPillVisible] = useState(false);

  // Ref to subscription section in page scroll (mobile)
  const planSelectorRef = useRef(null);

  const bundle = BUNDLES.find(b => b.id === activeBundleId) || BUNDLES[0];
  const pricing = computePrice(bundle, qtys, variants);

  // Reset state when switching bundles
  useEffect(() => {
    const b = BUNDLES.find(x => x.id === activeBundleId);
    if (!b) return;
    setVariants(initVariants(b.products));
    if (b.mode === "fixed" && b.fixedQuantities) {
      setQtys({ ...b.fixedQuantities });
    } else {
      setQtys({});
    }
    // Reset subscription state
    setPurchaseMode("onetime");
    setPaymentType("prepaid");
    setSchedule(null);
    setCustomDeliveries(4);
    setShipResult(null);
    setScrollPillVisible(false);
  }, [activeBundleId]);

  const handleVariantChange = (pid, lvlIdx, opt) => setVariants(p => ({ ...p, [pid]: { ...(p[pid] || {}), [lvlIdx]: opt } }));
  const handleQtyChange = (pid, newQty) => {
    if (bundle.mode === "fixed") return; // Can't change qty in fixed mode
    const total = Object.values(qtys).reduce((a, b) => a + b, 0);
    if (newQty > (qtys[pid] || 0) && bundle.maxItems && total >= bundle.maxItems) return;
    setQtys(p => ({ ...p, [pid]: Math.max(0, newQty) }));
  };

  const totalQty = Object.values(qtys).reduce((a, b) => a + b, 0);

  // Scroll pill visibility — IntersectionObserver hides it once subscription section is visible
  useEffect(() => {
    if (!isMobile || totalQty === 0 || !bundle.hasSubscription || purchaseMode === "subscribe") {
      setScrollPillVisible(false);
      return;
    }
    const el = planSelectorRef.current;
    if (!el) { setScrollPillVisible(true); return; }
    const obs = new IntersectionObserver(([e]) => setScrollPillVisible(!e.isIntersecting), { threshold: 0.1 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [isMobile, totalQty, bundle.hasSubscription, purchaseMode]);

  const handleScrollPillClick = () => {
    if (planSelectorRef.current) planSelectorRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSetPurchaseMode = (mode) => {
    setPurchaseMode(mode);
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  // Confetti for tier progress
  const confetti = useConfetti();

  // Reset confetti on bundle switch
  useEffect(() => { confetti.reset(); }, [activeBundleId]);

  const productGrid = (
    <div style={{ padding: isMobile ? "16px 16px" : "24px 28px" }}>
      {/* Tier progress (above grid — mobile only, desktop has it in sidebar) */}
      {isMobile && bundle.pricingMode === "tiered" && (
        <TierProgress tiers={bundle.tiers} totalQty={totalQty} confettiRef={confetti} />
      )}

      <div style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "repeat(2,1fr)" : "repeat(3,1fr)",
        columnGap: isMobile ? 10 : 16,
        rowGap: 12,
      }}>
        {[...bundle.products].sort((a, b) => {
          // For bxgy, show "get" items first
          if (bundle.pricingMode === "bxgy") {
            if (a.role === "get" && b.role !== "get") return -1;
            if (a.role !== "get" && b.role === "get") return 1;
          }
          return 0;
        }).map(p => {
          const total      = Object.values(qtys).reduce((a, b) => a + b, 0);
          const maxReached = bundle.maxItems && total >= bundle.maxItems && !(qtys[p.id] > 0);
          return (
            <ProductCard
              key={p.id}
              product={p}
              bundle={bundle}
              qty={qtys[p.id] || 0}
              variants={variants[p.id]}
              onVariantChange={(lvl, opt) => handleVariantChange(p.id, lvl, opt)}
              onQtyChange={n => handleQtyChange(p.id, n)}
              maxReached={maxReached}
            />
          );
        })}
      </div>
    </div>
  );

  // Mobile layout
  if (isMobile) {
    return (
      <div style={{ fontFamily: "'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif", minHeight: "100vh", display: "flex", flexDirection: "column", background: MUTED }}>
        <Header bundle={bundle} />

        {/* Bundle info */}
        <div style={{ padding: "16px 16px 8px", background: BG }}>
          <BundleSelector bundles={BUNDLES} activeBundleId={activeBundleId} onSelect={setActiveBundleId} />
          <div style={{ marginTop: BUNDLES.length > 1 ? 12 : 0 }}>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: FG, margin: 0, lineHeight: 1.2, letterSpacing: -0.3 }}>{bundle.name}</h1>
            <p style={{ fontSize: 13, color: SEC_FG, margin: "6px 0 0", lineHeight: 1.5 }}>{bundle.description}</p>
          </div>

          {/* Bundle meta pills */}
          <div style={{ display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" }}>
            {bundle.mode === "byob" && (
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                BUILD YOUR OWN
              </span>
            )}
            {bundle.mode === "fixed" && (
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: MUTED, color: MUTED_FG, border: `1px solid ${BORDER}` }}>
                CURATED BUNDLE
              </span>
            )}
            <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: MUTED, color: MUTED_FG, border: `1px solid ${BORDER}` }}>
              {bundle.minItems}{bundle.maxItems !== bundle.minItems ? `–${bundle.maxItems}` : ""} ITEMS
            </span>
            {bundle.pricingMode === "tiered" && (
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                UP TO {bundle.tiers.at(-1).discount}% OFF
              </span>
            )}
            {bundle.pricingMode === "percentage" && (
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                {bundle.percentageOff}% OFF
              </span>
            )}
            {bundle.pricingMode === "static" && (
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                FLAT ₹{fmt(bundle.staticPrice)}
              </span>
            )}
            {bundle.pricingMode === "bxgy" && (
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                {bundle.getDiscount === 100 ? "FREE GIFT INSIDE" : `GET ${bundle.getDiscount}% OFF`}
              </span>
            )}
          </div>
        </div>

        {/* Product grid + subscription section in page scroll */}
        <div style={{ flex: 1, paddingBottom: 100 }}>
          {productGrid}

          {/* Subscription section — lives in page scroll, not in the drawer */}
          {bundle.hasSubscription && (
            <div ref={planSelectorRef} style={{ margin: "0 16px 24px", padding: "20px 20px 20px", background: BG, borderRadius: R, border: `1.5px solid ${BORDER}` }}>
              <SubscriptionSection bundle={bundle} pricing={pricing}
                purchaseMode={purchaseMode} setPurchaseMode={handleSetPurchaseMode}
                paymentType={paymentType} setPaymentType={setPaymentType}
                schedule={schedule} setSchedule={setSchedule}
                customDeliveries={customDeliveries} setCustomDeliveries={setCustomDeliveries}
                shipResult={shipResult} onShipResolved={setShipResult} compact />
            </div>
          )}
        </div>

        {/* Floating scroll-down pill — appears when subscription section not visible */}
        {bundle.hasSubscription && (
          <ScrollDownPill visible={scrollPillVisible} onClick={handleScrollPillClick} hasTierStrip={bundle.pricingMode === "tiered"} />
        )}

        {/* Sticky CTA */}
        <div style={{ position: "sticky", bottom: 0, zIndex: 40 }}>
          <MobileCtaBar bundle={bundle} pricing={pricing} qtys={qtys} variants={variants} onQtyChange={handleQtyChange}
            purchaseMode={purchaseMode} setPurchaseMode={handleSetPurchaseMode}
            paymentType={paymentType} setPaymentType={setPaymentType}
            schedule={schedule} setSchedule={setSchedule}
            customDeliveries={customDeliveries} setCustomDeliveries={setCustomDeliveries}
            shipResult={shipResult} onShipResolved={setShipResult} />
        </div>
      </div>
    );
  }

  // Desktop layout — product grid left, sidebar right
  return (
    <div style={{ fontFamily: "'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif", height: "100vh", display: "flex", flexDirection: "column", overflow: "hidden", background: MUTED }}>
      <Header bundle={bundle} />

      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>
        {/* Left — Grid */}
        <div style={{ flex: "0 0 62%", overflowY: "auto", minHeight: 0, background: MUTED }}>
          {/* Bundle info + selector */}
          <div style={{ padding: "20px 28px 8px" }}>
            <BundleSelector bundles={BUNDLES} activeBundleId={activeBundleId} onSelect={setActiveBundleId} />
            <div style={{ marginTop: BUNDLES.length > 1 ? 16 : 0 }}>
              <h1 style={{ fontSize: 24, fontWeight: 800, color: FG, margin: 0, lineHeight: 1.2, letterSpacing: -0.4 }}>{bundle.name}</h1>
              <p style={{ fontSize: 14, color: SEC_FG, margin: "8px 0 0", lineHeight: 1.5 }}>{bundle.description}</p>
            </div>

            {/* Meta pills */}
            <div style={{ display: "flex", gap: 6, marginTop: 14, flexWrap: "wrap" }}>
              {bundle.mode === "byob" && (
                <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                  BUILD YOUR OWN
                </span>
              )}
              {bundle.mode === "fixed" && (
                <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: MUTED, color: MUTED_FG, border: `1px solid ${BORDER}` }}>
                  CURATED BUNDLE
                </span>
              )}
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: MUTED, color: MUTED_FG, border: `1px solid ${BORDER}` }}>
                {bundle.minItems}{bundle.maxItems !== bundle.minItems ? `–${bundle.maxItems}` : ""} ITEMS
              </span>
              {bundle.pricingMode === "tiered" && (
                <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                  UP TO {bundle.tiers.at(-1).discount}% OFF
                </span>
              )}
              {bundle.pricingMode === "static" && (
                <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                  FLAT ₹{fmt(bundle.staticPrice)}
                </span>
              )}
              {bundle.pricingMode === "bxgy" && (
                <span style={{ fontSize: 10.5, fontWeight: 700, padding: "3px 10px", borderRadius: R_SM, background: SAVE_L, color: SAVE, border: `1px solid ${SAVE_B}` }}>
                  {bundle.getDiscount === 100 ? "FREE GIFT INSIDE" : `GET ${bundle.getDiscount}% OFF`}
                </span>
              )}
            </div>
          </div>

          {productGrid}
        </div>

        {/* Right — Sidebar summary */}
        <div style={{
          flex: "0 0 38%", display: "flex", flexDirection: "column",
          borderLeft: `1.5px solid ${BORDER}`, background: BG,
          overflow: "hidden", minHeight: 0,
        }}>
          {/* Scrollable area — items only */}
          <div style={{ flex: 1, overflowY: "auto", minHeight: 0, padding: "24px 24px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: FG, letterSpacing: -0.2 }}>Your Box</div>
              {totalQty > 0 && bundle.mode === "byob" && (
                <button onClick={() => { bundle.products.forEach(p => handleQtyChange(p.id, 0)); }}
                  style={{ fontSize: 11, color: MUTED_FG, background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", textDecoration: "underline" }}>
                  Clear all
                </button>
              )}
            </div>

            {/* Tier progress (desktop sidebar) */}
            {bundle.pricingMode === "tiered" && (
              <TierProgress tiers={bundle.tiers} totalQty={totalQty} confettiRef={confetti} />
            )}

            {/* Box contents */}
            {totalQty === 0 ? (
              <div style={{ textAlign: "center", padding: "40px 20px" }}>
                <div style={{ fontSize: 40, marginBottom: 12 }}>📦</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: FG, marginBottom: 4 }}>Your box is empty</div>
                <div style={{ fontSize: 12.5, color: MUTED_FG, lineHeight: 1.5 }}>
                  {bundle.mode === "fixed" ? "Customize your variants on the left" : `Add ${bundle.minItems}+ items from the grid to get started`}
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {bundle.products.filter(p => (qtys[p.id] || 0) > 0).map(p => (
                  <BoxItemRow key={p.id} product={p} qty={qtys[p.id]} variants={variants[p.id]}
                    isFixed={bundle.mode === "fixed"} onQtyChange={handleQtyChange}
                    maxItems={bundle.maxItems} totalQty={totalQty} bundle={bundle} />
                ))}
              </div>
            )}

            {/* Subscription section (scrollable with items) */}
            {bundle.hasSubscription && totalQty > 0 && (
              <div style={{ marginTop: 16, borderTop: `1px solid ${BORDER}`, paddingTop: 16 }}>
                <SubscriptionSection bundle={bundle} pricing={pricing}
                  purchaseMode={purchaseMode} setPurchaseMode={setPurchaseMode}
                  paymentType={paymentType} setPaymentType={setPaymentType}
                  schedule={schedule} setSchedule={setSchedule}
                  customDeliveries={customDeliveries} setCustomDeliveries={setCustomDeliveries}
                  shipResult={shipResult} onShipResolved={setShipResult} />
              </div>
            )}
          </div>

          {/* Pinned bottom — pricing breakdown + CTA */}
          {(() => {
            const breakdown = buildFullBreakdown(bundle, pricing, purchaseMode, schedule, paymentType, customDeliveries, shipResult);
            const subDisc  = schedule?.discount || 0;
            const subFinal = purchaseMode === "subscribe" && schedule ? Math.round(pricing.finalPrice * (1 - subDisc / 100)) : null;
            const isPrepaid = paymentType === "prepaid";
            const effDel   = schedule?.customerChoice ? (customDeliveries || schedule?.minDeliveries || 1) : (schedule?.deliveries || 1);
            const fee = shipResult?.fee || 0;
            const tax = shipResult?.tax || 0;

            const ctaActive = totalQty > 0 && totalQty >= bundle.minItems && (
              purchaseMode === "onetime" || !bundle.hasSubscription ||
              (purchaseMode === "subscribe" && !!schedule && (!isPrepaid || !!shipResult))
            );

            const ctaLabel = totalQty === 0
              ? (bundle.mode === "fixed" ? "Customize & Add to Cart" : "Add items to your box")
              : totalQty < bundle.minItems
              ? `Add ${bundle.minItems - totalQty} more to continue`
              : purchaseMode === "subscribe" && !schedule ? "Choose a schedule"
              : purchaseMode === "subscribe" && isPrepaid && !shipResult ? "Add location to proceed"
              : purchaseMode === "subscribe" ? "Subscribe Now"
              : `Add to Cart · ₹${fmt(pricing.finalPrice)}`;

            const ctaPrice = (() => {
              if (!ctaActive) return "";
              if (purchaseMode === "subscribe" && subFinal !== null) {
                if (isPrepaid && shipResult) return ` · ₹${fmt((subFinal + fee + tax) * effDel)}`;
                if (isPrepaid) return ` · ₹${fmt(subFinal * effDel)}+`;
                return ` · ₹${fmt(subFinal)}/delivery`;
              }
              return "";
            })();

            return (
              <div style={{ borderTop: `1.5px solid ${BORDER}`, background: BG, flexShrink: 0 }}>
                {/* Pricing breakdown */}
                {breakdown && (
                  <div style={{ padding: "14px 24px 8px" }}>
                    <BreakdownRows rows={breakdown} />
                  </div>
                )}

                {/* CTA button */}
                <div style={{ padding: breakdown ? "0 24px 14px" : "14px 24px" }}>
                  <button onClick={() => { if (ctaActive) alert(purchaseMode === "subscribe" ? "✅ Subscription created!" : "✅ Bundle added to cart!"); }}
                    style={{
                      width: "100%", padding: "14px 0",
                      borderRadius: R_BTN, border: "none",
                      background: ctaActive ? PRI : MUTED,
                      color: ctaActive ? PRI_FG : MUTED_FG,
                      fontSize: 14, fontWeight: 700,
                      cursor: ctaActive ? "pointer" : "not-allowed",
                      fontFamily: "inherit", transition: "background 0.2s",
                      letterSpacing: -0.1,
                    }}>
                    {ctaLabel}{ctaPrice}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
