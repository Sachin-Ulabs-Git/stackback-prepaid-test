import { useState } from "react";
import { Gift, Layers, Tag } from "lucide-react";

// ╔══════════════════════════════════════════════════════════════════╗
// ║  BUNDLE SHOWCASE CARD — Image-Grid Style                        ║
// ║  Used in All Bundles tab. Supports fixed / byob / bxgy types.   ║
// ║                                                                  ║
// ║  Layout (top → bottom):                                          ║
// ║    1. Image grid — always 2×2                                    ║
// ║       • Badge top-right: type-colored outlined pill              ║
// ║       • BXGY: free product gets amber ring + gift icon           ║
// ║       • BXGY: 4th tile = "Choose from N+ items" text            ║
// ║       • BYOB/Fixed 5+: 4th tile = "+N items" dark overlay       ║
// ║    2. Bundle name — bold, 15px                                   ║
// ║    3. Deal strip OR product names (mutually exclusive)           ║
// ║    4. Price row — left: type text, right: discount %             ║
// ║    5. CTA — full-width black filled button                       ║
// ╚══════════════════════════════════════════════════════════════════╝

// ─── SVG Placeholder Images ──────────────────────────────────────────────────
const makeProductSvg = (label, bgColor, fgColor) => {
  const encoded = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">` +
    `<rect width="200" height="200" fill="${bgColor}" rx="12"/>` +
    `<rect x="55" y="50" width="90" height="70" rx="10" fill="${fgColor}" opacity="0.18"/>` +
    `<rect x="65" y="58" width="70" height="50" rx="6" fill="${fgColor}" opacity="0.13"/>` +
    `<circle cx="100" cy="78" r="14" fill="${fgColor}" opacity="0.22"/>` +
    `<text x="100" y="148" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="600" fill="${fgColor}">${label}</text>` +
    `</svg>`
  );
  return `data:image/svg+xml,${encoded}`;
};

const PRODUCT_IMAGES = {
  "Vit C":      makeProductSvg("Vit C",      "#FFF7ED", "#EA580C"),
  "HA":         makeProductSvg("HA",          "#EFF6FF", "#2563EB"),
  "Retinol":    makeProductSvg("Retinol",     "#F5F3FF", "#7C3AED"),
  "SPF50":      makeProductSvg("SPF 50",      "#ECFDF5", "#059669"),
  "Collagen":   makeProductSvg("Collagen",    "#FEF2F2", "#DC2626"),
  "Omega3":     makeProductSvg("Omega-3",     "#FEF9C3", "#CA8A04"),
  "Probiotic":  makeProductSvg("Probiotic",   "#F0FDF4", "#16A34A"),
  "GreenTea":   makeProductSvg("Green Tea",   "#F0FDFA", "#0D9488"),
  "Essentials": makeProductSvg("Essentials",  "#FFF7ED", "#EA580C"),
  "AHA":        makeProductSvg("AHA",         "#FDF2F8", "#DB2777"),
  "Niacin":     makeProductSvg("Niacin",      "#FEF3C7", "#D97706"),
  "EyeCream":   makeProductSvg("Eye Crm",     "#FCE7F3", "#BE185D"),
};

// ─── Mock products (for BYOB pools) ─────────────────────────────────────────
const MOCK_PRODUCTS = [
  { id: "p1", title: "Vitamin C Brightening Serum", price: 29.99, image: PRODUCT_IMAGES["Vit C"] },
  { id: "p2", title: "Hyaluronic Acid Moisturizer", price: 34.99, image: PRODUCT_IMAGES["HA"] },
  { id: "p3", title: "Retinol Night Recovery Cream", price: 42.99, image: PRODUCT_IMAGES["Retinol"] },
  { id: "p4", title: "SPF 50 Daily Sunscreen", price: 24.99, image: PRODUCT_IMAGES["SPF50"] },
  { id: "p5", title: "Collagen Peptide Powder", price: 49.99, image: PRODUCT_IMAGES["Collagen"] },
  { id: "p6", title: "Omega-3 Fish Oil Capsules", price: 19.99, image: PRODUCT_IMAGES["Omega3"] },
  { id: "p7", title: "Probiotic Complex 50B CFU", price: 27.99, image: PRODUCT_IMAGES["Probiotic"] },
  { id: "p8", title: "Green Tea Extract Capsules", price: 22.99, image: PRODUCT_IMAGES["GreenTea"] },
];

// ─── Mock bundles ────────────────────────────────────────────────────────────
const DISCOVERY_BUNDLES = [
  {
    id: "db1", name: "Daily Essentials Kit", type: "fixed",
    description: "Everything you need for a complete morning routine",
    discount: 20,
    products: [
      { name: "Vitamin C Serum", variant: "30ml", price: 29.99, qty: 1, image: PRODUCT_IMAGES["Vit C"] },
      { name: "HA Moisturizer", variant: "Normal", price: 34.99, qty: 1, image: PRODUCT_IMAGES["HA"] },
      { name: "SPF 50 Sunscreen", variant: "Default", price: 24.99, qty: 1, image: PRODUCT_IMAGES["SPF50"] },
    ],
  },
  {
    id: "db2", name: "Night Recovery Set", type: "fixed",
    description: "Wake up refreshed with our clinically-tested night routine",
    discount: 15,
    products: [
      { name: "Retinol Night Cream", variant: "0.5%", price: 49.99, qty: 1, image: PRODUCT_IMAGES["Retinol"] },
      { name: "Collagen Peptide", variant: "Vanilla", price: 52.99, qty: 1, image: PRODUCT_IMAGES["Collagen"] },
      { name: "Eye Cream", variant: "Default", price: 34.99, qty: 1, image: PRODUCT_IMAGES["EyeCream"] },
    ],
  },
  {
    id: "db3", name: "Build Your Own Box", type: "byob",
    description: "Pick 3–6 products and save up to 30%",
    discountMode: "tiered", discount: 0,
    minProducts: 3, maxProducts: 6,
    tiers: [{ min: 3, discount: 15 }, { min: 4, discount: 20 }, { min: 6, discount: 30 }],
    byobProducts: MOCK_PRODUCTS,
  },
  {
    id: "db4", name: "Wellness Starter Pack", type: "fixed",
    description: "Supplements bundle for daily health & vitality",
    discount: 25,
    products: [
      { name: "Probiotic Complex", variant: "Default", price: 27.99, qty: 1, image: PRODUCT_IMAGES["Probiotic"] },
      { name: "Omega-3 Fish Oil", variant: "120ct", price: 34.99, qty: 1, image: PRODUCT_IMAGES["Omega3"] },
      { name: "Collagen Peptide", variant: "Unflavored", price: 49.99, qty: 1, image: PRODUCT_IMAGES["Collagen"] },
      { name: "Green Tea Extract", variant: "Default", price: 22.99, qty: 1, image: PRODUCT_IMAGES["GreenTea"] },
      { name: "Vitamin C Serum", variant: "30ml", price: 29.99, qty: 1, image: PRODUCT_IMAGES["Vit C"] },
      { name: "HA Moisturizer", variant: "Normal", price: 34.99, qty: 1, image: PRODUCT_IMAGES["HA"] },
      { name: "Retinol Night Cream", variant: "0.5%", price: 49.99, qty: 1, image: PRODUCT_IMAGES["Retinol"] },
      { name: "SPF 50 Sunscreen", variant: "Default", price: 24.99, qty: 1, image: PRODUCT_IMAGES["SPF50"] },
      { name: "Niacinamide Serum", variant: "30ml", price: 34.99, qty: 1, image: PRODUCT_IMAGES["Niacin"] },
      { name: "Eye Cream", variant: "Default", price: 34.99, qty: 1, image: PRODUCT_IMAGES["EyeCream"] },
      { name: "AHA Peel", variant: "Default", price: 44.99, qty: 1, image: PRODUCT_IMAGES["AHA"] },
    ],
  },
  {
    id: "db5", name: "Self-Care Sunday", type: "byob",
    description: "Pick your favorites for the ultimate pamper session",
    discountMode: "flat", discount: 18,
    minProducts: 2, maxProducts: 5,
    byobProducts: MOCK_PRODUCTS.slice(0, 6),
  },
  {
    id: "db6", name: "Glow Duo Deal", type: "bxgy",
    description: "Buy any 2 serums & get a moisturizer free",
    buyQty: 2, getQty: 1,
    buyProducts: [
      { name: "Vitamin C Serum", variant: "30ml", price: 29.99, qty: 1, image: PRODUCT_IMAGES["Vit C"] },
      { name: "AHA Exfoliating Peel", variant: "Default", price: 44.99, qty: 1, image: PRODUCT_IMAGES["AHA"] },
      { name: "Niacinamide Serum", variant: "30ml", price: 34.99, qty: 1, image: PRODUCT_IMAGES["Niacin"] },
    ],
    getProducts: [
      { name: "HA Moisturizer", variant: "Normal", price: 34.99, qty: 1, image: PRODUCT_IMAGES["HA"], free: true },
    ],
  },
];

// ─── Utility ─────────────────────────────────────────────────────────────────
const cn = (...classes) => classes.filter(Boolean).join(" ");

// ═════════════════════════════════════════════════════════════════════════════
// BUNDLE SHOWCASE CARD
// ═════════════════════════════════════════════════════════════════════════════
const BundleShowcaseCard = ({ bundle, onSelect }) => {
  const isFixed = bundle.type === "fixed";
  const isByob = bundle.type === "byob";
  const isBxgy = bundle.type === "bxgy";

  // ── Pricing ──
  const orig = isFixed ? bundle.products.reduce((a, p) => a + p.price * p.qty, 0) : 0;
  const final = isFixed ? (orig * (1 - bundle.discount / 100)) : 0;
  const maxTierDiscount = isByob && bundle.tiers?.length > 0 ? Math.max(...bundle.tiers.map(t => t.discount)) : 0;
  const isFlat = isByob && bundle.discountMode === "flat";
  const bxgyFreeNames = isBxgy ? (bundle.getProducts || []).map(p => p.name).join(", ") : "";

  // ── Collect products ──
  // For BXGY: interleave so a free product appears in the visible 3 slots
  // Order: 2 buy products, then 1 free product, then remaining buy products
  const allProducts = isFixed ? bundle.products
    : isBxgy ? (() => {
        const buy = [...(bundle.buyProducts || [])];
        const get = [...(bundle.getProducts || [])];
        const first2 = buy.splice(0, 2);
        return [...first2, ...get, ...buy];
      })()
    : (bundle.byobProducts || []);
  const count = allProducts.length;

  // ── Build 4 grid tiles ──
  // BXGY: show 3 products (2 buy + 1 free) + "Choose from N+" tile with bg image
  // BYOB/Fixed 5+: show 3 products + "+N items" overlay on 4th
  // ≤4: show all, fill empties by cycling
  const tiles = [];
  const showChooseTile = isBxgy && count > 3;
  const showOverflow = !showChooseTile && count > 4;
  // For the "Choose from" tile, use the next unseen product as background
  const chooseBgProduct = showChooseTile ? allProducts[3] : null;

  for (let i = 0; i < 4; i++) {
    if (showChooseTile && i === 3) {
      tiles.push({ type: "choose", count: count, bgProduct: chooseBgProduct });
    } else if (showOverflow && i === 3) {
      tiles.push({ type: "overflow", product: allProducts[3], extra: count - 3 });
    } else if (i < count) {
      tiles.push({ type: "product", product: allProducts[i] });
    } else {
      tiles.push({ type: "product", product: allProducts[i % count], isFill: true });
    }
  }

  // ── Product names (for Fixed only) ──
  const shortName = (n) => {
    const words = n.split(" ");
    return words.length > 2 ? words.slice(0, 2).join(" ") : n;
  };
  const productNamesList = allProducts.slice(0, 2).map(p => shortName(p.title || p.name));
  const nameExtra = count - 2;
  const namesText = nameExtra > 0
    ? productNamesList.join(", ") + `.. and ${nameExtra} more`
    : productNamesList.join(", ");

  // ── Badge config ──
  const badgeCfg = isFixed
    ? { label: `Fixed Bundle · ${count} items`, cls: "border-teal-400 text-teal-700 bg-white" }
    : isBxgy
    ? { label: `Buy ${bundle.buyQty} Get ${bundle.getQty}`, cls: "border-amber-300 text-amber-700 bg-white" }
    : { label: "Build Your Own", cls: "border-teal-400 text-teal-700 bg-white" };

  // ── Max discount for price row ──
  const maxDiscount = isFixed ? bundle.discount
    : isByob ? (maxTierDiscount || bundle.discount)
    : isBxgy ? (bundle.discount || 20)
    : 0;

  // ── CTA label ──
  const ctaLabel = isFixed ? "View Bundle" : isBxgy ? "Claim Deal" : "Start Building";

  return (
    <button onClick={() => onSelect(bundle)}
      className="w-full text-left bg-white rounded-xl border border-slate-200 hover:border-slate-300 hover:shadow-md transition-all group flex flex-col">

      {/* ── 1. IMAGE GRID — always 2×2 ── */}
      <div className="relative p-2.5 pb-2">
        <div className="grid grid-cols-2 gap-2">
          {tiles.map((tile, i) => {
            if (tile.type === "choose") {
              return (
                <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-slate-50">
                  {tile.bgProduct && (
                    <img src={tile.bgProduct.image || tile.bgProduct.img} alt="" className="w-full h-full object-cover opacity-25" />
                  )}
                  <div className="absolute inset-0 flex items-center justify-center px-3">
                    <span className="text-sm font-bold text-slate-600 text-center leading-snug">
                      Choose from<br />{tile.count}+ items
                    </span>
                  </div>
                </div>
              );
            }
            if (tile.type === "overflow") {
              return (
                <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-slate-50">
                  <img src={tile.product.image || tile.product.img} alt="" className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                    <span className="text-white text-[14px] font-bold">+{tile.extra} items</span>
                  </div>
                </div>
              );
            }
            const p = tile.product;
            const isFree = isBxgy && (bundle.getProducts || []).some(g => g.name === (p.title || p.name));
            return (
              <div key={i}
                className={cn(
                  "relative aspect-square rounded-lg overflow-hidden bg-slate-50",
                  isFree ? "ring-2 ring-amber-300" : ""
                )}>
                <img src={p.image || p.img} alt=""
                  className={cn("w-full h-full object-cover", tile.isFill ? "opacity-30" : "")} />
                {isFree && (
                  <span className="absolute bottom-1.5 left-1.5 w-6 h-6 bg-amber-500 rounded-full flex items-center justify-center shadow-sm">
                    <Gift size={11} className="text-white" />
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Type badge — top-right */}
        <div className="absolute top-4 right-4 z-10">
          <span className={cn(
            "inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap",
            badgeCfg.cls
          )}>
            {badgeCfg.label}
          </span>
        </div>
      </div>

      {/* ── 2. BUNDLE NAME ── */}
      <div className="px-3.5 pt-1.5">
        <h3 className="text-[16px] font-bold text-slate-900 leading-snug truncate">{bundle.name}</h3>
      </div>

      {/* ── 3. DEAL STRIP or PRODUCT NAMES ── */}
      <div className="px-3.5 pt-1.5">
        {isBxgy && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-50 text-amber-700">
            <Gift size={11} className="shrink-0" />
            <span className="text-[11px] font-semibold truncate">
              Buy {bundle.buyQty} products → Get {bxgyFreeNames} FREE
            </span>
          </div>
        )}
        {isByob && isFlat && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-50 text-emerald-700">
            <Tag size={11} className="shrink-0" />
            <span className="text-[11px] font-semibold truncate">
              Flat {bundle.discount}% off when you pick {bundle.minProducts}+ items
            </span>
          </div>
        )}
        {isByob && bundle.tiers && bundle.tiers.length > 0 && (
          <div className="flex items-center justify-center rounded-md bg-emerald-50 overflow-hidden">
            {bundle.tiers.map((tier, i) => (
              <div key={i} className={cn(
                "flex-1 text-center py-1.5 text-[10px] leading-tight",
                i < bundle.tiers.length - 1 ? "border-r border-emerald-200" : ""
              )}>
                <div className="text-[11px] font-bold text-emerald-700">{tier.min}{i === bundle.tiers.length - 1 ? "+" : ""} items</div>
                <div className="text-[10px] text-emerald-600">@ {tier.discount}% off</div>
              </div>
            ))}
          </div>
        )}
        {isFixed && (
          <p className="text-[11px] text-slate-500 truncate">{namesText}</p>
        )}
      </div>

      {/* ── 4. PRICE ROW ── */}
      <div className="px-3.5 pt-2 pb-1 flex items-baseline justify-between gap-2 mt-auto">
        {isFixed && (
          <div className="flex items-baseline gap-1.5">
            <span className="text-[11px] text-slate-400 line-through">₹{orig.toFixed(2)}</span>
            <span className="text-[15px] font-extrabold text-slate-900">₹{final.toFixed(2)}</span>
          </div>
        )}
        {isByob && (
          <span className="text-[11px] font-medium text-slate-600">
            Pick {bundle.minProducts}–{bundle.maxProducts} products
          </span>
        )}
        {isBxgy && (
          <span className="text-[11px] font-medium text-slate-600">
            Buy {bundle.buyQty}, Get {bundle.getQty} Free
          </span>
        )}
        <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-emerald-400 text-[12px] font-bold text-emerald-600 shrink-0 whitespace-nowrap">
          {isFlat ? "" : "upto "}{maxDiscount}% OFF
        </span>
      </div>

      {/* ── 5. CTA ── */}
      <div className="px-2.5 pb-2.5 pt-1.5">
        <div className="w-full py-2.5 rounded-lg bg-slate-900 text-center text-[12px] font-bold text-white group-hover:bg-slate-800 transition-colors">
          {ctaLabel}
        </div>
      </div>
    </button>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// EXPLORATION PAGE
// ═════════════════════════════════════════════════════════════════════════════
export default function BundleShowcaseExplore() {
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState("all");

  const filters = [
    { key: "all", label: "All" },
    { key: "fixed", label: "Fixed" },
    { key: "byob", label: "BYOB" },
    { key: "bxgy", label: "BXGY" },
  ];

  const filtered = filter === "all" ? DISCOVERY_BUNDLES : DISCOVERY_BUNDLES.filter(b => b.type === filter);

  return (
    <div className="bg-slate-50 min-h-screen p-6 font-[Inter,system-ui,sans-serif] text-slate-900">
      <div className="max-w-[720px] mx-auto">

        {/* Heading */}
        <div className="mb-6">
          <h1 className="text-xl font-extrabold tracking-tight">Bundle Showcase Cards</h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Image-grid bundle cards for the All Bundles tab. Supports fixed, BYOB, and BXGY types.
          </p>
        </div>

        {/* Filter pills */}
        <div className="flex gap-2 mb-5">
          {filters.map(f => (
            <button key={f.key} onClick={() => setFilter(f.key)}
              className={cn(
                "text-[11px] font-semibold px-3 py-1.5 rounded-full border transition-colors",
                filter === f.key
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
              )}>
              {f.label}
            </button>
          ))}
        </div>

        {/* Card grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {filtered.map(b => (
            <BundleShowcaseCard key={b.id} bundle={b} onSelect={(bundle) => setSelected(bundle.id === selected ? null : bundle.id)} />
          ))}
        </div>

        {/* Selected indicator */}
        {selected && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 px-5 py-2.5 rounded-full bg-slate-900 text-white text-xs font-bold shadow-xl">
            Selected: {DISCOVERY_BUNDLES.find(b => b.id === selected)?.name} → Opens bundle drawer
          </div>
        )}
      </div>
    </div>
  );
}
