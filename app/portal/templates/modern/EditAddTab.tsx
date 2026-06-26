import { useState, useRef } from "react";
import { formatPrice } from "~/portal/utils/format";
import { getProducts, searchProducts } from "~/portal/utils/product-store";
import ChooseOptions from "~/portal/components/shared/ChooseOptions";
import ProductPickerCard from "~/portal/components/shared/ProductPickerCard";
import type { EditState } from "./EditDeliveryContent";
import styles from "./EditAddTab.module.css";

interface Props {
  editState: EditState;
  onEditStateChange: (updates: Partial<EditState>) => void;
  currency: string;
}

export default function EditAddTab({ editState, onEditStateChange, currency }: Props) {
  const [view, setView] = useState<"grid" | "configure">("grid");
  const [pendingProduct, setPendingProduct] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [selection, setSelection] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const searchTimerRef = useRef<any>(null);

  const additionalProducts = editState.additionalProducts || [];

  // Fetch products from shared store (cached)
  const fetchProducts = async () => {
    if (products.length > 0 && !searchQuery) return;
    setLoadingProducts(true);
    try {
      const result = await getProducts();
      setProducts(result);
    } catch (err) {
      console.error("[EditAddTab] Failed to load products:", err);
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

  // Select product from grid
  const handleProductSelect = (product: any) => {
    if (!product.availableForSale) return;
    setPendingProduct(product);
    setSelection(null);
    setView("configure");
  };

  // Confirm addition
  const handleAddProduct = () => {
    if (!selection) return;

    const newProduct = {
      variantId: selection.variantId,
      productId: selection.productId,
      title: selection.title,
      price: selection.price,
      quantity: selection.quantity || 1,
      image: selection.image || pendingProduct?.image,
    };

    const existing = [...additionalProducts];
    const dupIdx = existing.findIndex(p => p.variantId === newProduct.variantId);

    if (dupIdx >= 0) {
      existing[dupIdx] = { ...existing[dupIdx], quantity: (existing[dupIdx].quantity || 1) + newProduct.quantity };
      onEditStateChange({ additionalProducts: existing });
    } else {
      onEditStateChange({ additionalProducts: [...existing, newProduct] });
    }

    setPendingProduct(null);
    setSelection(null);
    setView("grid");
  };

  // Remove product
  const handleRemoveProduct = (index: number) => {
    onEditStateChange({ additionalProducts: additionalProducts.filter((_, i) => i !== index) });
  };

  // Back to grid
  const handleBackToGrid = () => {
    setPendingProduct(null);
    setSelection(null);
    setView("grid");
  };

  // Ensure products loaded when grid view renders
  if (view === "grid" && products.length === 0 && !loadingProducts) {
    fetchProducts();
  }

  // ── Grid view ──
  if (view === "grid") {
    return (
      <div>
        {/* Added products list */}
        {additionalProducts.length > 0 && (
          <div className={styles.addedSection}>
            <h4 className={styles.sectionTitle}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" style={{ color: "#10b981" }}>
                <path d="M8 3V13M3 8H13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              Added Products ({additionalProducts.length})
            </h4>
            {additionalProducts.map((p: any, idx: number) => (
              <div key={idx} className={`${styles.addedItem} ${p.isExisting ? styles.addedItemExisting : ""}`}>
                {p.image && <img src={p.image} alt={p.title} className={styles.addedImage} />}
                <div className={styles.addedInfo}>
                  <span className={styles.addedTitle}>{p.title}</span>
                  <span className={styles.addedMeta}>Qty: {p.quantity || 1} &bull; {formatPrice((p.price || 0) * (p.quantity || 1), currency)}</span>
                </div>
                {p.isExisting && <span className={styles.addedPending}>Pending</span>}
                <button className={styles.removeBtn} onClick={() => handleRemoveProduct(idx)}>
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Product picker grid */}
        <h4 className={styles.sectionTitle}>Add Products</h4>
        <p className={styles.sectionHint}>Select products to add to this delivery</p>

        {/* Search input */}
        <input
          type="text"
          className={styles.searchInput}
          placeholder="Search products..."
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
        />

        {loadingProducts || searching ? (
          <div className={styles.loading}>{searching ? "Searching..." : "Loading products..."}</div>
        ) : products.length === 0 ? (
          <div className={styles.noResults}>No products found{searchQuery ? ` for "${searchQuery}"` : ""}</div>
        ) : (
          <div className={styles.pickerGrid}>
            {products.map((product: any) => {
              const isSoldOut = product.availableForSale === false;
              const isAlreadyAdded = additionalProducts.some((p: any) => p.variantId === product.variantId);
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
                  selected={isAlreadyAdded}
                  onClick={() => handleProductSelect(product)}
                />
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── Configure view ──
  if (view === "configure") {
    return (
      <div>
        <button className={styles.backBtn} onClick={handleBackToGrid}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to products
        </button>

        <h4 className={styles.sectionTitle}>Configure Product</h4>
        <p className={styles.sectionHint}>Adding: <strong>{pendingProduct?.title}</strong></p>

        <ChooseOptions
          handle={pendingProduct?.handle}
          showQuantity={true}
          currency={currency}
          onSelectionChanged={setSelection}
        />

        {(() => {
          const isUnavailable = !!selection && !selection.available;
          return (
            <>
              {isUnavailable && (
                <p style={{ fontSize: 12, color: "#ef4444", margin: "8px 0 0" }}>
                  This variant is sold out. Please select a different variant.
                </p>
              )}
              <button
                className={styles.confirmBtn}
                disabled={!selection || isUnavailable}
                onClick={handleAddProduct}
              >
                Add Product
              </button>
            </>
          );
        })()}
      </div>
    );
  }

  return null;
}
