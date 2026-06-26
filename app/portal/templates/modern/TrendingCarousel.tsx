import { useState, useRef, useCallback, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "~/portal/api/client";
import { usePageConfig } from "~/portal/context/PortalContext";
import { useDrawer } from "~/portal/context/DrawerContext";
import ProductCard, { type ProductCardData } from "~/portal/components/shared/ProductCard";
import styles from "./TrendingCarousel.module.css";

interface TrendingProduct {
  productId: string;
  variantId: string;
  title: string;
  handle: string;
  image: string | null;
  price: number;
  compareAtPrice: number | null;
  currency: string;
  availableForSale: boolean;
}

export default function TrendingCarousel() {
  const config = usePageConfig();
  const { openDrawer } = useDrawer();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [products, setProducts] = useState<TrendingProduct[]>([]);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const rawTrending = config.trending_now;
  let collectionId: string | null = null;
  if (rawTrending) {
    if (typeof rawTrending === "object" && rawTrending.id) {
      collectionId = rawTrending.id;
    } else if (typeof rawTrending === "string") {
      try {
        const parsed = JSON.parse(rawTrending);
        collectionId = parsed.id || rawTrending;
      } catch {
        collectionId = rawTrending;
      }
    }
  }

  useEffect(() => {
    if (!collectionId) return;
    api.getTrending(collectionId)
      .then((data: any) => {
        // Collapse variants to one row per product. Prefer any available
        // variant over a sold-out one so the card reflects true availability
        // (server returns one row per variant; picking the first blindly
        // surfaces sold-out states for products that actually have stock).
        const byProduct = new Map<string, TrendingProduct>();
        for (const p of (data.products || []) as TrendingProduct[]) {
          const existing = byProduct.get(p.productId);
          if (!existing) {
            byProduct.set(p.productId, p);
          } else if (!existing.availableForSale && p.availableForSale) {
            byProduct.set(p.productId, p);
          }
        }
        setProducts(Array.from(byProduct.values()));
      })
      .catch(() => {});
  }, [collectionId]);

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
  }, []);

  useEffect(() => {
    if (products.length > 0) setTimeout(checkScroll, 100);
  }, [products, checkScroll]);

  const scroll = (dir: "left" | "right") => {
    scrollRef.current?.scrollBy({ left: dir === "left" ? -180 : 180, behavior: "smooth" });
    setTimeout(checkScroll, 350);
  };

  const handleProductClick = (product: ProductCardData) => {
    openDrawer("choose_options", { handle: product.handle });
  };

  if (!collectionId || products.length === 0) return null;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h3 className={styles.title}>TRENDING NOW</h3>
          <p className={styles.subtitle}>Popular picks from our community</p>
        </div>
        <div className={styles.scrollBtns}>
          <button onClick={() => scroll("left")} className={`${styles.scrollBtn} ${canScrollLeft ? styles.scrollBtnActive : styles.scrollBtnDisabled}`}>
            <ChevronLeft size={14} />
          </button>
          <button onClick={() => scroll("right")} className={`${styles.scrollBtn} ${canScrollRight ? styles.scrollBtnActive : styles.scrollBtnDisabled}`}>
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
      <div ref={scrollRef} onScroll={checkScroll} className={styles.scrollArea}>
        {products.map((product, idx) => (
          <div key={product.variantId || idx} className={styles.cardSlot}>
            <ProductCard
              title={product.title}
              handle={product.handle}
              image={product.image}
              price={product.price}
              compareAtPrice={product.compareAtPrice}
              currency={product.currency}
              availableForSale={product.availableForSale}
              variantId={product.variantId}
              onAddToCart={handleProductClick}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
