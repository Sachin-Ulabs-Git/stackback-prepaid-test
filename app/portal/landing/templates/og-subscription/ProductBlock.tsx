import { useState, useEffect, useRef, useMemo } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import type { LandingBootstrap } from "~/portal/context/PortalContext";
import { getProductDetail } from "~/portal/utils/product-store";
import { widgetFormatPrice } from "~/portal/utils/widget-utils";
import { Toast, useToast } from "~/portal/components/shared/Toast";
import PlanPicker, { type PlanConfig } from "./PlanPicker";
import StickyBar from "./StickyBar";
import styles from "./ProductBlock.module.css";

type Product = NonNullable<LandingBootstrap["product"]>;
type Variant = Product["variants"] extends (infer V)[] | undefined ? NonNullable<V> : never;

// Numbered step marker — matches the spec in OG-Subscription-page.md (StepHeader).
// Shown above Step 1 (variant) and Step 2 (plan).
function StepHeader({ number, label }: { number: number; label: string }) {
  return (
    <div className={styles.stepHeader}>
      <div className={styles.stepBadge}>{number}</div>
      <span className={styles.stepLabel}>{label}</span>
    </div>
  );
}

// Shopify Liquid {{ variant.price }} returns paise/cents (smallest currency unit).
// widgetFormatPrice takes cents directly (divides by 100 internally), so pass raw.
function formatPrice(amount: string | number, moneyFormat: string): string {
  const raw = typeof amount === "string" ? parseFloat(amount) : amount;
  if (Number.isNaN(raw)) return String(amount);
  return widgetFormatPrice(raw, moneyFormat);
}

export default function ProductBlock() {
  const portal = usePortal();
  const product = portal.landing?.product;

  if (!product || !product.variants?.length) {
    return null;
  }

  const tagline = portal.landing?.settings?.hero?.subheadline || "";
  const variantStyle = portal.landing?.settings?.components?.variantSelector ?? "image-chip";
  return <ProductBlockInner product={product as Product} moneyFormat={portal.shop.moneyFormat} tagline={tagline} variantStyle={variantStyle} />;
}

function ProductBlockInner({
  product,
  moneyFormat,
  tagline,
  variantStyle,
}: {
  product: Product;
  moneyFormat: string;
  tagline?: string;
  variantStyle?: string;
}) {
  const allVariants = product.variants ?? [];
  const options = product.options ?? [];
  const images = product.images ?? [];

  // Seed selected options from first variant
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>(() => {
    const first = allVariants[0];
    if (!first) return {};
    const map: Record<string, string> = {};
    for (const o of first.selectedOptions) map[o.name] = o.value;
    return map;
  });

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const thumbRef = useRef<HTMLDivElement>(null);

  const [purchaseOptions, setPurchaseOptions] = useState<Record<string, any>>({});
  const [plansLoading, setPlansLoading] = useState(false);
  const [planConfig, setPlanConfig] = useState<PlanConfig | null>(null);
  const [shippingResult, setShippingResult] = useState<any>(null);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const { toast, showToast } = useToast();

  useEffect(() => {
    if (!product.handle) return;
    setPlansLoading(true);
    getProductDetail(product.handle)
      .then((data) => {
        const raw = data.purchaseOptions || {};
        const subsOnly: Record<string, any> = {};
        for (const [variantId, opts] of Object.entries(raw)) {
          const entry = opts as any;
          subsOnly[variantId] = {
            subscriptions: entry.subscriptions || [],
          };
        }
        setPurchaseOptions(subsOnly);
      })
      .catch((err) => console.error("[ProductBlock] Failed to fetch plans:", err))
      .finally(() => setPlansLoading(false));
  }, [product.handle]);

  // Filter to only variants that have subscription plans
  const variants = useMemo(() => {
    if (Object.keys(purchaseOptions).length === 0) return allVariants;
    return allVariants.filter((v) => {
      const numId = String(v.id).replace(/^gid:\/\/shopify\/ProductVariant\//, "");
      const entry = purchaseOptions[numId] ?? purchaseOptions[String(v.id)];
      return entry?.subscriptions?.length > 0;
    });
  }, [allVariants, purchaseOptions]);

  // Re-seed selected options when filtered variants change (after plans load)
  useEffect(() => {
    if (variants.length === 0) return;
    const current = variants.find((v) =>
      v.selectedOptions.every((o) => selectedOptions[o.name] === o.value),
    );
    if (!current) {
      const first = variants[0];
      const map: Record<string, string> = {};
      for (const o of first.selectedOptions) map[o.name] = o.value;
      setSelectedOptions(map);
    }
  }, [variants]);

  // Derive selected variant
  const selectedVariant = useMemo(
    () =>
      variants.find((v) =>
        v.selectedOptions.every((o) => selectedOptions[o.name] === o.value),
      ) ?? variants[0],
    [variants, selectedOptions],
  );

  // Build a map: first-option-value → variant image URL (for pill thumbnails)
  const firstOptionName = options[0]?.name;
  const firstOptionImageMap = useMemo(() => {
    if (!firstOptionName) return new Map<string, string>();
    const map = new Map<string, string>();
    for (const v of variants) {
      if (!v.image) continue;
      const optVal = v.selectedOptions.find((o) => o.name === firstOptionName)?.value;
      if (optVal && !map.has(optVal)) map.set(optVal, v.image);
    }
    return map;
  }, [variants, firstOptionName]);

  // Auto-jump gallery when variant image changes
  useEffect(() => {
    if (!selectedVariant?.image) return;
    const idx = images.findIndex((img) => img.src === selectedVariant.image);
    if (idx >= 0) setActiveImageIdx(idx);
  }, [selectedVariant, images]);

  const scrollThumbs = (dir: number) => {
    if (thumbRef.current) {
      thumbRef.current.scrollBy({ left: dir * 64, behavior: "smooth" });
    }
  };

  const handleOptionChange = (optionName: string, value: string) => {
    setSelectedOptions((prev) => ({ ...prev, [optionName]: value }));
  };

  // Check if a combination is available (for disabling pills)
  const isOptionValueAvailable = (optionName: string, value: string): boolean => {
    const hypothetical = { ...selectedOptions, [optionName]: value };
    return variants.some(
      (v) =>
        v.available &&
        v.selectedOptions.every((o) => hypothetical[o.name] === o.value),
    );
  };

  // Gallery component (reused in desktop + mobile positions)
  const gallery = (
    <div>
      <img
        src={images[activeImageIdx]?.src}
        alt={images[activeImageIdx]?.alt || product.title || ""}
        className={styles.mainImage}
      />
      {images.length > 1 && (
        <div className={styles.thumbStrip}>
          <button
            className={styles.thumbArrow}
            disabled={activeImageIdx === 0}
            onClick={() => { scrollThumbs(-1); if (activeImageIdx > 0) setActiveImageIdx(activeImageIdx - 1); }}
            aria-label="Previous image"
          >
            <ChevronLeft size={14} />
          </button>
          <div className={styles.thumbScroll} ref={thumbRef}>
            <div className={styles.thumbRow}>
              {images.map((img, i) => (
                <button
                  key={i}
                  className={`${styles.thumb} ${activeImageIdx === i ? styles.thumbActive : ""}`}
                  onClick={() => setActiveImageIdx(i)}
                >
                  <img src={img.src} alt={img.alt || ""} className={styles.thumbImg} />
                </button>
              ))}
            </div>
          </div>
          <button
            className={styles.thumbArrow}
            disabled={activeImageIdx === images.length - 1}
            onClick={() => { scrollThumbs(1); if (activeImageIdx < images.length - 1) setActiveImageIdx(activeImageIdx + 1); }}
            aria-label="Next image"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className={styles.wrapper}>
      <div className={styles.columns}>
        {/* Desktop gallery (left) */}
        <div className={`${styles.galleryCol} ${styles.desktopGallery}`}>
          <div className={styles.gallerySticky}>
            {gallery}
          </div>
        </div>

        {/* Details (right) */}
        <div className={styles.detailsCol}>
          {/* Title (shown on desktop — mobile has its own above the gallery) */}
          <div>
            <h1 className={styles.title}>{product.title}</h1>
            {tagline && <p className={styles.tagline}>{tagline}</p>}
          </div>

          {/* Mobile gallery */}
          <div className={styles.mobileGallery}>{gallery}</div>

          {/* Price */}
          <div className={styles.priceLine}>
            {selectedVariant && (
              <>
                <span className={styles.priceMain}>
                  {formatPrice(selectedVariant.price, moneyFormat)}
                </span>
                {selectedVariant.compareAtPrice && (
                  <span className={styles.priceCompare}>
                    {formatPrice(selectedVariant.compareAtPrice, moneyFormat)}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Unavailable */}
          {selectedVariant && !selectedVariant.available && (
            <p className={styles.unavailable}>Currently unavailable</p>
          )}

          {/* Step 1: Choose your variant */}
          <StepHeader number={1} label="Choose your variant" />

          {/* Option selectors */}
          {options.map((opt) => (
            <div key={opt.name}>
              <p className={styles.optionLabel}>{opt.name}</p>
              {variantStyle === "dropdown" ? (
                <select
                  className={styles.optionDropdown}
                  value={selectedOptions[opt.name] ?? ""}
                  onChange={(e) => handleOptionChange(opt.name, e.target.value)}
                >
                  {opt.values.map((val) => (
                    <option key={val} value={val} disabled={!isOptionValueAvailable(opt.name, val)}>
                      {val}
                    </option>
                  ))}
                </select>
              ) : (
                <div className={styles.optionGrid}>
                  {opt.values.map((val) => {
                    const isActive = selectedOptions[opt.name] === val;
                    const available = isOptionValueAvailable(opt.name, val);
                    const thumbUrl = variantStyle === "image-chip" && opt.name === firstOptionName
                      ? firstOptionImageMap.get(val) : undefined;
                    const hasThumb = !!thumbUrl;

                    return (
                      <button
                        key={val}
                        className={[
                          styles.optionPill,
                          isActive ? styles.optionPillActive : "",
                          !hasThumb ? styles.optionPillTextOnly : "",
                          !available ? styles.optionPillDisabled : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        onClick={() => available && handleOptionChange(opt.name, val)}
                        disabled={!available}
                      >
                        {hasThumb && (
                          <img src={thumbUrl} alt={val} className={styles.optionPillThumb} />
                        )}
                        <span>{val}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

          {/* Quantity */}
          <div className={styles.qtySection}>
            <p className={styles.optionLabel}>Quantity</p>
            <div style={{ display: "flex", alignItems: "center" }}>
              <div className={styles.qtyStepper}>
                <button
                  className={styles.qtyBtn}
                  disabled={qty <= 1}
                  onClick={() => setQty(Math.max(1, qty - 1))}
                  aria-label="Decrease quantity"
                >
                  <Minus size={14} />
                </button>
                <span className={styles.qtyCount}>{qty}</span>
                <button
                  className={styles.qtyBtn}
                  onClick={() => setQty(qty + 1)}
                  aria-label="Increase quantity"
                >
                  <Plus size={14} />
                </button>
              </div>
              <span className={styles.qtyHint}>{qty} pack{qty > 1 ? "s" : ""} every delivery</span>
            </div>
          </div>

          <div style={{ borderTop: "1px solid var(--sb-border)", margin: "24px 0" }} />

          {/* Plan picker (renders its own "2 Choose your plan" step header) */}
          {plansLoading && <p style={{fontSize: 12, color: "var(--sb-text-muted)"}}>Loading plans...</p>}
          {!plansLoading && selectedVariant && Object.keys(purchaseOptions).length > 0 && (() => {
            const numericId = String(selectedVariant.id).replace(/^gid:\/\/shopify\/ProductVariant\//, "");
            return (
              <PlanPicker
                purchaseOptions={purchaseOptions}
                selectedVariantId={numericId}
                productPrice={parseFloat(String(selectedVariant.price))}
                compareAtPrice={selectedVariant.compareAtPrice ? parseFloat(String(selectedVariant.compareAtPrice)) : null}
                moneyFormat={moneyFormat}
                qty={qty}
                onConfigChange={setPlanConfig}
              />
            );
          })()}
        </div>
      </div>

      {planConfig && selectedVariant && (
        <StickyBar
          productTitle={product.title || ""}
          variantLabel={selectedVariant.title || ""}
          variantImage={selectedVariant.image || images[0]?.src || null}
          selectedVariantId={String(selectedVariant.id).replace(/^gid:\/\/shopify\/ProductVariant\//, "")}
          productPrice={parseFloat(String(selectedVariant.price))}
          compareAtPrice={selectedVariant.compareAtPrice ? parseFloat(String(selectedVariant.compareAtPrice)) : null}
          qty={qty}
          planConfig={planConfig}
          shippingResult={shippingResult}
          shippingError={shippingError}
          onShippingResolved={(r) => { setShippingResult(r); setShippingError(null); }}
          onShippingInvalidated={(err) => { setShippingResult(null); setShippingError(err); }}
          onSubscribed={() => showToast("Subscription added to cart")}
        />
      )}

      <Toast message={toast} />
    </div>
  );
}
