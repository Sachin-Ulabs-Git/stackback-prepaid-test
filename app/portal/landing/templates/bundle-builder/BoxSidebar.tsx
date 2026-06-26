import type { NormalizedBundle, BundleProduct } from "./use-bundle-data";
import type { Schedule } from "~/portal/components/shared/PurchaseOptionsWidget/ScheduleCard";
import type { BundlePricingResult } from "../../../../utils/bundle-pricing-calculator";
import type { BreakdownRow } from "./BreakdownRows";
import BoxItemRow from "./BoxItemRow";
import SubscriptionSection from "./SubscriptionSection";
import PricingSummary from "./PricingSummary";
import styles from "./BoxSidebar.module.css";

interface Props {
  bundle: NormalizedBundle;
  products: BundleProduct[];
  selectedVariants: Record<string, string>;
  quantities: Record<string, number>;
  totalQty: number;
  pricingResult: BundlePricingResult | null;
  onQtyChange: (variantId: string, newQty: number) => void;
  onClearAll: () => void;
  formatPrice: (cents: number) => string;
  // Subscription section props
  bundleMode: string;
  onBundleModeChange: (mode: string) => void;
  paymentType: string;
  onPaymentTypeChange: (pt: string) => void;
  selectedSchedule: Schedule | null;
  onScheduleSelect: (s: Schedule) => void;
  customDeliveries: number | null;
  onCustomDeliveriesChange: (val: number | ((v: number) => number)) => void;
  schedules: Schedule[];
  shipVisible: boolean;
  shippingResult: any;
  onShippingResolved: (result: any) => void;
  onShippingInvalidated: (err: string | null) => void;
  forceShipOpen: boolean;
  onForceShipConsumed: () => void;
  shippingRequestParams: any;
  perDeliveryValue: number;
  shippingConfig: any;
  moneyFormat: string;
  shopCurrency: string;
  formatDollars: (dollars: number) => string;
  breakdown: BreakdownRow[] | null;
  ctaLabel: string;
  ctaActive: boolean;
  onCta: () => void;
  isLoading?: boolean;
  children?: React.ReactNode;
  taxesIncluded?: boolean;
  variant?: "bundle" | "flash";
  onShippingLoadingChange?: (loading: boolean) => void;
}

export default function BoxSidebar({
  bundle, products, selectedVariants, quantities, totalQty, pricingResult,
  onQtyChange, onClearAll, formatPrice,
  bundleMode, onBundleModeChange, paymentType, onPaymentTypeChange,
  selectedSchedule, onScheduleSelect, customDeliveries, onCustomDeliveriesChange,
  schedules, shipVisible, shippingResult, onShippingResolved, onShippingInvalidated,
  forceShipOpen, onForceShipConsumed, shippingRequestParams, perDeliveryValue, shippingConfig,
  moneyFormat, shopCurrency, formatDollars,
  breakdown, ctaLabel, ctaActive, onCta, isLoading, children, taxesIncluded = false,
  variant = "bundle",
  onShippingLoadingChange,
}: Props) {
  const isFixed = bundle.bundleType === "fixed";
  const bundleReady = isFixed || totalQty >= bundle.minItems;
  // One row per (product, variant) pair with qty > 0 so BYOB can surface
  // multiple variants of the same product independently.
  const items = products.flatMap(p =>
    p.variants
      .filter(v => (quantities[v.id] || 0) > 0)
      .map(v => ({ product: p, variant: v, qty: quantities[v.id] })),
  );

  return (
    <>
      {/* Scrollable area */}
      <div className={styles.scroll}>
        <div className={styles.header}>
          <div className={styles.headerTitle}>Your Box</div>
          {totalQty > 0 && !isFixed && (
            <button className={styles.clearBtn} onClick={onClearAll}>Clear all</button>
          )}
        </div>

        {/* TierProgress slot */}
        {children}

        {/* Item list or empty state */}
        {totalQty === 0 ? (
          <div className={styles.empty}>
            <div className={styles.emptyIcon}>📦</div>
            <div className={styles.emptyTitle}>Your box is empty</div>
            <div className={styles.emptyText}>
              {isFixed
                ? "Customize your variants on the left"
                : `Add ${bundle.minItems}+ items from the grid to get started`}
            </div>
          </div>
        ) : (
          <div className={styles.items}>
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
                formatPrice={formatPrice}
              />
            ))}
          </div>
        )}

        {/* Subscription flow */}
        {bundleReady && bundle.hasSubscription && (
          <div className={styles.subscriptionSection}>
            <SubscriptionSection
              bundle={bundle}
              pricingResult={pricingResult}
              bundleMode={bundleMode}
              onBundleModeChange={onBundleModeChange}
              paymentType={paymentType}
              onPaymentTypeChange={onPaymentTypeChange}
              selectedSchedule={selectedSchedule}
              onScheduleSelect={onScheduleSelect}
              customDeliveries={customDeliveries}
              onCustomDeliveriesChange={onCustomDeliveriesChange}
              schedules={schedules}
              shipVisible={shipVisible}
              shippingResult={shippingResult}
              onShippingResolved={onShippingResolved}
              onShippingInvalidated={onShippingInvalidated}
              forceShipOpen={forceShipOpen}
              onForceShipConsumed={onForceShipConsumed}
              shippingRequestParams={shippingRequestParams}
              perDeliveryValue={perDeliveryValue}
              shippingConfig={shippingConfig}
              moneyFormat={moneyFormat}
              shopCurrency={shopCurrency}
              formatPrice={formatDollars}
              taxesIncluded={taxesIncluded}
              variant={variant}
              onShippingLoadingChange={onShippingLoadingChange}
            />
          </div>
        )}
      </div>

      {/* Pinned bottom */}
      <PricingSummary
        breakdown={breakdown}
        ctaLabel={ctaLabel}
        ctaActive={ctaActive}
        onCta={onCta}
        isLoading={isLoading}
      />
    </>
  );
}
