import { useState } from "react";
import DrawerShell from "~/portal/components/shared/DrawerShell";
import { usePortal } from "~/portal/context/PortalContext";
import BundleBrowse from "./BundleBrowse";
import BundleConfigurator from "./BundleConfigurator";

interface Props {
  onClose: () => void;
  onAddToCart: (cartData: any) => void;
  taxesIncluded?: boolean;
  // When provided, skip the grid view and open the configurator for the
  // matching bundle directly (used by All Bundles card clicks). Falls back
  // to the grid if no bundle with this code is found in portal.activeBundles.
  initialBundleCode?: number;
}

export default function NewBundleFlow({ onClose, onAddToCart, taxesIncluded = false, initialBundleCode }: Props) {
  const portal = usePortal();
  const activeBundles = portal.activeBundles || [];

  // Resolve the initial bundle once. If found, open directly in configure view.
  const preselectedBundle = initialBundleCode
    ? activeBundles.find((b: any) => b?.bundle_code === initialBundleCode) ?? null
    : null;

  const [view, setView] = useState<"grid" | "configure">(preselectedBundle ? "configure" : "grid");
  const [selectedBundle, setSelectedBundle] = useState<any>(preselectedBundle);

  const handleBundleSelect = (bundle: any) => {
    setSelectedBundle(bundle);
    setView("configure");
  };

  const isFixed = selectedBundle?.bundle_type === "fixed";
  const drawerTitle = view === "grid"
    ? "New Bundle"
    : isFixed ? (selectedBundle?.title || "Bundle") : "Build Your Box";

  // Back button only makes sense when we entered via the grid. Pre-selected
  // flow goes straight back to "close" (no grid to return to).
  const showBack = view !== "grid" && !preselectedBundle;

  return (
    <DrawerShell
      isOpen
      onClose={onClose}
      title={drawerTitle}
      onBack={showBack ? () => { setView("grid"); setSelectedBundle(null); } : undefined}
    >
      {view === "grid" ? (
        <BundleBrowse onBundleSelected={handleBundleSelect} />
      ) : (
        <BundleConfigurator
          bundle={selectedBundle}
          onAddToCart={onAddToCart}
          onClose={onClose}
          taxesIncluded={taxesIncluded}
        />
      )}
    </DrawerShell>
  );
}
