import { useState, useEffect, useCallback, useMemo } from "react";
import {
  formatAmount, formatFrequency, formatDiscount,
  calculatePaymentSummary,
  buildSubscriptionCartProperties, buildBundleCartProperties,
  getPaymentMethodFromConfig, getPlaceholderImage,
} from "~/portal/utils/widget-utils";
import { BundlePricingCalculator } from "../../../../utils/bundle-pricing-calculator";
import { applyPlanDiscount } from "../../../../utils/plan-discount";
import ScheduleList from "./ScheduleList";
import { effectiveDiscountPct } from "./discount-display";
import ShippingEstimator, { type ShippingResult } from "./ShippingEstimator";
import BundleProducts from "./BundleProducts";
import BundleModePicker from "./BundleModePicker";
import StickyBar, { type StickyBarConfig } from "./StickyBar";
import type { Schedule } from "./ScheduleCard";
import { buildWidgetCSSVars } from "~/portal/utils/widget-theme";
import { api } from "~/portal/api/client";
import styles from "./PurchaseOptionsWidget.module.css";
import bundleStyles from "./BundleProducts.module.css";

// ========== TYPES ==========

export interface WidgetConfig {
  intent: string;
  paymentType?: string;
  schedule?: any;
  planName?: string;
  pricePerDelivery?: number;
  totalDeliveries?: number;
  totalPrice?: number;
  discount?: number;
  shipResult?: any;
  bundleMode?: string;
  bundleFinalPrice?: number;
}

export interface CartData {
  intent: string;
  variantId: string | number;
  variantPrice?: number | string;
  productTitle?: string;
  variantTitle?: string;
  quantity: number;
  subscribeCode?: any;
  optionCode?: any;
  paymentMethod?: string;
  customDeliveries?: number | null;
  planDuration?: number | null;
  isCustomerChoice?: boolean;
  shippingResult?: any;
  taxesIncluded?: boolean;
  serialNumber?: string;
  bundleCode?: any;
  bundleType?: string;
  bundleConfig?: any;
  selectedProducts?: any;
  bundleMode?: string;
  currency?: string;
  // Custom-checkout single-product adapter (consumed only when customCheckoutMode is set):
  dummyVariantId?: string | null;
  dummyPrice?: number | string | null;
  optionDiscountCode?: string | null;   // full-price model: the selected option's subscription discount code
  shippingVariantId?: string | null;    // custom checkout: shared sb-cc-shipping variant for the chosen static rate
  customCheckoutActive?: boolean;        // custom checkout on/off; false → normal checkout flow
  planFreq?: any;
  planTitle?: string | null;
  // Custom-checkout bundle adapter (consumed only when customCheckoutMode is set):
  bundleDummyProductId?: string | null;
  bundleDiscount?: any;
  optionDiscount?: any;
  bundleTitle?: string | null;
  bundleMembers?: Array<{
    variantId: string;
    dummyVariantId: string | null;
    quantity: number;
    productTitle?: string;
    variantTitle?: string;
    price?: number | string;
  }>;
}

interface Props {
  purchaseOptions: Record<string, any>;
  selectedVariantId: string;
  productPrice: number;
  compareAtPrice?: number | null;
  useCompareAtPriceForDiscountLabel?: boolean;
  currency: string;
  moneyFormat?: string;
  mode?: "drawer" | "block";
  productTitle?: string;
  productImage?: string | null;
  variantTitle?: string;
  quantity?: number;
  taxesIncluded?: boolean;
  variantAvailable?: boolean;
  theme?: import("~/portal/context/PortalContext").WidgetTheme;
  // One-time-only widget category: keep the one-time tab even with no subs/bundles (else renders null).
  forceOneTime?: boolean;
  defaultIntent?: "auto" | "subscribe" | "bundle" | "onetime";
  hideOnetimeOption?: boolean;
  hideIntentSelector?: boolean;
  bundleSelectorTabs?: boolean;
  // Optional one-line promo shown above the CTA (storefront block, subscribe/bundle intents).
  promoLine?: string;
  onConfigChange?: (config: WidgetConfig) => void;
  onStickyConfigChange?: (config: any) => void;
  onAddToCart?: (cartData: CartData) => void;
}

// ========== HELPERS ==========

function filterByPayment(options: any[], paymentType: string): any[] {
  return (options || []).filter(opt => {
    const cfg = opt.subtype_config;
    if (!cfg) return true;
    if (!cfg.prepaid && !cfg.pay_as_you_go) return true;
    if (cfg.prepaid && cfg.pay_as_you_go) return true;
    if (paymentType === "prepaid" && cfg.prepaid) return true;
    if (paymentType === "pay_as_you_go" && cfg.pay_as_you_go) return true;
    return false;
  });
}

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
  };
}

function resolveInitialIntent(
  defaultIntent: string, hasSubscriptions: boolean, hasBundles: boolean, hideOnetimeOption: boolean,
): string {
  if (defaultIntent === "subscribe" && hasSubscriptions) return "subscribe";
  if (defaultIntent === "bundle" && hasBundles) return "bundle";
  if (defaultIntent === "onetime" && !(hideOnetimeOption && (hasSubscriptions || hasBundles))) return "onetime";
  // auto, or a preferred mode not offered on this product → existing priority
  if (hasSubscriptions) return "subscribe";
  if (hasBundles) return "bundle";
  return "onetime";
}

// ========== COMPONENT ==========

export default function PurchaseOptionsWidget({
  purchaseOptions, selectedVariantId, productPrice,
  compareAtPrice = null, useCompareAtPriceForDiscountLabel = false,
  currency,
  moneyFormat = "${{amount}}", mode = "drawer",
  productTitle, productImage, variantTitle, quantity: externalQty,
  taxesIncluded = false, variantAvailable = true, theme, forceOneTime = false,
  defaultIntent = "auto", hideOnetimeOption = false, hideIntentSelector = false,
  bundleSelectorTabs = false, promoLine = "",
  onConfigChange, onStickyConfigChange, onAddToCart,
}: Props) {
  const fmt = useCallback((dollars: number) => formatAmount(dollars, moneyFormat, currency), [moneyFormat, currency]);
  const themeVars = useMemo(() => buildWidgetCSSVars(theme), [theme]);

  // ── Parse variant data ──
  const variantData = purchaseOptions[String(selectedVariantId)] || {};
  const rawSubscriptions = variantData.subscriptions || [];
  const rawBundles = variantData.bundles || [];

  // ── Derived: available plans (mirrors initWidget lines 471-482) ──
  const availableSubscriptions = rawSubscriptions.filter((s: any) => s && s.active);
  // Flash-sale bundles are gated upstream in the Liquid fragment; filter here
  // too as belt-and-suspenders against stale Liquid emitting the field.
  const availableBundles = rawBundles.filter((b: any) => b && b.active && b.show_on_pdp && !b.is_flash_sale_bundle);

  const hasSubscriptions = availableSubscriptions.length > 0;
  const hasBundles = availableBundles.length > 0;

  // ── State (mirrors constructor lines 14-51) ──
  const [intent, setIntent] = useState(() => resolveInitialIntent(defaultIntent, hasSubscriptions, hasBundles, hideOnetimeOption));
  const [paymentType, setPaymentType] = useState(() => {
    const firstSub = availableSubscriptions[0];
    if (!firstSub) return "prepaid";
    const available = buildPaymentOptions(firstSub.options || []);
    if (available.length > 0 && !available.includes("prepaid")) {
      return available[0] === "payg" ? "pay_as_you_go" : available[0];
    }
    return "prepaid";
  });
  const [currentSubIdx, setCurrentSubIdx] = useState(0);
  const [selectedSchedule, setSelectedSchedule] = useState<Schedule | null>(null);
  const [customDeliveries, setCustomDeliveries] = useState<number | null>(null);

  const [currentBundleIdx, setCurrentBundleIdx] = useState(0);
  const [selectedBundleProducts, setSelectedBundleProducts] = useState<Record<string, number>>({});
  const [bundleMode, setBundleMode] = useState("onetime");
  const [bundlePaymentType, setBundlePaymentType] = useState("prepaid");
  const [selectedBundlePlan, setSelectedBundlePlan] = useState<Schedule | null>(null);

  const [shippingResult, setShippingResult] = useState<ShippingResult | null>(null);
  const [estimatedTax, setEstimatedTax] = useState<any>(null);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const [forceShip, setForceShip] = useState(false);
  // True while the active ShippingEstimator (sub or bundle) is fetching
  // shipping rates / tax estimate. Blocks the CTA so the customer can't
  // add to cart with stale or partial pricing data on the line.
  const [shippingLoading, setShippingLoading] = useState(false);
  const [subscriptionQty, setSubscriptionQty] = useState(1);

  // Cancellation policy popup (footer link in block mode)
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyText, setPolicyText] = useState<string | null>(null);
  const [policyLoading, setPolicyLoading] = useState(false);
  const openPolicy = useCallback(() => {
    setPolicyOpen(true);
    if (policyText !== null) return;
    setPolicyLoading(true);
    api.getCancellationPolicy()
      .then((data) => {
        setPolicyText(data?.cancellation_policy || "");
      })
      .catch(() => setPolicyText(""))
      .finally(() => setPolicyLoading(false));
  }, [policyText]);

  // Effective qty: block mode uses internal state, drawer mode uses external prop
  const effectiveQty = mode === "block" ? subscriptionQty : (externalQty ?? 1);

  // ── Derived: current plans ──
  const currentSubscription = availableSubscriptions[currentSubIdx] || availableSubscriptions[0] || null;
  const currentBundle = availableBundles[currentBundleIdx] || availableBundles[0] || null;

  const fixedBundles = availableBundles.filter((b: any) => b.bundle_type === "fixed");
  const mamBundles = availableBundles.filter((b: any) => b.bundle_type === "mix_and_match");
  const hasFixed = fixedBundles.length > 0;
  const hasMam = mamBundles.length > 0;
  const [bundleTypeFilter, setBundleTypeFilter] = useState<"fixed" | "mix_and_match">(() => hasFixed ? "fixed" : "mix_and_match");

  const activeBundlesOfType = bundleTypeFilter === "fixed" ? fixedBundles : mamBundles;
  const activeBundle = activeBundlesOfType[currentBundleIdx] || activeBundlesOfType[0] || null;

  // ── Transform subscription plans for ScheduleList ──
  const subWidgetPlans = availableSubscriptions.map((sub: any) => ({
    id: String(sub.plan_id || sub.subscribe_code),
    name: sub.title || "Subscription Plan",
    subscribe_code: sub.subscribe_code,
    schedules: (sub.options || []).map(transformSchedule),
  }));

  const selectedSubPlanId = subWidgetPlans[currentSubIdx]?.id || subWidgetPlans[0]?.id || "";

  // ── Transform bundle payment options for ScheduleList ──
  const bundlePaymentOptions = activeBundle?.payment_options || [];
  const bundleWidgetPlans = bundlePaymentOptions.length > 0 ? [{
    id: String(activeBundle?.bundle_code || "bundle"),
    name: activeBundle?.title || "Bundle Plan",
    schedules: bundlePaymentOptions.map(transformSchedule),
  }] : [];

  // ── initWidget effect (mount + variant change) — mirrors lines 460-508 ──
  useEffect(() => {
    setSelectedSchedule(null);
    setSelectedBundlePlan(null);
    setSelectedBundleProducts({});
    setCustomDeliveries(null);
    setShippingResult(null);
    setEstimatedTax(null);
    setShippingError(null);
    setBundleMode("onetime");
    setCurrentSubIdx(0);
    setCurrentBundleIdx(0);
    setSubscriptionQty(1);

    // Auto-detect payment type from first plan (matches old widget onPlanGroupChanged lines 700-707)
    const firstSub = availableSubscriptions[0];
    if (firstSub) {
      const available = buildPaymentOptions(firstSub.options || []);
      if (available.length > 0 && !available.includes("prepaid")) {
        setPaymentType(available[0] === "payg" ? "pay_as_you_go" : available[0]);
      } else {
        setPaymentType("prepaid");
      }
    } else {
      setPaymentType("prepaid");
    }
    setBundlePaymentType("prepaid");
    setBundleTypeFilter(hasFixed ? "fixed" : "mix_and_match");
    setIntent(resolveInitialIntent(defaultIntent, hasSubscriptions, hasBundles, hideOnetimeOption));

    // Auto-select first schedule (mirrors old widget onPlanGroupChanged lines 718-719)
    if (firstSub) {
      const schedules = (firstSub.options || []).map(transformSchedule);
      const detectedPt = (() => {
        const available = buildPaymentOptions(firstSub.options || []);
        if (available.length > 0 && !available.includes("prepaid")) return available[0];
        return "prepaid";
      })();
      const visible = schedules.filter(s => s.paymentTypes.includes(detectedPt));
      setSelectedSchedule(visible.length > 0 ? visible[0] : null);
      setCustomDeliveries(
        visible.length > 0 && visible[0].customerChoice
          ? (visible[0].minDeliveries || 2)
          : null,
      );
    }
  }, [selectedVariantId]);

  // ── Fallback auto-select for async data load (block context) ──
  // initWidget effect runs once on mount; in block context purchaseOptions
  // arrives async after that, so we need to re-select when data becomes available
  useEffect(() => {
    if (!selectedSchedule && currentSubscription) {
      const schedules = (currentSubscription.options || []).map(transformSchedule);
      const filterPt = paymentType === "pay_as_you_go" ? "payg" : "prepaid";
      const visible = schedules.filter(s => s.paymentTypes.includes(filterPt));
      if (visible.length > 0) {
        setSelectedSchedule(visible[0]);
        setCustomDeliveries(visible[0].customerChoice ? (visible[0].minDeliveries || 2) : null);
      }
    }
  }, [currentSubscription, paymentType, selectedSchedule]);

  // ── Tab change resets — mirrors onIntentChanged lines 555-580 ──
  const handleIntentChange = useCallback((newIntent: string) => {
    setIntent(newIntent);
    setShippingResult(null);
    setEstimatedTax(null);
    setSubscriptionQty(1);
  }, []);

  // ── Plan group change — mirrors onPlanGroupChanged lines 687-726 ──
  const handleSubPlanSelect = useCallback((planId: string) => {
    const idx = subWidgetPlans.findIndex(p => p.id === planId);
    if (idx >= 0) setCurrentSubIdx(idx);
    setShippingResult(null);

    // Auto-detect payment type
    const sub = availableSubscriptions[idx >= 0 ? idx : 0];
    let effectivePtForFilter = paymentType === "pay_as_you_go" ? "payg" : "prepaid";
    if (sub) {
      const available = buildPaymentOptions(sub.options);
      const currentPt = paymentType === "pay_as_you_go" ? "payg" : "prepaid";
      if (!available.includes(currentPt) && available.length > 0) {
        const newPt = available[0] === "payg" ? "pay_as_you_go" : "prepaid";
        setPaymentType(newPt);
        effectivePtForFilter = available[0];
      }
    }

    // Auto-select first visible schedule (mirrors old widget onPlanGroupChanged lines 718-719)
    if (sub) {
      const schedules = (sub.options || []).map(transformSchedule);
      const visible = schedules.filter(s => s.paymentTypes.includes(effectivePtForFilter));
      setSelectedSchedule(visible.length > 0 ? visible[0] : null);
      setCustomDeliveries(
        visible.length > 0 && visible[0].customerChoice
          ? (visible[0].minDeliveries || 2)
          : null,
      );
    } else {
      setSelectedSchedule(null);
      setCustomDeliveries(null);
    }
  }, [subWidgetPlans, availableSubscriptions, paymentType]);

  // ── Payment type change — mirrors onPaymentTypeChanged lines 769-785 ──
  const handlePaymentTypeChange = useCallback((pt: string) => {
    const newPt = pt === "payg" ? "pay_as_you_go" : pt;
    setPaymentType(newPt);
    setShippingResult(null);
    setEstimatedTax(null);

    // Auto-select first visible schedule for new payment type (mirrors old widget onPaymentTypeChanged lines 777-778)
    if (currentSubscription) {
      const schedules = (currentSubscription.options || []).map(transformSchedule);
      const filterPt = pt === "payg" ? "payg" : "prepaid";
      const visible = schedules.filter(s => s.paymentTypes.includes(filterPt));
      setSelectedSchedule(visible.length > 0 ? visible[0] : null);
      setCustomDeliveries(
        visible.length > 0 && visible[0].customerChoice
          ? (visible[0].minDeliveries || 2)
          : null,
      );
    } else {
      setSelectedSchedule(null);
      setCustomDeliveries(null);
    }
  }, [currentSubscription]);

  // ── Schedule selected — mirrors onScheduleSelected lines 811-835 ──
  const handleScheduleSelect = useCallback((schedule: Schedule) => {
    // Same option re-clicked — no-op. Without this guard we'd clear
    // shippingResult/estimatedTax but the auto-fetch effect can't refire
    // (requestSignature is identical to lastFetchSigRef), leaving the
    // sticky stuck at "Add location" / "Pending".
    if (selectedSchedule && schedule.optionCode === selectedSchedule.optionCode) return;
    setSelectedSchedule(schedule);
    setShippingResult(null);
    setEstimatedTax(null);
    setCustomDeliveries(schedule.customerChoice ? (schedule.minDeliveries || 2) : null);
  }, [selectedSchedule]);

  // ── Bundle payment type change — mirrors onBundlePaymentTypeChanged lines 798-809 ──
  const handleBundlePaymentTypeChange = useCallback((pt: string) => {
    setBundlePaymentType(pt === "payg" ? "pay_as_you_go" : pt);
    setShippingResult(null);
    setEstimatedTax(null);

    if (activeBundle?.payment_options) {
      const schedules = (activeBundle.payment_options || []).map(transformSchedule);
      const filterPt = pt === "payg" ? "payg" : "prepaid";
      const visible = schedules.filter(s => s.paymentTypes.includes(filterPt));
      setSelectedBundlePlan(visible.length > 0 ? visible[0] : null);
      setCustomDeliveries(
        visible.length > 0 && visible[0].customerChoice
          ? (visible[0].minDeliveries || 2)
          : null,
      );
    } else {
      setSelectedBundlePlan(null);
      setCustomDeliveries(null);
    }
  }, [activeBundle]);

  // ── Bundle schedule selected — mirrors onBundleScheduleSelected lines 1023-1049 ──
  const handleBundleScheduleSelect = useCallback((schedule: Schedule) => {
    if (selectedBundlePlan && schedule.optionCode === selectedBundlePlan.optionCode) return;
    setSelectedBundlePlan(schedule);
    setShippingResult(null);
    setEstimatedTax(null);
    setCustomDeliveries(schedule.customerChoice ? (schedule.minDeliveries || 2) : null);
  }, [selectedBundlePlan]);

  // ── Bundle product quantity changed — mirrors lines 384-413 ──
  const handleBundleQtyChanged = useCallback((variantId: string, qty: number, _delta: number) => {
    setSelectedBundleProducts(prev => {
      const next = { ...prev };
      if (qty <= 0) { delete next[variantId]; } else { next[variantId] = qty; }
      return next;
    });
  }, []);

  // ── Bundle mode change — mirrors onBundleModeChanged lines 991-1022 ──
  const handleBundleModeChange = useCallback((newMode: string) => {
    setBundleMode(newMode);
    setSelectedBundlePlan(null);
    setShippingResult(null);
    setEstimatedTax(null);
    if (newMode === "onetime") {
      // Nothing extra — shipping hidden, plan section hidden
    } else {
      // Auto-detect bundle payment type
      let effectiveBundlePt = bundlePaymentType === "pay_as_you_go" ? "payg" : "prepaid";
      if (activeBundle?.payment_options) {
        const available = buildPaymentOptions(activeBundle.payment_options);
        const currentPt = bundlePaymentType === "pay_as_you_go" ? "payg" : "prepaid";
        if (!available.includes(currentPt) && available.length > 0) {
          const newPt = available[0] === "payg" ? "pay_as_you_go" : "prepaid";
          setBundlePaymentType(newPt);
          effectiveBundlePt = available[0];
        }
      }

      // Auto-select first bundle plan
      if (activeBundle?.payment_options) {
        const schedules = (activeBundle.payment_options || []).map(transformSchedule);
        const visible = schedules.filter(s => s.paymentTypes.includes(effectiveBundlePt));
        setSelectedBundlePlan(visible.length > 0 ? visible[0] : null);
        setCustomDeliveries(
          visible.length > 0 && visible[0].customerChoice
            ? (visible[0].minDeliveries || 2)
            : null,
        );
      }
    }
  }, [activeBundle, bundlePaymentType]);

  // ── Bundle type switch ──
  const handleBundleTypeSwitch = useCallback((type: "fixed" | "mix_and_match") => {
    setBundleTypeFilter(type);
    setCurrentBundleIdx(0);
    setSelectedBundleProducts({});
    setBundleMode("onetime");
    setSelectedBundlePlan(null);
    setShippingResult(null);
    setEstimatedTax(null);
  }, []);

  // ── Bundle selector change ──
  const handleBundleSelectorChange = useCallback((idx: number) => {
    setCurrentBundleIdx(idx);
    setSelectedBundleProducts({});
    setBundleMode("onetime");
    setSelectedBundlePlan(null);
    setShippingResult(null);
    setEstimatedTax(null);
  }, []);

  // ── Shipping resolved ──
  const handleShippingResolved = useCallback((result: ShippingResult) => {
    setShippingResult(result);
    setEstimatedTax(result.estimatedTax || null);
    setShippingError(null);
  }, []);

  // ── Shipping invalidated (address edited / static match failed / sync api
  //    returned no rates). `err = null` means silent invalidation — the user
  //    is still editing the form; we just need to stop trusting the last
  //    resolved result. A non-null string is a blocking error the breakdown
  //    surfaces and the CTA refuses.
  const handleShippingInvalidated = useCallback((err: string | null) => {
    setShippingResult(null);
    setEstimatedTax(null);
    setShippingError(err);
  }, []);

  // ── Bundle pricing ──
  const bundleProducts = activeBundle?.products || [];
  // Display-only members are shown in the widget but are NOT charged/counted members —
  // exclude them from all pricing, selection, sold-out, and cart logic.
  const purchasableBundleProducts = bundleProducts.filter((p: any) => p.display_only !== true);
  const bundleCalc = new BundlePricingCalculator({
    products: purchasableBundleProducts,
    selectedProducts: bundleTypeFilter === "fixed"
      ? Object.fromEntries(purchasableBundleProducts.map((p: any) => [p.productVariantId, p.quantity || 1]))
      : selectedBundleProducts,
    bundleType: bundleTypeFilter as "fixed" | "mix_and_match",
    bundleConfig: activeBundle?.bundle_config,
  }).calculate();

  const bundleSubtotal = bundleCalc.subtotal;
  const bundlePricing = bundleCalc;
  const bundleFinalPrice = bundleCalc.discountedTotal;
  const bundleSelectedMap = bundleCalc.selectedMap;

  // ── Bundle readiness (BYOB min products check) ──
  const byobTotalQty = bundleCalc.totalQty;
  const minProducts = activeBundle?.bundle_config?.min_products || 1;
  const bundleReady = bundleTypeFilter === "fixed" || byobTotalQty >= minProducts;

  // ── Fixed bundle sold out: if ANY product unavailable, whole bundle is sold out ──
  // MAM bundles stay active — customer picks alternatives
  const fixedBundleSoldOut = intent === "bundle" && bundleTypeFilter === "fixed"
    && purchasableBundleProducts.some((p: any) => p.available === false);

  // ── Build sticky config ──
  const effectivePt = paymentType === "pay_as_you_go" ? "payg" : paymentType;
  // Shipping estimator now renders for both prepaid and PAYG — shipping
  // applies to every delivery regardless of payment method.
  const shipVisible = intent === "subscribe" && !!selectedSchedule;
  const bundleShipVisible = intent === "bundle" && bundleMode === "subscribe" && !!selectedBundlePlan;

  // Per-delivery subscription value (after discount, before shipping + tax).
  // Fed to ShippingEstimator so Static mode's min_value/max_value conditions
  // can be evaluated. Same rule for prepaid and PAYG per Q2.
  const subPerDeliveryValue = useMemo(() => {
    if (!selectedSchedule) return 0;
    let val = productPrice * effectiveQty;
    if (selectedSchedule.discount_obj) {
      val = applyPlanDiscount(val, selectedSchedule.discount_obj).price;
    }
    return val;
  }, [productPrice, effectiveQty, selectedSchedule]);

  const bundlePerDeliveryValue = useMemo(() => {
    if (!selectedBundlePlan) return 0;
    let val = bundleCalc.discountedTotal;
    const planDiscount = selectedBundlePlan.discount_obj || { type: "percentage", value: selectedBundlePlan.discount };
    if (planDiscount) {
      val = applyPlanDiscount(val, planDiscount).price;
    }
    return val;
  }, [bundleCalc.discountedTotal, selectedBundlePlan]);

  const buildStickyConfig = (): StickyBarConfig => {
    // Single product / subscribe sold out (PDP variant unavailable)
    if (intent !== "bundle" && !variantAvailable) {
      return { label: "Sold Out", line: "Unavailable", amount: `${fmt(productPrice)} ⚠`, breakdown: null, active: false };
    }

    if (intent === "subscribe") {
      if (!selectedSchedule) return { label: "Choose a plan →", line: "", amount: "", breakdown: null, active: false };
      const effDel = selectedSchedule.customerChoice ? (customDeliveries || selectedSchedule.minDeliveries || 2) : (selectedSchedule.deliveries || 1);
      const line = `${selectedSchedule.frequency} · ${effDel} deliver${effDel !== 1 ? "ies" : "y"}`;

      // Shipping error — unserviceable location / static matcher reject /
      // sync API failure. Block the CTA and surface the reason.
      if (shippingError) {
        return {
          label: "Update location",
          line,
          amount: "Unavailable",
          breakdown: [{ l: "Shipping", v: shippingError, red: true }],
          active: false,
        };
      }

      const result = calculatePaymentSummary({
        type: "subscription",
        basePrice: productPrice,
        quantity: effectiveQty,
        planDiscount: selectedSchedule.discount_obj,
        paymentMethod: paymentType,
        deliveries: effDel,
        shippingRate: shippingResult?.rate,
        estimatedTax,
        taxesIncluded,
      });

      // Display-only: when the merchant has enabled the compare-at-price
      // discount-label setting AND the variant has a usable compareAtPrice
      // (> price), the strikethrough MRP and the savings amount on the
      // breakdown are widened to reflect savings vs MRP. The plan-% label,
      // the discounted per-delivery price, totals, shipping, tax, and the
      // value sent to cart-transform are all unchanged.
      const useCompareAt =
        useCompareAtPriceForDiscountLabel &&
        !!compareAtPrice &&
        compareAtPrice > productPrice;
      const mrpPerDeliveryDisplay = useCompareAt
        ? (compareAtPrice as number) * effectiveQty
        : productPrice * effectiveQty;

      // Keep the discount-row label (%) consistent with the savings amount.
      // When the compare-at flag is active, both the % and the saved $ are
      // expressed against MRP; when it isn't, both are against the variant
      // price (raw plan %). Falls back to result.discountLabel when no plan
      // discount applies.
      const labelPct = effectiveDiscountPct(
        selectedSchedule.discount,
        productPrice,
        compareAtPrice,
        useCompareAtPriceForDiscountLabel,
      );
      const displayDiscountLabel = labelPct > 0 ? `${labelPct}% OFF` : (result.discountLabel || "Saving");

      if (paymentType === "prepaid") {
        const perDel = result.perDeliveryPrice;
        const mrpPerDel = mrpPerDeliveryDisplay;
        const bd: any[] = [
          { l: "MRP", v: fmt(mrpPerDel), strike: true },
          { l: displayDiscountLabel, v: `−${fmt(mrpPerDel - perDel)}`, green: true },
          { l: "Per delivery", v: fmt(perDel), bold: true },
          { divider: true },
          { multiplier: true, l: `× ${effDel} deliveries` },
        ];
        if (!shippingResult) {
          bd.push({ l: "Shipping", v: "Add location", amber: true });
          bd.push({ l: "Est. Tax", v: "Add location", amber: true });
          bd.push({ l: "Total", v: "Pending", amber: true, bold: true });
          return { label: "Subscribe Now", line, amount: `${fmt(perDel * effDel)} + shipping`, active: true, breakdown: bd };
        }
        const shipPerDel = result.shippingTotal / effDel;
        const taxPerDel = result.taxTotal / effDel;
        if (result.showShipping) bd.push({ l: "Shipping", v: `${fmt(result.shippingTotal)} (${fmt(shipPerDel)}/delivery)` });
        if (result.showTax) bd.push({ l: "Est. Tax", v: `${fmt(result.taxTotal)} (${fmt(taxPerDel)}/delivery)` });
        bd.push({ l: "Total", v: fmt(result.total), bold: true });
        return { label: "Subscribe Now", line, amount: `${fmt(result.total)} total`, active: true, breakdown: bd };
      }
      // PAYG
      {
        const bd: any[] = [
          { l: "MRP", v: fmt(mrpPerDeliveryDisplay), strike: true },
          { l: displayDiscountLabel, v: `−${fmt(mrpPerDeliveryDisplay - result.perDeliveryPrice)}`, green: true },
          { l: "Per delivery", v: fmt(result.perDeliveryPrice), bold: true },
        ];
        if (!shippingResult) {
          bd.push({ l: "Shipping", v: "Add location", amber: true });
          bd.push({ l: "Est. Tax", v: "Add location", amber: true });
          bd.push({ l: "Total per delivery", v: "Pending", amber: true, bold: true });
          return { label: "Subscribe Now", line, amount: `${fmt(result.perDeliveryPrice)}/delivery + shipping`, active: true, breakdown: bd };
        }
        if (result.showShipping) bd.push({ l: "Shipping", v: `${fmt(result.shippingTotal)}/delivery` });
        if (result.showTax) bd.push({ l: "Est. Tax", v: `${fmt(result.taxTotal)}/delivery` });
        bd.push({ l: "Total per delivery", v: fmt(result.total), bold: true });
        return { label: "Subscribe Now", line, amount: `${fmt(result.total)}/delivery`, active: true, breakdown: bd };
      }
    }

    if (intent === "bundle") {
      // Fixed bundle: if any product sold out → entire bundle unavailable
      if (fixedBundleSoldOut) {
        return {
          label: "Sold Out",
          line: `${activeBundle?.title || "Fixed Bundle"} · Unavailable`,
          amount: `${fmt(bundleFinalPrice)} ⚠`,
          breakdown: null, active: false, isBundle: true,
        };
      }
      if (!activeBundle || !bundleReady) {
        const needed = minProducts - byobTotalQty;
        return {
          label: needed > 0 ? `Add ${needed} more to unlock` : "Select a bundle",
          line: byobTotalQty > 0 ? `${byobTotalQty} item${byobTotalQty !== 1 ? "s" : ""} selected` : "",
          amount: byobTotalQty > 0 ? fmt(bundleSubtotal) : "", breakdown: null, active: false, isBundle: true,
        };
      }
      if (bundleMode === "onetime") {
        return {
          label: "Add Bundle", active: true, isBundle: true,
          line: `${activeBundle.title} · ${bundlePricing.discountLabel || "Bundle"}`,
          amount: fmt(bundleFinalPrice),
          breakdown: bundlePricing.discountAmount > 0 ? [
            { l: "MRP", v: fmt(bundleSubtotal), strike: true },
            { l: `${bundlePricing.discountLabel} bundle discount`, v: `−${fmt(bundlePricing.discountAmount)}`, green: true },
            { l: "Total", v: fmt(bundleFinalPrice), bold: true },
          ] : null,
        };
      }
      if (!selectedBundlePlan) return { label: "Choose a schedule →", line: activeBundle.title, amount: fmt(bundleFinalPrice), breakdown: null, active: false, isBundle: true };

      const bundleDel = (selectedBundlePlan.plan_type === true || selectedBundlePlan.plan_type === "true")
        ? (customDeliveries || selectedBundlePlan.duration_min || 1)
        : (selectedBundlePlan.deliveries || 1);
      const line = `${selectedBundlePlan.frequency} · ${bundleDel} deliveries`;

      // Shipping error — block CTA, surface reason (bundle subscribe path).
      if (shippingError) {
        return {
          label: "Update location",
          line,
          amount: "Unavailable",
          breakdown: [{ l: "Shipping", v: shippingError, red: true }],
          active: false,
          isBundle: true,
        };
      }

      const result = calculatePaymentSummary({
        type: "bundle",
        bundleCalcResult: bundleCalc,
        planDiscount: selectedBundlePlan.discount_obj || { type: "percentage", value: selectedBundlePlan.discount },
        paymentMethod: bundlePaymentType,
        deliveries: bundleDel,
        shippingRate: shippingResult?.rate,
        estimatedTax,
        taxesIncluded,
      });

      const mrp = result.originalPrice / bundleDel;
      const perDel = result.perDeliveryPrice;

      if (bundlePaymentType === "prepaid") {
        const bd: any[] = [
          { l: "MRP", v: fmt(mrp), strike: true },
        ];
        if (result.bundleDiscountAmount > 0) bd.push({ l: `${result.bundleDiscountLabel || "Bundle Discount"} bundle discount`, v: `−${fmt(result.bundleDiscountAmount / bundleDel)}`, green: true });
        if (result.planDiscountAmount > 0) bd.push({ l: `${result.planDiscountLabel || "Subscription Discount"} subscription discount`, v: `−${fmt(result.planDiscountAmount / bundleDel)}`, green: true });
        bd.push({ l: "Per delivery", v: fmt(perDel), bold: true });
        bd.push({ divider: true });
        bd.push({ multiplier: true, l: `× ${bundleDel} deliveries` });
        if (!shippingResult) {
          bd.push({ l: "Shipping", v: "Add location", amber: true });
          bd.push({ l: "Est. Tax", v: "Add location", amber: true });
          bd.push({ l: "Total", v: "Pending", amber: true, bold: true });
          return { label: "Subscribe to Bundle", line, amount: `${fmt(perDel * bundleDel)} + shipping`, active: true, isBundle: true, breakdown: bd };
        }
        const shipPerDel = result.shippingTotal / bundleDel;
        const taxPerDel = result.taxTotal / bundleDel;
        if (result.showShipping) bd.push({ l: "Shipping", v: `${fmt(result.shippingTotal)} (${fmt(shipPerDel)}/delivery)` });
        if (result.showTax) bd.push({ l: "Est. Tax", v: `${fmt(result.taxTotal)} (${fmt(taxPerDel)}/delivery)` });
        bd.push({ l: "Total", v: fmt(result.total), bold: true });
        return { label: "Subscribe to Bundle", line, amount: `${fmt(result.total)} total`, active: true, isBundle: true, breakdown: bd };
      }
      // PAYG
      const bd: any[] = [
        { l: "MRP", v: fmt(mrp), strike: true },
      ];
      if (result.bundleDiscountAmount > 0) bd.push({ l: `${result.bundleDiscountLabel || "Bundle Discount"} bundle discount`, v: `−${fmt(result.bundleDiscountAmount)}`, green: true });
      if (result.planDiscountAmount > 0) bd.push({ l: `${result.planDiscountLabel || "Subscription Discount"} subscription discount`, v: `−${fmt(result.planDiscountAmount)}`, green: true });
      bd.push({ l: "Per delivery", v: fmt(perDel), bold: true });
      if (!shippingResult) {
        bd.push({ l: "Shipping", v: "Add location", amber: true });
        bd.push({ l: "Est. Tax", v: "Add location", amber: true });
        bd.push({ l: "Total per delivery", v: "Pending", amber: true, bold: true });
        return { label: "Subscribe to Bundle", line, amount: `${fmt(perDel)}/delivery + shipping`, active: true, isBundle: true, breakdown: bd };
      }
      if (result.showShipping) bd.push({ l: "Shipping", v: `${fmt(result.shippingTotal)}/delivery` });
      if (result.showTax) bd.push({ l: "Est. Tax", v: `${fmt(result.taxTotal)}/delivery` });
      bd.push({ l: "Total per delivery", v: fmt(result.total), bold: true });
      return { label: "Subscribe to Bundle", line, amount: `${fmt(result.total)}/delivery`, active: true, isBundle: true, breakdown: bd };
    }

    return { label: "Add To Cart", line: "One-time purchase", amount: fmt(productPrice), breakdown: null, active: true };
  };

  const baseStickyConfig = buildStickyConfig();
  // Disable CTA + show "Calculating..." while ShippingEstimator is fetching
  // rates / tax. Prevents add-to-cart with stale or partial pricing data.
  const stickyConfig = shippingLoading
    ? { ...baseStickyConfig, label: "Calculating…", active: false }
    : baseStickyConfig;

  // ── Push sticky config to parent ──
  useEffect(() => {
    onStickyConfigChange?.({ ...stickyConfig, _handleCta: handleCta });
  }, [stickyConfig.label, stickyConfig.amount, stickyConfig.active]);

  // ── CTA handler ──
  const handleCta = useCallback(() => {
    // Shipping required for subscribe (both prepaid + PAYG). Block if
    // unresolved OR the last attempt produced an error. Error state takes
    // precedence — a stale success can't sneak through after the address
    // changed or the static matcher rejected.
    const shipRequired = (intent === "subscribe" && shipVisible)
      || (intent === "bundle" && bundleMode === "subscribe" && bundleShipVisible);
    if (shipRequired && (!shippingResult || shippingError)) { setForceShip(true); return; }

    const sub = currentSubscription;
    // Custom-checkout: resolve the dummy variant for the selected (variant, option)
    // from the metaobject-backed purchaseOptions. Harmless on all mounts — only
    // the PDP cart path (customCheckoutMode) acts on it.
    // Full-price model: dummyVariants[optionCode] = { variantId: full-price dummy, code: option discount }.
    const ccDummy = intent === "subscribe"
      ? (variantData as any)?.dummyVariants?.[String(selectedSchedule?.optionCode)] ?? null
      : null;
    // Discounted per-unit — display attribute only (the code applies the real discount).
    const ccSubDisc = selectedSchedule?.discount_obj || { type: "percentage", value: selectedSchedule?.discount };
    const ccDummyPerUnit = (ccSubDisc?.type === "percentage" && Number(ccSubDisc?.value) > 0)
      ? Number(productPrice) * (1 - Number(ccSubDisc.value) / 100)
      : Number(productPrice);
    // Custom-checkout bundle: join each selected member (bundleSelectedMap) with its
    // full-price dummy variant from activeBundle.products. Harmless on non-custom mounts.
    const ccBundleMembers = intent === "bundle"
      ? Object.entries(bundleSelectedMap).map(([variantId, info]: [string, any]) => {
          const prod = bundleProducts.find((p: any) => p.productVariantId === variantId);
          return {
            variantId,
            dummyVariantId: prod?.dummy_variant_id ?? null,
            quantity: info.quantity,
            productTitle: info.productTitle,
            variantTitle: info.variantTitle,
            price: info.variantPrice,
          };
        })
      : [];
    // Custom-checkout shipping: resolve the shared sb-cc-shipping variant for the
    // chosen STATIC rate (free/sync → none). Matched by rate name (price as a
    // tiebreaker when a name repeats across price overrides).
    const ccShipRates = ((intent === "bundle" ? activeBundle?.shipping?.static_rates : currentSubscription?.shipping?.static_rates) || []) as any[];
    const ccShipRate = shippingResult?.rate;
    let ccShippingVariantId: string | null = null;
    if (ccShipRate && ccShipRates.length > 0) {
      const named = ccShipRates.filter((r) => String(r.name) === String(ccShipRate.service_name));
      const picked = named.length === 1
        ? named[0]
        : (named.find((r) => Number(r.price) === Number(ccShipRate.per_delivery_price)) ?? named[0]);
      ccShippingVariantId = picked?.variantId ?? null;
    }
    onAddToCart?.({
      intent,
      variantId: selectedVariantId,
      variantPrice: productPrice,
      productTitle,
      variantTitle,
      quantity: effectiveQty,
      subscribeCode: sub?.subscribe_code,
      optionCode: intent === "subscribe" ? selectedSchedule?.optionCode : selectedBundlePlan?.optionCode,
      // Custom-checkout adapter (consumed only when customCheckoutMode is set):
      dummyVariantId: ccDummy?.variantId ?? null,
      dummyPrice: ccDummy ? ccDummyPerUnit : null,
      optionDiscountCode: ccDummy?.code ?? null,
      planFreq: intent === "subscribe" ? (selectedSchedule?.planFreq ?? null) : (selectedBundlePlan?.planFreq ?? null),
      planTitle: sub?.title ?? null,
      currency,
      paymentMethod: intent === "subscribe" ? (paymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid") : (bundlePaymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid"),
      customDeliveries: customDeliveries,
      planDuration: intent === "subscribe"
        ? (selectedSchedule?.deliveries || null)
        : ((selectedBundlePlan as any)?.deliveries || null),
      isCustomerChoice: intent === "subscribe" ? !!selectedSchedule?.customerChoice : !!selectedBundlePlan?.customerChoice,
      shippingResult,
      shippingVariantId: ccShippingVariantId,
      serialNumber: variantData?.variant?.serialNumber,
      bundleCode: activeBundle?.bundle_code,
      bundleType: bundleTypeFilter,
      bundleConfig: activeBundle?.bundle_config,
      selectedProducts: bundleSelectedMap,
      bundleMode,
      // Custom-checkout on/off switch — when false the cart skips the adapter branch and
      // uses normal checkout. Subscribe: per-option flag (rides in dummyVariants). Bundle:
      // per-bundle flag (bundle_config). Only an explicit false disables.
      customCheckoutActive: intent === "bundle"
        ? (activeBundle?.bundle_config?.custom_checkout_active !== false)
        : ((ccDummy as any)?.active !== false),
      // Custom-checkout bundle adapter (consumed only when customCheckoutMode is set):
      bundleDummyProductId: intent === "bundle" ? (activeBundle?.bundle_config?.dummy_product_id ?? null) : null,
      bundleDiscount: intent === "bundle" ? (activeBundle?.bundle_config?.dummy_discount ?? null) : null,
      optionDiscount: intent === "bundle"
        ? (activeBundle?.bundle_config?.option_discounts?.[String(selectedBundlePlan?.optionCode)] ?? null)
        : null,
      bundleTitle: activeBundle?.title ?? null,
      bundleMembers: ccBundleMembers,
      taxesIncluded,
    });
  }, [intent, selectedVariantId, paymentType, selectedSchedule, selectedBundlePlan, customDeliveries, shippingResult, shippingError, shipVisible, bundleShipVisible, currentSubscription, activeBundle, bundleTypeFilter, bundleSelectedMap, bundleMode, bundlePaymentType]);

  // ── Shipping request params ──
  const subShippingParams = currentSubscription ? {
    type: "subscription" as const,
    subscribeCode: currentSubscription.subscribe_code,
    variantId: selectedVariantId,
    planDiscount: selectedSchedule?.discount_obj,
    optionCode: selectedSchedule?.optionCode,
    duration: selectedSchedule?.customerChoice ? (customDeliveries || selectedSchedule?.minDeliveries || 2) : (selectedSchedule?.deliveries || 1),
    paymentMethod: paymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid",
    quantity: effectiveQty,
    presentmentCurrency: currency,
    shopCurrency: currency,
  } : undefined;

  const bundleShippingParams = activeBundle ? {
    type: "bundle" as const,
    bundleCode: activeBundle.bundle_code,
    bundleConfig: activeBundle.bundle_config,
    selectedProducts: bundleSelectedMap,
    planDiscount: selectedBundlePlan?.discount_obj,
    optionCode: selectedBundlePlan?.optionCode,
    duration: (selectedBundlePlan?.plan_type === true || selectedBundlePlan?.plan_type === "true")
      ? (customDeliveries || selectedBundlePlan?.duration_min || 1)
      : (selectedBundlePlan?.deliveries || 1),
    paymentMethod: bundlePaymentType === "pay_as_you_go" ? "pay_as_you_go" : "prepaid",
    presentmentCurrency: currency,
    shopCurrency: currency,
  } : undefined;

  // ── Tabs ──
  const maxSubD = subWidgetPlans.length > 0
    ? Math.max(
        ...subWidgetPlans.flatMap(p =>
          p.schedules.map((s: any) =>
            effectiveDiscountPct(s.discount, productPrice, compareAtPrice, useCompareAtPriceForDiscountLabel),
          ),
        ),
      )
    : 0;

  const tabs = [
    ...(hideOnetimeOption && (hasSubscriptions || hasBundles)
      ? []
      : [{ id: "onetime", top: "One-time", bot: null, sub: null, accent: null }]),
    ...(hasSubscriptions ? [{ id: "subscribe", top: "Subscribe &", bot: "Save", sub: maxSubD > 0 ? `Up to ${maxSubD}% off` : null, accent: "#16a34a" }] : []),
    ...(hasBundles ? [{ id: "bundle", top: "Bundle &", bot: "Save", sub: bundlePricing.discountLabel || null, accent: "#7c3aed" }] : []),
  ];

  // ========== RENDER ==========
  const isSoldOut = (intent !== "bundle" && !variantAvailable) || fixedBundleSoldOut;
  const soldOutStyle = isSoldOut ? { opacity: 0.45, pointerEvents: "none" as const } : undefined;

  // One-time-only category keeps the one-time tab; otherwise an empty widget renders nothing.
  if (!hasSubscriptions && !hasBundles && !forceOneTime) return null;

  return (
    <div
      className={styles.wrapper}
      style={themeVars as React.CSSProperties}
      data-cta-style={theme?.components?.ctaButton || "solid"}
      data-badge-style={theme?.components?.discountBadge || "filled"}
      data-card-style={theme?.components?.selectedCardState || "border-and-fill"}
      data-tab-style={theme?.components?.tabStyle || "pill"}
    >
      <div className={styles.body}>
        {/* Tabs */}
        {!hideIntentSelector && (
          <div className={styles.tabs}>
            {tabs.map(t => (
              <button key={t.id} className={`${styles.tab} ${intent === t.id ? styles.tabSelected : ""}`} onClick={() => handleIntentChange(t.id)}>
                <span className={`${styles.tabTop} ${intent === t.id ? styles.tabTopSelected : ""}`}>
                  {t.bot ? <>{t.top} <span style={{ color: intent === t.id && t.accent ? t.accent : "inherit" }}>{t.bot}</span></> : t.top}
                </span>
                {t.sub && <div className={styles.tabBadge} style={{ color: intent === t.id ? t.accent || "#94a3b8" : "#c0c8d4" }}>{t.sub}</div>}
              </button>
            ))}
          </div>
        )}

        {/* Subscribe section */}
        {intent === "subscribe" && subWidgetPlans.length > 0 && (
          <div style={soldOutStyle}>
            {/* Product row with qty stepper (block mode only) */}
            {mode === "block" && productTitle && (
              <div className={bundleStyles.productRow}>
                <div className={bundleStyles.productImg}>
                  <img
                    src={productImage || getPlaceholderImage()}
                    alt={productTitle}
                    onError={(e) => { (e.target as HTMLImageElement).src = getPlaceholderImage(); }}
                  />
                </div>
                <div className={bundleStyles.productInfo}>
                  <span className={bundleStyles.productTitle}>{productTitle}</span>
                  <span className={bundleStyles.productVariant}>
                    {variantTitle && variantTitle !== "Default Title" ? `${variantTitle} · ` : ""}{fmt(productPrice)}
                  </span>
                </div>
                <div className={bundleStyles.counter}>
                  <button
                    className={`${bundleStyles.counterBtn} ${subscriptionQty > 1 ? bundleStyles.counterBtnActive : bundleStyles.counterBtnDisabled}`}
                    disabled={subscriptionQty <= 1}
                    onClick={() => setSubscriptionQty(q => Math.max(1, q - 1))}
                  >−</button>
                  <div className={bundleStyles.counterVal}>{subscriptionQty}</div>
                  <button
                    className={`${bundleStyles.counterBtn} ${bundleStyles.counterBtnActive}`}
                    onClick={() => setSubscriptionQty(q => q + 1)}
                  >+</button>
                </div>
              </div>
            )}
            <ScheduleList
              plans={subWidgetPlans}
              selectedPlanId={selectedSubPlanId}
              onPlanSelect={handleSubPlanSelect}
              paymentType={effectivePt}
              setPaymentType={handlePaymentTypeChange}
              selectedSchedule={selectedSchedule}
              setSelectedSchedule={handleScheduleSelect}
              customDeliveries={customDeliveries}
              setCustomDeliveries={setCustomDeliveries}
              productPrice={productPrice}
              compareAtPrice={compareAtPrice}
              useCompareAtPriceForDiscountLabel={useCompareAtPriceForDiscountLabel}
            />
            <ShippingEstimator
              visible={shipVisible}
              result={shippingResult}
              onResolved={handleShippingResolved}
              onInvalidated={handleShippingInvalidated}
              forceOpen={forceShip}
              onForceConsumed={() => setForceShip(false)}
              requestParams={subShippingParams}
              shippingConfig={currentSubscription?.shipping}
              moneyFormat={moneyFormat}
              shopCurrency={currency}
              perDeliveryValue={subPerDeliveryValue}
              taxesIncluded={taxesIncluded}
              onLoadingChange={setShippingLoading}
            />
          </div>
        )}

        {/* Bundle section */}
        {intent === "bundle" && activeBundle && (
          <div>
            {/* Bundle type toggle */}
            {hasFixed && hasMam && (
              <div className={styles.bundleTypeToggle}>
                {([["fixed", "Fixed Bundle"], ["mix_and_match", "Build Your Box"]] as const).map(([id, label]) => (
                  <button key={id} className={`${styles.bundleTypeBtn} ${bundleTypeFilter === id ? styles.bundleTypeBtnActive : styles.bundleTypeBtnInactive}`}
                    onClick={() => handleBundleTypeSwitch(id)}>
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* Bundle selector (multiple of same type) */}
            {activeBundlesOfType.length > 1 && (
              bundleSelectorTabs ? (
                <div className={styles.bundleTypeToggle}>
                  {activeBundlesOfType.map((b: any, i: number) => (
                    <button
                      key={b.bundle_code || i}
                      className={`${styles.bundleTypeBtn} ${currentBundleIdx === i ? styles.bundleTypeBtnActive : styles.bundleTypeBtnInactive}`}
                      onClick={() => handleBundleSelectorChange(i)}
                    >{b.title}</button>
                  ))}
                </div>
              ) : (
                <select className={styles.bundleSelector} value={currentBundleIdx} onChange={e => handleBundleSelectorChange(parseInt(e.target.value))}>
                  {activeBundlesOfType.map((b: any, i: number) => (
                    <option key={b.bundle_code || i} value={i}>{b.title}</option>
                  ))}
                </select>
              )
            )}

            {/* Bundle products */}
            <BundleProducts
              products={bundleProducts}
              selectedProducts={bundleTypeFilter === "fixed"
                ? Object.fromEntries(purchasableBundleProducts.map((p: any) => [p.productVariantId, p.quantity || 1]))
                : selectedBundleProducts}
              bundleConfig={activeBundle.bundle_config}
              mode={bundleTypeFilter === "fixed" ? "fixed" : "mam"}
              formatPriceFn={fmt}
              onQuantityChanged={handleBundleQtyChanged}
            />

            {/* Bundle mode picker + subscribe options. Picker only shows when
                the bundle actually has subscription plans — for one-time-only
                bundles there's nothing to pick. `bundleMode` already defaults
                to "onetime" on mount + variant change, so hiding the picker
                leaves the widget in the correct mode. */}
            {bundleReady && !fixedBundleSoldOut && (
              <>
                {bundleWidgetPlans.length > 0 && (
                  <BundleModePicker
                    mode={bundleMode}
                    setMode={handleBundleModeChange}
                    finalPrice={fmt(bundleFinalPrice)}
                    maxSubDiscount={maxDiscount(bundleWidgetPlans[0].schedules)}
                  />
                )}
                {bundleMode === "subscribe" && bundleWidgetPlans.length > 0 && (
                  <div style={{ marginTop: 16 }}>
                    <ScheduleList
                      plans={bundleWidgetPlans}
                      selectedPlanId={String(activeBundle?.bundle_code || "")}
                      onPlanSelect={() => {}}
                      paymentType={bundlePaymentType === "pay_as_you_go" ? "payg" : "prepaid"}
                      setPaymentType={handleBundlePaymentTypeChange}
                      selectedSchedule={selectedBundlePlan}
                      setSelectedSchedule={handleBundleScheduleSelect}
                      customDeliveries={customDeliveries}
                      setCustomDeliveries={setCustomDeliveries}
                    />
                    <ShippingEstimator
                      visible={bundleShipVisible}
                      result={shippingResult}
                      onResolved={handleShippingResolved}
                      onInvalidated={handleShippingInvalidated}
                      forceOpen={forceShip}
                      onForceConsumed={() => setForceShip(false)}
                      requestParams={bundleShippingParams}
                      shippingConfig={activeBundle?.shipping}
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
          </div>
        )}
      </div>

      {/* Footer + StickyBar (block mode only) */}
      {mode === "block" && intent !== "onetime" && (
        <>
          <div className={styles.footer}>
            <button type="button" className={styles.cancelBtn} onClick={openPolicy}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="7" stroke="#94a3b8" strokeWidth="1.5" />
                <path d="M8 7v4" stroke="#94a3b8" strokeWidth="1.5" strokeLinecap="round" />
                <circle cx="8" cy="5" r="0.75" fill="#94a3b8" />
              </svg>
              Cancellation Policy
            </button>
            <div className={styles.poweredBy}>
              Powered by <span className={styles.poweredLogo}>StackBack</span>
            </div>
          </div>
          {promoLine && <div className={styles.promoLine}>{promoLine}</div>}
          <StickyBar config={stickyConfig} onCta={handleCta} />
          {policyOpen && (
            <div className={styles.policyOverlay} onClick={() => setPolicyOpen(false)} role="presentation">
              <div className={styles.policyModal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Cancellation Policy">
                <div className={styles.policyHeader}>
                  <div className={styles.policyTitle}>Cancellation Policy</div>
                  <button
                    type="button"
                    className={styles.policyClose}
                    onClick={() => setPolicyOpen(false)}
                    aria-label="Close"
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
                <div className={styles.policyBody}>
                  {policyLoading
                    ? "Loading…"
                    : policyText
                      ? policyText
                      : "No cancellation policy has been configured."}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
