import { useState } from "react";
import { getPlaceholderImage } from "~/portal/utils/widget-utils";
import { BundlePricingCalculator } from "../../../../utils/bundle-pricing-calculator";
import styles from "./BundleProducts.module.css";

interface Props {
  products: any[];
  selectedProducts: Record<string, number>; // { variantId: qty }
  bundleConfig: any;
  mode: "fixed" | "mam";
  formatPriceFn: (dollars: number) => string;
  onQuantityChanged?: (variantId: string, qty: number, delta: number) => void;
}

// Find matching sibling by selected option values
function findSibling(product: any, selectedOpts: Record<string, string>): any {
  return (product.siblings || []).find((s: any) =>
    s.options.every((val: string, idx: number) =>
      val === selectedOpts[product.optionLevels[idx]?.name]
    )
  );
}

export default function BundleProducts({ products, selectedProducts, bundleConfig, mode, formatPriceFn, onQuantityChanged }: Props) {
  // Track selected variant options per grouped product (keyed by productId)
  const [groupedSelections, setGroupedSelections] = useState<Record<string, Record<string, string>>>(() => {
    // Initialize from default variant options
    const initial: Record<string, Record<string, string>> = {};
    products.forEach((p: any) => {
      if (p.optionLevels && p.siblings) {
        const opts: Record<string, string> = {};
        (p.variantOptions || []).forEach((o: any) => { opts[o.name] = o.value; });
        initial[p.productId] = opts;
      }
    });
    return initial;
  });

  if (!products || products.length === 0) return null;

  const maxProducts = bundleConfig?.max_products || Infinity;
  const totalQty = Object.values(selectedProducts).reduce((a: number, b: number) => a + b, 0);
  const isMaxReached = totalQty >= maxProducts;
  const freeProductIds = bundleConfig?.free_products || [];
  const pricingType = bundleConfig?.pricing_type;
  const tiers = (bundleConfig?.tiers || []).sort((a: any, b: any) => (a.min_quantity || 0) - (b.min_quantity || 0));

  // Pricing summary — for grouped products, use the selected sibling's price.
  // Display-only members are shown but never charged/counted — skip them.
  const subtotal = products.reduce((sum: number, p: any) => {
    if (p.display_only === true) return sum;
    const isGrouped = p.optionLevels && p.siblings;
    let variantId = p.productVariantId;
    let price = parseFloat(p.variantPrice) || 0;

    if (isGrouped) {
      const selectedOpts = groupedSelections[p.productId] || {};
      const sibling = findSibling(p, selectedOpts);
      if (sibling) {
        variantId = sibling.id;
        price = parseFloat(sibling.price) || price;
      }
    }

    const qty = mode === "fixed" ? (p.quantity || 1) : (selectedProducts[variantId] || 0);
    return sum + price * qty;
  }, 0);

  const selectedProductsMap: any = {};
  products.forEach((p: any) => {
    if (p.display_only === true) return;
    const isGrouped = p.optionLevels && p.siblings;
    let variantId = p.productVariantId;
    let price = parseFloat(p.variantPrice) || 0;

    if (isGrouped) {
      const selectedOpts = groupedSelections[p.productId] || {};
      const sibling = findSibling(p, selectedOpts);
      if (sibling) {
        variantId = sibling.id;
        price = parseFloat(sibling.price) || price;
      }
    }

    const qty = mode === "fixed" ? (p.quantity || 1) : (selectedProducts[variantId] || 0);
    if (qty > 0) {
      selectedProductsMap[variantId] = { variantPrice: price, quantity: qty, productTitle: p.productTitle || "", variantTitle: p.variantTitle || "" };
    }
  });

  const bundleCalc = subtotal > 0 ? new BundlePricingCalculator({
    products: [],
    selectedProducts: {},
    bundleType: mode === "fixed" ? "fixed" : "mix_and_match",
    bundleConfig,
    prebuiltMap: selectedProductsMap,
  }).calculate() : null;
  const pricing = bundleCalc;

  const handleInc = (variantId: string) => {
    if (isMaxReached) return;
    const current = selectedProducts[variantId] || 0;
    onQuantityChanged?.(variantId, current + 1, 1);
  };

  const handleDec = (variantId: string) => {
    const current = selectedProducts[variantId] || 0;
    if (current <= 0) return;
    onQuantityChanged?.(variantId, current - 1, -1);
  };

  // Get filtered values for an option level based on parent selections (hierarchical)
  const getFilteredValues = (product: any, level: any, currentSelections: Record<string, string>) => {
    return (level.values || []).filter((val: string) =>
      product.siblings.some((s: any) => {
        if (s.options[level.position] !== val) return false;
        for (let p = 0; p < level.position; p++) {
          const parentLevel = product.optionLevels[p];
          if (parentLevel && s.options[p] !== currentSelections[parentLevel.name]) return false;
        }
        return true;
      })
    );
  };

  // Handle variant option change with cascade validation (mirrors old widget _onChange lines 141-232)
  const handleOptionChange = (productId: string, optionName: string, value: string, product: any) => {
    const correctedOpts = { ...(groupedSelections[productId] || {}) };
    correctedOpts[optionName] = value;

    const changedPos = product.optionLevels.findIndex((l: any) => l.name === optionName);

    // Filter siblings matching positions 0..changedPos
    let matchingSiblings = product.siblings.filter((s: any) => {
      for (let p = 0; p <= changedPos; p++) {
        const level = product.optionLevels[p];
        if (level && s.options[p] !== correctedOpts[level.name]) return false;
      }
      return true;
    });

    // Cascade: validate and auto-correct child positions
    for (let i = 0; i < product.optionLevels.length; i++) {
      const level = product.optionLevels[i];
      if (level.position <= changedPos) continue;
      const currentVal = correctedOpts[level.name];
      const valid = matchingSiblings.some((s: any) => s.options[level.position] === currentVal);
      if (!valid && matchingSiblings.length > 0) {
        correctedOpts[level.name] = matchingSiblings[0].options[level.position];
      }
      matchingSiblings = matchingSiblings.filter((s: any) => s.options[level.position] === correctedOpts[level.name]);
    }

    // Transfer quantity from old to new variant
    const oldSibling = findSibling(product, groupedSelections[productId] || {});
    const newSibling = findSibling(product, correctedOpts);
    if (oldSibling && newSibling && oldSibling.id !== newSibling.id) {
      const oldQty = selectedProducts[oldSibling.id] || 0;
      if (oldQty > 0) {
        onQuantityChanged?.(oldSibling.id, 0, -oldQty);
        onQuantityChanged?.(newSibling.id, oldQty, oldQty);
      }
    }

    setGroupedSelections(prev => ({ ...prev, [productId]: correctedOpts }));
  };

  const placeholder = getPlaceholderImage();

  return (
    <div>
      {/* Tiered progress (only for tiered pricing MAM) */}
      {mode === "mam" && pricingType === "tiered" && tiers.length > 0 && (
        <div className={styles.tierProgress}>
          <div className={styles.tierHeader}>
            <div className={styles.tierStatus}>
              {bundleCalc?.applicableTier
                ? <span>🎉 <span className={styles.tierDiscount}>
                    {bundleCalc?.applicableTier.discount_type === "percentage" ? `${bundleCalc?.applicableTier.discount_value}% OFF` : `${formatPriceFn(bundleCalc?.applicableTier.discount_value)} OFF`}
                  </span> unlocked</span>
                : tiers[0] ? <span>Add {(tiers[0].min_quantity || 0) - totalQty} more to unlock discount</span> : null
              }
            </div>
            {bundleCalc?.nextTier && <div className={styles.tierHint}>+{(bundleCalc?.nextTier.min_quantity || 0) - totalQty} for next tier</div>}
          </div>
          <div className={styles.tierBar}>
            <div
              className={`${styles.tierFill} ${bundleCalc?.applicableTier ? styles.tierFillUnlocked : ""}`}
              style={{ width: `${Math.min(100, tiers.length > 0 ? (totalQty / (tiers[tiers.length - 1].min_quantity || 1)) * 100 : 0)}%` }}
            />
          </div>
          <div className={styles.tierLabels}>
            {tiers.map((t: any, i: number) => (
              <div key={i} className={`${styles.tierLabel} ${totalQty >= (t.min_quantity || 0) ? styles.tierLabelActive : ""}`}>
                {t.min_quantity} items · {t.discount_type === "percentage" ? `${t.discount_value}% off` : `${formatPriceFn(t.discount_value)} off`}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MAM header */}
      {mode === "mam" && pricingType !== "tiered" && (
        <div className={styles.mamHeader}>
          <span className={styles.mamTitle}>Build Your Own Bundle</span>
          <span className={styles.mamCounter}>{totalQty} / {maxProducts === Infinity ? "∞" : maxProducts} selected</span>
        </div>
      )}

      {/* Product rows */}
      {products.map((product: any) => {
        // Display-only members exist only so the bundle covers this variant (so the widget
        // renders on its PDP). They are never shown as a bundle product row.
        if (product.display_only === true) return null;
        const isGrouped = product.optionLevels && product.siblings;

        // For grouped products, resolve the active sibling
        let variantId = product.productVariantId;
        let price = parseFloat(product.variantPrice) || 0;
        let image = product.productImage || placeholder;
        let variantLabel = (product.variantOptions || []).map((o: any) => o.value).filter(Boolean).join(" / ");

        if (isGrouped) {
          const selectedOpts = groupedSelections[product.productId] || {};
          const sibling = findSibling(product, selectedOpts);
          if (sibling) {
            variantId = sibling.id;
            price = parseFloat(sibling.price) || price;
            if (sibling.image) image = sibling.image;
          }
        }

        const qty = mode === "fixed" ? (product.quantity || 1) : (selectedProducts[variantId] || 0);
        const isFree = freeProductIds.includes(variantId);
        const priceDisplay = isFree ? "FREE" : formatPriceFn(price);
        const detailLine = isGrouped ? priceDisplay : (variantLabel ? `${variantLabel} · ${priceDisplay}` : priceDisplay);

        // Availability: check variant or resolved sibling
        let isAvailable = product.available !== false;
        if (isGrouped) {
          const selectedOpts = groupedSelections[product.productId] || {};
          const sibling = findSibling(product, selectedOpts);
          if (sibling) isAvailable = sibling.available !== false;
        }

        return (
          <div key={isGrouped ? product.productId : variantId} className={styles.productRow}>
            <div className={styles.productImg}>
              {image.includes("/") ? (
                <img src={image} alt={product.productTitle || "Product"} onError={(e) => { (e.target as HTMLImageElement).src = placeholder; }} />
              ) : (
                <span style={{ fontSize: "calc(20px * var(--sb-font-scale, 1))" }}>{image}</span>
              )}
            </div>
            <div className={styles.productInfo}>
              <span className={styles.productTitle}>{product.productTitle || "Product"}</span>

              {/* Grouped: variant picker with hierarchical filtering */}
              {isGrouped && (
                <div className={styles.variantPickers}>
                  {product.optionLevels.map((level: any) => {
                    const selectedOpts = groupedSelections[product.productId] || {};
                    const filtered = getFilteredValues(product, level, selectedOpts);
                    const selectedVal = selectedOpts[level.name] || filtered[0] || "";

                    // Single value or fixed mode → plain text label
                    if (mode === "fixed" || filtered.length <= 1) {
                      return (
                        <span key={level.name} className={styles.variantLabel}>
                          {level.name}: {selectedVal}
                        </span>
                      );
                    }

                    // Multiple values → labeled dropdown
                    return (
                      <div key={level.name} className={styles.variantOptionRow}>
                        <span className={styles.variantSelectLabel}>{level.name}:</span>
                        <select
                          className={styles.variantSelect}
                          value={selectedVal}
                          onChange={(e) => handleOptionChange(product.productId, level.name, e.target.value, product)}
                        >
                          {filtered.map((val: string) => (
                            <option key={val} value={val}>{val}</option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}

              <span className={isFree ? styles.productFree : styles.productVariant}>{detailLine}</span>
              {product.pitch && <span className={styles.pitch}>{product.pitch}</span>}
            </div>

            {!isAvailable ? (
              <span className={styles.soldOut}>Sold Out</span>
            ) : mode === "fixed" ? (
              <div className={styles.fixedQty}>×{product.quantity || 1}</div>
            ) : (
              <div className={styles.counter}>
                <button
                  className={`${styles.counterBtn} ${qty > 0 ? styles.counterBtnActive : styles.counterBtnDisabled}`}
                  onClick={() => handleDec(variantId)}
                  disabled={qty <= 0}
                >−</button>
                <div className={styles.counterVal}>{qty}</div>
                <button
                  className={`${styles.counterBtn} ${!isMaxReached ? styles.counterBtnActive : styles.counterBtnDisabled}`}
                  onClick={() => handleInc(variantId)}
                  disabled={isMaxReached}
                >+</button>
              </div>
            )}
          </div>
        );
      })}

      {/* Pricing summary */}
      {pricing && subtotal > 0 && (
        <div className={styles.summary}>
          <div className={styles.summaryLeft}>
            {mode === "mam" && <span>{totalQty} items · </span>}
            {pricing.discountAmount > 0 && (
              <>
                <span className={styles.summaryOriginal}>{formatPriceFn(subtotal)}</span>
                <span className={styles.summaryDiscount}>Save {formatPriceFn(pricing.discountAmount)}</span>
              </>
            )}
          </div>
          <div className={styles.summaryRight}>
            {formatPriceFn(pricing.discountedTotal)}
            {pricing.discountLabel && <span className={styles.summaryDiscountLabel}>({pricing.discountLabel})</span>}
          </div>
        </div>
      )}
    </div>
  );
}
