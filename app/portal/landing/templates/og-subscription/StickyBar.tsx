import { useMemo, useState } from "react";
import { ChevronUp } from "lucide-react";
import { usePortal, useWidgetConfig } from "~/portal/context/PortalContext";
import { handleWidgetCartAdd } from "~/portal/utils/cart";
import { calculatePaymentSummary, formatAmount } from "~/portal/utils/widget-utils";
import ShippingEstimator, { type ShippingResult } from "~/portal/components/shared/PurchaseOptionsWidget/ShippingEstimator";
import { effectiveDiscountPct } from "~/portal/components/shared/PurchaseOptionsWidget/discount-display";
import { applyPlanDiscount } from "../../../../utils/plan-discount";
import type { PlanConfig } from "./PlanPicker";
import styles from "./StickyBar.module.css";

interface Props {
  productTitle: string;
  variantLabel: string;
  variantImage: string | null;
  selectedVariantId: string;
  productPrice: number;
  compareAtPrice?: number | null;
  qty: number;
  planConfig: PlanConfig | null;
  shippingResult: ShippingResult | null;
  shippingError: string | null;
  onShippingResolved: (result: ShippingResult) => void;
  onShippingInvalidated: (err: string | null) => void;
  onSubscribed?: () => void;
}

export default function StickyBar({
  productTitle, variantLabel, variantImage, selectedVariantId,
  productPrice, compareAtPrice, qty, planConfig,
  shippingResult, shippingError, onShippingResolved, onShippingInvalidated,
  onSubscribed,
}: Props) {
  const portal = usePortal();
  const widgetConfig = useWidgetConfig();
  const useFlag = !!widgetConfig.use_compare_at_price_for_discount_label;
  const moneyFormat = portal.shop.moneyFormat;
  const taxesIncluded = portal.shop.taxesIncluded;
  const currency = portal.localization.currency || "USD";
  const pricingPosition = portal.landing?.settings?.components?.pricingSummaryPosition ?? "floating-card";

  const [expanded, setExpanded] = useState(false);
  const [forceShipOpen, setForceShipOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [shippingLoading, setShippingLoading] = useState(false);

  if (!planConfig?.schedule) return null;
  const { schedule, subscribeCode, serialNumber, optionCode, paymentType, discount, discountType, customDeliveries, shippingConfig } = planConfig;

  const isPrepaid = paymentType === "prepaid";
  const del = schedule.customerChoice ? customDeliveries : (schedule.deliveries || 1);
  const basePrice = productPrice / 100;
  const compareAtBase = compareAtPrice != null ? compareAtPrice / 100 : null;
  const useCompareAt = useFlag && !!compareAtBase && compareAtBase > basePrice;
  const mrpPerDeliveryDisplay = useCompareAt ? (compareAtBase as number) * qty : basePrice * qty;

  const summary = calculatePaymentSummary({
    type: "subscription",
    basePrice,
    quantity: qty,
    planDiscount: { type: discountType, value: discount },
    paymentMethod: isPrepaid ? "prepaid" : "pay_as_you_go",
    deliveries: del,
    shippingRate: shippingResult?.rate ?? undefined,
    estimatedTax: shippingResult?.estimatedTax ?? undefined,
    taxesIncluded,
  });

  // Per-delivery subscription value fed to ShippingEstimator so Static mode's
  // min_value / max_value conditions can be evaluated. Mirrors the pattern in
  // PurchaseOptionsWidget.tsx:491-498 verbatim — productPrice × qty, plan
  // discount applied in place, no calculator round-trip. Without this the
  // matcher sees the default 0 and rejects any rate whose min_value > 0.
  const perDeliveryValue = useMemo(() => {
    if (!planConfig?.schedule) return 0;
    let val = productPrice * qty;
    const planDiscount = { type: discountType, value: discount };
    if (planDiscount.value) val = applyPlanDiscount(val, planDiscount).price;
    return val;
  }, [productPrice, qty, discountType, discount, planConfig?.schedule]);

  const planLabel = `${schedule.frequency} for ${del} deliveries`;

  const buildRows = () => {
    // calculatePaymentSummary returns planDiscountAmount as the upfront total
    // for prepaid (× deliveries) and the per-cycle value for PAYG. The
    // breakdown's MRP and Per-delivery rows are in per-delivery context (the
    // × N deliveries multiplier sits below the divider and applies to the
    // total/shipping/tax rows). Divide by deliveries for prepaid so the
    // discount lines up with the per-delivery scale; PAYG stays as-is.
    // When the compare-at flag is active, the strikethrough MRP row and the
    // savings amount are widened to vs-MRP basis; otherwise reduces to the
    // existing planDiscountPerDel arithmetic byte-for-byte.
    const labelPct = effectiveDiscountPct(discount, basePrice, compareAtBase, useFlag);
    const savingsPerDel = mrpPerDeliveryDisplay - summary.perDeliveryPrice;
    const rows: any[] = [
      { l: "MRP", v: formatAmount(mrpPerDeliveryDisplay, moneyFormat, currency), strike: true },
      { l: `${labelPct}% off`, v: `−${formatAmount(savingsPerDel, moneyFormat, currency)}`, green: true },
      { l: "Per delivery", v: formatAmount(summary.perDeliveryPrice, moneyFormat, currency), bold: true },
    ];
    rows.push({ divider: true });
    if (isPrepaid) {
      rows.push({ multiplier: true, l: `× ${del} deliveries` });
    }
    if (shippingError) {
      // Unserviceable / no rates — one red row, no totals. CTA is gated
      // separately in handleSubscribe.
      rows.push({ l: "Shipping", v: shippingError, red: true });
    } else if (shippingResult) {
      if (isPrepaid) {
        rows.push({ l: `Shipping (${shippingResult.rate?.service_name || "Shipping"})`, v: formatAmount(summary.shippingTotal, moneyFormat, currency) });
        if (summary.showTax) rows.push({ l: "Est. Tax", v: formatAmount(summary.taxTotal, moneyFormat, currency) });
        rows.push({ l: "Total", v: formatAmount(summary.total, moneyFormat, currency), bold: true });
      } else {
        // PAYG — shipping + tax are per-cycle (one delivery's worth).
        rows.push({ l: `Shipping (${shippingResult.rate?.service_name || "Shipping"})`, v: `${formatAmount(summary.shippingTotal, moneyFormat, currency)}/delivery` });
        if (summary.showTax) rows.push({ l: "Est. Tax", v: `${formatAmount(summary.taxTotal, moneyFormat, currency)}/delivery` });
        rows.push({ l: "Total per cycle", v: formatAmount(summary.total, moneyFormat, currency), bold: true });
      }
    } else {
      rows.push({ l: "Shipping", v: "Add location", amber: true });
      rows.push({ l: "Est. Tax", v: "Add location", amber: true });
      rows.push({ l: isPrepaid ? "Total" : "Total per cycle", v: "Pending", amber: true, bold: true });
    }
    return rows;
  };

  const handleSubscribe = async () => {
    if (!schedule) return;
    // Shipping required regardless of payment method; also blocks on
    // last-attempt error so an unserviceable location / stale success
    // can't sneak into the cart.
    if (!shippingResult || shippingError) {
      setExpanded(true);
      setForceShipOpen(true);
      return;
    }

    setAdding(true);
    try {
      await handleWidgetCartAdd({
        intent: "subscribe",
        variantId: selectedVariantId,
        variantPrice: productPrice / 100,
        productTitle,
        variantTitle: variantLabel,
        quantity: qty,
        subscribeCode,
        optionCode,
        serialNumber,
        paymentMethod: isPrepaid ? "prepaid" : "pay_as_you_go",
        customDeliveries: schedule.customerChoice ? customDeliveries : null,
        planDuration: schedule.deliveries || null,
        taxesIncluded: taxesIncluded ?? false,
        shippingResult: shippingResult ?? undefined,
      });
      onSubscribed?.();
    } catch (e) {
      console.error("[StickyBar] add-to-cart failed:", e);
    } finally {
      setAdding(false);
    }
  };

  const rows = buildRows();

  return (
    <div className={styles.bar}>
      <div className={styles.barInner}>
        {/* Expandable breakdown */}
        {expanded && (
          <div className={`${styles.breakdown} ${pricingPosition === "floating-card" ? styles.breakdownFloating : ""}`}>
            <div>
              {rows.map((row, i) => {
                if (row.divider) return <div key={i} className={styles.breakdownDivider} />;
                if (row.multiplier) return <p key={i} className={styles.breakdownMultiplier}>{row.l}</p>;
                return (
                  <div key={i} className={`${styles.breakdownRow} ${row.bold ? styles.breakdownBoldRow : ""}`}>
                    <span className={row.bold ? styles.breakdownLabelBold : styles.breakdownLabel}>{row.l}</span>
                    <span className={[
                      row.bold ? styles.breakdownValueBold : styles.breakdownValue,
                      row.strike ? styles.breakdownValueStrike : "",
                      row.green ? styles.breakdownValueGreen : "",
                      row.amber ? styles.breakdownValueAmber : "",
                      row.red ? styles.breakdownValueRed : "",
                    ].filter(Boolean).join(" ")}>{row.v}</span>
                  </div>
                );
              })}
            </div>

            {/* Shipping estimator — reuse portal's component. Visible for
                both prepaid + PAYG so tax estimate fires for both. Free mode
                collapses to a static banner internally. */}
            <ShippingEstimator
              visible={true}
              result={shippingResult}
              onResolved={onShippingResolved}
              onInvalidated={onShippingInvalidated}
              forceOpen={forceShipOpen}
              onForceConsumed={() => setForceShipOpen(false)}
              requestParams={{
                type: "subscription",
                subscribeCode,
                variantId: selectedVariantId,
                optionCode: Number(optionCode) || 0,
                duration: del,
                quantity: qty,
                paymentMethod: isPrepaid ? "prepaid" : "pay_as_you_go",
                planDiscount: { type: discountType, value: discount },
                presentmentCurrency: currency || "USD",
                shopCurrency: currency || "USD",
              }}
              shippingConfig={shippingConfig}
              moneyFormat={moneyFormat}
              perDeliveryValue={perDeliveryValue}
              taxesIncluded={taxesIncluded ?? false}
              onLoadingChange={setShippingLoading}
            />
          </div>
        )}

        {/* Main bar row */}
        <div className={styles.mainRow}>
          {/* Mobile top row */}
          <div className={styles.mobileTopRow}>
            <p className={styles.mobileLabel}>{variantLabel}</p>
            <p className={styles.mobileLabel}>{planLabel}</p>
          </div>

          <div className={styles.mainRowInner}>
            {variantImage && (
              <img src={variantImage} alt="" className={styles.variantThumb} />
            )}

            <div className={styles.desktopInfo}>
              <p className={styles.desktopTitle}>{productTitle}</p>
              <p className={styles.desktopSub}>{variantLabel} · {planLabel}</p>
            </div>

            <div className={styles.priceArea}>
              {/* Use summary.total when shipping is resolved (it folds in
                  shippingTotal + taxTotal); fall back to pre-shipping
                  subtotal until the customer provides an address. Previously
                  always showed subtotal, so the sticky bar read a different
                  number than the expanded breakdown's Total row. */}
              <span className={styles.priceCurrent}>
                {formatAmount(shippingResult && !shippingError ? summary.total : summary.subtotal, moneyFormat, currency)}
              </span>
              <span className={styles.priceOriginal}>
                {formatAmount(useCompareAt ? (compareAtBase as number) * qty * (isPrepaid ? del : 1) : summary.originalPrice, moneyFormat, currency)}
              </span>
              {discount > 0 && <span className={styles.priceDiscount}>{effectiveDiscountPct(discount, basePrice, compareAtBase, useFlag)}% OFF</span>}
            </div>

            <button
              className={`${styles.subscribeBtn} ${(adding || shippingLoading) ? styles.subscribeBtnLoading : ""}`}
              onClick={handleSubscribe}
              disabled={adding || shippingLoading}
            >
              {adding ? "Adding..." : shippingLoading ? "Calculating…" : "Subscribe"}
            </button>

            <button
              className={`${styles.chevronBtn} ${expanded ? styles.chevronRotated : ""}`}
              onClick={() => setExpanded((v) => !v)}
            >
              <ChevronUp size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
