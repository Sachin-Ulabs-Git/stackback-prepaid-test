import { usePortal } from "~/portal/context/PortalContext";
import type { BundleProduct, NormalizedBundle } from "./use-bundle-data";
import styles from "./ProductCard.module.css";

interface Props {
  product: BundleProduct;
  bundle: NormalizedBundle;
  selectedVariantId: string;
  qty: number;
  maxReached: boolean;
  onVariantChange: (variantId: string) => void;
  onQtyChange: (newQty: number) => void;
  formatPrice: (cents: number) => string;
  variant?: "bundle" | "flash";
}

export default function ProductCard({
  product, bundle, selectedVariantId, qty, maxReached,
  onVariantChange, onQtyChange, formatPrice,
  variant: renderVariant = "bundle",
}: Props) {
  const portal = usePortal();
  const presets = portal.landing?.settings?.components ?? {};
  const productCardStyle = presets.productCardStyle ?? "square";
  const variantSelector = presets.variantSelector ?? "dropdown";
  const discountBadge = presets.discountBadge ?? "filled";
  const selectedCardState = presets.selectedCardState ?? "border-and-fill";

  const isSelected = qty > 0;
  const isFixed = bundle.bundleType === "fixed";
  const variant = product.variants.find(v => v.id === selectedVariantId) || product.variants[0];
  const price = variant?.price || 0;
  // Availability — per widget rules (PurchaseOptionsWidget/BundleProducts.tsx:233-237).
  // Fixed bundle rows only have one variant, so the default IS the check.
  // MAM rows may have siblings; we still mark the card sold out when the
  // currently-selected variant is unavailable — the dropdown lets the user
  // switch to an in-stock sibling.
  const isAvailable = variant?.available !== false;
  const canInc = isAvailable && (!maxReached || isSelected);
  const isFreeGift = bundle.pricingMode === "bxgy" && product.role === "get";
  const getDiscount = bundle.bundleConfig?.free_products ? 100 : 0;
  const isFlash = renderVariant === "flash";
  const flashPercentPrice = isFlash && bundle.pricingMode === "percentage" && bundle.percentageOff > 0
    ? Math.round(price * (1 - bundle.percentageOff / 100))
    : null;

  // Build unique option levels from all variants for dropdown(s)
  const optionLevels: Array<{ name: string; values: string[] }> = [];
  if (product.variants.length > 1) {
    const firstVariant = product.variants[0];
    firstVariant.options.forEach((opt, idx) => {
      const values = [...new Set(product.variants.map(v => v.options[idx]?.value).filter(Boolean))];
      if (values.length > 1) {
        optionLevels.push({ name: opt.name, values });
      }
    });
  }

  const handleOptionChange = (levelIdx: number, value: string) => {
    // Find variant matching the selected options
    const currentOptions = variant?.options.map(o => o.value) || [];
    const newOptions = [...currentOptions];
    newOptions[levelIdx] = value;
    const match = product.variants.find(v =>
      v.options.every((o, i) => o.value === newOptions[i])
    );
    if (match) onVariantChange(match.id);
  };

  const badgeClass = discountBadge === "pill-outline"
    ? styles.priceBadgePillOutline
    : discountBadge === "minimal"
      ? styles.priceBadgeMinimal
      : "";

  return (
    <div className={[
      styles.card,
      isSelected ? styles.selected : "",
      productCardStyle === "landscape" ? styles.cardLandscape : "",
      selectedCardState === "border-only" ? styles.selectedBorderOnly : "",
      !isAvailable ? styles.soldOutCard : "",
    ].filter(Boolean).join(" ")}>
      {/* Row 1 — Image */}
      <div className={styles.imageWrap}>
        {!isAvailable && <span className={styles.soldOutChip}>Sold Out</span>}
        {product.image || variant?.image ? (
          <img
            src={product.image || variant?.image || ""}
            alt={product.title}
            className={styles.image}
            loading="lazy"
          />
        ) : (
          <div className={styles.imagePlaceholder}>
            <span>{product.title.charAt(0)}</span>
          </div>
        )}

        {isSelected && (
          <div className={styles.qtyBadge}>
            {`x${qty}`}
          </div>
        )}

        {/* Pricing badges */}
        {bundle.pricingMode === "tiered" && bundle.tiers.length > 0 && (
          <div className={`${styles.priceBadge} ${badgeClass}`}>Up to {bundle.tiers[bundle.tiers.length - 1].discount}% off</div>
        )}
        {bundle.pricingMode === "percentage" && (
          <div className={`${styles.priceBadge} ${badgeClass} ${isFlash ? styles.priceBadgeFlash : ""}`}>{bundle.percentageOff}% OFF</div>
        )}
        {bundle.pricingMode === "static" && (
          <div className={`${styles.priceBadge} ${badgeClass}`}>{bundle.minItems} for {formatPrice(bundle.staticPrice * 100)}</div>
        )}
        {isFreeGift && (
          <div className={`${styles.priceBadge} ${badgeClass} ${getDiscount === 100 ? styles.freeBadge : ""}`}>
            {getDiscount === 100 ? "FREE" : `${getDiscount}% OFF`}
          </div>
        )}
      </div>

      {/* Row 2 — Name + Price */}
      <div className={styles.info}>
        <div className={styles.name}>{product.title}</div>
        {/* Variant line — shown when the card has a single fixed variant so
            two variants of the same product (e.g. 250g vs 500g) stay
            distinguishable. Suppressed for Shopify's "Default Title"
            placeholder. Mix-and-match cards with multiple variants use the
            dropdown instead. */}
        {product.variants.length === 1 && variant?.title && variant.title !== "Default Title" ? (
          <div className={styles.variantTitle}>{variant.title}</div>
        ) : null}
        <div className={styles.priceRow}>
          {isFreeGift && getDiscount === 100 ? (
            <>
              <span className={styles.priceStrike}>{formatPrice(price)}</span>
              <span className={styles.priceFree}>FREE</span>
            </>
          ) : flashPercentPrice !== null ? (
            <>
              <span className={styles.priceFlash}>{formatPrice(flashPercentPrice)}</span>
              <span className={styles.priceStrike}>{formatPrice(price)}</span>
            </>
          ) : (
            <span className={styles.price}>{formatPrice(price)}</span>
          )}
        </div>
      </div>

      {/* Row 3 — Variant dropdowns OR chips per `components.variantSelector` preset */}
      <div className={styles.variants}>
        {optionLevels.map((level, idx) => {
          const currentValue = variant?.options[idx]?.value || level.values[0];
          if (variantSelector === "chip") {
            return (
              <div key={idx} className={styles.variantChips}>
                {level.values.map(val => (
                  <button
                    key={val}
                    type="button"
                    className={`${styles.variantChip} ${val === currentValue ? styles.variantChipActive : ""}`}
                    onClick={() => handleOptionChange(idx, val)}
                  >
                    {val}
                  </button>
                ))}
              </div>
            );
          }
          return (
            <select
              key={idx}
              className={styles.variantSelect}
              value={currentValue}
              onChange={e => handleOptionChange(idx, e.target.value)}
            >
              {level.values.map(val => (
                <option key={val} value={val}>{val}</option>
              ))}
            </select>
          );
        })}
      </div>

      {/* Row 4 — Stepper or locked badge */}
      <div className={styles.actions}>
        {!isAvailable ? (
          <div className={styles.soldOutLocked}>Sold Out</div>
        ) : isFixed ? (
          <div className={`${styles.lockedBadge} ${isFreeGift ? styles.lockedFree : ""}`}>
            {isFreeGift && getDiscount === 100
              ? "🎁 FREE Gift"
              : `✓ Included · Qty ${qty}`
            }
          </div>
        ) : (
          <div className={`${styles.stepper} ${isSelected ? styles.stepperActive : ""}`}>
            <button
              className={styles.stepBtn}
              data-active={isSelected}
              onClick={() => onQtyChange(Math.max(0, qty - 1))}
              disabled={qty === 0}
            >−</button>
            <div className={styles.stepVal}>{qty}</div>
            <button
              className={styles.stepBtn}
              onClick={() => canInc && onQtyChange(qty + 1)}
              disabled={!canInc && !isSelected}
            >+</button>
          </div>
        )}
        {isAvailable && maxReached && qty === 0 && (
          <div className={styles.boxFull}>Box is full</div>
        )}
      </div>
    </div>
  );
}
