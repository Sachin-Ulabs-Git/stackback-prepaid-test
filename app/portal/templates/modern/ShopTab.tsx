import { useDrawer } from "~/portal/context/DrawerContext";
import { usePageConfig } from "~/portal/context/PortalContext";
import ShopWelcomeBanner from "./ShopWelcomeBanner";
import FlashSaleBanner from "./FlashSaleBanner";
import FeaturedBundlesCarousel from "./FeaturedBundlesCarousel";
import FeaturedSubscriptionsCarousel from "./FeaturedSubscriptionsCarousel";
import BuildBundleBanner from "./BuildBundleBanner";
import TrendingCarousel from "./TrendingCarousel";
import PromoBanners from "./PromoBanners";
import PromoOfferCard from "./PromoOfferCard";
import styles from "./ShopTab.module.css";

interface Props {
  orderCount: number;
}

export default function ShopTab({ orderCount }: Props) {
  const { openDrawer } = useDrawer();
  const pageConfig = usePageConfig();
  const showBuildBundleBanner = pageConfig.show_build_bundle_banner !== false;

  return (
    <div className={styles.root}>
      <ShopWelcomeBanner orderCount={orderCount} />
      <FlashSaleBanner />
      <FeaturedBundlesCarousel />
      <FeaturedSubscriptionsCarousel />
      {showBuildBundleBanner ? (
        <BuildBundleBanner onClick={() => openDrawer("new_bundle")} />
      ) : null}
      <TrendingCarousel />
      <div className={styles.twoCol}>
        <PromoBanners />
        <PromoOfferCard />
      </div>
    </div>
  );
}
