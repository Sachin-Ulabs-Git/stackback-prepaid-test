import { useState, useEffect, useRef } from "react";
import { ShoppingCart, X, Plus, Minus, User, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Globe, Check, Truck, Shield, RotateCcw, Gift, Tag, Package, Trash2, Zap, Star, ArrowRight } from "lucide-react";

// ╔══════════════════════════════════════════════════════════════════╗
// ║  SUBSCRIPTION PAGE — Standalone single-product subscription     ║
// ║  conversion page. Protein powder as mock product.               ║
// ╚══════════════════════════════════════════════════════════════════╝

// ============================================================
// MOCK DATA
// ============================================================

const makeSvg = (label, bg, fg) => {
  const enc = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">` +
    `<rect width="400" height="400" fill="${bg}" rx="20"/>` +
    `<rect x="100" y="80" width="200" height="160" rx="20" fill="${fg}" opacity="0.15"/>` +
    `<circle cx="200" cy="150" r="40" fill="${fg}" opacity="0.2"/>` +
    `<text x="200" y="300" text-anchor="middle" font-family="system-ui,sans-serif" font-size="28" font-weight="700" fill="${fg}">${label}</text>` +
    `</svg>`
  );
  return `data:image/svg+xml,${enc}`;
};

const makeHeroBanner = (label, bg, fg, w, h) => {
  const enc = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect width="${w}" height="${h}" fill="${bg}"/>` +
    `<circle cx="${w * 0.2}" cy="${h * 0.5}" r="${h * 0.35}" fill="${fg}" opacity="0.08"/>` +
    `<circle cx="${w * 0.8}" cy="${h * 0.4}" r="${h * 0.25}" fill="${fg}" opacity="0.06"/>` +
    `<text x="${w / 2}" y="${h / 2 + 8}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="18" font-weight="600" fill="${fg}" opacity="0.3">${label}</text>` +
    `</svg>`
  );
  return `data:image/svg+xml,${enc}`;
};

// Decoupled variants
const FLAVORS = [
  { id: "chocolate", label: "Rich Chocolate", color: "#3E2723", fg: "#FFAB91", img: makeSvg("Choc", "#3E2723", "#FFAB91") },
  { id: "vanilla", label: "Vanilla Bean", color: "#FFF8E1", fg: "#F9A825", img: makeSvg("Van", "#FFF8E1", "#F9A825") },
  { id: "mango", label: "Mango Lassi", color: "#FFF3E0", fg: "#E65100", img: makeSvg("Mango", "#FFF3E0", "#E65100") },
  { id: "unflavored", label: "Unflavored", color: "#ECEFF1", fg: "#546E7A", img: makeSvg("Plain", "#ECEFF1", "#546E7A") },
];

const SIZES = [
  { id: "1kg", label: "1 kg", priceDelta: 0 },
  { id: "2kg", label: "2 kg", priceDelta: 2000 },
];

const FLAVOR_BASE_PRICES = { chocolate: 2499, vanilla: 2499, mango: 2699, unflavored: 2299 };
const getVariantPrice = (flavorId, sizeId) => (FLAVOR_BASE_PRICES[flavorId] || 2499) + (SIZES.find(s => s.id === sizeId)?.priceDelta || 0);
const getVariantImage = (flavor, size) => makeSvg(`${flavor.label}${size.id === "2kg" ? " 2kg" : ""}`, flavor.color, flavor.fg);

// Multiple media images per flavor (main + additional angles/shots)
const makeMediaSvg = (label, bg, fg, icon) => {
  const enc = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">` +
    `<rect width="400" height="400" fill="${bg}" rx="20"/>` +
    `<text x="200" y="180" text-anchor="middle" font-size="48">${icon}</text>` +
    `<text x="200" y="260" text-anchor="middle" font-family="system-ui,sans-serif" font-size="20" font-weight="600" fill="${fg}">${label}</text>` +
    `</svg>`
  );
  return `data:image/svg+xml,${enc}`;
};

const FLAVOR_MEDIA = {
  chocolate: [
    { id: "main", img: makeSvg("Rich Chocolate", "#3E2723", "#FFAB91") },
    { id: "angle", img: makeMediaSvg("Side View", "#3E2723", "#FFAB91", "📐") },
    { id: "scoop", img: makeMediaSvg("Scoop Shot", "#3E2723", "#FFAB91", "🥄") },
    { id: "shake", img: makeMediaSvg("Mixed Shake", "#3E2723", "#FFAB91", "🥤") },
    { id: "nutrition", img: makeMediaSvg("Nutrition Label", "#3E2723", "#FFAB91", "📋") },
    { id: "lifestyle", img: makeMediaSvg("Lifestyle", "#3E2723", "#FFAB91", "💪") },
  ],
  vanilla: [
    { id: "main", img: makeSvg("Vanilla Bean", "#FFF8E1", "#F9A825") },
    { id: "angle", img: makeMediaSvg("Side View", "#FFF8E1", "#F9A825", "📐") },
    { id: "scoop", img: makeMediaSvg("Scoop Shot", "#FFF8E1", "#F9A825", "🥄") },
    { id: "shake", img: makeMediaSvg("Mixed Shake", "#FFF8E1", "#F9A825", "🥤") },
    { id: "nutrition", img: makeMediaSvg("Nutrition Label", "#FFF8E1", "#F9A825", "📋") },
  ],
  mango: [
    { id: "main", img: makeSvg("Mango Lassi", "#FFF3E0", "#E65100") },
    { id: "angle", img: makeMediaSvg("Side View", "#FFF3E0", "#E65100", "📐") },
    { id: "scoop", img: makeMediaSvg("Scoop Shot", "#FFF3E0", "#E65100", "🥄") },
    { id: "shake", img: makeMediaSvg("Mixed Shake", "#FFF3E0", "#E65100", "🥤") },
  ],
  unflavored: [
    { id: "main", img: makeSvg("Unflavored", "#ECEFF1", "#546E7A") },
    { id: "angle", img: makeMediaSvg("Side View", "#ECEFF1", "#546E7A", "📐") },
    { id: "scoop", img: makeMediaSvg("Scoop Shot", "#ECEFF1", "#546E7A", "🥄") },
  ],
};

const PRODUCT = {
  title: "StackBack Whey Protein Isolate",
  tagline: "Pure whey isolate for lean muscle recovery — 25g protein per scoop, zero fillers",
};

// Selling plans — each plan has schedules
const SELLING_PLANS = [
  {
    id: "performance", name: "Performance Plan",
    schedules: [
      {
        id: 1, frequency: "Every 2 weeks", frequencyShort: "2 weeks", deliveries: 12, discount: 25,
        tag: "Best Value", tagColor: "#16a34a", paymentTypes: ["prepaid", "payg"],
        rewards: [
          { name: "Shaker Bottle Pro", variant: "Matte Black", qty: 1, trigger: 3, img: "🥤" },
          { name: "Resistance Band Set", variant: "Medium", qty: 1, trigger: 8, img: "💪" },
        ],
      },
      {
        id: 2, frequency: "Every month", frequencyShort: "1 month", deliveries: 6, discount: 20,
        tag: "Popular", tagColor: "#2563eb", paymentTypes: ["prepaid", "payg"],
        rewards: [{ name: "Shaker Bottle", variant: "Classic", qty: 1, trigger: 3, img: "🥤" }],
      },
      {
        id: 5, frequency: "Every 2 months", frequencyShort: "2 months", deliveries: 3, discount: 10,
        tag: null, tagColor: null, paymentTypes: ["prepaid", "payg"],
        rewards: [],
      },
      {
        id: 6, frequency: "Every month", frequencyShort: "1 month", discount: 15,
        customerChoice: true, minDeliveries: 2, maxDeliveries: 12,
        tag: "Flexible", tagColor: "#7c3aed", paymentTypes: ["prepaid", "payg"],
        rewards: [],
      },
    ],
  },
  {
    id: "flex", name: "Flexible Plan",
    schedules: [
      {
        id: 3, frequency: "Every 6 weeks", frequencyShort: "6 weeks", discount: 15,
        customerChoice: true, minDeliveries: 2, maxDeliveries: 12,
        tag: "Flexible", tagColor: "#7c3aed", paymentTypes: ["prepaid"],
        rewards: [],
      },
      { id: 4, frequency: "Every 2 months", frequencyShort: "2 months", deliveries: 4, discount: 10, tag: null, paymentTypes: ["payg"], rewards: [] },
    ],
  },
];

// Duration helper
const getDurationText = (schedule, customDel) => {
  const del = schedule.customerChoice ? customDel : schedule.deliveries;
  const match = schedule.frequencyShort.match(/(\d+)\s*(week|month)/i);
  if (!match) return `${del} deliveries`;
  const num = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  const totalMonths = Math.round((unit === "month" ? num * del : num * del / 4.33));
  if (totalMonths >= 12) {
    const y = Math.floor(totalMonths / 12), r = totalMonths % 12;
    return r > 0 ? `${y} yr ${r} mo` : `${y} year`;
  }
  return `${totalMonths} month`;
};

// Hero images
const HERO_DESKTOP = makeHeroBanner("Hero Banner — Desktop", "#1a1a2e", "#e0e0e0", 1200, 400);
const HERO_MOBILE = makeHeroBanner("Hero Banner — Mobile", "#1a1a2e", "#e0e0e0", 600, 300);
const SECOND_DESKTOP = makeHeroBanner("Brand Story — Desktop", "#0d1b2a", "#d0d0d0", 1200, 350);
const SECOND_MOBILE = makeHeroBanner("Brand Story — Mobile", "#0d1b2a", "#d0d0d0", 600, 280);

// Content sections
const HOW_IT_WORKS = [
  { icon: Package, title: "Choose your plan", desc: "Pick frequency and payment type" },
  { icon: Truck, title: "We deliver on schedule", desc: "Fresh protein at your door, every time" },
  { icon: RotateCcw, title: "Modify anytime", desc: "Skip, pause, or cancel — no hassle" },
];

const WHY_SUBSCRIBE = [
  { icon: Tag, title: "Save up to 25%", desc: "Bigger discounts than one-time purchases" },
  { icon: Truck, title: "Free shipping", desc: "On every single delivery, always" },
  { icon: RotateCcw, title: "Skip or cancel anytime", desc: "Full flexibility, zero commitment" },
  { icon: Gift, title: "Subscriber rewards", desc: "Unlock free gifts as you stay subscribed" },
];

const PRODUCT_DETAILS = [
  { title: "Nutrition Facts", content: "Per scoop (33g): 25g protein, 1g fat, 2g carbs, 120 calories. Contains all essential amino acids including 5.5g BCAAs and 4g Glutamine per serving." },
  { title: "Ingredients", content: "Whey Protein Isolate (90%), Cocoa Powder (chocolate variant), Natural Flavoring, Sunflower Lecithin, Stevia Extract, Salt. Manufactured in a facility that processes milk, soy, and eggs." },
  { title: "How to Use", content: "Mix 1 scoop with 200-250ml cold water or milk. Shake well for 20 seconds. Best consumed within 30 minutes post-workout or as a meal supplement." },
  { title: "What's Included", content: "1kg pouch of Whey Protein Isolate in your selected flavor. Each pouch contains approximately 30 servings. Resealable pouch for freshness." },
];

const FAQ_ITEMS = [
  { q: "How does the subscription work?", a: "Pick a plan and pay for the whole duration upfront (prepaid) or per delivery (pay as you go). We deliver your chosen product on schedule. Modify, skip, or cancel anytime from your portal." },
  { q: "Do I get a discount on subscriptions?", a: "Yes — up to 25% off depending on the plan. The longer the commitment, the bigger the savings. Discount is auto-applied, no coupon needed." },
  { q: "Is shipping free for subscribers?", a: "Absolutely. Free shipping on every single delivery, always." },
  { q: "Can I change the flavour later?", a: "Yes! You can swap your variant before each delivery from your customer portal." },
  { q: "How does prepaid work?", a: "With prepaid, you pay upfront for all deliveries at a bigger discount. If you cancel early, unused deliveries are credited back." },
  { q: "Can I cancel my subscription mid-way?", a: "You can cancel anytime from your portal. No cancellation fees, ever." },
  { q: "Can I skip a month if needed?", a: "Yes. Skip upcoming deliveries, reschedule them, or pause your subscription entirely." },
  { q: "Will I be charged upfront or monthly?", a: "For Prepaid — the full amount at subscription creation. For Pay As You Go — before each delivery. Renewal charges happen at the start of each new cycle." },
];

// ============================================================
// UTILITIES
// ============================================================
const cn = (...c) => c.filter(Boolean).join(" ");
const fmt = (n) => `₹${n.toLocaleString("en-IN")}`;

const COUNTRIES = ["India", "United States", "UAE", "Singapore"];
const STATES = ["Maharashtra", "Karnataka", "Delhi", "Tamil Nadu", "Gujarat", "Rajasthan"];
const SHIPPING_RATES = [
  { code: "standard", title: "Standard Shipping", price: 99, estimatedDays: "5-7 business days" },
  { code: "express", title: "Express Shipping", price: 149, estimatedDays: "2-3 business days" },
  { code: "overnight", title: "Overnight Shipping", price: 249, estimatedDays: "Next business day" },
];

// ============================================================
// SHARED UI
// ============================================================

const Overlay = ({ isOpen, onClose, children }) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40" />
      <div className="relative w-full max-w-md bg-white h-full flex flex-col overflow-hidden animate-slideIn border-l border-slate-200 shadow-2xl" onClick={e => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
};

const DrawerHeader = ({ title, onClose, rightContent }) => (
  <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0 bg-white">
    <h3 className="text-sm font-bold text-slate-900">{title}</h3>
    <div className="flex items-center gap-3">
      {rightContent}
      <button onClick={onClose} className="p-1 rounded-md hover:bg-slate-100"><X size={18} className="text-slate-500" /></button>
    </div>
  </div>
);

// ============================================================
// PORTAL HEADER
// ============================================================

const PortalHeader = ({ onCartClick, cartCount }) => (
  <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shrink-0">
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
      <button className="hidden sm:block px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors">GO TO SHOP</button>
      <button className="sm:hidden p-2 rounded-lg hover:bg-slate-100"><Globe size={18} className="text-slate-600" /></button>
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 bg-gradient-to-br from-green-400 to-emerald-600 rounded-md flex items-center justify-center"><Zap size={14} className="text-white" /></div>
        <span className="text-base font-bold text-slate-900">StackBack</span>
      </div>
      <div className="flex items-center gap-4">
        <button className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"><span className="hidden sm:inline">PROFILE</span> <User size={16} /></button>
        <button onClick={onCartClick} className="relative flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors">
          <span className="hidden sm:inline">CART</span> <ShoppingCart size={16} />
          {cartCount > 0 && <span className="absolute -top-2 -right-3 w-4 h-4 bg-slate-900 text-white text-[9px] font-bold rounded-full flex items-center justify-center">{cartCount}</span>}
        </button>
      </div>
    </div>
  </header>
);

// ============================================================
// CART DRAWER
// ============================================================

const CartDrawer = ({ isOpen, onClose, items, onRemoveItem }) => {
  const total = items.reduce((s, i) => s + i.price * (i.quantity || 1), 0);
  return (
    <Overlay isOpen={isOpen} onClose={onClose}>
      <DrawerHeader title="Shopping Cart" onClose={onClose} rightContent={<span className="text-xs text-slate-500">{items.length} item{items.length !== 1 ? "s" : ""}</span>} />
      {items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
          <ShoppingCart size={40} className="text-slate-300 mb-3" />
          <p className="text-sm font-medium text-slate-500">Your cart is empty</p>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {items.map(item => (
              <div key={item.id} className="rounded-xl border border-slate-200 overflow-hidden mb-3">
                <div className="flex items-center gap-3 px-3 py-3">
                  {item.image && <img src={item.image} alt="" className="w-12 h-12 rounded-lg bg-slate-100 shrink-0 object-cover" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-slate-900 truncate">{item.title}</p>
                    <p className="text-[10px] text-slate-500">{item.variant}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{item.planSummary}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-slate-900">{fmt(item.price)}</p>
                    {item.originalPrice && <p className="text-[10px] text-slate-400 line-through">{fmt(item.originalPrice)}</p>}
                  </div>
                  <button onClick={() => onRemoveItem(item.id)} className="p-1.5 rounded-md hover:bg-red-50 shrink-0"><Trash2 size={14} className="text-slate-400" /></button>
                </div>
              </div>
            ))}
          </div>
          <div className="px-5 py-4 border-t border-slate-200 bg-white shrink-0">
            <div className="flex items-center justify-between mb-3"><span className="text-sm font-medium text-slate-600">Total</span><span className="text-base font-bold text-slate-900">{fmt(total)}</span></div>
            <button className="w-full py-3 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 transition-colors">Checkout · {fmt(total)}</button>
          </div>
        </>
      )}
    </Overlay>
  );
};

// ============================================================
// HERO IMAGE BANNER
// ============================================================

const HeroBanner = ({ desktop, mobile }) => (
  <div className="w-full">
    <img src={desktop} alt="" className="hidden sm:block w-full h-auto object-cover" />
    <img src={mobile} alt="" className="sm:hidden w-full h-auto object-cover" />
  </div>
);

// ============================================================
// PRODUCT GALLERY — main image + thumbnail carousel with arrows
// ============================================================

const ProductGallery = ({ flavorId }) => {
  const media = FLAVOR_MEDIA[flavorId] || FLAVOR_MEDIA.chocolate;
  const [activeIdx, setActiveIdx] = useState(0);
  const thumbRef = useRef(null);

  // Reset to first image when flavor changes
  useEffect(() => { setActiveIdx(0); }, [flavorId]);

  // How many thumbnails visible at once
  const visibleCount = 4;
  const canScrollLeft = activeIdx > 0;
  const canScrollRight = activeIdx < media.length - 1;

  const scrollThumbs = (dir) => {
    if (thumbRef.current) {
      const scrollAmt = 64; // thumb width + gap
      thumbRef.current.scrollBy({ left: dir * scrollAmt, behavior: "smooth" });
    }
  };

  return (
    <div className="w-full">
      {/* Main image */}
      <img src={media[activeIdx].img} alt="" className="w-full rounded-2xl border border-slate-200 bg-slate-50 mb-3" />

      {/* Thumbnail carousel */}
      <div className="flex items-center gap-1.5">
        {/* Left arrow */}
        <button onClick={() => { scrollThumbs(-1); if (activeIdx > 0) setActiveIdx(activeIdx - 1); }}
          className={cn("shrink-0 w-7 h-7 rounded-full border border-slate-200 flex items-center justify-center transition-colors",
            canScrollLeft ? "bg-white hover:bg-slate-50 text-slate-600" : "bg-slate-50 text-slate-300 cursor-default")}>
          <ChevronLeft size={14} />
        </button>

        {/* Thumbnails — scrollable container */}
        <div ref={thumbRef} className="flex-1 min-w-0" style={{ overflow: "hidden" }}>
          <div className="flex gap-2">
            {media.map((m, i) => (
              <button key={m.id} onClick={() => setActiveIdx(i)}
                className={cn("shrink-0 w-14 h-14 rounded-lg border-2 overflow-hidden transition-all",
                  activeIdx === i ? "border-slate-900 ring-1 ring-slate-900" : "border-slate-200 hover:border-slate-300")}>
                <img src={m.img} alt="" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>

        {/* Right arrow */}
        <button onClick={() => { scrollThumbs(1); if (activeIdx < media.length - 1) setActiveIdx(activeIdx + 1); }}
          className={cn("shrink-0 w-7 h-7 rounded-full border border-slate-200 flex items-center justify-center transition-colors",
            canScrollRight ? "bg-white hover:bg-slate-50 text-slate-600" : "bg-slate-50 text-slate-300 cursor-default")}>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
};

// ============================================================
// PLAN DROPDOWN (mirrors PDP widget)
// ============================================================

const maxDiscount = (schedules) => Math.max(...schedules.map(s => s.discount));

const PlanDropdown = ({ plans, selectedPlanId, onSelect }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const selected = plans.find(p => p.id === selectedPlanId) || plans[0];
  const maxDisc = maxDiscount(selected.schedules);

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div ref={ref} className="relative mb-4">
      <button onClick={() => setOpen(v => !v)}
        className={cn("w-full flex items-center justify-between px-3.5 py-2.5 border border-slate-200 bg-white cursor-pointer transition-all",
          open ? "rounded-t-xl" : "rounded-xl")}>
        <span className="text-sm font-medium text-slate-600">{selected.name}</span>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">Upto {maxDisc}% OFF</span>
          <ChevronDown size={14} className={cn("text-slate-400 transition-transform", open && "rotate-180")} />
        </div>
      </button>
      {open && (
        <div className="absolute top-full left-0 right-0 z-50 bg-white border border-slate-200 border-t-0 rounded-b-xl overflow-hidden shadow-lg">
          {plans.map((p, idx) => {
            const pMax = maxDiscount(p.schedules);
            const isSelected = p.id === selectedPlanId;
            return (
              <div key={p.id} onClick={() => { onSelect(p.id); setOpen(false); }}
                className={cn("flex items-center justify-between px-3.5 py-3 cursor-pointer transition-colors",
                  isSelected ? "bg-slate-50" : "bg-white hover:bg-slate-50",
                  idx < plans.length - 1 && "border-b border-slate-100")}>
                <div className="flex items-center gap-2.5">
                  <div className={cn("w-3.5 h-3.5 rounded-full shrink-0 transition-all",
                    isSelected ? "border-4 border-slate-900" : "border-2 border-slate-300")}
                    style={{ width: 14, height: 14 }} />
                  <span className={cn("text-sm", isSelected ? "font-bold text-slate-900" : "text-slate-700")}>{p.name}</span>
                </div>
                <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">Upto {pMax}% OFF</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ============================================================
// STEP HEADER — numbered circle + label
// ============================================================

const StepHeader = ({ number, label }) => (
  <div className="flex items-center gap-3 mb-4">
    <div className="w-7 h-7 rounded-full border border-slate-500 text-slate-500 flex items-center justify-center text-xs font-bold shrink-0">{number}</div>
    <span className="text-sm font-bold text-slate-900">{label}</span>
  </div>
);

// ============================================================
// SHARED — Customer choice stepper + Rewards (used by all 3 directions)
// ============================================================

const CustomerChoiceStepper = ({ schedules, selectedId, customDeliveries, setCustomDeliveries }) => (
  <>
    {schedules.map(s => {
      if (!s.customerChoice || selectedId !== s.id) return null;
      return (
        <div key={`cc-${s.id}`} className="mt-3 flex items-center gap-3 bg-violet-50 rounded-xl p-3 border border-violet-100">
          <div className="flex-1">
            <p className="text-xs font-semibold text-violet-900">How many deliveries?</p>
            <p className="text-[10px] text-violet-500">{s.minDeliveries}–{s.maxDeliveries} deliveries</p>
          </div>
          <div className="flex items-center border border-violet-200 rounded-lg overflow-hidden bg-white">
            <button onClick={() => setCustomDeliveries(Math.max(s.minDeliveries, customDeliveries - 1))}
              className={cn("w-8 h-8 flex items-center justify-center text-sm font-bold", customDeliveries > s.minDeliveries ? "text-violet-700" : "text-slate-300")}>−</button>
            <span className="w-7 text-center text-sm font-bold text-violet-900">{customDeliveries}</span>
            <button onClick={() => setCustomDeliveries(Math.min(s.maxDeliveries, customDeliveries + 1))}
              className={cn("w-8 h-8 flex items-center justify-center text-sm font-bold", customDeliveries < s.maxDeliveries ? "text-violet-700" : "text-slate-300")}>+</button>
          </div>
        </div>
      );
    })}
  </>
);

const RewardDetails = ({ schedules, selectedId }) => (
  <>
    {schedules.filter(s => selectedId === s.id && s.rewards?.length > 0).map(s => (
      <div key={`rd-${s.id}`} className="mt-3 bg-amber-50 border border-amber-200 rounded-xl p-3">
        <p className="text-[11px] font-bold text-amber-700 mb-2 flex items-center gap-1.5"><Gift size={13} className="text-amber-500" /> Subscriber Rewards</p>
        <div className="space-y-2">
          {s.rewards.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-base">{r.img}</span>
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold text-slate-900">{r.name}</p>
                <p className="text-[10px] text-slate-500">{r.variant} · Qty {r.qty}</p>
              </div>
              <span className="text-[9px] font-bold text-amber-600 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-200">Delivery {r.trigger}</span>
            </div>
          ))}
        </div>
      </div>
    ))}
  </>
);


// ============================================================
// HOW IT WORKS — Floating strip with vertical dividers
// ============================================================

const HowItWorksBlock = () => (
  <div className="mt-4 pt-2">
    <div className="flex items-center">
      {HOW_IT_WORKS.map((step, i) => (
        <div key={i} className="flex items-center flex-1 min-w-0">
          <div className="flex-1 flex flex-col items-center text-center px-2">
            <step.icon size={14} className="text-slate-500 mb-1" />
            <p className="text-[10px] font-semibold text-slate-700 leading-tight">{step.title}</p>
          </div>
          {i < HOW_IT_WORKS.length - 1 && (
            <div className="w-px h-8 bg-slate-200 shrink-0" />
          )}
        </div>
      ))}
    </div>
  </div>
);


// ============================================================
// SCHEDULE CARDS — Compact cards with summary row below
// ============================================================

const ScheduleCards = ({ schedules, selectedId, onSelect, unitPrice, paymentType, customDeliveries, setCustomDeliveries }) => {
  const isPrepaid = paymentType === "prepaid";
  const selSch = schedules.find(s => s.id === selectedId);
  const selDel = selSch ? (selSch.customerChoice ? customDeliveries : selSch.deliveries) : 0;
  const selDiscUnit = selSch ? Math.round(unitPrice * (1 - selSch.discount / 100)) : 0;
  const selTotal = selDiscUnit * selDel;
  const selSavings = (unitPrice - selDiscUnit) * selDel;

  return (
    <div className="w-full">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {schedules.map((s, idx) => {
          const isSel = selectedId === s.id;
          const del = s.customerChoice ? customDeliveries : s.deliveries;
          const durText = getDurationText(s, customDeliveries);
          const discountedUnit = Math.round(unitPrice * (1 - s.discount / 100));
          const showPrice = isPrepaid ? discountedUnit * del : discountedUnit;
          const showOriginal = isPrepaid ? unitPrice * del : unitPrice;
          const isLastOdd = idx === schedules.length - 1 && schedules.length % 2 === 1;

          return (
            <div key={s.id}
              onClick={() => { onSelect(s); if (s.customerChoice && !isSel) setCustomDeliveries(s.minDeliveries); }}
              role="button" tabIndex={0}
              className={cn(
                "relative text-left rounded-xl border-2 overflow-hidden transition-all cursor-pointer",
                isLastOdd && "sm:col-span-2",
                isSel ? "border-slate-900 bg-slate-50 shadow-md" : "border-slate-200 bg-white hover:border-slate-300"
              )}>

              <div className="p-3.5">
                {/* Line 1: Duration plan + tag right-aligned */}
                <div className="flex items-center justify-between mb-1">
                  <p className="text-sm font-bold text-slate-900">{s.customerChoice ? "Build your own plan" : `${durText} plan`}</p>
                  {s.tag && (
                    <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded" style={{ background: s.tagColor + "18", color: s.tagColor }}>{s.tag}</span>
                  )}
                </div>

                {/* Line 2: Frequency · Deliveries */}
                <p className="text-[11px] text-slate-700 mb-3">{s.frequency}  ·  {s.customerChoice ? "You choose how many" : `${del} deliveries`}</p>

                {/* Line 3: Price + slashed MRP + discount | gift icon bottom-right */}
                <div className="flex items-end justify-between">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-base font-extrabold text-slate-900">{fmt(showPrice)}</span>
                    <span className="text-[11px] text-slate-400 line-through">{fmt(showOriginal)}</span>
                    <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded",
                      isSel ? "bg-emerald-100 text-emerald-700" : "bg-emerald-50 text-emerald-600")}>{s.discount}% OFF</span>
                  </div>
                  {s.rewards?.length > 0 && (
                    <span className="text-[10px] text-amber-600 flex items-center gap-0.5"><Gift size={10} /> {s.rewards.length}</span>
                  )}
                </div>

                {/* Inline customer choice stepper */}
                {s.customerChoice && isSel && (
                  <div onClick={e => e.stopPropagation()} className="mt-3 pt-3 border-t border-slate-200 flex items-center gap-3">
                    <div className="flex-1">
                      <p className="text-xs font-semibold text-slate-700">How many deliveries?</p>
                      <p className="text-[10px] text-slate-400">{s.minDeliveries}–{s.maxDeliveries} deliveries</p>
                    </div>
                    <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
                      <button onClick={() => setCustomDeliveries(Math.max(s.minDeliveries, customDeliveries - 1))}
                        className={cn("w-8 h-8 flex items-center justify-center text-sm font-bold", customDeliveries > s.minDeliveries ? "text-slate-700" : "text-slate-300")}>−</button>
                      <span className="w-7 text-center text-sm font-bold text-slate-900">{customDeliveries}</span>
                      <button onClick={() => setCustomDeliveries(Math.min(s.maxDeliveries, customDeliveries + 1))}
                        className={cn("w-8 h-8 flex items-center justify-center text-sm font-bold", customDeliveries < s.maxDeliveries ? "text-slate-700" : "text-slate-300")}>+</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Summary nudge below the selected card */}
      {selSch && (
        <div className="mt-3 flex items-center gap-3 text-[11px] text-slate-400">
          <div className="flex-1 h-px bg-slate-200" />
          <span>{isPrepaid ? "Total" : "Per delivery"}: <span className="font-bold text-slate-700">{fmt(isPrepaid ? selTotal : selDiscUnit)}</span></span>
          <span>·</span>
          <span>Save <span className="font-semibold text-emerald-600">{fmt(isPrepaid ? selSavings : (unitPrice - selDiscUnit))}</span></span>
          <span>·</span>
          <span>{selDel} deliveries</span>
          <div className="flex-1 h-px bg-slate-200" />
        </div>
      )}

      <RewardDetails schedules={schedules} selectedId={selectedId} />

      {/* How it works — floating strip */}
      <HowItWorksBlock />
    </div>
  );
};


// ============================================================
// SUBSCRIPTION CONFIGURATOR
// ============================================================

const SubscriptionConfigurator = ({
  flavor, setFlavor, size, setSize, qty, setQty,
  planId, setPlanId, paymentType, setPaymentType,
  schedule, setSchedule, customDeliveries, setCustomDeliveries,
  variantPrice
}) => {
  const activePlan = SELLING_PLANS.find(p => p.id === planId) || SELLING_PLANS[0];
  const allSchedules = activePlan.schedules;
  const hasBothPaymentTypes = allSchedules.some(s => s.paymentTypes.includes("prepaid")) && allSchedules.some(s => s.paymentTypes.includes("payg"));
  const visibleSchedules = allSchedules.filter(s => s.paymentTypes.includes(paymentType));

  const unitPrice = variantPrice * qty; // price per delivery before discount

  // Auto-select first visible schedule when switching
  useEffect(() => {
    if (schedule && !visibleSchedules.find(s => s.id === schedule.id)) {
      setSchedule(visibleSchedules[0] || null);
    }
  }, [paymentType, planId]);

  // Summary line for the configurator header
  const selectedSchedule = schedule;
  const discountPct = selectedSchedule ? selectedSchedule.discount : 0;
  const discountedUnit = Math.round(unitPrice * (1 - discountPct / 100));
  const del = selectedSchedule?.customerChoice ? customDeliveries : (selectedSchedule?.deliveries || 1);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">

      <div className="flex flex-col sm:flex-row gap-6 sm:gap-10">

        {/* LEFT — Product media (sticky on desktop) */}
        <div style={{ width: "40%", minWidth: 220, maxWidth: 420 }} className="shrink-0 hidden sm:block">
          <div className="sticky top-20">
            <ProductGallery flavorId={flavor.id} />

            {/* Discount auto-applied badge */}
            <div className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Check size={14} className="text-emerald-500" />
              <span>No coupon needed. Discount auto-applied.</span>
            </div>
          </div>
        </div>

        {/* RIGHT — All selectors (scrolls on desktop) */}
        <div className="flex-1 min-w-0">

          {/* Product name + tagline — on mobile this sits above gallery */}
          <div className="mb-4">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mb-1">{PRODUCT.title}</h1>
            <p className="text-sm text-slate-500">{PRODUCT.tagline}</p>
          </div>

          {/* Mobile-only product gallery */}
          <div className="sm:hidden mb-6">
            <ProductGallery flavorId={flavor.id} />
          </div>

          {/* Pricing summary */}
          <div className="mb-6">
            {selectedSchedule && (
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-lg font-extrabold text-slate-900">{fmt(discountedUnit)}</span>
                <span className="text-sm text-slate-400 line-through">{fmt(unitPrice)}</span>
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">{discountPct}% OFF</span>
                <span className="text-slate-300">|</span>
                <span className="flex items-center gap-1">
                  <Star size={13} className="text-amber-400 fill-amber-400" />
                  <span className="text-xs font-semibold text-slate-700">4.7</span>
                  <span className="text-xs text-slate-400">(2,340)</span>
                </span>
              </div>
            )}
          </div>

          {/* ── STEP 1: Choose your variant ── */}
          <StepHeader number={1} label="Choose your variant" />

          {/* Flavor selector */}
          <div className="mb-4">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Flavour</p>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
              {FLAVORS.map(f => (
                <button key={f.id} onClick={() => setFlavor(f)}
                  className={cn("flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-lg border-2 transition-all min-w-0",
                    flavor.id === f.id ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:border-slate-300")}>
                  <img src={f.img} alt={f.label} className="w-8 h-8 rounded object-cover shrink-0 border border-slate-200" />
                  <span className="text-xs font-medium text-slate-900 truncate">{f.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Size selector */}
          <div className="mb-4">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Size</p>
            <div className="flex gap-2">
              {SIZES.map(s => (
                <button key={s.id} onClick={() => setSize(s)}
                  className={cn("px-4 py-2.5 rounded-lg border-2 transition-all",
                    size.id === s.id ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:border-slate-300")}>
                  <span className="text-xs font-medium text-slate-900">{s.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Quantity stepper */}
          <div className="mb-8">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Quantity</p>
            <div className="inline-flex items-center border-2 border-slate-200 rounded-lg overflow-hidden">
              <button onClick={() => setQty(Math.max(1, qty - 1))}
                className={cn("w-9 h-9 flex items-center justify-center", qty > 1 ? "bg-slate-50 text-slate-900 hover:bg-slate-100" : "text-slate-300")}>
                <Minus size={14} />
              </button>
              <span className="w-10 text-center text-sm font-bold text-slate-900">{qty}</span>
              <button onClick={() => setQty(qty + 1)} className="w-9 h-9 flex items-center justify-center bg-slate-50 text-slate-900 hover:bg-slate-100">
                <Plus size={14} />
              </button>
            </div>
            <span className="ml-3 text-xs text-slate-500">{qty} pack{qty > 1 ? "s" : ""} every delivery</span>
          </div>

          <div className="border-t border-slate-200 my-6" />

          {/* ── STEP 2: Choose your plan ── */}
          <StepHeader number={2} label="Choose your plan" />

          {/* Plan dropdown (if multiple plans) */}
          {SELLING_PLANS.length > 1 && (
            <PlanDropdown plans={SELLING_PLANS} selectedPlanId={planId} onSelect={setPlanId} />
          )}

          {/* Payment type toggle */}
          {hasBothPaymentTypes && (
            <div className="flex bg-slate-100 border border-slate-200 rounded-xl p-1 mb-4">
              {["prepaid", "payg"].map(pt => (
                <button key={pt} onClick={() => setPaymentType(pt)}
                  className={cn("flex-1 py-2.5 rounded-lg text-xs font-semibold transition-all",
                    paymentType === pt ? "bg-slate-900 text-white shadow-sm" : "text-slate-500 hover:text-slate-700")}>
                  {pt === "prepaid" ? "Prepaid" : "Pay as you go"}
                </button>
              ))}
            </div>
          )}

          {/* Schedule cards */}
          <ScheduleCards
            schedules={visibleSchedules}
            selectedId={schedule?.id}
            onSelect={setSchedule}
            unitPrice={unitPrice}
            paymentType={paymentType}
            customDeliveries={customDeliveries}
            setCustomDeliveries={setCustomDeliveries}
          />

        </div>
      </div>
    </div>
  );
};

// ============================================================
// HOW IT WORKS
// ============================================================


// ============================================================
// WHY SUBSCRIBE
// ============================================================

const WhySubscribe = () => (
  <div className="py-10 sm:py-14">
    <div className="max-w-6xl mx-auto px-4 sm:px-6">
      <h2 className="text-lg font-bold text-slate-900 text-center mb-8">Why subscribe?</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {WHY_SUBSCRIBE.map((item, i) => (
          <div key={i} className="bg-white border border-slate-200 rounded-xl p-4 text-center hover:shadow-sm transition-shadow">
            <div className="w-10 h-10 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-3">
              <item.icon size={18} className="text-emerald-600" />
            </div>
            <p className="text-sm font-semibold text-slate-900 mb-1">{item.title}</p>
            <p className="text-[11px] text-slate-500 leading-relaxed">{item.desc}</p>
          </div>
        ))}
      </div>
    </div>
  </div>
);

// ============================================================
// PRODUCT DETAILS ACCORDION
// ============================================================

const ProductDetailsSection = () => {
  const [openIdx, setOpenIdx] = useState(null);
  return (
    <div className="py-10 sm:py-14 bg-slate-50">
      <div className="max-w-3xl mx-auto px-4 sm:px-6">
        <h2 className="text-lg font-bold text-slate-900 text-center mb-6">Product details</h2>
        <div className="space-y-2">
          {PRODUCT_DETAILS.map((item, i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <button onClick={() => setOpenIdx(openIdx === i ? null : i)}
                className="w-full flex items-center justify-between px-4 py-3.5 text-left">
                <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                {openIdx === i ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
              </button>
              {openIdx === i && (
                <div className="px-4 pb-4"><p className="text-xs text-slate-600 leading-relaxed">{item.content}</p></div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// FAQ ACCORDION
// ============================================================

const FaqSection = () => {
  const [openIdx, setOpenIdx] = useState(null);
  return (
    <div className="py-10 sm:py-14">
      <div className="max-w-3xl mx-auto px-4 sm:px-6">
        <h2 className="text-lg font-bold text-slate-900 text-center mb-2">Got questions about subscription?</h2>
        <p className="text-sm text-slate-500 text-center mb-6">Let's dive in!</p>
        <div className="space-y-2">
          {FAQ_ITEMS.map((item, i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <button onClick={() => setOpenIdx(openIdx === i ? null : i)}
                className="w-full flex items-center justify-between px-4 py-3.5 text-left">
                <span className="text-sm font-semibold text-slate-900">{item.q}</span>
                {openIdx === i ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
              </button>
              {openIdx === i && (
                <div className="px-4 pb-4"><p className="text-xs text-slate-600 leading-relaxed">{item.a}</p></div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// STICKY BOTTOM BAR
// ============================================================

const StickyBottomBar = ({ flavor, size, schedule, paymentType, qty, originalPrice, discountedPrice, discountPct, deliveries, unitPrice, shippingResult, onShippingResolved, onAddToCart }) => {
  const [expanded, setExpanded] = useState(false);
  const [shipOpen, setShipOpen] = useState(false);
  const [country, setCountry] = useState("India");
  const [state, setState] = useState("");
  const [pin, setPin] = useState("");
  const [ratesFetched, setRatesFetched] = useState(false);
  const [selectedShipping, setSelectedShipping] = useState(null);
  const [shipPulse, setShipPulse] = useState(false);

  const planLabel = schedule ? `${schedule.frequency} for ${getDurationText(schedule, deliveries)}` : "Select a plan";
  const variantImage = getVariantImage(flavor, size);
  const isPrepaid = paymentType === "prepaid";
  const needsShipping = isPrepaid && !shippingResult;

  // Build breakdown rows
  const perDeliveryPrice = schedule ? Math.round(unitPrice * (1 - discountPct / 100)) : 0;
  const buildRows = () => {
    if (!schedule) return [];
    const rows = [
      { l: "MRP", v: fmt(unitPrice), strike: true },
      { l: `${discountPct}% off`, v: `−${fmt(unitPrice - perDeliveryPrice)}`, green: true },
      { l: "Per delivery", v: fmt(perDeliveryPrice), bold: true },
    ];
    if (isPrepaid) {
      rows.push({ divider: true });
      rows.push({ multiplier: true, l: `× ${deliveries} deliveries` });
      if (shippingResult) {
        const shipTotal = shippingResult.fee * deliveries;
        const taxTotal = shippingResult.tax * deliveries;
        const grandTotal = perDeliveryPrice * deliveries + shipTotal + taxTotal;
        rows.push({ l: `Shipping (${shippingResult.title})`, v: `${fmt(shipTotal)} (${fmt(shippingResult.fee)}/delivery)` });
        rows.push({ l: "Est. Tax", v: `${fmt(taxTotal)} (${fmt(shippingResult.tax)}/delivery)` });
        rows.push({ l: "Total", v: fmt(grandTotal), bold: true });
      } else {
        rows.push({ l: "Shipping", v: "Add location", amber: true });
        rows.push({ l: "Est. Tax", v: "Add location", amber: true });
        rows.push({ l: "Total", v: "Pending", amber: true, bold: true });
      }
    }
    return rows;
  };
  const rows = buildRows();

  // Handle subscribe click — if pincode not done, open the summary
  const handleSubscribe = () => {
    if (!schedule) return;
    if (isPrepaid && !shippingResult) {
      setExpanded(true);
      setShipOpen(true);
      setShipPulse(true);
      setTimeout(() => setShipPulse(false), 2000);
      return;
    }
    onAddToCart();
  };

  // Handle get rates — show delivery options
  const handleGetRates = () => {
    if (pin.length >= 4) {
      setRatesFetched(true);
      const defaultRate = SHIPPING_RATES[0];
      setSelectedShipping(defaultRate);
      onShippingResolved({ fee: defaultRate.price, tax: 45, title: defaultRate.title });
    }
  };

  // Handle selecting a shipping option
  const handleSelectShipping = (rate) => {
    setSelectedShipping(rate);
    onShippingResolved({ fee: rate.price, tax: 45, title: rate.title });
  };

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200" style={{ boxShadow: "0 -4px 20px rgba(0,0,0,0.08)" }}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6" style={{ position: "relative" }}>

        {/* Collapsible pricing summary — inline on mobile, floating card on desktop */}
        {expanded && schedule && (
          <div className="sticky-summary pt-4 pb-2">
            <div className="space-y-1">
              {rows.map((row, i) => {
                if (row.divider) return <div key={i} className="border-t border-dashed border-slate-200 my-2" />;
                if (row.multiplier) return <p key={i} className="text-center text-[11px] font-semibold text-slate-400 mb-1">{row.l}</p>;
                return (
                  <div key={i} className={cn("flex justify-between text-xs", row.bold && "border-t border-slate-100 pt-1")}>
                    <span className={cn(row.bold ? "font-semibold text-slate-900" : "text-slate-500")}>{row.l}</span>
                    <span className={cn(
                      row.bold ? "font-bold text-slate-900" : "text-slate-500",
                      row.strike && "line-through",
                      row.green && "text-emerald-600 font-semibold",
                      row.amber && "text-amber-600 font-semibold"
                    )}>{row.v}</span>
                  </div>
                );
              })}
            </div>

            {/* Shipping estimator — prepaid only */}
            {isPrepaid && (
              <div className={cn("border-t border-slate-100 mt-3 pt-3 rounded-lg transition-all", shipPulse && "ship-pulse -mx-4 px-4")}>

                <button onClick={() => setShipOpen(v => !v)}
                  className="flex items-center gap-1.5 w-full text-left">
                  <span className="text-xs">📍</span>
                  <span className={cn("text-xs font-medium", shippingResult ? "text-emerald-600" : "text-slate-500")}>
                    {shippingResult ? `${state || country} · ${shippingResult.title} · ${fmt(shippingResult.fee)}/delivery` : "Add location for shipping & tax"}
                  </span>
                  {!shippingResult && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-600 border border-amber-200">Required</span>
                  )}
                  <span className="ml-auto text-[10px] text-slate-400">{shipOpen ? "▲" : "▼"}</span>
                </button>
                {shipOpen && (
                  <div className="mt-2.5 space-y-2">
                    <select value={country} onChange={e => { setCountry(e.target.value); setRatesFetched(false); setSelectedShipping(null); onShippingResolved(null); }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white outline-none">
                      {COUNTRIES.map(c => <option key={c}>{c}</option>)}
                    </select>
                    {country === "India" && (
                      <select value={state} onChange={e => { setState(e.target.value); setRatesFetched(false); setSelectedShipping(null); onShippingResolved(null); }}
                        className={cn("w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white outline-none", state ? "text-slate-900" : "text-slate-400")}>
                        <option value="">Select state</option>
                        {STATES.map(s => <option key={s}>{s}</option>)}
                      </select>
                    )}
                    <div className="flex gap-2">
                      <input placeholder="Pincode / ZIP" value={pin} onChange={e => { setPin(e.target.value); setRatesFetched(false); setSelectedShipping(null); onShippingResolved(null); }}
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 bg-white outline-none" />
                      <button onClick={handleGetRates}
                        className={cn("px-3 py-2 rounded-lg text-xs font-bold shrink-0", pin.length >= 4 ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-400 cursor-not-allowed")}>
                        Get Rates
                      </button>
                    </div>

                    {/* Delivery options — shown after Get Rates */}
                    {ratesFetched && (
                      <div className="mt-1 pt-2 border-t border-slate-100">
                        <div className="flex items-center gap-1.5 mb-2">
                          <Truck size={12} className="text-slate-600" />
                          <span className="text-xs font-semibold text-slate-800">Choose Shipping</span>
                          {!selectedShipping && <span className="text-[9px] font-bold ml-auto bg-amber-50 text-amber-600 px-1.5 py-0.5 rounded border border-amber-200">Required</span>}
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {SHIPPING_RATES.map(rate => (
                            <label key={rate.code} className={cn(
                              "flex items-center gap-2.5 p-2.5 rounded-xl cursor-pointer transition-all text-xs bg-white",
                              selectedShipping?.code === rate.code ? "border-2 border-slate-900" : "border border-slate-200"
                            )}>
                              <input type="radio" name="sub-shipping" checked={selectedShipping?.code === rate.code}
                                onChange={() => handleSelectShipping(rate)} className="accent-slate-900" />
                              <div className="flex-1 min-w-0">
                                <span className="text-slate-800 font-medium">{rate.title}</span>
                                <span className="text-slate-400 ml-1.5">{rate.estimatedDays}</span>
                              </div>
                              <span className="font-semibold text-slate-900">{fmt(rate.price)}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Main bar row */}
        <div className="py-3">
          {/* Mobile top row */}
          <div className="flex items-center justify-between mb-2 sm:hidden">
            <p className="text-xs text-slate-700 truncate">{flavor.label} · {size.label}</p>
            <p className="text-xs text-slate-700 truncate">{planLabel}</p>
          </div>
          <div className="flex items-center gap-3">
            {/* Expand/collapse arrow */}
            <button onClick={() => schedule && setExpanded(v => !v)} className="shrink-0 p-0 bg-transparent border-none cursor-pointer">
              <ChevronUp size={16} className={cn("text-slate-400 transition-transform", expanded && "rotate-180")} />
            </button>
            <img src={variantImage} alt="" className="w-10 h-10 rounded-lg border border-slate-200 object-cover shrink-0" />
            <div className="flex-1 min-w-0 hidden sm:block">
              <p className="text-sm font-semibold text-slate-900 truncate">{PRODUCT.title}</p>
              <p className="text-xs text-slate-700 truncate">{flavor.label} · {size.label} · {planLabel}</p>
            </div>
            <div className="flex-1 sm:flex-none min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-400 line-through">{fmt(originalPrice)}</span>
                <span className="text-sm font-bold text-slate-900">{fmt(discountedPrice)}</span>
                {discountPct > 0 && <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">{discountPct}% OFF</span>}
              </div>
            </div>
            <button onClick={handleSubscribe} disabled={!schedule}
              className={cn("px-5 py-2.5 rounded-lg text-sm font-bold transition-colors shrink-0",
                schedule ? "bg-slate-900 text-white hover:bg-slate-800" : "bg-slate-200 text-slate-400 cursor-not-allowed")}>
              Subscribe
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================
// FOOTER
// ============================================================

const Footer = () => (
  <footer className="bg-slate-50 border-t border-slate-200 py-8 pb-24">
    <div className="max-w-6xl mx-auto px-4 sm:px-6">
      <div className="text-center">
        <div className="flex items-center justify-center gap-2">
          <span className="text-[10px] text-slate-400">POWERED BY</span>
          <div className="flex items-center gap-1">
            <div className="w-4 h-4 bg-gradient-to-br from-green-400 to-emerald-600 rounded-sm flex items-center justify-center"><Zap size={8} className="text-white" /></div>
            <span className="text-xs font-bold text-slate-600">StackBack</span>
          </div>
        </div>
      </div>
    </div>
  </footer>
);

// ============================================================
// APP — Root
// ============================================================

export default function App() {
  const [flavor, setFlavor] = useState(FLAVORS[0]);
  const [size, setSize] = useState(SIZES[0]);
  const [qty, setQty] = useState(1);
  const [planId, setPlanId] = useState(SELLING_PLANS[0].id);
  const [paymentType, setPaymentType] = useState("prepaid");
  const [schedule, setSchedule] = useState(SELLING_PLANS[0].schedules[0]);
  const [customDeliveries, setCustomDeliveries] = useState(4);
  const [shippingResult, setShippingResult] = useState(null);
  const [cartItems, setCartItems] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [notification, setNotification] = useState(null);

  const variantPrice = getVariantPrice(flavor.id, size.id);
  const originalUnitPrice = variantPrice * qty;
  const discountPct = schedule ? schedule.discount : 0;
  const discountedUnitPrice = Math.round(originalUnitPrice * (1 - discountPct / 100));
  const deliveries = schedule?.customerChoice ? customDeliveries : (schedule?.deliveries || 1);
  const prepaidTotal = paymentType === "prepaid" ? discountedUnitPrice * deliveries : null;
  const displayPrice = paymentType === "prepaid" ? prepaidTotal : discountedUnitPrice;
  const displayOriginal = paymentType === "prepaid" ? originalUnitPrice * deliveries : originalUnitPrice;

  const showNotification = (msg) => { setNotification(msg); setTimeout(() => setNotification(null), 2500); };

  const handleAddToCart = () => {
    if (!schedule) return;
    const item = {
      id: `sub-${Date.now()}`,
      title: PRODUCT.title,
      variant: `${flavor.label} · ${size.label}`,
      image: getVariantImage(flavor, size),
      planSummary: `${schedule.frequency} · ${paymentType === "prepaid" ? `Prepaid ${deliveries} deliveries` : "Pay as you go"} · ${discountPct}% off`,
      price: displayPrice,
      originalPrice: displayOriginal,
      quantity: 1,
    };
    setCartItems(prev => [...prev, item]);
    setCartOpen(true);
    showNotification("Subscription added to cart");
  };

  const handleRemoveCartItem = (id) => setCartItems(prev => prev.filter(i => i.id !== id));

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {notification && (
        <div className="fixed top-4 right-4 z-[100] bg-slate-900 text-white px-4 py-2.5 rounded-lg shadow-xl text-sm font-medium flex items-center gap-2 animate-slideIn">
          <Check size={16} className="text-emerald-400" /> {notification}
        </div>
      )}

      <PortalHeader onCartClick={() => setCartOpen(true)} cartCount={cartItems.length} />
      <HeroBanner desktop={HERO_DESKTOP} mobile={HERO_MOBILE} />

      <SubscriptionConfigurator
        flavor={flavor} setFlavor={setFlavor}
        size={size} setSize={setSize}
        qty={qty} setQty={setQty}
        planId={planId} setPlanId={setPlanId}
        paymentType={paymentType} setPaymentType={setPaymentType}
        schedule={schedule} setSchedule={setSchedule}
        customDeliveries={customDeliveries} setCustomDeliveries={setCustomDeliveries}
        variantPrice={variantPrice}
      />

      <WhySubscribe />
      <ProductDetailsSection />
      <HeroBanner desktop={SECOND_DESKTOP} mobile={SECOND_MOBILE} />
      <FaqSection />
      <Footer />

      <StickyBottomBar
        flavor={flavor} size={size}
        schedule={schedule} paymentType={paymentType} qty={qty}
        originalPrice={displayOriginal}
        discountedPrice={displayPrice}
        discountPct={discountPct}
        deliveries={deliveries}
        unitPrice={originalUnitPrice}
        shippingResult={shippingResult}
        onShippingResolved={setShippingResult}
        onAddToCart={handleAddToCart}
      />

      <CartDrawer isOpen={cartOpen} onClose={() => setCartOpen(false)} items={cartItems} onRemoveItem={handleRemoveCartItem} />

      <style>{`
        html { overflow-x: hidden; }
        body { overflow-x: hidden; width: 100%; }
        #root { width: 100%; max-width: 100%; }
        @keyframes slideIn { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
        .animate-slideIn { animation: slideIn 0.25s ease-out; }
        @keyframes shipPulseAnim { 0%, 100% { background: transparent; } 50% { background: #fef3c7; } }
        .ship-pulse { animation: shipPulseAnim 0.5s ease-in-out 4; }
        @media (min-width: 640px) {
          .sticky-summary {
            position: absolute;
            bottom: 100%;
            right: 0;
            margin-bottom: 8px;
            width: 384px;
            background: #fff;
            border-radius: 12px;
            border: 1px solid #e2e8f0;
            padding: 16px 16px 12px;
            box-shadow: 0 -8px 30px rgba(0,0,0,0.12);
          }
        }
      `}</style>
    </div>
  );
}
