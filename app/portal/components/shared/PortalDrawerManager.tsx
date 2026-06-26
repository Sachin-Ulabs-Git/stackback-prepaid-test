import { useState, useCallback } from "react";
import { useDrawer } from "~/portal/context/DrawerContext";
import { addToCart, addToCartFetch, fetchCart, updateCartCountElements, removeExistingEditFromCart, buildEditCartProperties, gidToNumeric, handleWidgetCartAdd } from "~/portal/utils/cart";
import { usePortal } from "~/portal/context/PortalContext";
import { api } from "~/portal/api/client";
import DrawerShell from "./DrawerShell";
import ChooseOptions, { type Selection } from "./ChooseOptions";
import StickyBar from "./PurchaseOptionsWidget/StickyBar";
import { Toast, useToast } from "./Toast";
import EditDeliveryContent from "~/portal/templates/modern/EditDeliveryContent";
import EditSummary from "~/portal/templates/modern/EditSummary";
import CartDrawerContent from "~/portal/templates/modern/CartDrawerContent";
import ProductBrowse from "~/portal/templates/modern/ProductBrowse";
import NewBundleFlow from "~/portal/templates/modern/NewBundleFlow";
import CancelDrawerContent from "~/portal/templates/modern/CancelDrawerContent";
import RescheduleDrawerContent from "~/portal/templates/modern/RescheduleDrawerContent";

// Pick a user-facing success message based on the cart payload's intent.
// Bundles distinguish subscribe vs. one-time via `bundleMode`.
function cartToastMessage(cartData: { intent?: string; bundleMode?: string }): string {
  if (cartData.intent === "subscribe") return "Subscription added to cart";
  if (cartData.intent === "bundle") {
    return cartData.bundleMode === "subscribe"
      ? "Subscription bundle added to cart"
      : "Bundle added to cart";
  }
  return "Added to cart";
}

export default function PortalDrawerManager() {
  const { drawerState, closeDrawer, openDrawer } = useDrawer();
  const { portalConfig, shop } = usePortal();
  const taxesIncluded = shop?.taxesIncluded || false;
  const [selection, setSelection] = useState<Selection | null>(null);
  const [stickyConfig, setStickyConfig] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const { toast, showToast } = useToast();

  // Edit drawer state mirror (for EditSummary in footer)
  const [editStateForSummary, setEditStateForSummary] = useState<any>(null);

  const handleSimpleAddToCart = async () => {
    if (!selection) return;
    setAdding(true);
    const result = await addToCart(selection.variantId, selection.quantity);
    if (result.ok) {
      showToast("Added to cart");
      closeDrawer();
      setSelection(null);
      setStickyConfig(null);
    }
    setAdding(false);
  };

  const handleWidgetAddToCart = async (cartData: any) => {
    setAdding(true);
    const result = await handleWidgetCartAdd({ ...cartData, taxesIncluded });
    if (result.ok) {
      showToast(cartToastMessage(cartData));
      closeDrawer();
      setSelection(null);
      setStickyConfig(null);
    }
    setAdding(false);
  };

  const handleClose = () => {
    closeDrawer();
    setSelection(null);
    setStickyConfig(null);
    setEditStateForSummary(null);
  };

  // ── Edit drawer handlers ──
  const handleEditCheckout = async (es: any, calcResult: any) => {
    if (calcResult?.taxChange) es.taxChange = calcResult.taxChange;
    try {
      const hasEditChanges = es.productSwap || Object.keys(es.bundleSwaps || {}).length > 0
        || (es.additionalProducts || []).length > 0 || (es.removedProducts || []).length > 0;

      if (hasEditChanges) {
        await removeExistingEditFromCart(String(es.subscriptionId), es.deliveryIndex);

        // Send ALL edits + client pricing — server replaces snapshot entirely
        const result = await api.confirmEdit({
          subscriptionId: es.subscriptionId,
          subscriptionType: es.subscriptionType,
          deliveryIndex: es.deliveryIndex,
          productSwap: es.productSwap,
          bundleSwaps: es.bundleSwaps,
          additionalProducts: es.additionalProducts,
          removedProducts: es.removedProducts,
          quantityChanges: es.quantityChanges,
          taxChange: es.taxChange,
          clientTotalCharge: calcResult?.totalCharge,
          clientBreakdown: calcResult?.breakdown,
          clientUseConsolidatedPricing: calcResult?.useConsolidatedPricing,
        });

        if (result?.success !== false && (result?.totalCharge || 0) > 0 && portalConfig.dummyVariantId) {
          const properties = buildEditCartProperties(es, result);
          await addToCart(portalConfig.dummyVariantId, 1, properties);
        }
      }

      handleClose();
    } catch (err) {
      console.error("[PortalDrawerManager] Edit checkout error:", err);
    }
  };

  const handleEditSave = async (es: any, calcResult: any) => {
    if (calcResult?.taxChange) es.taxChange = calcResult.taxChange;
    try {
      const hasEditChanges = es.productSwap || Object.keys(es.bundleSwaps || {}).length > 0
        || (es.additionalProducts || []).length > 0 || (es.removedProducts || []).length > 0;

      if (hasEditChanges) {
        await api.confirmEdit({
          subscriptionId: es.subscriptionId,
          subscriptionType: es.subscriptionType,
          deliveryIndex: es.deliveryIndex,
          productSwap: es.productSwap,
          bundleSwaps: es.bundleSwaps,
          additionalProducts: es.additionalProducts,
          removedProducts: es.removedProducts,
          quantityChanges: es.quantityChanges,
          taxChange: es.taxChange,
          clientTotalCharge: calcResult?.totalCharge,
          clientBreakdown: calcResult?.breakdown,
          clientUseConsolidatedPricing: calcResult?.useConsolidatedPricing,
        });
      }
      handleClose();
    } catch (err) {
      console.error("[PortalDrawerManager] Edit save error:", err);
    }
  };

  const renderFooter = () => {
    if (stickyConfig && stickyConfig.label && stickyConfig.label !== "Add To Cart") {
      return (
        <StickyBar
          config={stickyConfig}
          onCta={() => { if (stickyConfig._handleCta) stickyConfig._handleCta(); }}
        />
      );
    }

    return (
      <div style={{ padding: "12px 20px" }}>
        <button
          onClick={handleSimpleAddToCart}
          disabled={!selection || adding}
          style={{
            width: "100%", padding: "10px",
            backgroundColor: selection ? "#0f172a" : "#e2e8f0",
            color: selection ? "#fff" : "#94a3b8",
            border: "none", borderRadius: "12px",
            fontSize: "14px", fontWeight: 600,
            cursor: selection ? "pointer" : "not-allowed",
          }}
        >
          {adding ? "Adding..." : "Add To Cart"}
        </button>
      </div>
    );
  };

  // Build the drawer JSX based on type; null means "no drawer open" — toast
  // may still be visible in that case, so we render it as a sibling below.
  const drawerContent = (() => {
    if (!drawerState) return null;
    switch (drawerState.type) {
      case "choose_options":
        return (
          <DrawerShell isOpen onClose={handleClose} title="Choose Options" footer={renderFooter()}>
            <ChooseOptions
              handle={drawerState.data.handle}
              onSelectionChanged={setSelection}
              onAddToCart={handleWidgetAddToCart}
              onStickyConfigChange={setStickyConfig}
            />
          </DrawerShell>
        );

      case "edit":
        return (
          <DrawerShell
            isOpen
            onClose={handleClose}
            title={`Edit Delivery #${drawerState.data.deliveryIndex ?? ""}`}
            footer={
              editStateForSummary && (
                <EditSummary
                  editState={editStateForSummary}
                  currency={drawerState.data.currency || "USD"}
                  onCheckout={handleEditCheckout}
                  onSaveChanges={handleEditSave}
                />
              )
            }
          >
            <EditDeliveryContent
              subscription={drawerState.data.subscription}
              deliveryIndex={drawerState.data.deliveryIndex}
              initialTab={drawerState.data.initialTab}
              currency={drawerState.data.currency || "USD"}
              onEditStateChanged={setEditStateForSummary}
            />
          </DrawerShell>
        );

      case "cart":
        return (
          <DrawerShell isOpen onClose={handleClose} title="Your Cart">
            <CartDrawerContent onClose={handleClose} />
          </DrawerShell>
        );

      case "browse_products":
        return (
          <DrawerShell isOpen onClose={handleClose} title="New Subscription">
            <ProductBrowse
              mode={drawerState.data?.mode || "subscription"}
              onProductSelected={(product) => {
                openDrawer("choose_options", { handle: product.handle });
              }}
            />
          </DrawerShell>
        );

      case "new_bundle":
        return (
          <NewBundleFlow
            onClose={handleClose}
            onAddToCart={handleWidgetAddToCart}
            taxesIncluded={taxesIncluded}
            initialBundleCode={drawerState.data?.initialBundleCode}
          />
        );

      case "cancel":
        return (
          <DrawerShell isOpen onClose={handleClose} title="Cancel Subscription">
            <CancelDrawerContent
              subscriptionId={drawerState.data.subscriptionId}
              subscriptionType={drawerState.data.subscriptionType}
              onClose={handleClose}
            />
          </DrawerShell>
        );

      case "reschedule":
        return (
          <DrawerShell isOpen onClose={handleClose} title={`Reschedule Delivery #${drawerState.data.deliveryIndex ?? ""}`}>
            <RescheduleDrawerContent
              subscription={drawerState.data.subscription}
              deliveryIndex={drawerState.data.deliveryIndex}
              currency={drawerState.data.currency || "USD"}
              onClose={handleClose}
            />
          </DrawerShell>
        );

      default:
        return null;
    }
  })();

  return (
    <>
      {drawerContent}
      <Toast message={toast} />
    </>
  );
}
