import { useState, useEffect, useRef } from "react";
import { api } from "~/portal/api/client";
import { formatPrice } from "~/portal/utils/format";
import { usePortal } from "../../context/PortalContext";
import type { EditState } from "./EditDeliveryContent";
import { buildProductsForShipping as buildProductsForShippingFn } from "../../../utils/edit-context";
import styles from "./EditSummary.module.css";

interface Props {
  editState: EditState;
  currency: string;
  onCheckout: (editState: EditState, calcResult: any) => void;
  onSaveChanges: (editState: EditState, calcResult: any) => void;
}

export default function EditSummary({ editState, currency, onCheckout, onSaveChanges }: Props) {
  const { shop } = usePortal();
  const taxesIncluded = shop?.taxesIncluded ?? false;

  const [ctaPhase, setCtaPhase] = useState<"review" | "confirm">("review");
  const [isExpanded, setIsExpanded] = useState(false);
  const [calcResult, setCalcResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [taxChange, setTaxChange] = useState<any>(null);
  const fetchHashRef = useRef("");
  const requestIdRef = useRef(0);
  const pendingSeeded = useRef(false);

  // ── Change detection (only NEW changes, not isExisting) ──
  const hasProductSwap = !!editState.productSwap && !editState.productSwap.isExisting;
  const bundleSwapCount = Object.keys(editState.bundleSwaps || {}).filter(k => !editState.bundleSwaps[k]?.isExisting).length;
  const addCount = (editState.additionalProducts || []).filter((p: any) => !p.isExisting).length;
  const changeCount = (hasProductSwap ? 1 : 0) + bundleSwapCount + addCount;
  const hasNewChanges = changeCount > 0;

  const hasPendingContent = !hasNewChanges && (
    !!editState.productSwap || Object.keys(editState.bundleSwaps || {}).length > 0
    || (editState.additionalProducts || []).length > 0 || !!editState.calculatedResult
  );

  const hasAnyContent = hasNewChanges || !!editState.productSwap || Object.keys(editState.bundleSwaps || {}).length > 0
    || (editState.additionalProducts || []).length > 0 || !!editState.calculatedResult;

  // ── Seed state from pending edit data (runs once when DB data loads) ──
  useEffect(() => {
    if (pendingSeeded.current || !editState.calculatedResult) return;
    const allExisting = (!editState.productSwap || editState.productSwap.isExisting)
      && Object.values(editState.bundleSwaps || {}).every((s: any) => s.isExisting)
      && (editState.additionalProducts || []).every((p: any) => p.isExisting);
    if (!allExisting) return;

    pendingSeeded.current = true;
    setCalcResult(editState.calculatedResult);
    setIsExpanded(true);
    setCtaPhase("confirm");

    if (editState.taxChange) {
      setTaxChange(editState.taxChange);
    }
  }, [editState.calculatedResult]);

  const buildHash = () => JSON.stringify({
    sid: editState.subscriptionId, di: editState.deliveryIndex,
    ps: editState.productSwap?.newVariantId || null,
    bs: Object.keys(editState.bundleSwaps || {}).map(k => k + ":" + (editState.bundleSwaps[k]?.newVariantId || "")),
    ap: (editState.additionalProducts || []).map((p: any) => p.variantId + ":" + (p.quantity || 1)),
    tx: taxChange ? `${taxChange.originalAmount}:${taxChange.newAmount}` : null,
  });

  // ── Reset to review when user makes new changes on top of pending edits ──
  useEffect(() => {
    if (hasNewChanges && pendingSeeded.current) {
      setCtaPhase("review");
      setTaxChange(null);
    }
  }, [hasNewChanges]);

  // ── Debounced calculate-edit-price API call ──
  useEffect(() => {
    const hasAnyEdits = !!editState.productSwap || Object.keys(editState.bundleSwaps || {}).length > 0
      || (editState.additionalProducts || []).length > 0;
    if (!hasAnyEdits) { setCalcResult(null); return; }

    const hash = buildHash();
    if (hash === fetchHashRef.current) return;

    requestIdRef.current++;
    const currentRequestId = requestIdRef.current;

    const timeout = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await api.calculateEditPrice({
          subscriptionId: editState.subscriptionId,
          subscriptionType: editState.subscriptionType,
          deliveryIndex: editState.deliveryIndex,
          productSwap: editState.productSwap,
          bundleSwaps: Object.keys(editState.bundleSwaps || {}).length > 0 ? editState.bundleSwaps : null,
          additionalProducts: (editState.additionalProducts || []).map((p: any) => ({
            variantId: p.variantId, productId: p.productId, title: p.title || p.newTitle, price: p.price || p.newPrice, quantity: p.quantity || 1,
          })),
          taxChange: taxChange || undefined,
        });

        if (currentRequestId !== requestIdRef.current) return;
        fetchHashRef.current = hash;
        setCalcResult(data);
      } catch (err) {
        if (currentRequestId !== requestIdRef.current) return;
        console.error("[EditSummary] calculate-edit-price error:", err);
      }
      setLoading(false);
    }, 150);

    return () => clearTimeout(timeout);
  }, [editState.productSwap, editState.bundleSwaps, editState.additionalProducts, taxChange]);

  const getProductsForShipping = () => {
    return buildProductsForShippingFn(
      editState.timelineEntry?.products || [],
      editState,
      editState.subscriptionType === "bundle"
    );
  };

  // ── Review click → for tax-exclusive stores, recompute tax via draft order; otherwise jump to confirm ──
  const handleReview = async () => {
    setIsExpanded(true);

    if (taxesIncluded) {
      setCtaPhase("confirm");
      return;
    }

    const products = getProductsForShipping();
    if (products.length === 0) { setCtaPhase("confirm"); return; }

    setReviewing(true);
    try {
      const data = await api.calculateEditShipping({
        subscriptionId: editState.subscriptionId,
        subscriptionType: editState.subscriptionType,
        deliveryIndex: editState.deliveryIndex,
        products,
      });

      if (data.success && data.taxDifference && data.taxDifference !== 0) {
        setTaxChange({
          originalAmount: data.originalTaxAmount || 0,
          newAmount: data.newTaxAmount || 0,
        });
      } else {
        setTaxChange(null);
      }
    } catch (err) {
      console.error("[EditSummary] tax recompute error:", err);
    } finally {
      setReviewing(false);
      setCtaPhase("confirm");
    }
  };

  const handleCta = async () => {
    if (ctaPhase === "review") { handleReview(); return; }

    if (ctaPhase === "confirm") {
      setProcessing(true);
      const totalCharge = calcResult?.totalCharge || 0;
      if (totalCharge > 0) {
        await onCheckout(editState, { ...calcResult, taxChange });
      } else {
        await onSaveChanges(editState, { ...calcResult, taxChange });
      }
      setProcessing(false);
    }
  };

  const totalCharge = calcResult?.totalCharge || 0;
  const totalBeforeShipping = (calcResult?.swapPriceDifference || 0) + (calcResult?.bundleSwapsTotalDifference || 0) + (calcResult?.additionalProductsTotal || 0);
  const displayAmount = ctaPhase === "confirm" ? totalCharge : totalBeforeShipping;

  let ctaLabel = "Make Changes to Edit";
  let ctaDisabled = true;
  let ctaStyle = styles.ctaDisabled;

  if (!hasNewChanges && !hasPendingContent) {
    // disabled
  } else if (ctaPhase === "review") {
    ctaLabel = reviewing
      ? "Calculating..."
      : hasNewChanges ? `Review Changes (${changeCount})` : "Review Pending Changes";
    ctaDisabled = loading || reviewing;
    ctaStyle = styles.ctaDark;
  } else if (ctaPhase === "confirm") {
    if (totalCharge > 0) {
      ctaLabel = `Add to Cart · ${formatPrice(totalCharge, currency)}`;
      ctaStyle = styles.ctaDark;
    } else {
      ctaLabel = "Save Changes";
      ctaStyle = styles.ctaEmerald;
    }
    ctaDisabled = processing;
  }

  const chips: { label: string; color: string }[] = [];
  if (hasProductSwap || bundleSwapCount > 0) {
    const count = (hasProductSwap ? 1 : 0) + bundleSwapCount;
    chips.push({ label: count > 1 ? `${count} Swaps` : "Swap", color: styles.chipBlue });
  }
  if (addCount > 0) {
    chips.push({ label: addCount > 1 ? `${addCount} Added` : "Added", color: styles.chipEmerald });
  }

  return (
    <div className={styles.container}>
      <button className={styles.toggle} onClick={() => hasAnyContent && setIsExpanded(v => !v)} disabled={!hasAnyContent}>
        <div className={styles.toggleLeft}>
          {hasNewChanges ? (
            <>
              <span className={styles.countBadge}>{changeCount}</span>
              <span className={styles.changesText}>change{changeCount !== 1 ? "s" : ""}</span>
              <div className={styles.chips}>
                {chips.map((c, i) => <span key={i} className={`${styles.chip} ${c.color}`}>{c.label}</span>)}
              </div>
            </>
          ) : hasAnyContent ? (
            <span className={styles.noChanges}>Pending changes</span>
          ) : (
            <span className={styles.noChanges}>No changes yet</span>
          )}
        </div>
        <div className={styles.toggleRight}>
          {loading && <span className={styles.spinner} />}
          {!loading && hasAnyContent && calcResult && (
            <span className={displayAmount > 0 ? styles.amountPositive : displayAmount < 0 ? styles.amountNegative : styles.amountNeutral}>
              {formatPrice(Math.abs(displayAmount), currency)}
            </span>
          )}
          <span className={styles.chevron}>{isExpanded ? "▲" : "▼"}</span>
        </div>
      </button>

      {isExpanded && hasAnyContent && (
        <div className={styles.breakdown}>
          <div className={styles.breakdownRow}>
            <span className={styles.breakdownLabel}>Delivery #{editState.deliveryIndex} · Original</span>
            <span className={styles.breakdownValue}>{formatPrice(parseFloat(editState.timelineEntry?.totalAmount) || 0, currency)}</span>
          </div>

          {editState.productSwap && (
            <div className={`${styles.breakdownRow} ${styles.breakdownBorder}`}>
              <span className={styles.breakdownLabel}>
                <span className={styles.iconSwap}>↔</span> {editState.productSwap.originalTitle} → {editState.productSwap.newTitle}
                {editState.productSwap.isExisting && <span className={styles.existingTag}>pending</span>}
              </span>
              <span className={editState.productSwap.priceDifference >= 0 ? styles.amountPositive : styles.amountNegative}>
                {editState.productSwap.priceDifference >= 0 ? "+" : ""}{formatPrice(Math.abs(editState.productSwap.priceDifference), currency)}
              </span>
            </div>
          )}

          {Object.entries(editState.bundleSwaps || {}).map(([idx, swap]: [string, any]) => (
            <div key={idx} className={`${styles.breakdownRow} ${styles.breakdownBorder}`}>
              <span className={styles.breakdownLabel}>
                <span className={styles.iconSwap}>↔</span> {swap.originalTitle} → {swap.newTitle}
                {swap.isExisting && <span className={styles.existingTag}>pending</span>}
              </span>
              <span className={swap.priceDifference >= 0 ? styles.amountPositive : styles.amountNegative}>
                {swap.priceDifference >= 0 ? "+" : ""}{formatPrice(Math.abs(swap.priceDifference), currency)}
              </span>
            </div>
          ))}

          {(editState.additionalProducts || []).map((p: any, i: number) => (
            <div key={i} className={`${styles.breakdownRow} ${styles.breakdownBorder}`}>
              <span className={styles.breakdownLabel}>
                <span className={styles.iconAdd}>+</span> {p.title || p.newTitle} ×{p.quantity || 1}
                {p.isExisting && <span className={styles.existingTag}>pending</span>}
              </span>
              <span className={styles.amountPositive}>+{formatPrice((p.price || p.newPrice) * (p.quantity || 1), currency)}</span>
            </div>
          ))}

          {/* Tax delta — tax-exclusive stores only, shown once recomputed */}
          {ctaPhase === "confirm" && !taxesIncluded && calcResult && (calcResult.taxDifference || 0) !== 0 && (
            <div className={styles.deltaSection}>
              <div className={styles.deltaRow}>
                <span className={styles.deltaLabel}>
                  <span className={styles.deltaIcon}>%</span> Tax
                </span>
                <span className={(calcResult.taxDifference || 0) > 0 ? styles.amountPositive : styles.amountNegative}>
                  {(calcResult.taxDifference || 0) >= 0 ? "+" : ""}{formatPrice(Math.abs(calcResult.taxDifference || 0), currency)}
                </span>
              </div>
            </div>
          )}

          {ctaPhase === "confirm" && calcResult && (
            <div className={styles.totalRow}>
              <span className={styles.totalLabel}>{totalCharge >= 0 ? "Total Due" : "Credit Applied"}</span>
              <span className={totalCharge > 0 ? styles.totalPositive : totalCharge < 0 ? styles.totalNegative : styles.totalNeutral}>
                {formatPrice(Math.abs(totalCharge), currency)}
              </span>
            </div>
          )}
        </div>
      )}

      <div className={styles.ctaRow}>
        <button className={`${styles.cta} ${ctaStyle}`} disabled={ctaDisabled} onClick={handleCta}>
          {(processing || reviewing) && <span className={styles.spinner} />}
          {ctaLabel}
        </button>
      </div>
    </div>
  );
}
