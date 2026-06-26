import PromoOfferCard from "./PromoOfferCard";
import PromoBanners from "./PromoBanners";
import styles from "./RightSidebar.module.css";

export default function RightSidebar() {
  return (
    <aside className={styles.sidebar}>
      <PromoOfferCard />
      <PromoBanners />
    </aside>
  );
}
