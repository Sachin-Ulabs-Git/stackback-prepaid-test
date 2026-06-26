import { useState, useEffect } from "react";
import { getProductDetail } from "~/portal/utils/product-store";
import { useWidgetConfig, usePortal } from "~/portal/context/PortalContext";
import ProductHeader from "./ProductHeader";
import VariantSelector from "./VariantSelector";
import QuantityStepper from "./QuantityStepper";
import ReplacingInfo from "./ReplacingInfo";
import PurchaseOptionsWidget from "./PurchaseOptionsWidget";
import styles from "./ChooseOptions.module.css";

interface Variant {
  id: string;
  title: string;
  price: number;
  compareAtPrice?: number | null;
  compare_at_price?: number | null;
  availableForSale?: boolean;
  available?: boolean;
  [key: string]: any;
}

interface ProductOption {
  name: string;
  values: string[];
}

interface ProductData {
  id: string;
  title: string;
  handle: string;
  image: string | null;
  price: number;
  compareAtPrice?: number | null;
  compare_at_price?: number | null;
  currency: string;
  options: ProductOption[];
  variants: Variant[];
}

export interface Selection {
  variantId: string;
  productId: string;
  quantity: number;
  price: number;
  title: string;
  variant: string;
  image: string | null;
  available: boolean;
}

interface Props {
  handle?: string;
  product?: ProductData;
  originalProduct?: { title: string; price: number } | null;
  showQuantity?: boolean;
  currency?: string;
  onSelectionChanged?: (selection: Selection) => void;
  onAddToCart?: (cartData: any) => void;
  onStickyConfigChange?: (config: any) => void;
}

export default function ChooseOptions({
  handle, product: productProp, originalProduct,
  showQuantity = true, currency = "INR",
  onSelectionChanged, onAddToCart, onStickyConfigChange,
}: Props) {
  const widgetConfig = useWidgetConfig();
  const portal = usePortal();
  const [product, setProduct] = useState<ProductData | null>(productProp || null);
  const [purchaseOptions, setPurchaseOptions] = useState<Record<string, any>>({});
  const [moneyFormat, setMoneyFormat] = useState("${{amount}}");
  const [loading, setLoading] = useState(!productProp && !!handle);
  const [error, setError] = useState<string | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [selectedVariant, setSelectedVariant] = useState<Variant | null>(null);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (productProp) {
      setProduct(productProp);
      setLoading(false);
      return;
    }
    if (!handle) return;

    setLoading(true);
    setError(null);
    getProductDetail(handle)
      .then((data: any) => {
        setProduct(data.product || data);
        setPurchaseOptions(data.purchaseOptions || {});
        if (data.product?.moneyFormat) setMoneyFormat(data.product.moneyFormat);
      })
      .catch((err: any) => setError(err.message))
      .finally(() => setLoading(false));
  }, [handle, productProp]);

  useEffect(() => {
    if (!product?.variants?.length) return;
    const firstVariant = product.variants[0];
    setSelectedVariant(firstVariant);

    const initial: Record<string, string> = {};
    product.options?.forEach((opt, i) => {
      initial[opt.name] = firstVariant[`option${i + 1}`] || opt.values[0];
    });
    setSelectedOptions(initial);
    setQuantity(1);
  }, [product]);

  useEffect(() => {
    if (!product || !selectedVariant) return;
    onSelectionChanged?.({
      variantId: String(selectedVariant.id),
      productId: product.id,
      quantity,
      price: selectedVariant.price,
      title: `${product.title}${selectedVariant.title !== "Default Title" ? ` - ${selectedVariant.title}` : ""}`,
      variant: selectedVariant.title,
      image: product.image,
      available: selectedVariant.available !== false && selectedVariant.availableForSale !== false,
    });
  }, [selectedVariant, quantity]);

  const handleOptionChange = (optName: string, value: string) => {
    const newOpts = { ...selectedOptions, [optName]: value };
    setSelectedOptions(newOpts);

    const match = product?.variants.find(v =>
      product.options.every((opt, i) => v[`option${i + 1}`] === newOpts[opt.name])
    );
    if (match) setSelectedVariant(match);
  };

  if (loading) return <div className={styles.loading}>Loading product...</div>;
  if (error) return <div className={styles.error}>Error: {error}</div>;
  if (!product) return null;

  const currentPrice = selectedVariant?.price ?? product.price;
  const compareAt = selectedVariant?.compareAtPrice ?? selectedVariant?.compare_at_price ?? product.compareAtPrice ?? product.compare_at_price;
  const cur = product.currency || currency;

  return (
    <div className={styles.container}>
      <ProductHeader
        image={product.image}
        title={product.title}
        price={currentPrice}
        compareAtPrice={compareAt}
        currency={cur}
      />

      <VariantSelector
        options={product.options || []}
        selectedOptions={selectedOptions}
        onOptionChange={handleOptionChange}
      />

      {showQuantity && !originalProduct && (
        <QuantityStepper
          quantity={quantity}
          onQuantityChange={setQuantity}
        />
      )}

      {originalProduct && selectedVariant && (
        <ReplacingInfo
          originalProduct={originalProduct}
          newPrice={selectedVariant.price}
          currency={cur}
        />
      )}

      {onAddToCart && Object.keys(purchaseOptions).length > 0 && selectedVariant && (
        <PurchaseOptionsWidget
          purchaseOptions={purchaseOptions}
          selectedVariantId={String(selectedVariant.id)}
          productPrice={currentPrice}
          compareAtPrice={compareAt ?? null}
          useCompareAtPriceForDiscountLabel={!!widgetConfig.use_compare_at_price_for_discount_label}
          currency={cur}
          moneyFormat={moneyFormat}
          quantity={quantity}
          taxesIncluded={portal.shop.taxesIncluded || false}
          variantAvailable={selectedVariant?.available !== false}
          theme={widgetConfig.theme}
          onAddToCart={onAddToCart}
          onStickyConfigChange={onStickyConfigChange}
        />
      )}
    </div>
  );
}
