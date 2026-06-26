import { usePortal } from "~/portal/context/PortalContext";
import styles from "./BuildBundleBanner.module.css";

interface Props {
  onClick?: () => void;
}

export default function BuildBundleBanner({ onClick }: Props) {
  const portal = usePortal();
  // Pick up to 4 product images for the decorative row on the right. Uses the
  // subscription products already in bootstrap — closest-to-hand image set
  // without an extra fetch. If none resolve, the row just doesn't render.
  const images: string[] = (portal.subscriptionProducts || [])
    .map((p: any) => p?.image || p?.featured_image || p?.variants?.[0]?.image)
    .filter((src: unknown): src is string => typeof src === "string" && src.length > 0)
    .slice(0, 4);

  return (
    <div className={styles.banner}>
      <h3 className={styles.title}>BUILD YOUR PERFECT BUNDLE</h3>
      <p className={styles.subtitle}>
        Mix and match favorite products and save up to 30% on your order.
      </p>
      <button type="button" className={styles.cta} onClick={onClick}>
        Start Building
      </button>
      {images.length > 0 ? (
        <div className={styles.imageRow} aria-hidden="true">
          {images.map((src, i) => (
            <img key={i} src={src} alt="" className={styles.image} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
