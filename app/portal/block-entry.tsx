import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import "~/portal/styles/portal.css";
import WelcomeBanner from "~/portal/templates/modern/WelcomeBanner";
import { handleWidgetCartAdd } from "~/portal/utils/cart";
import { getProductDetail } from "~/portal/utils/product-store";
import { prunePurchaseOptionsToScope } from "~/portal/utils/widget-utils";
import PurchaseOptionsWidget, { type CartData } from "~/portal/components/shared/PurchaseOptionsWidget";
import { Toast, useToast } from "~/portal/components/shared/Toast";

function cartToastMessage(cartData: { intent?: string; bundleMode?: string }): string {
  if (cartData.intent === "subscribe") return "Subscription added to cart";
  if (cartData.intent === "bundle") {
    return cartData.bundleMode === "subscribe" ? "Subscription bundle added to cart" : "Bundle added to cart";
  }
  return "Added to cart";
}

// ── Welcome Banner Block ──
const bannerEl = document.getElementById("portal-welcome-banner-block");
if (bannerEl) {
  createRoot(bannerEl).render(
    <WelcomeBanner
      customerName={bannerEl.dataset.customerName || "Customer"}
      email={bannerEl.dataset.customerEmail || ""}
      subscriptionCount={parseInt(bannerEl.dataset.subscriptionCount || "0")}
    />
  );
}

// A resolved widget for this PDP + category (from /api/widget-config?handle=&category=).
interface WidgetScope { subscriptions: boolean; bundle_types: "all" | string[]; onetime: boolean }
interface ResolvedWidget {
  widgetId: number;
  templateKey: string;
  category: string;
  settings: any; // { widget_settings: { theme, direct_checkout, ... } }
  appliesTo?: WidgetScope;
  activatedEntities?: { subscribeCodes: number[]; bundleCodes: number[] };
}

// ── Renders one widget instance: scoped + activated-entity-filtered options, own toast ──
function PurchaseOptionsRenderer({
  settings, appliesTo, activatedEntities, purchaseOptions, product, currentVariantId, productPrice, currency, moneyFormat, taxesIncluded = false,
}: {
  settings: any; appliesTo?: WidgetScope; activatedEntities?: { subscribeCodes: number[]; bundleCodes: number[] };
  purchaseOptions: Record<string, any>; product: any; currentVariantId: string;
  productPrice: number; currency: string; moneyFormat: string; taxesIncluded?: boolean;
}) {
  const scopedOptions = prunePurchaseOptionsToScope(purchaseOptions, appliesTo, activatedEntities);
  const forceOneTime = !!appliesTo?.onetime && !appliesTo?.subscriptions
    && Array.isArray(appliesTo?.bundle_types) && (appliesTo.bundle_types as string[]).length === 0;
  const ws = settings?.widget_settings || {};
  const theme = ws.theme;
  const directCheckout = !!ws.direct_checkout;
  const useCompareAtForLabel = !!ws.use_compare_at_price_for_discount_label;
  const defaultIntent = ws.default_intent || "auto";
  const hideOnetimeOption = !!ws.hide_onetime_option;
  const hideIntentSelector = !!ws.hide_intent_selector;
  const bundleSelectorTabs = !!ws.bundle_selector_tabs;
  const promoLine = (ws.promo_line || "").trim();
  const { toast, showToast } = useToast();

  const handleAddToCart = async (cartData: CartData) => {
    const result = await handleWidgetCartAdd({ ...cartData, directCheckout, customCheckoutMode: true });
    if (result.ok && !directCheckout) showToast(cartToastMessage(cartData));
  };

  const currentVariant = product?.variants?.find((v: any) => String(v.id) === String(currentVariantId));
  const currentPrice = currentVariant?.price ?? productPrice;
  const currentCompareAt = currentVariant?.compare_at_price ?? null;

  return (
    <div style={{ position: "relative" }}>
      <PurchaseOptionsWidget
        purchaseOptions={scopedOptions}
        selectedVariantId={currentVariantId}
        productPrice={currentPrice}
        compareAtPrice={currentCompareAt}
        useCompareAtPriceForDiscountLabel={useCompareAtForLabel}
        currency={currency}
        moneyFormat={moneyFormat}
        mode="block"
        productTitle={product?.title}
        productImage={product?.image || product?.featured_image}
        variantTitle={currentVariant?.title || ""}
        taxesIncluded={taxesIncluded}
        variantAvailable={currentVariant?.available !== false}
        theme={theme}
        forceOneTime={forceOneTime}
        defaultIntent={defaultIntent}
        hideOnetimeOption={hideOnetimeOption}
        hideIntentSelector={hideIntentSelector}
        bundleSelectorTabs={bundleSelectorTabs}
        promoLine={promoLine}
        onAddToCart={handleAddToCart}
      />
      <Toast message={toast} variant="contained" />
    </div>
  );
}

// ── A category's block on the PDP ──
function WidgetBlock({ category = "master", handle, variantId, productPrice, currency, moneyFormat, taxesIncluded = false }: {
  category?: string; handle: string; variantId: string; productPrice: number; currency: string; moneyFormat: string; taxesIncluded?: boolean;
}) {
  const [purchaseOptions, setPurchaseOptions] = useState<Record<string, any>>({});
  const [product, setProduct] = useState<any>(null);
  const [currentVariantId, setCurrentVariantId] = useState(variantId);
  const [widgets, setWidgets] = useState<ResolvedWidget[]>([]);

  useEffect(() => {
    getProductDetail(handle)
      .then((data: any) => {
        setPurchaseOptions(data.purchaseOptions || {});
        setProduct(data.product || data);
      })
      .catch(() => {});
  }, [handle]);

  // Resolve the active widget for this PDP + category (explicit-only — empty if none covers it).
  useEffect(() => {
    fetch(`/apps/stackback-portal/api/widget-config?handle=${encodeURIComponent(handle)}&category=${encodeURIComponent(category)}`)
      .then(r => r.json())
      .then(data => { if (Array.isArray(data.widgets)) setWidgets(data.widgets); })
      .catch(() => {});
  }, [handle, category]);

  // Variant change detection — mirrors purchase-options-widget-v2.js detectVariantChange()
  useEffect(() => {
    let lastUrlParam = new URLSearchParams(window.location.search).get("variant");
    const onNewVariant = (newId: string) => { if (newId && newId !== currentVariantId) setCurrentVariantId(newId); };

    const selectors = document.querySelectorAll('input[name="id"], select[name="id"], [data-variant-id], [data-selected-variant]');
    const domHandler = (e: Event) => {
      const target = e.target as HTMLInputElement;
      if (target.name !== "id" && !(target as any).dataset?.variantId && !(target as any).dataset?.selectedVariant) return;
      const newId = target.value || (target as any).dataset?.variantId;
      if (newId) onNewVariant(String(parseInt(newId)));
    };
    selectors.forEach(el => el.addEventListener("change", domHandler));

    const customEvents = ["variant:change", "variant:update", "variant:selected", "variantChange"];
    const eventHandler = ((e: CustomEvent) => {
      if (!e.detail) return;
      const newId = e.detail.variant?.id || e.detail.variantId || e.detail.id || (typeof e.detail === "number" ? e.detail : null);
      if (newId) onNewVariant(String(newId));
    }) as EventListener;
    customEvents.forEach(evt => document.addEventListener(evt, eventHandler));

    const checkUrl = () => {
      const current = new URLSearchParams(window.location.search).get("variant");
      if (current && current !== lastUrlParam) { lastUrlParam = current; onNewVariant(current); }
    };
    window.addEventListener("popstate", checkUrl);
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function(...args: any) { origPush.apply(this, args); checkUrl(); };
    history.replaceState = function(...args: any) { origReplace.apply(this, args); checkUrl(); };

    return () => {
      selectors.forEach(el => el.removeEventListener("change", domHandler));
      customEvents.forEach(evt => document.removeEventListener(evt, eventHandler));
      window.removeEventListener("popstate", checkUrl);
      history.pushState = origPush;
      history.replaceState = origReplace;
    };
  }, [currentVariantId]);

  // Explicit-only: render nothing unless resolution returned a covering widget + the product has options.
  if (widgets.length === 0) return null;
  if (Object.keys(purchaseOptions).length === 0) return null;

  return (
    <>
      {widgets.map((w, i) => (
        <PurchaseOptionsRenderer
          key={w.widgetId ?? i}
          settings={w.settings}
          appliesTo={w.appliesTo}
          activatedEntities={w.activatedEntities}
          purchaseOptions={purchaseOptions}
          product={product}
          currentVariantId={currentVariantId}
          productPrice={productPrice}
          currency={currency}
          moneyFormat={moneyFormat}
          taxesIncluded={taxesIncluded}
        />
      ))}
    </>
  );
}

// One theme block per category mounts a [data-sb-widget] element. Mount every present block.
document.querySelectorAll<HTMLElement>("[data-sb-widget]").forEach((el) => {
  // Shopify's "HTML with currency" money_format wraps the amount in <span class="money">…</span>.
  // We render prices ourselves; strip tags so the wrapper isn't text-escaped downstream.
  const rawMoneyFormat = el.dataset.moneyFormat || "${{amount}}";
  const moneyFormat = rawMoneyFormat.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
  createRoot(el).render(
    <WidgetBlock
      category={el.dataset.category || "master"}
      handle={el.dataset.productHandle || ""}
      variantId={el.dataset.variantId || ""}
      productPrice={parseFloat(el.dataset.productPrice || "0")}
      currency={el.dataset.currency || "USD"}
      moneyFormat={moneyFormat}
      taxesIncluded={el.dataset.taxesIncluded === "true"}
    />
  );
});
