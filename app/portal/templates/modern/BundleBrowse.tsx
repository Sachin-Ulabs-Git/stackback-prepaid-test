import { usePortal } from "~/portal/context/PortalContext";
import BundleCard from "./BundleCard";
import styles from "./BundleBrowse.module.css";

interface Props {
  onBundleSelected: (bundle: any) => void;
}

export default function BundleBrowse({ onBundleSelected }: Props) {
  const portal = usePortal();
  const bundles = portal.activeBundles || [];
  const currency = bundles[0]?.products?.[0]?.currency || "USD";

  return (
    <div className={styles.container}>
      <p className={styles.subtitle}>Choose a bundle or build your own</p>
      {bundles.length === 0 ? (
        <div className={styles.empty}>No bundles available</div>
      ) : (
        <div className={styles.grid}>
          {bundles.map((bundle: any) => (
            <BundleCard
              key={bundle.id || bundle.bundle_code}
              bundle={bundle}
              currency={currency}
              onSelect={onBundleSelected}
            />
          ))}
        </div>
      )}
    </div>
  );
}
