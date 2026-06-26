import type { BundleProduct, NormalizedBundle } from "./use-bundle-data";
import ProductCard from "./ProductCard";
import styles from "./ProductGrid.module.css";

interface Props {
  products: BundleProduct[];
  bundle: NormalizedBundle;
  selectedVariants: Record<string, string>;
  quantities: Record<string, number>;
  totalQty: number;
  onVariantChange: (productId: string, variantId: string) => void;
  onQtyChange: (variantId: string, newQty: number) => void;
  formatPrice: (cents: number) => string;
  variant?: "bundle" | "flash";
}

export default function ProductGrid({
  products, bundle, selectedVariants, quantities, totalQty,
  onVariantChange, onQtyChange, formatPrice,
  variant = "bundle",
}: Props) {
  // For BxGy, sort free ("get") items first
  const sorted = bundle.pricingMode === "bxgy"
    ? [...products].sort((a, b) => {
        if (a.role === "get" && b.role !== "get") return -1;
        if (a.role !== "get" && b.role === "get") return 1;
        return 0;
      })
    : products;

  return (
    <div className={styles.grid}>
      {sorted.map(product => {
        const selectedVid = selectedVariants[product.productId] || product.defaultVariantId;
        const qty = quantities[selectedVid] || 0;
        const maxReached = !!(bundle.maxItems && bundle.maxItems !== Infinity && totalQty >= bundle.maxItems && qty === 0);

        return (
          <ProductCard
            key={product.productId}
            product={product}
            bundle={bundle}
            selectedVariantId={selectedVid}
            qty={qty}
            maxReached={maxReached}
            onVariantChange={(vid) => onVariantChange(product.productId, vid)}
            onQtyChange={(newQty) => {
              const oldVid = selectedVid;
              onQtyChange(oldVid, newQty);
            }}
            formatPrice={formatPrice}
            variant={variant}
          />
        );
      })}
    </div>
  );
}
