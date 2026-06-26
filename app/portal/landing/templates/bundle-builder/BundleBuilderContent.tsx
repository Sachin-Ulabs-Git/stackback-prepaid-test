import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePortal } from "~/portal/context/PortalContext";
import { handleWidgetCartAdd } from "~/portal/utils/cart";
import { Toast, useToast } from "~/portal/components/shared/Toast";
import { calculatePaymentSummary, formatAmount, formatFrequency } from "~/portal/utils/widget-utils";
import { applyPlanDiscount } from "../../../../utils/plan-discount";
import type { Schedule } from "~/portal/components/shared/PurchaseOptionsWidget/ScheduleCard";
import type { BreakdownRow } from "./BreakdownRows";
import { useBundleData } from "./use-bundle-data";
import ProductGrid from "./ProductGrid";
import BoxSidebar from "./BoxSidebar";
import MobileCtaBar from "./MobileCtaBar";
import TierProgress, { useConfetti } from "./TierProgress";
import ScrollDownPill from "./ScrollDownPill";
import SubscriptionSection from "./SubscriptionSection";
import styles from "./BundleBuilderPage.module.css";

// ── Helpers ──

function buildPaymentOptions(options: any[]): string[] {
  let hasPrepaid = false, hasPayg = false;
  (options || []).forEach((opt: any) => {
    const cfg = opt.subtype_config || {};
    if (!cfg.prepaid && !cfg.pay_as_you_go) { hasPrepaid = true; hasPayg = true; return; }
    if (cfg.prepaid) hasPrepaid = true;
    if (cfg.pay_as_you_go) hasPayg = true;
  });
  const result: string[] = [];
  if (hasPrepaid) result.push("prepaid");
  if (hasPayg) result.push("payg");
  return result;
}

function transformSchedule(opt: any): Schedule {
  return {
    id: opt.optionCode,
    frequency: formatFrequency(opt.planFreq),
    deliveries: opt.planDuration || 1,
    discount: opt.discount?.value || 0,
    tag: opt.tag?.label || null,
    tagColor: opt.tag?.color || "#16a34a",
    paymentTypes: [
      ...(opt.subtype_config?.prepaid ? ["prepaid"] : []),
      ...(opt.subtype_config?.pay_as_you_go ? ["payg"] : []),
    ],
    customerChoice: opt.plan_type === true || opt.plan_type === "true",
    minDeliveries: opt.duration_min || 2,
    maxDeliveries: opt.duration_max || 12,
    rewards: opt.freebies || [],
    optionCode: opt.optionCode,
    planFreq: opt.planFreq,
    discount_obj: opt.discount,
    plan_type: opt.plan_type,
    duration_min: opt.duration_min,
    duration_max: opt.duration_max,
  } as Schedule;
}

// ── Public API ──

export type BundleBuilderVariant = "bundle" | "flash";

export interface BundleBuilderInteractionState {
  totalQty: number;
  bundleMode: string;
  hasSubscription: boolean;
}

export interface BundleBuilderContentHandle {
  setSubscribeMode(): void;
  scrollPlanIntoView(): void;
}

interface BundleBuilderContentProps {
  variant?: BundleBuilderVariant;
  onStateChange?: (s: BundleBuilderInteractionState) => void;
  mobileBarAbove?: ReactNode;
}

// ── Component ──
// Renders the bundle configurator body (grid + sidebar + mobile bar). Assumes
// `bundle` exists (wrapper is responsible for the not-found state). This split
// lets the flash-sale template re-render the configurator when the active
// window changes without duplicating the outer chrome.

const BundleBuilderContent = forwardRef<BundleBuilderContentHandle, BundleBuilderContentProps>(
  function BundleBuilderContent(
    { variant = "bundle", onStateChange, mobileBarAbove },
    ref,
  ) {
  const portal = usePortal();
  const landing = portal.landing ?? {};
  const settings = landing.settings ?? {};
  const moneyFormat = portal.shop.moneyFormat || "${{amount}}";
  const currency = portal.localization.currency || "USD";
  const taxesIncluded = portal.shop.taxesIncluded || false;
  const isFlash = variant === "flash";

  const { bundle, formatPrice, computePricing } = useBundleData();

  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [bundleMode, setBundleMode] = useState<string>("onetime");
  const [paymentType, setPaymentType] = useState<string>("prepaid");
  const [selectedSchedule, setSelectedSchedule] = useState<Schedule | null>(null);
  const [customDeliveries, setCustomDeliveries] = useState<number | null>(null);
  const [shippingResult, setShippingResult] = useState<any>(null);
  const [estimatedTax, setEstimatedTax] = useState<any>(null);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const [forceShipOpen, setForceShipOpen] = useState(false);
  const [shippingLoading, setShippingLoading] = useState(false);
  const { toast, showToast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [scrollPillVisible, setScrollPillVisible] = useState(false);
  const planSelectorRef = useRef<HTMLDivElement>(null);
  const confetti = useConfetti();

  const fmt = useCallback((dollars: number) => formatAmount(dollars, moneyFormat, currency), [moneyFormat, currency]);

  useEffect(() => {
    if (!bundle) return;
    const initVariants: Record<string, string> = {};
    const initQtys: Record<string, number> = {};
    bundle.products.forEach(p => {
      initVariants[p.productId] = p.defaultVariantId;
      if (bundle.bundleType === "fixed") {
        initQtys[p.defaultVariantId] = p.fixedQty || 1;
      }
    });
    setSelectedVariants(initVariants);
    setQuantities(initQtys);
    setBundleMode("onetime");
    setPaymentType("prepaid");
    setSelectedSchedule(null);
    setShippingResult(null);
    setEstimatedTax(null);
    setShippingError(null);
    confetti.reset();
  }, [bundle]);

  const isFixed = bundle?.bundleType === "fixed";
  const totalQty = useMemo(() => Object.values(quantities).reduce((a, b) => a + b, 0), [quantities]);

  // Fixed bundle is sold out if ANY required product's variant is unavailable.
  // MAM stays active — customer picks alternatives from the available pool.
  // Matches PurchaseOptionsWidget.tsx:477-479 / BundleConfigurator.tsx:117.
  const fixedBundleSoldOut = useMemo(() => {
    if (!isFixed || !bundle) return false;
    return bundle.products.some(p => {
      const v = p.variants.find(x => x.id === p.defaultVariantId);
      return v?.available === false;
    });
  }, [isFixed, bundle]);

  useEffect(() => {
    if (totalQty === 0 || !bundle?.hasSubscription || bundleMode === "subscribe") {
      setScrollPillVisible(false);
      return;
    }
    const el = planSelectorRef.current;
    if (!el) { setScrollPillVisible(true); return; }
    const obs = new IntersectionObserver(([e]) => setScrollPillVisible(!e.isIntersecting), { threshold: 0.1 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [totalQty, bundle?.hasSubscription, bundleMode]);

  const pricingResult = useMemo(() => computePricing(quantities), [computePricing, quantities]);

  const schedules: Schedule[] = useMemo(
    () => (bundle?.options || []).map(transformSchedule),
    [bundle?.options],
  );
  const bundleFinalPrice = pricingResult?.discountedTotal ?? 0;
  const minProducts = bundle?.minItems || 1;
  const bundleReady = isFixed || totalQty >= minProducts;

  const deliveries = useMemo(() => {
    if (!selectedSchedule) return 1;
    const isPrepaidSchedule = (selectedSchedule as any).plan_type === true || (selectedSchedule as any).plan_type === "true";
    return isPrepaidSchedule
      ? (customDeliveries || (selectedSchedule as any).duration_min || 1)
      : ((selectedSchedule as any).deliveries || 1);
  }, [selectedSchedule, customDeliveries]);

  // Switching the variant on a product card only changes which variant that
  // card targets. Each variant keeps its own quantity so BYOB merchants can
  // add two variants of the same product to the box.
  const handleVariantChange = useCallback((productId: string, newVariantId: string) => {
    setSelectedVariants(prev => ({ ...prev, [productId]: newVariantId }));
  }, []);

  const handleQtyChange = useCallback((variantId: string, newQty: number) => {
    if (isFixed) return;
    setQuantities(prev => {
      const total = Object.entries(prev).reduce((sum, [vid, q]) => sum + (vid === variantId ? 0 : q), 0);
      const max = bundle?.maxItems ?? Infinity;
      const clamped = Math.min(newQty, max - total);
      return { ...prev, [variantId]: Math.max(0, clamped) };
    });
  }, [isFixed, bundle]);

  const handleClearAll = useCallback(() => {
    if (isFixed) return;
    setQuantities({});
  }, [isFixed]);

  const handleBundleModeChange = useCallback((newMode: string) => {
    setBundleMode(newMode);
    setSelectedSchedule(null);
    setShippingResult(null);
    setEstimatedTax(null);
    if (newMode === "subscribe" && bundle) {
      const available = buildPaymentOptions(bundle.options);
      let effectivePt = paymentType === "pay_as_you_go" ? "payg" : "prepaid";
      const currentPt = paymentType === "pay_as_you_go" ? "payg" : "prepaid";
      if (!available.includes(currentPt) && available.length > 0) {
        setPaymentType(available[0] === "payg" ? "pay_as_you_go" : "prepaid");
        effectivePt = available[0];
      }
      const sched = (bundle.options || []).map(transformSchedule);
      const visible = sched.filter((s: Schedule) => s.paymentTypes.includes(effectivePt));
      setSelectedSchedule(visible.length > 0 ? visible[0] : null);
    }
  }, [bundle, paymentType]);

  const handlePaymentTypeChange = useCallback((pt: string) => {
    setPaymentType(pt === "payg" ? "pay_as_you_go" : pt);
    setSelectedSchedule(null);
    setShippingResult(null);
    setEstimatedTax(null);
  }, []);

  const handleScheduleSelect = useCallback((schedule: Schedule) => {
    setSelectedSchedule(schedule);
    setShippingResult(null);
    setEstimatedTax(null);
  }, []);

  const handleShippingResolved = useCallback((result: any) => {
    setShippingResult(result);
    // Always mirror the resolved tax — conditional update left stale tax in
    // place when the new zip had no tax or a different amount, so the total
    // row in the price summary didn't refresh after a zipcode change.
    setEstimatedTax(result?.estimatedTax ?? null);
    setShippingError(null);
  }, []);

  // Null = silent invalidation (user editing address, clears stale result but
  // shows no error row). Non-null = blocking error (static rejection / sync
  // api no-rates) surfaced in the breakdown + gates the CTA.
  const handleShippingInvalidated = useCallback((err: string | null) => {
    setShippingResult(null);
    setEstimatedTax(null);
    setShippingError(err);
  }, []);

  // Expose imperative handle for parent (flash-sale nudge pill).
  useImperativeHandle(
    ref,
    () => ({
      setSubscribeMode() {
        handleBundleModeChange("subscribe");
      },
      scrollPlanIntoView() {
        planSelectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      },
    }),
    [handleBundleModeChange],
  );

  // Emit state changes for parent observers (e.g. flash-sale nudge visibility).
  useEffect(() => {
    onStateChange?.({
      totalQty,
      bundleMode,
      hasSubscription: !!bundle?.hasSubscription,
    });
  }, [onStateChange, totalQty, bundleMode, bundle?.hasSubscription]);

  const { breakdown, ctaLabel, ctaActive, amountDisplay } = useMemo(() => {
    const flashLockNote = isFlash ? " · flash price locked 🔒" : "";
    const perDeliveryNote = isFlash ? "per delivery · flash price locked 🔒" : "per delivery · price locked";
    const bundleDiscountSuffix = isFlash ? "flash discount" : "bundle discount";
    const subDiscountSuffix = isFlash ? "flash subscription discount" : "subscription discount";

    const empty = { breakdown: null as BreakdownRow[] | null, ctaLabel: "Add items to your box", ctaActive: false, amountDisplay: { main: "", suffix: "", note: "" } };
    if (!bundle || !pricingResult) return empty;

    // Fixed bundle sold out → lock the whole CTA, suppress breakdown.
    if (fixedBundleSoldOut) {
      return {
        breakdown: null,
        ctaLabel: "Sold Out",
        ctaActive: false,
        amountDisplay: { main: fmt(bundleFinalPrice), suffix: " ⚠", note: `${bundle.title} · Unavailable` },
      };
    }

    const subtotal = pricingResult.subtotal;
    const pricing = pricingResult;

    const computeCtaLabel = () => {
      if (totalQty === 0) return isFixed ? "Customize & Add to Cart" : "Add items to your box";
      if (!bundleReady) return `Add ${minProducts - totalQty} more to continue`;
      if (bundleMode === "subscribe" && !selectedSchedule) return "Choose a schedule";
      if (bundleMode === "subscribe" && paymentType === "prepaid" && !shippingResult) return "Add Location";
      if (bundleMode === "subscribe") return "Subscribe Now";
      return "Add to Cart";
    };

    const computeCtaActive = () => totalQty > 0 && bundleReady && (
      bundleMode === "onetime" || !bundle.hasSubscription ||
      (bundleMode === "subscribe" && !!selectedSchedule)
    );

    if (!bundleReady) {
      return { breakdown: null, ctaLabel: computeCtaLabel(), ctaActive: false, amountDisplay: totalQty > 0 ? { main: fmt(subtotal), suffix: "", note: `${totalQty} item${totalQty !== 1 ? "s" : ""} selected` } : { main: "", suffix: "", note: "" } };
    }

    if (bundleMode === "onetime") {
      const bd = pricing.discountAmount > 0 ? [
        { l: "MRP", v: fmt(subtotal), strike: true },
        { l: `${pricing.discountLabel} ${bundleDiscountSuffix}`, v: `−${fmt(pricing.discountAmount)}`, green: true },
        { l: "Total", v: fmt(bundleFinalPrice), bold: true },
      ] : null;
      return { breakdown: bd, ctaLabel: computeCtaLabel(), ctaActive: computeCtaActive(), amountDisplay: { main: fmt(bundleFinalPrice), suffix: "", note: `${totalQty} item${totalQty !== 1 ? "s" : ""}` } };
    }

    if (!selectedSchedule) {
      return { breakdown: null, ctaLabel: computeCtaLabel(), ctaActive: false, amountDisplay: { main: fmt(bundleFinalPrice), suffix: "", note: bundle.title } };
    }

    // Shipping error — block the CTA, surface reason. Hit when the static
    // matcher rejects the location / pin, or the sync API returns no rates.
    if (shippingError) {
      return {
        breakdown: [{ l: "Shipping", v: shippingError, red: true } as any],
        ctaLabel: "Update location",
        ctaActive: false,
        amountDisplay: { main: fmt(bundleFinalPrice), suffix: "", note: "Unavailable" },
      };
    }

    const effectivePaymentMethod = paymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid";
    const result = calculatePaymentSummary({
      type: "bundle", bundleCalcResult: pricingResult,
      planDiscount: (selectedSchedule as any).discount_obj || { type: "percentage", value: selectedSchedule.discount },
      paymentMethod: effectivePaymentMethod, deliveries, shippingRate: shippingResult?.rate, estimatedTax, taxesIncluded,
    });
    const perDel = result.perDeliveryPrice;
    const isPrepaid = effectivePaymentMethod === "prepaid";
    // calculatePaymentSummary returns originalPrice / discount amounts as
    // the upfront total for prepaid (× deliveries) and the per-cycle value
    // for PAYG. Divide by deliveries only for prepaid to get the
    // per-delivery display value.
    const mrp = isPrepaid ? result.originalPrice / deliveries : result.originalPrice;
    const bundleDiscountPerDel = isPrepaid ? result.bundleDiscountAmount / deliveries : result.bundleDiscountAmount;
    const planDiscountPerDel = isPrepaid ? result.planDiscountAmount / deliveries : result.planDiscountAmount;

    const bd: BreakdownRow[] = [{ l: "MRP", v: fmt(mrp), strike: true }];
    if (result.bundleDiscountAmount > 0) bd.push({ l: `${result.bundleDiscountLabel || "Bundle Discount"} ${bundleDiscountSuffix}`, v: `−${fmt(bundleDiscountPerDel)}`, green: true });
    if (result.planDiscountAmount > 0) bd.push({ l: `${result.planDiscountLabel || "Subscription Discount"} ${subDiscountSuffix}`, v: `−${fmt(planDiscountPerDel)}`, green: true });
    bd.push({ l: "Per delivery", v: fmt(perDel), bold: true });

    if (isPrepaid) {
      bd.push({ divider: true });
      bd.push({ multiplier: true, l: `× ${deliveries} deliveries` });
      if (!shippingResult) {
        bd.push({ l: "Shipping", v: "Add location", amber: true });
        bd.push({ l: "Est. Tax", v: "Add location", amber: true });
        bd.push({ l: "Total", v: "Pending", amber: true, bold: true });
        return { breakdown: bd, ctaLabel: computeCtaLabel(), ctaActive: computeCtaActive(), amountDisplay: { main: fmt(perDel * deliveries), suffix: "+ shipping", note: `${deliveries} deliveries prepaid${flashLockNote}` } };
      }
      const shipPerDel = result.shippingTotal / deliveries;
      const taxPerDel = result.taxTotal / deliveries;
      if (result.showShipping) bd.push({ l: "Shipping", v: `${fmt(result.shippingTotal)} (${fmt(shipPerDel)}/delivery)` });
      if (result.showTax) bd.push({ l: "Est. Tax", v: `${fmt(result.taxTotal)} (${fmt(taxPerDel)}/delivery)` });
      bd.push({ l: "Total", v: fmt(result.total), bold: true });
      return { breakdown: bd, ctaLabel: computeCtaLabel(), ctaActive: computeCtaActive(), amountDisplay: { main: fmt(result.total), suffix: "", note: `${deliveries} deliveries prepaid${flashLockNote}` } };
    }
    // PAYG — shipping + tax are per-cycle (one delivery's worth). Summary values
    // already respect PAYG via calculateShippingTotal / calculateTaxTotal.
    bd.push({ divider: true });
    if (!shippingResult) {
      bd.push({ l: "Shipping", v: "Add location", amber: true });
      bd.push({ l: "Est. Tax", v: "Add location", amber: true });
      bd.push({ l: "Total per cycle", v: "Pending", amber: true, bold: true });
    } else {
      if (result.showShipping) bd.push({ l: "Shipping", v: `${fmt(result.shippingTotal)}/delivery` });
      if (result.showTax) bd.push({ l: "Est. Tax", v: `${fmt(result.taxTotal)}/delivery` });
      bd.push({ l: "Total per cycle", v: fmt(result.total), bold: true });
    }
    return { breakdown: bd, ctaLabel: computeCtaLabel(), ctaActive: computeCtaActive(), amountDisplay: { main: fmt(perDel), suffix: "/delivery", note: perDeliveryNote } };
  }, [bundle, pricingResult, bundleReady, bundleMode, selectedSchedule, paymentType, isFixed,
      bundleFinalPrice, totalQty, minProducts, deliveries, shippingResult, estimatedTax, shippingError, fmt, isFlash, fixedBundleSoldOut]);

  // Disable CTA + show "Calculating…" while ShippingEstimator is in flight
  // (covers payment-tab toggles, address changes, initial load).
  const effectiveCtaLabel = shippingLoading ? "Calculating…" : ctaLabel;
  const effectiveCtaActive = shippingLoading ? false : ctaActive;

  // Shipping estimator visible for both prepaid + PAYG once a schedule is picked
  // — PAYG needs it to surface tax-estimate on tax-excluded shops and to hydrate
  // the per-cycle breakdown. Free mode collapses to a static banner internally.
  const bundleShipVisible = bundleMode === "subscribe" && !!selectedSchedule;
  const bundleShippingParams = useMemo(() => ({
    type: "bundle" as const, bundleCode: bundle?.bundleCode, bundleConfig: bundle?.bundleConfig,
    selectedProducts: pricingResult?.selectedMap, planDiscount: (selectedSchedule as any)?.discount_obj,
    optionCode: (selectedSchedule as any)?.optionCode, duration: deliveries,
    paymentMethod: paymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid",
    presentmentCurrency: currency, shopCurrency: currency,
  }), [bundle, pricingResult, selectedSchedule, deliveries, currency, paymentType]);

  // Per-delivery subscription value fed to ShippingEstimator so Static mode's
  // min_value / max_value conditions can be evaluated. Mirrors the pattern
  // used by PurchaseOptionsWidget.tsx:500-508 verbatim — same units, no
  // per-file arithmetic twist. Without this, `matchStaticRate` sees the
  // default 0 and rejects rates whose min_value > 0.
  const bundlePerDeliveryValue = useMemo(() => {
    if (!pricingResult || !selectedSchedule || bundleMode !== "subscribe") return 0;
    let val = pricingResult.discountedTotal;
    const planDiscount = (selectedSchedule as any).discount_obj
      || { type: "percentage", value: selectedSchedule.discount };
    if (planDiscount) val = applyPlanDiscount(val, planDiscount).price;
    return val;
  }, [pricingResult, selectedSchedule, bundleMode]);

  const handleCta = useCallback(async () => {
    if (!bundle || !pricingResult || !bundleReady) return;
    // Shipping required for subscribe regardless of payment method. Block
    // on unresolved OR last-attempt error.
    if (bundleMode === "subscribe" && bundleShipVisible && (!shippingResult || shippingError)) {
      setForceShipOpen(true);
      return;
    }
    setIsLoading(true);
    try {
      await handleWidgetCartAdd({
        intent: "bundle",
        variantId: portal.portalConfig?.dummyVariantId || Object.keys(pricingResult.selectedMap)[0],
        quantity: 1,
        optionCode: bundleMode === "subscribe" ? (selectedSchedule as any)?.optionCode : undefined,
        paymentMethod: bundleMode === "subscribe" ? (paymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid") : undefined,
        customDeliveries,
        planDuration: bundleMode === "subscribe" ? ((selectedSchedule as any)?.deliveries || null) : null,
        isCustomerChoice: bundleMode === "subscribe" ? !!(selectedSchedule as any)?.customerChoice : false,
        shippingResult,
        taxesIncluded,
        bundleCode: bundle.bundleCode,
        bundleType: bundle.bundleType,
        bundleConfig: bundle.bundleConfig,
        selectedProducts: pricingResult.selectedMap,
        bundleMode,
      });
      showToast(bundleMode === "subscribe" ? "Subscription bundle added to cart" : "Bundle added to cart");
    } finally {
      setIsLoading(false);
    }
  }, [bundle, pricingResult, bundleReady, bundleMode, paymentType, bundleShipVisible,
      shippingResult, shippingError, selectedSchedule, customDeliveries, portal, showToast]);

  if (!bundle) return null;

  return (
    <>
      <div className={styles.main}>
        <div className={styles.gridPanel}>
          <div className={styles.bundleInfo}>
            <h1 className={styles.title}>{bundle.title ?? settings?.hero?.headline ?? "Build your own box"}</h1>
            <p className={styles.subtitle}>{settings?.hero?.subheadline ?? ""}</p>
            <div className={styles.pills}>
              <span className={styles.pillAccent}>
                {bundle.bundleType === "mix_and_match" ? "BUILD YOUR OWN" : "CURATED BUNDLE"}
              </span>
              <span className={styles.pill}>
                {bundle.minItems}{bundle.maxItems && bundle.maxItems !== Infinity && bundle.maxItems !== bundle.minItems ? `–${bundle.maxItems}` : ""} ITEMS
              </span>
              {bundle.pricingMode === "tiered" && bundle.tiers.length > 0 && (
                <span className={styles.pillAccent}>UP TO {bundle.tiers[bundle.tiers.length - 1].discount}% OFF</span>
              )}
              {bundle.pricingMode === "percentage" && (
                <span className={styles.pillAccent}>{bundle.percentageOff}% OFF</span>
              )}
              {bundle.pricingMode === "static" && (
                <span className={styles.pillAccent}>FLAT {formatPrice(bundle.staticPrice * 100)}</span>
              )}
              {bundle.pricingMode === "bxgy" && (
                <span className={styles.pillAccent}>FREE GIFT INSIDE</span>
              )}
            </div>
          </div>

          {bundle.pricingMode === "tiered" && (
            <div className={styles.mobileOnly}>
              <div style={{ padding: "0 16px" }}>
                <TierProgress tiers={bundle.tiers} totalQty={totalQty} confettiRef={confetti} />
              </div>
            </div>
          )}

          <ProductGrid
            products={bundle.products}
            bundle={bundle}
            selectedVariants={selectedVariants}
            quantities={quantities}
            totalQty={totalQty}
            onVariantChange={handleVariantChange}
            onQtyChange={handleQtyChange}
            formatPrice={formatPrice}
            variant={variant}
          />

          {bundle.hasSubscription && totalQty > 0 && !fixedBundleSoldOut && (
            <div ref={planSelectorRef} className={styles.mobileSubscription}>
              <SubscriptionSection
                bundle={bundle}
                pricingResult={pricingResult}
                bundleMode={bundleMode}
                onBundleModeChange={handleBundleModeChange}
                paymentType={paymentType}
                onPaymentTypeChange={handlePaymentTypeChange}
                selectedSchedule={selectedSchedule}
                onScheduleSelect={handleScheduleSelect}
                customDeliveries={customDeliveries}
                onCustomDeliveriesChange={setCustomDeliveries as any}
                schedules={schedules}
                shipVisible={bundleShipVisible}
                shippingResult={shippingResult}
                onShippingResolved={handleShippingResolved}
                onShippingInvalidated={handleShippingInvalidated}
                forceShipOpen={forceShipOpen}
                onForceShipConsumed={() => setForceShipOpen(false)}
                shippingRequestParams={bundleShippingParams}
                perDeliveryValue={bundlePerDeliveryValue}
                shippingConfig={bundle.shipping}
                moneyFormat={moneyFormat}
                shopCurrency={currency}
                formatPrice={fmt}
                compact
                taxesIncluded={taxesIncluded}
                variant={variant}
                onShippingLoadingChange={setShippingLoading}
              />
            </div>
          )}
        </div>

        <div className={styles.sidebar}>
          <BoxSidebar
            bundle={bundle}
            products={bundle.products}
            selectedVariants={selectedVariants}
            quantities={quantities}
            totalQty={totalQty}
            pricingResult={pricingResult}
            onQtyChange={handleQtyChange}
            onClearAll={handleClearAll}
            formatPrice={formatPrice}
            bundleMode={bundleMode}
            onBundleModeChange={handleBundleModeChange}
            paymentType={paymentType}
            onPaymentTypeChange={handlePaymentTypeChange}
            selectedSchedule={selectedSchedule}
            onScheduleSelect={handleScheduleSelect}
            customDeliveries={customDeliveries}
            onCustomDeliveriesChange={setCustomDeliveries as any}
            schedules={schedules}
            shipVisible={bundleShipVisible}
            shippingResult={shippingResult}
            onShippingResolved={handleShippingResolved}
                onShippingInvalidated={handleShippingInvalidated}
            forceShipOpen={forceShipOpen}
            onForceShipConsumed={() => setForceShipOpen(false)}
            shippingRequestParams={bundleShippingParams}
            perDeliveryValue={bundlePerDeliveryValue}
            shippingConfig={bundle.shipping}
            moneyFormat={moneyFormat}
            shopCurrency={currency}
            formatDollars={fmt}
            breakdown={breakdown}
            ctaLabel={effectiveCtaLabel}
            ctaActive={effectiveCtaActive}
            onCta={handleCta}
            isLoading={isLoading}
            taxesIncluded={taxesIncluded}
            variant={variant}
            onShippingLoadingChange={setShippingLoading}
          >
            {bundle.pricingMode === "tiered" && (
              <TierProgress tiers={bundle.tiers} totalQty={totalQty} confettiRef={confetti} />
            )}
          </BoxSidebar>
        </div>
      </div>

      {bundle.hasSubscription && (
        <ScrollDownPill
          visible={scrollPillVisible}
          onClick={() => planSelectorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
        />
      )}

      <div className={styles.mobileBar}>
        {mobileBarAbove}
        <MobileCtaBar
          bundle={bundle}
          products={bundle.products}
          selectedVariants={selectedVariants}
          quantities={quantities}
          totalQty={totalQty}
          onQtyChange={handleQtyChange}
          formatPrice={formatPrice}
          breakdown={breakdown}
          ctaLabel={effectiveCtaLabel}
          ctaActive={effectiveCtaActive}
          onCta={handleCta}
          isLoading={isLoading}
          amountDisplay={amountDisplay}
        />
      </div>
      <Toast message={toast} />
    </>
  );
},
);

export default BundleBuilderContent;
