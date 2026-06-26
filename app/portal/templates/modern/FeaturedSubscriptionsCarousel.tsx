import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "~/portal/api/client";
import SubscriptionLandingCard from "./SubscriptionLandingCard";
import styles from "./FeaturedCarousel.module.css";

interface Card {
  productId: string;
  title: string;
  handle: string;
  image: string | null;
  mrp: number;
  currency: string;
  landingHandle: string;
  templateKey: string;
  maxPlanDiscount?: number;
  rating?: number;
  reviewCount?: number;
}

/**
 * Horizontal carousel of subscription landing cards for the Shop tab.
 * Landing-page-required — cards click through to the product's landing URL.
 */
export default function FeaturedSubscriptionsCarousel() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.getSubscriptionLandings({ requireLanding: true })
      .then((data: { cards?: Card[] }) => {
        if (!cancelled) setCards(data.cards || []);
      })
      .catch(() => {});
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
    scrollRef.current?.scrollBy({ left: dir === "left" ? -200 : 200, behavior: "smooth" });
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
          <h3 className={styles.title}>FEATURED SUBSCRIPTIONS</h3>
          <p className={styles.subtitle}>Subscribe and save on your favourites</p>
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
          <div key={card.productId} className={styles.cardSlotSub}>
            <SubscriptionLandingCard
              title={card.title}
              image={card.image}
              mrp={card.mrp}
              currency={card.currency}
              maxPlanDiscount={card.maxPlanDiscount}
              rating={card.rating}
              reviewCount={card.reviewCount}
              onClick={() => openLanding(card.templateKey, card.landingHandle)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
