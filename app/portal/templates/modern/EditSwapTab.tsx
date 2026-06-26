import { useState, useEffect, useRef } from "react";
import { formatPrice } from "~/portal/utils/format";
import { getProducts, searchProducts } from "~/portal/utils/product-store";
import ChooseOptions from "~/portal/components/shared/ChooseOptions";
import ProductPickerCard from "~/portal/components/shared/ProductPickerCard";
import DetailProductCard from "./DetailProductCard";
import type { EditState } from "./EditDeliveryContent";
import styles from "./EditSwapTab.module.css";

interface Props {
  timelineEntry: any;
  subscriptionType: "subscription" | "bundle";
  editState: EditState;
  onEditStateChange: (updates: Partial<EditState>) => void;
  currency: string;
}

export default function EditSwapTab({ timelineEntry, subscriptionType, editState, onEditStateChange, currency }: Props) {
  const [view, setView] = useState<"products" | "select" | "configure">("products");
  const [swappingIndex, setSwappingIndex] = useState<number | null>(null);
  const [pendingProduct, setPendingProduct] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [selection, setSelection] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const searchTimerRef = useRef<any>(null);

  const timelineProducts = timelineEntry?.products || [];
  const isBundle = subscriptionType === "bundle";

  // Get swap for a given product index (bundles keyed by variantId)
  const getSwap = (index: number) => {
    if (isBundle) {
      const product = timelineProducts[index];
      return editState.bundleSwaps[product?.variantId] || null;
    }
    return index === 0 ? editState.productSwap : null;
  };

  // Fetch products from shared store (cached)
  const fetchProducts = async () => {
    if (products.length > 0 && !searchQuery) return;
    setLoadingProducts(true);
    try {
      const result = await getProducts();
      setProducts(result);
    } catch (err) {
      console.error("[EditSwapTab] Failed to load products:", err);
    }
    setLoadingProducts(false);
  };

  // Search handler (debounced 300ms)
  const handleSearchChange = (query: string) => {
    setSearchQuery(query);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);

    if (!query || query.length < 2) {
      setSearching(false);
      getProducts().then(result => setProducts(result));
      return;
    }

    setSearching(true);
    searchTimerRef.current = setTimeout(async () => {
      try {
        const results = await searchProducts(query);
        setProducts(results);
      } catch {}
      setSearching(false);
    }, 300);
  };

  // Start swap for a product at index
  const handleStartSwap = (index: number) => {
    setSwappingIndex(index);
    setSearchQuery("");
    fetchProducts();
    setView("select");
  };

  // Select a product from the grid
  const handleProductSelect = (product: any) => {
    if (!product.availableForSale) return;
    setPendingProduct(product);
    setSelection(null);
    setView("configure");
  };

  // Confirm swap with selected variant
  const handleConfirmSwap = () => {
    if (swappingIndex === null || !selection) return;

    const originalProduct = timelineProducts[swappingIndex];
    const swapData = {
      originalVariantId: originalProduct.variantId,
      originalProductId: originalProduct.productId,
      originalTitle: originalProduct.productTitle,
      originalPrice: parseFloat(originalProduct.price) || 0,
      quantity: originalProduct.quantity || 1,
      newVariantId: selection.variantId,
      newProductId: selection.productId,
      newTitle: selection.title,
      newVariantTitle: selection.variant || "",
      newPrice: selection.price,
      newImage: selection.image || pendingProduct?.image,
      priceDifference: selection.price - (parseFloat(originalProduct.price) || 0),
      productIndex: swappingIndex,
    };

    if (isBundle) {
      onEditStateChange({ bundleSwaps: { ...editState.bundleSwaps, [originalProduct.variantId]: swapData } });
    } else {
      onEditStateChange({ productSwap: swapData });
    }

    setSwappingIndex(null);
    setPendingProduct(null);
    setSelection(null);
    setView("products");
  };

  // Remove swap
  const handleRemoveSwap = (index: number) => {
    if (isBundle) {
      const product = timelineProducts[index];
      const next = { ...editState.bundleSwaps };
      delete next[product?.variantId];
      onEditStateChange({ bundleSwaps: next });
    } else {
      onEditStateChange({ productSwap: null });
    }
  };

  // Back navigation
  const handleBackToProducts = () => {
    setSwappingIndex(null);
    setPendingProduct(null);
    setSelection(null);
    setView("products");
  };

  const handleBackToSelect = () => {
    setPendingProduct(null);
    setSelection(null);
    setView("select");
  };

  // ── VIEW 1: Products list ──
  if (view === "products") {
    return (
      <div>
        <h4 className={styles.sectionTitle}>{isBundle ? "Bundle Products" : "Current Product"}</h4>
        <p className={styles.sectionHint}>Select a product to swap it with another</p>

        {timelineProducts.map((product: any, idx: number) => {
          const swap = getSwap(idx);
          const hasSwap = !!swap;

          return (
            <div key={idx} className={`${styles.productItem} ${hasSwap ? styles.productItemSwapped : ""}`}>
              <div className={styles.productRow}>
                <div className={styles.productInfo}>
                  <DetailProductCard
                    title={product.productTitle || "Product"}
                    image={product.productImage || null}
                    variant=""
                    qty={product.quantity || 1}
                    originalPrice={parseFloat(product.originalPrice) || 0}
                    price={parseFloat(product.price) || 0}
                    currency={currency}
                  />
                </div>
                <button
                  className={`${styles.swapBtn} ${hasSwap ? styles.swapBtnSwapped : styles.swapBtnDefault}`}
                  onClick={() => handleStartSwap(idx)}
                >
                  {hasSwap ? "Change" : "Swap"}
                </button>
              </div>

              {hasSwap && (
                <div className={styles.swapIndicator}>
                  {swap.isExisting && <span className={styles.pendingTag}>Pending</span>}
                  <span className={styles.swapArrow}>
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                      <path d="M3 8H13M13 8L9 4M13 8L9 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <div className={styles.swapNewInfo}>
                    <span className={styles.swapNewTitle}>{swap.newTitle}</span>
                    {swap.newVariantTitle && swap.newVariantTitle !== "Default Title" && (
                      <span className={styles.swapNewVariant}>{swap.newVariantTitle}</span>
                    )}
                  </div>
                  <span className={styles.swapNewPrice}>{formatPrice(swap.newPrice, currency)}</span>
                  <button className={styles.swapRemoveBtn} onClick={() => handleRemoveSwap(idx)}>
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 2L10 10M10 2L2 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  // ── VIEW 2: Product picker ──
  if (view === "select") {
    const originalProduct = swappingIndex !== null ? timelineProducts[swappingIndex] : null;

    return (
      <div>
        <button className={styles.backBtn} onClick={handleBackToProducts}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to products
        </button>

        <h4 className={styles.sectionTitle}>Select Replacement</h4>
        {originalProduct && (
          <p className={styles.sectionHint}>Swapping: <strong>{originalProduct.productTitle}</strong></p>
        )}

        {/* Search input */}
        <input
          type="text"
          className={styles.searchInput}
          placeholder="Search products..."
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
          autoFocus
        />

        {loadingProducts || searching ? (
          <div className={styles.loading}>{searching ? "Searching..." : "Loading products..."}</div>
        ) : products.length === 0 ? (
          <div className={styles.noResults}>No products found{searchQuery ? ` for "${searchQuery}"` : ""}</div>
        ) : (
          <div className={styles.pickerGrid}>
            {products.map((product: any) => {
              const isSoldOut = product.availableForSale === false;
              const minPrice = originalProduct ? parseFloat(originalProduct.price) || 0 : 0;
              const isPriceBlocked = minPrice > 0 && product.price < minPrice;
              const isDisabled = isSoldOut || isPriceBlocked;
              const discountPercent = product.compareAtPrice && product.compareAtPrice > product.price
                ? Math.round((1 - product.price / product.compareAtPrice) * 100) : 0;

              return (
                <ProductPickerCard
                  key={product.variantId || product.productId}
                  image={product.image}
                  title={product.title}
                  price={product.price}
                  currency={currency}
                  compareAtPrice={product.compareAtPrice}
                  discountPercent={discountPercent}
                  soldOut={isSoldOut}
                  unavailableLabel={isPriceBlocked ? "Unavailable for swap" : undefined}
                  disabled={isDisabled}
                  onClick={() => handleProductSelect(product)}
                />
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── VIEW 3: Configure variant ──
  if (view === "configure") {
    const originalProduct = swappingIndex !== null ? timelineProducts[swappingIndex] : null;

    return (
      <div>
        <button className={styles.backBtn} onClick={handleBackToSelect}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to product selection
        </button>

        <h4 className={styles.sectionTitle}>Configure Replacement</h4>
        {originalProduct && (
          <p className={styles.sectionHint}>Swapping: <strong>{originalProduct.productTitle}</strong></p>
        )}

        <ChooseOptions
          handle={pendingProduct?.handle}
          originalProduct={originalProduct ? { title: originalProduct.productTitle, price: parseFloat(originalProduct.price) || 0 } : null}
          showQuantity={false}
          currency={currency}
          onSelectionChanged={setSelection}
        />

        {(() => {
          const minPrice = originalProduct ? parseFloat(originalProduct.price) || 0 : 0;
          const isVariantTooLow = !!selection && minPrice > 0 && selection.price < minPrice;
          const isUnavailable = !!selection && !selection.available;
          return (
            <>
              {isVariantTooLow && (
                <p style={{ fontSize: 12, color: "#ef4444", margin: "8px 0 0" }}>
                  This variant is priced lower than the original product. Please select a different variant.
                </p>
              )}
              {isUnavailable && (
                <p style={{ fontSize: 12, color: "#ef4444", margin: "8px 0 0" }}>
                  This variant is sold out. Please select a different variant.
                </p>
              )}
              <button
                className={styles.confirmBtn}
                disabled={!selection || isVariantTooLow || isUnavailable}
                onClick={handleConfirmSwap}
              >
                Confirm Swap
              </button>
            </>
          );
        })()}
      </div>
    );
  }

  return null;
}
