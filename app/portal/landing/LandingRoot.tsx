import { usePortal } from "~/portal/context/PortalContext";
import OGSubscriptionPage from "./templates/og-subscription/OGSubscriptionPage";
import BundleBuilderPage from "./templates/bundle-builder/BundleBuilderPage";
import FlashSalePage from "./templates/flash-sale/FlashSalePage";

export default function LandingRoot() {
  const { route } = usePortal();

  if (route.type === "og-subscription") return <OGSubscriptionPage />;
  if (route.type === "bundle-builder") return <BundleBuilderPage />;
  if (route.type === "flash-sale") return <FlashSalePage />;

  return (
    <div style={{ padding: 48, fontFamily: "system-ui, sans-serif" }}>
      <h1>Unknown landing template: {route.type}</h1>
      <p>No component registered for this template key.</p>
    </div>
  );
}
