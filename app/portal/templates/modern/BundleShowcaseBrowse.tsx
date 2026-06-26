import { useEffect, useMemo, useState } from "react";
import { Gift, Layers } from "lucide-react";
import { api } from "~/portal/api/client";
import { useDrawer } from "~/portal/context/DrawerContext";
import LoadingSpinner from "~/portal/components/shared/LoadingSpinner";
import EmptyState from "~/portal/components/shared/EmptyState";
import BundleShowcaseCard from "./BundleShowcaseCard";
import styles from "./BundleShowcaseBrowse.module.css";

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

interface BrowseProps {
  // "all"       → show every active non-flash-sale bundle; card click opens
  //               the bundle configurator drawer (no landing page required).
  // "featured"  → only bundles with an active bundle-builder landing page;
  //               card click navigates to the landing URL. This matches v1.
  mode?: "all" | "featured";
}

export default function BundleShowcaseBrowse({ mode = "featured" }: BrowseProps) {
  const { openDrawer } = useDrawer();
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "fixed" | "byob" | "bxgy">("all");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api.getBundleShowcases({ requireLanding: mode !== "all" })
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

  const filtered = useMemo(
    () => (filter === "all" ? cards : cards.filter((c) => c.type === filter)),
    [cards, filter],
  );

  // Chip labels include live counts. Buy X Get Y is only rendered when at
  // least one bxgy bundle exists — hides the noise for stores that don't use
  // that pricing model.
  const filters = useMemo(() => {
    const fixedCount = cards.filter((c) => c.type === "fixed").length;
    const byobCount = cards.filter((c) => c.type === "byob").length;
    const bxgyCount = cards.filter((c) => c.type === "bxgy").length;
    const base: Array<{ key: "all" | "fixed" | "byob" | "bxgy"; label: string }> = [
      { key: "all", label: `All (${cards.length})` },
      { key: "fixed", label: `Fixed (${fixedCount})` },
      { key: "byob", label: `Build Your Own (${byobCount})` },
    ];
    if (bxgyCount > 0) base.push({ key: "bxgy", label: `Buy X Get Y (${bxgyCount})` });
    return base;
  }, [cards]);

  const handleCardSelect = (card: Card) => {
    if (mode === "all") {
      openDrawer("new_bundle", { initialBundleCode: card.bundleCode });
      return;
    }
    if (card.landingHandle && card.templateKey) {
      window.location.href = `/apps/stackback-portal/lp/${card.templateKey}/${card.landingHandle}`;
    }
  };

  if (loading) return <LoadingSpinner text="Loading bundles..." />;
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
        icon={Gift}
        title="No bundles yet"
        description="Bundles with an active landing page will appear here."
      />
    );
  }

  return (
    <div>
      <header className={styles.pageHeader}>
        <div className={styles.pageHeaderTitleRow}>
          <h2 className={styles.pageHeaderTitle}>All Bundles</h2>
          <span className={styles.pageHeaderCount}>{cards.length} bundle{cards.length === 1 ? "" : "s"} available</span>
        </div>
        <p className={styles.pageHeaderSubtitle}>
          Explore our full collection of curated bundles and build-your-own options
        </p>
      </header>

      <div className={styles.filterRow}>
        {filters.map((f) => (
          <button
            key={f.key}
            className={`${styles.pill} ${filter === f.key ? styles.pillActive : ""}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <div className={styles.emptyFilter}>No bundles match this filter.</div>
      ) : (
        <div className={styles.grid}>
          {filtered.map((card) => (
            <BundleShowcaseCard
              key={card.bundleCode}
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
              onSelect={() => handleCardSelect(card)}
            />
          ))}
        </div>
      )}

      <button
        type="button"
        className={styles.cantDecideBanner}
        onClick={() => openDrawer("new_bundle")}
      >
        <div className={styles.cantDecideText}>
          <p className={styles.cantDecideHeadline}>Can't decide?</p>
          <p className={styles.cantDecideSubcopy}>Build your own custom box and save up to 30%</p>
        </div>
        <span className={styles.cantDecideCta}>
          <Layers size={12} />
          Build a Box
        </span>
      </button>
    </div>
  );
}
