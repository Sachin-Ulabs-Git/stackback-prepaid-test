import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "~/portal/api/client";
import { useDrawer } from "~/portal/context/DrawerContext";
import LoadingSpinner from "~/portal/components/shared/LoadingSpinner";
import EmptyState from "~/portal/components/shared/EmptyState";
import SubscriptionLandingCard from "./SubscriptionLandingCard";
import styles from "./SubscriptionLandingBrowse.module.css";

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

interface BrowseProps {
  // "all"       → show every subscribe product; card click opens the
  //               choose_options drawer by product handle (no landing required).
  // "featured"  → only products with an active landing page; card click
  //               navigates to the landing URL. v1 behavior.
  mode?: "all" | "featured";
}

export default function SubscriptionLandingBrowse({ mode = "featured" }: BrowseProps) {
  const { openDrawer } = useDrawer();
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api.getSubscriptionLandings({ requireLanding: mode !== "all" })
      .then((data: { cards?: Card[] }) => {
        if (cancelled) return;
        setCards(data.cards || []);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(err.message || "Failed to load");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const handleCardClick = (card: Card) => {
    if (mode === "all") {
      openDrawer("choose_options", { handle: card.handle });
      return;
    }
    if (card.landingHandle && card.templateKey) {
      window.location.href = `/apps/stackback-portal/lp/${card.templateKey}/${card.landingHandle}`;
    }
  };

  if (loading) return <LoadingSpinner text="Loading products..." />;
  if (error) {
    return (
      <div className={styles.errorBox}>
        <p className={styles.errorText}>Error: {error}</p>
      </div>
    );
  }
  if (cards.length === 0) {
    return (
      <EmptyState
        icon={Sparkles}
        title="No subscription products yet"
        description="Products with an active subscription landing page will appear here."
      />
    );
  }

  return (
    <div>
      <header className={styles.pageHeader}>
        <div className={styles.pageHeaderTitleRow}>
          <h2 className={styles.pageHeaderTitle}>All Subscriptions</h2>
          <span className={styles.pageHeaderCount}>
            {cards.length} product{cards.length === 1 ? "" : "s"} available
          </span>
        </div>
        <p className={styles.pageHeaderSubtitle}>
          Subscribe to your favourites and save on every delivery
        </p>
      </header>

      <div className={styles.grid}>
        {cards.map((card) => (
          <SubscriptionLandingCard
            key={card.productId}
            title={card.title}
            image={card.image}
            mrp={card.mrp}
            currency={card.currency}
            maxPlanDiscount={card.maxPlanDiscount}
            rating={card.rating}
            reviewCount={card.reviewCount}
            onClick={() => handleCardClick(card)}
          />
        ))}
      </div>
    </div>
  );
}
