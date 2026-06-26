import { useState, useEffect, useCallback } from "react";
import { Package, Receipt } from "lucide-react";
import { api } from "~/portal/api/client";
import { usePortal } from "~/portal/context/PortalContext";
import { useDrawer } from "~/portal/context/DrawerContext";
import { usePortalNav } from "~/portal/hooks/usePortalNav";
import LeftSidebar from "./LeftSidebar";
import MobileFilterPills from "./MobileFilterPills";
import SubscriptionListCard from "./SubscriptionListCard";
import OrderListCard from "./OrderListCard";
import Pagination from "./Pagination";
import type { OrderListItem } from "~/portal/api/types";
import SubscriptionLandingBrowse from "./SubscriptionLandingBrowse";
import BundleShowcaseBrowse from "./BundleShowcaseBrowse";
import ShopTab from "./ShopTab";
import LoadingSpinner from "~/portal/components/shared/LoadingSpinner";
import EmptyState from "~/portal/components/shared/EmptyState";
import { handleLoginClick } from "~/portal/utils/login";
import { useLoginHref } from "~/portal/hooks/useLoginHref";
import styles from "./ModernDashboard.module.css";

interface Props {
  onViewDetails: (id: string, type: string) => void;
}

export default function ModernDashboard({ onViewDetails }: Props) {
  const portal = usePortal();
  const { openDrawer } = useDrawer();
  const { activeNav } = usePortalNav();
  const loginHref = useLoginHref();

  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCount, setActiveCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Merged Subscriptions & Orders pane — sub-tab selector state.
  const [subOrdersTab, setSubOrdersTab] = useState<"manage" | "orders">("manage");

  // Orders tab state (separate endpoint, cursor-based pagination).
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [ordersCursor, setOrdersCursor] = useState<string | null>(null);
  const [ordersHasMore, setOrdersHasMore] = useState(false);
  const [ordersLoadingMore, setOrdersLoadingMore] = useState(false);

  // When the URL-driven nav changes, reset pagination back to page 1 so
  // users don't land on page 7 of a nav they just switched into.
  useEffect(() => {
    setCurrentPage(1);
  }, [activeNav]);

  const fetchSubscriptions = useCallback((page: number) => {
    setLoading(true);
    // Filter is a legacy server-side arg — always pass "subscriptions" now.
    api.getSubscriptions(page, 10, "subscriptions")
      .then((data: any) => {
        const subs = data.subscriptions || [];
        setSubscriptions(subs);
        setActiveCount(data.pagination?.total || subs.length);
        setTotalPages(data.pagination?.totalPages || 1);
      })
      .catch((err: any) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const fetchOrders = useCallback(() => {
    setOrdersLoading(true);
    setOrdersError(null);
    api.getOrders(null, 20)
      .then((data) => {
        setOrders(data.orders || []);
        setOrdersCursor(data.pageInfo?.endCursor || null);
        setOrdersHasMore(!!data.pageInfo?.hasNextPage);
      })
      .catch((err: any) => setOrdersError(err.message))
      .finally(() => setOrdersLoading(false));
  }, []);

  const loadMoreOrders = useCallback(() => {
    if (!ordersCursor || ordersLoadingMore) return;
    setOrdersLoadingMore(true);
    api.getOrders(ordersCursor, 20)
      .then((data) => {
        setOrders((prev) => [...prev, ...(data.orders || [])]);
        setOrdersCursor(data.pageInfo?.endCursor || null);
        setOrdersHasMore(!!data.pageInfo?.hasNextPage);
      })
      .catch((err: any) => setOrdersError(err.message))
      .finally(() => setOrdersLoadingMore(false));
  }, [ordersCursor, ordersLoadingMore]);

  // Subscriptions fetch — runs on login + whenever currentPage changes.
  // NOT gated on activeNav because the returned count (activeCount) drives
  // the WelcomeBanner on every tab. The list itself is also cached for when
  // the user lands on the merged Subscriptions & Orders pane.
  useEffect(() => {
    if (!portal.loggedIn) {
      setLoading(false);
      return;
    }
    fetchSubscriptions(currentPage);
  }, [currentPage, fetchSubscriptions, portal.loggedIn]);

  // Orders fetch — runs on login so the Shop-tab welcome banner always has an
  // accurate count, and the Orders sub-tab opens instantly. One extra API call
  // per portal load.
  useEffect(() => {
    if (!portal.loggedIn) return;
    fetchOrders();
  }, [fetchOrders, portal.loggedIn]);

  const handlePageChange = useCallback((page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  // Reusable login gate (copy + flag-setting onClick unchanged from v1).
  const loginGate = (
    <div style={{ textAlign: "center", padding: "60px 24px" }}>
      <h2 style={{ fontSize: 18, fontWeight: 600, color: "#0f172a", marginBottom: 8 }}>Please Log In</h2>
      <p style={{ fontSize: 14, color: "#64748b", marginBottom: 20 }}>Log in to view and manage your subscriptions.</p>
      <a
        href={loginHref}
        onClick={handleLoginClick}
        style={{
          display: "inline-block",
          padding: "12px 24px",
          background: "var(--portal-btn-bg, #0f172a)",
          color: "var(--portal-btn-text, #fff)",
          borderRadius: 10,
          fontWeight: 600,
          fontSize: 14,
          textDecoration: "none",
        }}
      >
        Log In
      </a>
    </div>
  );

  // Merged Subscriptions & Orders pane — gated as a whole when logged out,
  // internal segmented sub-tab switches between Manage and Orders content.
  const renderSubscriptionsOrdersPane = () => {
    if (!portal.loggedIn) return loginGate;

    return (
      <>
        <div className={styles.subTabs}>
          <button
            className={`${styles.subTab} ${subOrdersTab === "manage" ? styles.subTabActive : ""}`}
            onClick={() => setSubOrdersTab("manage")}
          >
            <Package size={14} />
            <span>Manage Subscriptions</span>
            <span className={styles.subTabCount}>{activeCount}</span>
          </button>
          <button
            className={`${styles.subTab} ${subOrdersTab === "orders" ? styles.subTabActive : ""}`}
            onClick={() => setSubOrdersTab("orders")}
          >
            <Receipt size={14} />
            <span>Order History</span>
            <span className={styles.subTabCount}>{orders.length}</span>
          </button>
        </div>

        {subOrdersTab === "orders" ? (
          ordersLoading ? (
            <LoadingSpinner text="Loading orders..." />
          ) : ordersError ? (
            <div className={styles.errorBox}>
              <p className={styles.errorText}>Error: {ordersError}</p>
            </div>
          ) : orders.length === 0 ? (
            <EmptyState icon={Package} title="No orders yet" description="You haven't placed any orders." />
          ) : (
            <>
              <div className={styles.ordersHeader}>
                <Receipt size={16} className={styles.ordersHeaderIcon} />
                <h2 className={styles.ordersHeaderTitle}>Order History</h2>
                <span className={styles.ordersHeaderCount}>({orders.length})</span>
              </div>
              <div className={styles.list}>
                {[...orders]
                  .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                  .map((order, idx) => (
                    <OrderListCard
                      key={`order-${order.id}-${idx}`}
                      order={order}
                      onViewDetails={(id) => onViewDetails(id, "order")}
                    />
                  ))}
              </div>
              {ordersHasMore ? (
                <button
                  type="button"
                  className={styles.loadMoreBtn}
                  onClick={loadMoreOrders}
                  disabled={ordersLoadingMore}
                >
                  {ordersLoadingMore ? "Loading..." : "Load More Orders"}
                </button>
              ) : null}
            </>
          )
        ) : loading ? (
          <LoadingSpinner text="Loading subscriptions..." />
        ) : error ? (
          <div className={styles.errorBox}>
            <p className={styles.errorText}>Error: {error}</p>
          </div>
        ) : subscriptions.length === 0 ? (
          <EmptyState
            icon={Package}
            title="No subscriptions yet"
            description="You don't have any active subscriptions or bundles."
          />
        ) : (
          <>
            <div className={styles.list}>
              {subscriptions.map((sub: any, idx: number) => (
                <SubscriptionListCard
                  key={`${sub.type}-${sub.id}-${idx}`}
                  sub={sub}
                  onViewDetails={onViewDetails}
                />
              ))}
            </div>
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={handlePageChange}
            />
          </>
        )}
      </>
    );
  };

  return (
    <div className={styles.container}>
      <LeftSidebar
        onNewSubscription={() => openDrawer("browse_products", { mode: "subscription" })}
        onNewBundle={() => openDrawer("new_bundle")}
      />
      <div className={styles.content}>
        <MobileFilterPills />

        {activeNav === "shop" ? (
          <ShopTab orderCount={orders.length} />
        ) : activeNav === "all_subscriptions" ? (
          <SubscriptionLandingBrowse mode="all" />
        ) : activeNav === "all_bundles" ? (
          <BundleShowcaseBrowse mode="all" />
        ) : (
          renderSubscriptionsOrdersPane()
        )}
      </div>

    </div>
  );
}
