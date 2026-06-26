import { Gift, Tag } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import { widgetFormatPriceNoDecimals } from "~/portal/utils/widget-utils";
import styles from "./BundleShowcaseCard.module.css";

type Tile = { title: string; image: string | null; qty?: number };
type Tier = { min: number; discount: number };

export interface BundleShowcaseCardProps {
  name: string;
  description?: string;
  type: "fixed" | "bxgy" | "byob";
  maxPlanDiscount?: number;
  products?: Tile[];
  // Fixed pricing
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
  onSelect: () => void;
}

type GridTile =
  | { kind: "product"; tile: Tile; isFill?: boolean; isFree?: boolean }
  | { kind: "choose"; count: number; bgProduct: Tile | null }
  | { kind: "overflow"; tile: Tile; extra: number };

function shortName(n: string): string {
  const words = n.split(" ");
  return words.length > 2 ? words.slice(0, 2).join(" ") : n;
}

export default function BundleShowcaseCard(props: BundleShowcaseCardProps) {
  const {
    name,
    type,
    maxPlanDiscount,
    products = [],
    mrp,
    onetimePrice,
    byobProducts = [],
    discountMode,
    tiers,
    flatDiscount,
    minProducts,
    maxProducts,
    buyProducts = [],
    getProducts = [],
    buyQty,
    getQty,
    onSelect,
  } = props;

  const portal = usePortal();
  const moneyFormat = portal.shop?.moneyFormat || "${{amount}}";
  const currency = portal.localization?.currency || "USD";
  const fmt = (cents: number) => widgetFormatPriceNoDecimals(cents, moneyFormat, currency);

  // Gather the ordered product list per spec (bxgy interleaves buy + free).
  const allProducts: Tile[] =
    type === "fixed"
      ? products
      : type === "bxgy"
      ? (() => {
          const buy = [...buyProducts];
          const get = [...getProducts];
          const first2 = buy.splice(0, 2);
          return [...first2, ...get, ...buy];
        })()
      : byobProducts;

  const count = allProducts.length;
  const freeTitles = new Set<string>(getProducts.map((g) => g.title));

  const showChooseTile = type === "bxgy" && count > 3;
  const showOverflow = !showChooseTile && count > 4;
  const chooseBgProduct = showChooseTile ? allProducts[3] ?? null : null;

  const tiles: GridTile[] = [];
  for (let i = 0; i < 4; i++) {
    if (showChooseTile && i === 3) {
      tiles.push({ kind: "choose", count, bgProduct: chooseBgProduct });
    } else if (showOverflow && i === 3) {
      tiles.push({ kind: "overflow", tile: allProducts[3], extra: count - 3 });
    } else if (i < count) {
      const p = allProducts[i];
      tiles.push({ kind: "product", tile: p, isFree: type === "bxgy" && freeTitles.has(p.title) });
    } else if (count > 0) {
      tiles.push({ kind: "product", tile: allProducts[i % count], isFill: true });
    }
  }

  // Badge label per type.
  const badgeLabel =
    type === "fixed"
      ? `Fixed Bundle · ${count} item${count === 1 ? "" : "s"}`
      : type === "bxgy"
      ? `Buy ${buyQty ?? 1} Get ${getQty ?? 1}`
      : "Build Your Own";
  const badgeClass =
    type === "bxgy" ? styles.badgeAmber : styles.badgeTeal;

  // Product names line (fixed only).
  const namesList = allProducts.slice(0, 2).map((p) => shortName(p.title));
  const extraCount = Math.max(0, count - 2);
  const namesText = extraCount > 0
    ? `${namesList.join(", ")}.. and ${extraCount} more`
    : namesList.join(", ");

  // CTA label per spec.
  const ctaLabel = type === "fixed" ? "View Bundle" : type === "bxgy" ? "Claim Deal" : "Start Building";

  // Left-side of the price row depends on type.
  const showFixedPrice = type === "fixed" && typeof mrp === "number" && typeof onetimePrice === "number" && mrp > 0;
  const showByobPickRange = type === "byob" && typeof minProducts === "number" && typeof maxProducts === "number";
  const showBxgyDealText = type === "bxgy";

  const showPriceRow = showFixedPrice || showByobPickRange || showBxgyDealText || (maxPlanDiscount && maxPlanDiscount > 0);

  return (
    <button className={styles.card} onClick={onSelect}>
      <div className={styles.gridWrap}>
        <div className={styles.grid}>
          {tiles.map((tile, i) => {
            if (tile.kind === "choose") {
              return (
                <div key={i} className={styles.tile}>
                  {tile.bgProduct?.image && (
                    <img src={tile.bgProduct.image} alt="" className={styles.tileImageDim} />
                  )}
                  <div className={styles.chooseOverlay}>
                    <span className={styles.chooseText}>
                      Choose from
                      <br />
                      {tile.count}+ items
                    </span>
                  </div>
                </div>
              );
            }
            if (tile.kind === "overflow") {
              return (
                <div key={i} className={styles.tile}>
                  {tile.tile.image && (
                    <img src={tile.tile.image} alt="" className={styles.tileImage} />
                  )}
                  <div className={styles.overflowOverlay}>
                    <span className={styles.overflowText}>+{tile.extra} items</span>
                  </div>
                </div>
              );
            }
            return (
              <div key={i} className={`${styles.tile} ${tile.isFree ? styles.tileFree : ""}`}>
                {tile.tile.image && (
                  <img
                    src={tile.tile.image}
                    alt=""
                    className={tile.isFill ? styles.tileImageFill : styles.tileImage}
                  />
                )}
                {tile.isFree && (
                  <span className={styles.freeBadge}>
                    <Gift size={11} />
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <span className={`${styles.typeBadge} ${badgeClass}`}>{badgeLabel}</span>
      </div>

      {/* Name */}
      <div className={styles.nameRow}>
        <h3 className={styles.name}>{name}</h3>
      </div>

      {/* Deal strip / product names */}
      <div className={styles.dealRow}>
        {type === "bxgy" && getProducts.length > 0 && (
          <div className={`${styles.dealStrip} ${styles.dealStripAmber}`}>
            <Gift size={11} />
            <span className={styles.dealText}>
              Buy {buyQty ?? 1} products → Get {getProducts.map((g) => g.title).join(", ")} FREE
            </span>
          </div>
        )}
        {type === "byob" && discountMode === "flat" && flatDiscount ? (
          <div className={`${styles.dealStrip} ${styles.dealStripGreen}`}>
            <Tag size={11} />
            <span className={styles.dealText}>
              Flat {flatDiscount}% off when you pick {minProducts ?? 1}+ items
            </span>
          </div>
        ) : null}
        {type === "byob" && discountMode === "tiered" && tiers && tiers.length > 0 && (
          <div className={styles.tierBar}>
            {tiers.map((t, i) => (
              <div
                key={i}
                className={`${styles.tierCell} ${i < tiers.length - 1 ? styles.tierCellDivider : ""}`}
              >
                <div className={styles.tierCount}>
                  {t.min}
                  {i === tiers.length - 1 ? "+" : ""} items
                </div>
                <div className={styles.tierDiscount}>@ {t.discount}% off</div>
              </div>
            ))}
          </div>
        )}
        {type === "fixed" && namesText && (
          <p className={styles.namesText}>{namesText}</p>
        )}
      </div>

      {/* Price row — left varies by type; right pill = max plan-option discount. */}
      {showPriceRow && (
        <div className={styles.priceRow}>
          <div className={styles.priceLeft}>
            {showFixedPrice && (
              <>
                <span className={styles.priceFinal}>{fmt(onetimePrice!)}</span>
                <span className={styles.priceStrike}>{fmt(mrp!)}</span>
              </>
            )}
            {showByobPickRange && (
              <span className={styles.priceText}>
                Pick {minProducts}{minProducts !== maxProducts ? `–${maxProducts}` : ""} products
              </span>
            )}
            {showBxgyDealText && (
              <span className={styles.priceText}>
                Buy {buyQty ?? 1}, Get {getQty ?? 1} Free
              </span>
            )}
          </div>
          {maxPlanDiscount && maxPlanDiscount > 0 && (
            <span className={styles.discountPill}>{maxPlanDiscount}% OFF</span>
          )}
        </div>
      )}

      {/* CTA */}
      <div className={styles.ctaWrap}>
        <div className={styles.cta}>{ctaLabel}</div>
      </div>
    </button>
  );
}
