import { usePortal } from "~/portal/context/PortalContext";
import styles from "./PromoBanners.module.css";

/**
 * Single promo banner image. Reads portal.promoBannerUrl — Liquid-resolved
 * from the portal_modern.promo_banner file_reference metaobject field so
 * the URL stays fresh across Shopify CDN rotation.
 *
 * v1 read `config.promo_banners` as an array; v2 collapsed to a single field.
 * Component name kept for call-site compatibility.
 */
export default function PromoBanners() {
  const portal = usePortal();
  const url = portal.promoBannerUrl;

  if (!url) return null;

  return (
    <div className={styles.banner}>
      <img
        src={url}
        alt="Promotional banner"
        className={styles.bannerImg}
        onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
      />
    </div>
  );
}
