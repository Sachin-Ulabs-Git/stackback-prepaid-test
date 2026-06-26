import { useState, useEffect, useCallback } from "react";
import { PortalProvider, usePortal, useTemplate, useRoute } from "~/portal/context/PortalContext";
import { DrawerProvider, useDrawer } from "~/portal/context/DrawerContext";
import { fetchCart } from "~/portal/utils/cart";
import AnnouncementBar from "~/portal/components/global/AnnouncementBar";
import PortalHeader from "~/portal/components/global/PortalHeader";
import PortalDrawerManager from "~/portal/components/shared/PortalDrawerManager";
import SubscriptionListPage from "~/portal/pages/SubscriptionListPage";
import SubscriptionDetailsPage from "~/portal/pages/SubscriptionDetailsPage";
import OrderDetailsPage from "~/portal/pages/OrderDetailsPage";
import LandingRoot from "~/portal/landing/LandingRoot";

function PortalApp() {
  const portal = usePortal();
  const template = useTemplate();
  const initialRoute = useRoute();

  const [currentPage, setCurrentPage] = useState<"list" | "detail" | "landing">(initialRoute.page);
  const [selectedSub, setSelectedSub] = useState<{ id: string; type: string } | null>(
    initialRoute.page === "detail" ? { id: initialRoute.id, type: initialRoute.type } : null
  );
  const { openDrawer } = useDrawer();
  const [cartCount, setCartCount] = useState(0);

  // Fetch cart count on mount + listen for cart updates
  useEffect(() => {
    fetchCart().then(cart => setCartCount(cart?.item_count || 0)).catch(() => {});
    const handleCartUpdate = (e: any) => {
      const count = e.detail?.data?.itemCount ?? e.detail?.resource?.item_count;
      if (count != null) setCartCount(count);
    };
    document.addEventListener("cart:update", handleCartUpdate);
    return () => document.removeEventListener("cart:update", handleCartUpdate);
  }, []);

  // Apply global CSS variables from template
  useEffect(() => {
    const root = document.getElementById("portal-root");
    if (root) {
      root.style.setProperty("--portal-primary", template.colors.primary_brand_color);
      root.style.setProperty("--portal-btn-bg", template.colors.primary_button_color);
      root.style.setProperty("--portal-btn-text", template.colors.primary_button_text_color);
      root.style.setProperty("--portal-font", template.fonts.body_font);
      root.style.setProperty("--portal-header-font", template.fonts.header_font);
      root.style.fontFamily = `${template.fonts.body_font}, system-ui, sans-serif`;
    }
  }, [template]);

  // Keep currentPage + selectedSub in sync with the URL. Fires on:
  //  - browser back/forward (popstate)
  //  - in-app nav clicks that use history.pushState (portal:navchange from
  //    usePortalNav). Without the second listener, clicking a nav item from
  //    the mobile drawer on a landing page changes the URL but leaves
  //    currentPage === "landing", so LandingRoot stays mounted.
  useEffect(() => {
    const handleRouteChange = () => {
      const path = window.location.pathname;
      const parts = path.replace("/apps/stackback-portal", "").split("/").filter(Boolean);

      if (parts[0] === "subscription" && parts[1]) {
        setSelectedSub({ id: parts[1], type: "subscription" });
        setCurrentPage("detail");
      } else if (parts[0] === "bundle" && parts[1]) {
        setSelectedSub({ id: parts[1], type: "bundle" });
        setCurrentPage("detail");
      } else if (parts[0] === "order" && parts[1]) {
        setSelectedSub({ id: parts[1], type: "order" });
        setCurrentPage("detail");
      } else {
        setSelectedSub(null);
        setCurrentPage("list");
      }
    };

    window.addEventListener("popstate", handleRouteChange);
    document.addEventListener("portal:navchange", handleRouteChange);
    return () => {
      window.removeEventListener("popstate", handleRouteChange);
      document.removeEventListener("portal:navchange", handleRouteChange);
    };
  }, []);

  const handleViewDetails = useCallback((id: string, type: string) => {
    setSelectedSub({ id, type });
    setCurrentPage("detail");
    history.pushState(null, "", `/apps/stackback-portal/${type}/${id}`);
  }, []);

  const handleBack = useCallback(() => {
    setCurrentPage("list");
    setSelectedSub(null);
    history.pushState(null, "", "/apps/stackback-portal");
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <AnnouncementBar />
      <PortalHeader
        onCartClick={() => openDrawer("cart")}
        cartCount={cartCount}
      />
      <main className="flex-1">
        {currentPage === "landing" && <LandingRoot />}
        {currentPage === "list" && (
          <SubscriptionListPage onViewDetails={handleViewDetails} />
        )}
        {currentPage === "detail" && selectedSub && (
          selectedSub.type === "order" ? (
            <OrderDetailsPage orderId={selectedSub.id} onBack={handleBack} />
          ) : (
            <SubscriptionDetailsPage
              subscriptionId={selectedSub.id}
              subscriptionType={selectedSub.type}
              onBack={handleBack}
            />
          )
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <PortalProvider>
      <DrawerProvider>
        <PortalApp />
        <PortalDrawerManager />
      </DrawerProvider>
    </PortalProvider>
  );
}
