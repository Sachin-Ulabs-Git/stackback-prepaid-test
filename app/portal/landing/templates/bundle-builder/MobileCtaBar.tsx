import { useState } from "react";
import { usePortal } from "~/portal/context/PortalContext";
import type { NormalizedBundle, BundleProduct } from "./use-bundle-data";
import type { BreakdownRow } from "./BreakdownRows";
import BoxItemRow from "./BoxItemRow";
import BreakdownRows from "./BreakdownRows";
import styles from "./MobileCtaBar.module.css";

interface Props {
  bundle: NormalizedBundle;
  products: BundleProduct[];
  selectedVariants: Record<string, string>;
  quantities: Record<string, number>;
  totalQty: number;
  onQtyChange: (variantId: string, newQty: number) => void;
  formatPrice: (cents: number) => string;
  breakdown: BreakdownRow[] | null;
  ctaLabel: string;
  ctaActive: boolean;
  onCta: () => void;
  isLoading?: boolean;
  amountDisplay: { main: string; suffix: string; note: string };
}

export default function MobileCtaBar({
  bundle, products, selectedVariants, quantities, totalQty,
  onQtyChange, formatPrice, breakdown, ctaLabel, ctaActive,
  onCta, isLoading, amountDisplay,
}: Props) {
  const portal = usePortal();
  const ctaButtonStyle = portal.landing?.settings?.components?.ctaButton ?? "solid";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const hasItems = totalQty > 0;
  const isFixed = bundle.bundleType === "fixed";
  // One row per (product, variant) with qty > 0 — BYOB can stack multiple
  // variants of the same product in the box.
  const items = products.flatMap(p =>
    p.variants
      .filter(v => (quantities[v.id] || 0) > 0)
      .map(v => ({ product: p, variant: v, qty: quantities[v.id] })),
  );

  return (
    <>
      {drawerOpen && (
        <div className={styles.backdrop} onClick={() => setDrawerOpen(false)} />
      )}

      <div className={styles.bar}>
        {/* Grab handle */}
        {hasItems && (
          <div className={styles.grabArea} onClick={() => setDrawerOpen(v => !v)}>
            <div className={`${styles.grabHandle} ${drawerOpen ? styles.grabActive : ""}`} />
          </div>
        )}

        {/* Expandable drawer — items + breakdown */}
        <div className={`${styles.drawer} ${drawerOpen ? styles.drawerOpen : ""}`}>
          <div className={styles.drawerInner}>
            <div className={styles.drawerHeader}>
              <div className={styles.drawerTitle}>
                Your Box ({totalQty}/{bundle.maxItems && bundle.maxItems !== Infinity ? bundle.maxItems : "∞"})
              </div>
              {items.length > 0 && !isFixed && (
                <button className={styles.clearBtn} onClick={() => {
                  items.forEach(({ variant }) => onQtyChange(variant.id, 0));
                }}>Clear all</button>
              )}
            </div>

            {items.length > 0 && (
              <div className={styles.drawerItems}>
                {items.map(({ product: p, variant, qty }) => (
                    <BoxItemRow
                      key={variant.id}
                      product={p}
                      variant={variant}
                      qty={qty}
                      isFixed={isFixed}
                      bundle={bundle}
                      onQtyChange={onQtyChange}
                      maxReached={!!(bundle.maxItems && bundle.maxItems !== Infinity && totalQty >= bundle.maxItems)}
                      totalQty={totalQty}
                      compact
                      formatPrice={formatPrice}
                    />
                ))}
              </div>
            )}

            {breakdown && (
              <div className={styles.drawerBreakdown}>
                <BreakdownRows rows={breakdown} />
              </div>
            )}
          </div>
        </div>

        {/* Main bar row */}
        <div className={styles.mainRow} onClick={() => hasItems && setDrawerOpen(v => !v)}>
          {hasItems && (
            <div className={`${styles.boxPill} ${drawerOpen ? styles.boxPillActive : ""}`}>
              <span className={styles.boxIcon}>📦</span>
              <span>{totalQty}</span>
            </div>
          )}

          <div className={styles.priceArea}>
            {amountDisplay.main ? (
              <>
                <div className={styles.priceNote}>{amountDisplay.note}</div>
                <div className={styles.priceMain}>
                  <span className={styles.priceValue}>{amountDisplay.main}</span>
                  {amountDisplay.suffix && <span className={styles.priceSuffix}>{amountDisplay.suffix}</span>}
                </div>
              </>
            ) : (
              <div className={styles.priceEmpty}>
                {isFixed ? "Customize your bundle below" : `Pick ${bundle.minItems}+ items to build your box`}
              </div>
            )}
          </div>

          {hasItems && (
            <svg width="18" height="18" viewBox="0 0 18 18" className={`${styles.chevron} ${drawerOpen ? styles.chevronOpen : ""}`}>
              <polyline points="4,11 9,6 14,11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}

          <button
            className={`${styles.ctaBtn} ${ctaActive ? styles.ctaActive : ""} ${ctaButtonStyle === "outline" ? styles.ctaBtnOutline : ""}`}
            onClick={e => { e.stopPropagation(); if (ctaActive) onCta(); }}
            disabled={!ctaActive || isLoading}
          >
            {isLoading ? "..." : ctaLabel}
          </button>
        </div>
      </div>
    </>
  );
}
