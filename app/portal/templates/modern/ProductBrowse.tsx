import { useState, useMemo } from "react";
import { usePortal } from "~/portal/context/PortalContext";
import ProductPickerCard from "~/portal/components/shared/ProductPickerCard";
import styles from "./ProductBrowse.module.css";

interface Props {
  mode: "subscription" | "bundle" | "all";
  onProductSelected: (product: { handle: string; productId: string; title: string; price: number; image: string | null }) => void;
}

export default function ProductBrowse({ mode, onProductSelected }: Props) {
  const portal = usePortal();
  const products = portal.subscriptionProducts || [];

  const [searchQuery, setSearchQuery] = useState("");

  const filtered = useMemo(() => {
    if (!searchQuery || searchQuery.length < 2) return products;
    const q = searchQuery.toLowerCase();
    return products.filter((p: any) => p.title?.toLowerCase().includes(q));
  }, [products, searchQuery]);

  return (
    <div className={styles.container}>
      <p className={styles.subtitle}>Choose a product to subscribe to</p>

      <div className={styles.searchWrap}>
        <svg className={styles.searchIcon} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" />
          <path d="M21 21l-4.35-4.35" />
        </svg>
        <input
          type="text"
          className={styles.search}
          placeholder="Search products..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {filtered.length === 0 ? (
        <div className={styles.empty}>No products found</div>
      ) : (
        <div className={styles.grid}>
          {filtered.map((product: any) => (
            <ProductPickerCard
              key={product.variantId || product.productId}
              image={product.image || null}
              title={product.title}
              price={product.price}
              currency={product.currency || "USD"}
              onClick={() => onProductSelected({
                handle: product.handle,
                productId: product.productId,
                title: product.title,
                price: product.price,
                image: product.image || null,
              })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
