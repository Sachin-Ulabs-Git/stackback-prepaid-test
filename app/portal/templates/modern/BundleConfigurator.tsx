import { useState, useMemo, useCallback, type CSSProperties } from "react";
import BundleProducts from "~/portal/components/shared/PurchaseOptionsWidget/BundleProducts";
import BundleModePicker from "~/portal/components/shared/PurchaseOptionsWidget/BundleModePicker";
import ScheduleList from "~/portal/components/shared/PurchaseOptionsWidget/ScheduleList";
import ShippingEstimator from "~/portal/components/shared/PurchaseOptionsWidget/ShippingEstimator";
import StickyBar from "~/portal/components/shared/PurchaseOptionsWidget/StickyBar";
import type { StickyBarConfig } from "~/portal/components/shared/PurchaseOptionsWidget/StickyBar";
import type { Schedule } from "~/portal/components/shared/PurchaseOptionsWidget/ScheduleCard";
import {
  calculatePaymentSummary,
  formatAmount,
  formatFrequency,
} from "~/portal/utils/widget-utils";
import { applyPlanDiscount } from "../../../utils/plan-discount";
import { BundlePricingCalculator } from "../../../utils/bundle-pricing-calculator";
import { usePortal, useWidgetConfig } from "~/portal/context/PortalContext";
import { buildWidgetCSSVars } from "~/portal/utils/widget-theme";
import styles from "./BundleConfigurator.module.css";

// ── Helpers (from PurchaseOptionsWidget.tsx) ──

function buildPaymentOptions(options: any[]): string[] {
  let hasPrepaid = false, hasPayg = false;
  (options || []).forEach(opt => {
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

function maxDiscount(schedules: any[]): number {
  if (!schedules || schedules.length === 0) return 0;
  return Math.max(...schedules.map((s: any) => s.discount?.value || s.discount || 0));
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

// ── Component ──

interface Props {
  bundle: any;
  onAddToCart: (cartData: any) => void;
  onClose: () => void;
  taxesIncluded?: boolean;
}

export default function BundleConfigurator({ bundle, onAddToCart, onClose, taxesIncluded = false }: Props) {
  const portal = usePortal();
  const widgetConfig = useWidgetConfig();
  const themeVars = useMemo(() => buildWidgetCSSVars(widgetConfig.theme), [widgetConfig.theme]);
  const moneyFormat = portal.shop.moneyFormat || "${{amount}}";
  const currency = portal.localization.currency || "USD";
  const isFixed = bundle.bundle_type === "fixed";
  const products = bundle.products || [];
  const bundleConfig = useMemo(() => bundle.bundle_config || {}, [bundle.bundle_config]);

  // ── State ──
  const [selectedProducts, setSelectedProducts] = useState<Record<string, number>>(() => {
    if (isFixed) {
      return Object.fromEntries(products.map((p: any) => [p.productVariantId, p.quantity || 1]));
    }
    return {};
  });
  const [bundleMode, setBundleMode] = useState<string>("onetime");
  const [paymentType, setPaymentType] = useState<string>("prepaid");
  const [selectedSchedule, setSelectedSchedule] = useState<Schedule | null>(null);
  const [customDeliveries, setCustomDeliveries] = useState<number | null>(null);
  const [shippingResult, setShippingResult] = useState<any>(null);
  const [estimatedTax, setEstimatedTax] = useState<any>(null);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const [forceShipOpen, setForceShipOpen] = useState(false);
  const [shippingLoading, setShippingLoading] = useState(false);

  const fmt = useCallback((dollars: number) => formatAmount(dollars, moneyFormat, currency), [moneyFormat, currency]);

  // ── Schedules ──
  const schedules: Schedule[] = useMemo(() =>
    (bundle.options || []).map(transformSchedule),
    [bundle.options]
  );

  const plans = useMemo(() => [{
    id: String(bundle.bundle_code),
    name: bundle.title,
    schedules,
  }], [bundle.bundle_code, bundle.title, schedules]);

  const maxSubDiscountVal = useMemo(() => maxDiscount(schedules), [schedules]);

  // ── Pricing ──
  const fixedBundleSoldOut = isFixed && products.some((p: any) => p.available === false);

  const bundleCalc = useMemo(() => new BundlePricingCalculator({
    products,
    selectedProducts: isFixed
      ? Object.fromEntries(products.map((p: any) => [p.productVariantId, p.quantity || 1]))
      : selectedProducts,
    bundleType: isFixed ? "fixed" : "mix_and_match",
    bundleConfig,
  }).calculate(), [products, selectedProducts, isFixed, bundleConfig]);

  const subtotal = bundleCalc.subtotal;
  const totalQty = bundleCalc.totalQty;
  const bundleSelectedMap = bundleCalc.selectedMap;
  const pricing = bundleCalc;
  const bundleFinalPrice = bundleCalc.discountedTotal;
  const minProducts = bundleConfig.min_products || 1;
  const bundleReady = isFixed || totalQty >= minProducts;

  const deliveries = useMemo(() => {
    if (!selectedSchedule) return 1;
    const isPrepaidSchedule = (selectedSchedule as any).plan_type === true || (selectedSchedule as any).plan_type === "true";
    return isPrepaidSchedule
      ? (customDeliveries || (selectedSchedule as any).duration_min || 1)
      : ((selectedSchedule as any).deliveries || 1);
  }, [selectedSchedule, customDeliveries]);

  // ── Handlers ──

  const handleBundleModeChange = useCallback((newMode: string) => {
    setBundleMode(newMode);
    setSelectedSchedule(null);
    setShippingResult(null);
    setEstimatedTax(null);
    if (newMode === "subscribe") {
      let effectivePt = paymentType === "pay_as_you_go" ? "payg" : "prepaid";
      if (bundle.options) {
        const available = buildPaymentOptions(bundle.options);
        const currentPt = paymentType === "pay_as_you_go" ? "payg" : "prepaid";
        if (!available.includes(currentPt) && available.length > 0) {
          setPaymentType(available[0] === "payg" ? "pay_as_you_go" : "prepaid");
          effectivePt = available[0];
        }
      }
      const sched = (bundle.options || []).map(transformSchedule);
      const visible = sched.filter((s: Schedule) => s.paymentTypes.includes(effectivePt));
      setSelectedSchedule(visible.length > 0 ? visible[0] : null);
    }
  }, [bundle.options, paymentType]);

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
    if (result?.estimatedTax) setEstimatedTax(result.estimatedTax);
    setShippingError(null);
  }, []);

  // Mirrors PurchaseOptionsWidget.handleShippingInvalidated — null means
  // silent invalidation (user editing the form), non-null is a blocking error
  // (static matcher rejection / sync API no-rates) that the CTA must honor.
  const handleShippingInvalidated = useCallback((err: string | null) => {
    setShippingResult(null);
    setEstimatedTax(null);
    setShippingError(err);
  }, []);

  const handleQuantityChanged = useCallback((variantId: string, qty: number, _delta: number) => {
    setSelectedProducts(prev => {
      const next = { ...prev };
      if (qty <= 0) delete next[variantId];
      else next[variantId] = qty;
      return next;
    });
  }, []);

  // ── Sticky bar config (useMemo — same pattern as PurchaseOptionsWidget) ──
  const stickyConfig: StickyBarConfig = useMemo(() => {
    if (fixedBundleSoldOut) {
      return { label: "Sold Out", line: `${bundle.title} · Unavailable`, amount: `${fmt(bundleFinalPrice)} ⚠`, breakdown: null, active: false, isBundle: true };
    }
    if (!bundleReady) {
      const needed = minProducts - totalQty;
      return {
        label: needed > 0 ? `Add ${needed} more to unlock` : "Select a bundle",
        line: totalQty > 0 ? `${totalQty} item${totalQty !== 1 ? "s" : ""} selected` : "",
        amount: totalQty > 0 ? fmt(subtotal) : "", breakdown: null, active: false, isBundle: true,
      };
    }
    if (bundleMode === "onetime") {
      return {
        label: "Add Bundle", active: true, isBundle: true,
        line: `${bundle.title} · ${pricing?.discountLabel || "Bundle"}`,
        amount: fmt(bundleFinalPrice),
        breakdown: pricing && pricing.discountAmount > 0 ? [
          { l: "MRP", v: fmt(subtotal), strike: true },
          { l: `${pricing.discountLabel} bundle discount`, v: `−${fmt(pricing.discountAmount)}`, green: true },
          { l: "Total", v: fmt(bundleFinalPrice), bold: true },
        ] : null,
      };
    }
    if (!selectedSchedule) {
      return { label: "Choose a schedule →", line: bundle.title, amount: fmt(bundleFinalPrice), breakdown: null, active: false, isBundle: true };
    }

    // Shipping error (static matcher rejection / sync api failure) — block.
    if (shippingError) {
      return {
        label: "Update location",
        line: `${(selectedSchedule as any).frequency} · ${deliveries} deliveries`,
        amount: "Unavailable",
        breakdown: [{ l: "Shipping", v: shippingError, red: true }],
        active: false,
        isBundle: true,
      };
    }

    const effectivePaymentMethod = paymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid";
    const result = calculatePaymentSummary({
      type: "bundle", bundleCalcResult: bundleCalc,
      planDiscount: (selectedSchedule as any).discount_obj || { type: "percentage", value: selectedSchedule.discount },
      paymentMethod: effectivePaymentMethod, deliveries, shippingRate: shippingResult?.rate, estimatedTax, taxesIncluded,
    });
    const line = `${(selectedSchedule as any).frequency} · ${deliveries} deliveries`;
    const mrp = result.originalPrice / deliveries;
    const perDel = result.perDeliveryPrice;

    if (effectivePaymentMethod === "prepaid") {
      const bd: any[] = [
        { l: "MRP", v: fmt(mrp), strike: true },
      ];
      if (result.bundleDiscountAmount > 0) bd.push({ l: `${result.bundleDiscountLabel || "Bundle Discount"} bundle discount`, v: `−${fmt(result.bundleDiscountAmount / deliveries)}`, green: true });
      if (result.planDiscountAmount > 0) bd.push({ l: `${result.planDiscountLabel || "Subscription Discount"} subscription discount`, v: `−${fmt(result.planDiscountAmount / deliveries)}`, green: true });
      bd.push({ l: "Per delivery", v: fmt(perDel), bold: true });
      bd.push({ divider: true });
      bd.push({ multiplier: true, l: `× ${deliveries} deliveries` });
      if (!shippingResult) {
        bd.push({ l: "Shipping", v: "Add location", amber: true });
        bd.push({ l: "Est. Tax", v: "Add location", amber: true });
        bd.push({ l: "Total", v: "Pending", amber: true, bold: true });
        return { label: "Subscribe to Bundle", line, amount: `${fmt(perDel * deliveries)} + shipping`, active: true, isBundle: true, breakdown: bd };
      }
      const shipPerDel = result.shippingTotal / deliveries;
      const taxPerDel = result.taxTotal / deliveries;
      if (result.showShipping) bd.push({ l: "Shipping", v: `${fmt(result.shippingTotal)} (${fmt(shipPerDel)}/delivery)` });
      if (result.showTax) bd.push({ l: "Est. Tax", v: `${fmt(result.taxTotal)} (${fmt(taxPerDel)}/delivery)` });
      bd.push({ l: "Total", v: fmt(result.total), bold: true });
      return { label: "Subscribe to Bundle", line, amount: `${fmt(result.total)} total`, active: true, isBundle: true, breakdown: bd };
    }
    // PAYG — per-delivery charge; shipping + tax shown per-delivery too.
    const bd: any[] = [
      { l: "MRP", v: fmt(mrp), strike: true },
    ];
    if (result.bundleDiscountAmount > 0) bd.push({ l: `${result.bundleDiscountLabel || "Bundle Discount"} bundle discount`, v: `−${fmt(result.bundleDiscountAmount)}`, green: true });
    if (result.planDiscountAmount > 0) bd.push({ l: `${result.planDiscountLabel || "Subscription Discount"} subscription discount`, v: `−${fmt(result.planDiscountAmount)}`, green: true });
    bd.push({ l: "Per delivery", v: fmt(perDel), bold: true });
    bd.push({ divider: true });
    if (shippingResult) {
      if (result.showShipping) bd.push({ l: `Shipping (${shippingResult.rate?.service_name || "Shipping"})`, v: `${fmt(result.shippingTotal)}/delivery` });
      if (result.showTax) bd.push({ l: "Est. Tax", v: `${fmt(result.taxTotal)}/delivery` });
      bd.push({ l: "Total per cycle", v: fmt(result.total), bold: true });
    } else {
      bd.push({ l: "Shipping", v: "Add location", amber: true });
      bd.push({ l: "Est. Tax", v: "Add location", amber: true });
      bd.push({ l: "Total per cycle", v: "Pending", amber: true, bold: true });
    }
    return { label: "Subscribe to Bundle", line, amount: `${fmt(perDel)}/delivery`, active: true, isBundle: true, breakdown: bd };
  }, [fixedBundleSoldOut, bundleReady, bundleMode, selectedSchedule, paymentType,
      bundleFinalPrice, subtotal, totalQty, minProducts, pricing, deliveries,
      shippingResult, estimatedTax, shippingError, bundleSelectedMap, bundle.title, fmt]);

  // ── Shipping ──
  const bundleShipVisible = bundleMode === "subscribe" && !!selectedSchedule;
  // Per-delivery value after bundle pricing + plan discount — drives the
  // Static-rate matcher's min_value / max_value conditions. Without this the
  // matcher sees 0 and any rate with min_value > 0 fails location match.
  const bundlePerDeliveryValue = useMemo(() => {
    if (!selectedSchedule) return 0;
    let val = bundleCalc.discountedTotal;
    const planDiscount = (selectedSchedule as any).discount_obj || {
      type: "percentage",
      value: (selectedSchedule as any).discount,
    };
    if (planDiscount) {
      val = applyPlanDiscount(val, planDiscount).price;
    }
    return val;
  }, [bundleCalc.discountedTotal, selectedSchedule]);
  const bundleShippingParams = useMemo(() => ({
    type: "bundle" as const, bundleCode: bundle.bundle_code, bundleConfig,
    selectedProducts: bundleSelectedMap, planDiscount: (selectedSchedule as any)?.discount_obj,
    optionCode: (selectedSchedule as any)?.optionCode, duration: deliveries,
    paymentMethod: paymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid",
    presentmentCurrency: currency, shopCurrency: currency,
  }), [bundle.bundle_code, bundleConfig, bundleSelectedMap, selectedSchedule, deliveries, paymentType, currency]);

  // ── CTA ──
  const handleCta = useCallback(() => {
    if (!bundleReady) return;
    // Shipping gate — applies regardless of payment method. Block if
    // unresolved or the last attempt yielded an error.
    if (bundleMode === "subscribe" && bundleShipVisible && (!shippingResult || shippingError)) {
      setForceShipOpen(true);
      return;
    }
    onAddToCart({
      intent: "bundle", variantId: Object.keys(bundleSelectedMap)[0], quantity: 1,
      optionCode: bundleMode === "subscribe" ? (selectedSchedule as any)?.optionCode : undefined,
      paymentMethod: bundleMode === "subscribe" ? (paymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid") : undefined,
      customDeliveries,
      planDuration: bundleMode === "subscribe" ? ((selectedSchedule as any)?.deliveries || null) : null,
      isCustomerChoice: bundleMode === "subscribe" ? !!(selectedSchedule as any)?.customerChoice : false,
      shippingResult, taxesIncluded, bundleCode: bundle.bundle_code, bundleType: bundle.bundle_type,
      bundleConfig, selectedProducts: bundleSelectedMap, bundleMode,
    });
  }, [bundleReady, bundleMode, paymentType, bundleShipVisible, shippingResult, shippingError, bundle.bundle_code,
      bundle.bundle_type, bundleConfig, bundleSelectedMap, selectedSchedule, customDeliveries, onAddToCart]);

  return (
    <div className={styles.container} style={themeVars as CSSProperties}>
      <div className={styles.section}>
        <BundleProducts
          products={products}
          selectedProducts={selectedProducts}
          bundleConfig={bundleConfig}
          mode={isFixed ? "fixed" : "mam"}
          formatPriceFn={fmt}
          onQuantityChanged={handleQuantityChanged}
        />
      </div>

      {bundleReady && !fixedBundleSoldOut && (
        <>
          {/* One-time/subscribe picker only renders when the bundle actually
              has subscription schedules. bundleMode defaults to "onetime" on
              mount so hiding the picker leaves the drawer in the right state
              for one-time-only bundles. */}
          {plans[0].schedules.length > 0 && (
            <div className={styles.section}>
              <BundleModePicker
                mode={bundleMode}
                setMode={handleBundleModeChange}
                finalPrice={fmt(bundleFinalPrice)}
                maxSubDiscount={maxSubDiscountVal}
              />
            </div>
          )}

          {bundleMode === "subscribe" && plans[0].schedules.length > 0 && (
            <div className={styles.section}>
              <ScheduleList
                plans={plans}
                selectedPlanId={String(bundle.bundle_code)}
                onPlanSelect={() => {}}
                paymentType={paymentType === "pay_as_you_go" ? "payg" : "prepaid"}
                setPaymentType={handlePaymentTypeChange}
                selectedSchedule={selectedSchedule}
                setSelectedSchedule={handleScheduleSelect}
                customDeliveries={customDeliveries}
                setCustomDeliveries={setCustomDeliveries}
              />
              <ShippingEstimator
                visible={bundleShipVisible}
                result={shippingResult}
                onResolved={handleShippingResolved}
                onInvalidated={handleShippingInvalidated}
                forceOpen={forceShipOpen}
                onForceConsumed={() => setForceShipOpen(false)}
                requestParams={bundleShippingParams}
                shippingConfig={bundle.shipping}
                moneyFormat={moneyFormat}
                shopCurrency={currency}
                perDeliveryValue={bundlePerDeliveryValue}
                taxesIncluded={taxesIncluded}
                onLoadingChange={setShippingLoading}
              />
            </div>
          )}
        </>
      )}

      <div className={styles.stickyFooter}>
        <StickyBar
          config={shippingLoading ? { ...stickyConfig, label: "Calculating…", active: false } : stickyConfig}
          onCta={handleCta}
        />
      </div>
    </div>
  );
}
