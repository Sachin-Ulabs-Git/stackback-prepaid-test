import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "~/portal/api/client";
import BundleShowcaseCard from "./BundleShowcaseCard";
import styles from "./FeaturedCarousel.module.css";

type Tile = { title: string; image: string | null; qty?: number };
type Tier = { min: number; discount: number };

interface Card {
  bundleCode: number;
  landingHandle: string;
  templateKey: string;
  name: string;
  description: string;
  type: "fixed" | "bxgy" | "byob";
  maxPlanDiscount?: number;
  products?: Tile[];
  mrp?: number;
  onetimePrice?: number;
  byobProducts?: Tile[];
  discountMode?: "flat" | "tiered";
  tiers?: Tier[];
  flatDiscount?: number;
  minProducts?: number;
  maxProducts?: number;
  buyProducts?: Tile[];
  getProducts?: Tile[];
  buyQty?: number;
  getQty?: number;
}

/**
 * Horizontal carousel of bundle showcase cards for the Shop tab.
 * Landing-page-required (requireLanding: true) — cards click through to
 * the bundle-builder landing URL, matching the spec's Featured surface.
 */
export default function FeaturedBundlesCarousel() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.getBundleShowcases({ requireLanding: true })
      .then((data: { cards?: Card[] }) => {
        if (!cancelled) setCards(data.cards || []);
      })
      .catch(() => {
        /* silent — carousel hides when empty */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
  }, []);

  useEffect(() => {
    if (cards.length > 0) setTimeout(checkScroll, 100);
  }, [cards, checkScroll]);

  const scroll = (dir: "left" | "right") => {
    scrollRef.current?.scrollBy({ left: dir === "left" ? -280 : 280, behavior: "smooth" });
    setTimeout(checkScroll, 350);
  };

  const openLanding = (templateKey: string, landingHandle: string) => {
    window.location.href = `/apps/stackback-portal/lp/${templateKey}/${landingHandle}`;
  };

  if (cards.length === 0) return null;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h3 className={styles.title}>FEATURED BUNDLES</h3>
          <p className={styles.subtitle}>Hand-picked combos ready to go</p>
        </div>
        <div className={styles.scrollBtns}>
          <button
            onClick={() => scroll("left")}
            className={`${styles.scrollBtn} ${canScrollLeft ? styles.scrollBtnActive : styles.scrollBtnDisabled}`}
            aria-label="Scroll left"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            onClick={() => scroll("right")}
            className={`${styles.scrollBtn} ${canScrollRight ? styles.scrollBtnActive : styles.scrollBtnDisabled}`}
            aria-label="Scroll right"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
      <div ref={scrollRef} onScroll={checkScroll} className={styles.scrollArea}>
        {cards.map((card) => (
          <div key={card.bundleCode} className={styles.cardSlot}>
            <BundleShowcaseCard
              name={card.name}
              description={card.description}
              type={card.type}
              maxPlanDiscount={card.maxPlanDiscount}
              products={card.products}
              mrp={card.mrp}
              onetimePrice={card.onetimePrice}
              byobProducts={card.byobProducts}
              discountMode={card.discountMode}
              tiers={card.tiers}
              flatDiscount={card.flatDiscount}
              minProducts={card.minProducts}
              maxProducts={card.maxProducts}
              buyProducts={card.buyProducts}
              getProducts={card.getProducts}
              buyQty={card.buyQty}
              getQty={card.getQty}
              onSelect={() => openLanding(card.templateKey, card.landingHandle)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
