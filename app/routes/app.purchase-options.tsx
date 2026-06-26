import { json, redirect } from "@remix-run/node";
import { useLoaderData, useNavigate, Link, useSubmit, useActionData, useNavigation, useSearchParams, useFetcher } from "@remix-run/react";
import {
  Page,
  Card,
  DataTable,
  Badge,
  Button,
  ButtonGroup,
  Banner,
  BlockStack,
  Text,
  TextField,
  Select,
  Tabs,
  InlineStack,
  Modal,
} from "@shopify/polaris";
import { useEffect, useState } from "react";
import { EditIcon, DeleteIcon, PlusIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import {
  getPlans,
  checkSubscriptionSetupStatus,
  setPlanActive,
  softDeletePlan,
} from "../models/Subscribe.server";
import { listMetaobjectHandles } from "../utils/shopify-metaobject.server";
import { subscribeToHandle, SUBSCRIBE_METAOBJECT_CONFIG } from "../services/subscribe-metaobject.server";
import { bundleToHandle, BUNDLE_METAOBJECT_CONFIG } from "../services/bundle-metaobject.server";
import { setBundleActive, softDeleteBundle } from "../models/Bundle.server";
import { db } from "../db.server";
import {
  bundleTable,
  bundleProductTable,
  settingsTable,
} from "../../drizzle/schema";
import { eq, inArray, sql } from "drizzle-orm";

// ========== LOADER ==========
export async function loader({ request }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  // Check setup status
  const setupStatus = await checkSubscriptionSetupStatus(admin, shop);
  if (!setupStatus.isComplete) {
    throw new Response("Setup required", {
      status: 302,
      headers: { Location: "/app" },
    });
  }

  // Fetch install ID for metaobject handle generation
  const shopSettings = await db
    .select({ installId: settingsTable.metaobject_install_id })
    .from(settingsTable)
    .where(eq(settingsTable.shop, shop))
    .limit(1);
  const installId = shopSettings[0]?.installId || "";

  // Fetch subscription plans, bundles, and metaobject handles in parallel
  const [plans, bundles, subscribeHandles, bundleHandles] = await Promise.all([
    getPlans(shop, admin.graphql),
    db
      .select({
        id: bundleTable.id,
        title: bundleTable.title,
        internal_title: bundleTable.internal_title,
        active: bundleTable.active,
        bundle_type: bundleTable.bundle_type,
        bundle_code: bundleTable.bundle_code,
        createdAt: bundleTable.createdAt,
        deletedAt: bundleTable.deletedAt,
      })
      .from(bundleTable)
      .where(eq(bundleTable.shop, shop))
      .orderBy(bundleTable.createdAt),
    listMetaobjectHandles(admin, SUBSCRIBE_METAOBJECT_CONFIG.type),
    listMetaobjectHandles(admin, BUNDLE_METAOBJECT_CONFIG.type),
  ]);

  // Enrich plans with sync status and product counts
  const plansWithSync = plans.map(plan => ({
    ...plan,
    metaobjectSynced: subscribeHandles.has(subscribeToHandle(shop, plan.id, installId)),
  }));

  const bundleIds = bundles.map(b => b.id);
  const productCounts = bundleIds.length > 0
    ? await db
        .select({
          bundleId: bundleProductTable.bundleId,
          count: sql<number>`count(*)::int`,
        })
        .from(bundleProductTable)
        .where(inArray(bundleProductTable.bundleId, bundleIds))
        .groupBy(bundleProductTable.bundleId)
    : [];
  const countByBundle = new Map(productCounts.map(r => [r.bundleId, Number(r.count)]));

  const bundlesWithCounts = bundles.map(bundle => ({
    ...bundle,
    productsCount: countByBundle.get(bundle.id) ?? 0,
    metaobjectSynced: bundleHandles.has(bundleToHandle(shop, bundle.bundle_code, installId)),
  }));

  return json({
    plans: plansWithSync,
    bundles: bundlesWithCounts,
    appEnv: process.env.APP_ENV ?? "production",
  });
}

// ========== ACTION ==========
export async function action({ request }) {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const rawData = Object.fromEntries(formData);
  const itemType = rawData.type; // "subscription" | "bundle"
  const actionType = rawData.action;

  try {
    // ===== DEV TOOLS (stage/dev only) =====
    if (actionType === "seedTestPlans") {
      if (process.env.APP_ENV === "production") {
        return json({ success: false, error: "Disabled in production" }, { status: 403 });
      }
      const { seedTestPlans } = await import("../services/seed-test-plans.server");
      const result = await seedTestPlans(shop);
      return json({
        success: true,
        kind: "seed",
        message: `Seed complete: ${result.created.length} created, ${result.skipped.length} skipped`,
        result,
      });
    }

    if (actionType === "clearTestPlans") {
      if (process.env.APP_ENV === "production") {
        return json({ success: false, error: "Disabled in production" }, { status: 403 });
      }
      const { clearTestPlans } = await import("../services/seed-test-plans.server");
      const result = await clearTestPlans(shop);
      const parts = [
        `${result.deletedSubscriptions.length + result.deletedBundles.length} deleted`,
        `${result.notFound.length} not found`,
      ];
      if (result.inUse.length) parts.push(`${result.inUse.length} in-use (skipped)`);
      return json({
        success: true,
        kind: "clear",
        message: `Clear complete: ${parts.join(", ")}`,
        result,
      });
    }

    if (actionType === "resyncMetaobjects") {
      if (process.env.APP_ENV === "production") {
        return json({ success: false, error: "Disabled in production" }, { status: 403 });
      }
      const { resyncAllMetaobjects } = await import("../services/metaobject-resync.server");
      const resyncResult = await resyncAllMetaobjects(admin, shop);
      return json({
        success: resyncResult.success,
        kind: "resync",
        message: resyncResult.success
          ? `Resync complete in ${resyncResult.duration}ms: ${resyncResult.subscribePlans.synced} plans, ${resyncResult.bundles.synced} bundles, ${resyncResult.bannerSlides.synced} slides synced. Orphans deleted: ${Object.values(resyncResult.orphansDeleted).reduce((a, b) => a + b, 0)}`
          : `Resync completed with errors: ${resyncResult.portal.error || ""} ${resyncResult.subscribePlans.errors.join(", ")} ${resyncResult.bundles.errors.join(", ")}`,
        resyncResult,
      });
    }

    // ===== SUBSCRIPTION ACTIONS =====
    if (itemType === "subscription") {
      const planId = Number(rawData.planId);

      if (actionType === "pause" || actionType === "resume") {
        const result = await setPlanActive(planId, shop, admin, actionType === "resume");
        return json(result, result.success ? undefined : { status: 500 });
      }

      if (actionType === "delete") {
        const result = await softDeletePlan(planId, shop, admin);
        return json(result, result.success ? undefined : { status: result.error === "Plan not found" ? 404 : 500 });
      }
    }

    // ===== BUNDLE ACTIONS =====
    if (itemType === "bundle") {
      const bundleId = Number(rawData.bundleId);

      if (actionType === "pause" || actionType === "resume") {
        const result = await setBundleActive(bundleId, shop, admin, actionType === "resume");
        return json(result, result.success ? undefined : { status: 500 });
      }

      if (actionType === "delete") {
        const result = await softDeleteBundle(bundleId, shop, admin);
        return json(result, result.success ? undefined : { status: result.error === "Bundle not found" ? 404 : 500 });
      }
    }

    return json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error(`${actionType} action failed:`, error);
    return json({
      success: false,
      error: `Failed to ${actionType}: ${error.message}`,
    }, { status: 500 });
  }
}

// ========== HELPERS ==========
function truncate(str, { length = 25 } = {}) {
  if (!str) return "";
  if (str.length <= length) return str;
  return str.slice(0, length) + "...";
}

function formatDateWords(dateString) {
  if (!dateString) return "";
  const date = new Date(dateString);
  return date.toLocaleString("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function getBundleTypeLabel(type) {
  const labels = {
    fixed: "Fixed Bundle",
    mix_and_match: "Mix & Match",
    tiered: "Tiered",
  };
  return labels[type] || type;
}

// ========== MAIN COMPONENT ==========
export default function PurchaseOptionsPage() {
  const { plans, bundles, appEnv } = useLoaderData();
  const navigate = useNavigate();
  const submit = useSubmit();
  const actionData = useActionData();
  const navigation = useNavigation();
  const seedFetcher = useFetcher();
  const clearFetcher = useFetcher();
  const resyncFetcher = useFetcher();

  // ----- Top-level tab: 0 = Subscriptions, 1 = Bundles (synced with URL ?tab=) -----
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get("tab") === "bundles" ? 1 : 0;
  const [selectedMainTab, setSelectedMainTab] = useState(initialTab);

  const handleMainTabChange = (index: number) => {
    setSelectedMainTab(index);
    setSearchParams({ tab: index === 1 ? "bundles" : "subscriptions" }, { replace: true });
  };

  // ----- Subscription state -----
  const [subQuery, setSubQuery] = useState("");
  const [subSort, setSubSort] = useState("date desc");
  const [subFilterTab, setSubFilterTab] = useState(0);

  // ----- Bundle state -----
  const [bundleQuery, setBundleQuery] = useState("");
  const [bundleSort, setBundleSort] = useState("date desc");
  const [bundleFilterTab, setBundleFilterTab] = useState(0);

  // ----- Banner State -----
  const [banner, setBanner] = useState<{ message: string; tone: 'success' | 'critical' } | null>(null);

  // ----- Modal State -----
  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    action: 'pause' | 'resume' | 'delete' | null;
    item: any | null;
    itemType: 'subscription' | 'bundle' | null;
  }>({
    isOpen: false,
    action: null,
    item: null,
    itemType: null,
  });

  const openModal = (action: 'pause' | 'resume' | 'delete', item: any, itemType: 'subscription' | 'bundle') => {
    setModalState({ isOpen: true, action, item, itemType });
  };

  const closeModal = () => {
    setModalState({ isOpen: false, action: null, item: null, itemType: null });
  };

  const handleConfirmAction = () => {
    if (modalState.item && modalState.action && modalState.itemType) {
      const data: Record<string, string> = {
        action: modalState.action,
        type: modalState.itemType,
      };
      if (modalState.itemType === "subscription") {
        data.planId = modalState.item.id;
      } else {
        data.bundleId = modalState.item.id;
      }
      submit(data, { method: "post" });
      closeModal();
    }
  };

  // Handle action responses
  useEffect(() => {
    if (actionData) {
      if (actionData.success) {
        setBanner({ message: actionData.message, tone: 'success' });
        setTimeout(() => setBanner(null), 5000);
      } else if (actionData.error) {
        setBanner({ message: actionData.error, tone: 'critical' });
        setTimeout(() => setBanner(null), 5000);
      }
    }
  }, [actionData]);

  // Dev-tools fetcher responses (seed + resync)
  useEffect(() => {
    const data: any = seedFetcher.data;
    if (seedFetcher.state === "idle" && data) {
      if (data.success) {
        setBanner({ message: data.message, tone: 'success' });
        setTimeout(() => setBanner(null), 8000);
      } else if (data.error) {
        setBanner({ message: data.error, tone: 'critical' });
        setTimeout(() => setBanner(null), 8000);
      }
    }
  }, [seedFetcher.state, seedFetcher.data]);

  useEffect(() => {
    const data: any = resyncFetcher.data;
    if (resyncFetcher.state === "idle" && data) {
      if (data.success) {
        setBanner({ message: data.message, tone: 'success' });
        setTimeout(() => setBanner(null), 8000);
      } else if (data.error) {
        setBanner({ message: data.error, tone: 'critical' });
        setTimeout(() => setBanner(null), 8000);
      }
    }
  }, [resyncFetcher.state, resyncFetcher.data]);

  useEffect(() => {
    const data: any = clearFetcher.data;
    if (clearFetcher.state === "idle" && data) {
      if (data.success) {
        setBanner({ message: data.message, tone: 'success' });
        setTimeout(() => setBanner(null), 8000);
      } else if (data.error) {
        setBanner({ message: data.error, tone: 'critical' });
        setTimeout(() => setBanner(null), 8000);
      }
    }
  }, [clearFetcher.state, clearFetcher.data]);

  const handleSeedTestPlans = () => {
    const fd = new FormData();
    fd.append("action", "seedTestPlans");
    seedFetcher.submit(fd, { method: "POST" });
  };

  const handleClearTestPlans = () => {
    if (!window.confirm("Delete all seeded test plans and bundles for this shop? This is a hard delete.")) return;
    const fd = new FormData();
    fd.append("action", "clearTestPlans");
    clearFetcher.submit(fd, { method: "POST" });
  };

  const handleResyncMetaobjects = () => {
    const fd = new FormData();
    fd.append("action", "resyncMetaobjects");
    resyncFetcher.submit(fd, { method: "POST" });
  };

  const getModalContent = () => {
    if (!modalState.item) return { heading: '', message: '', actionLabel: '', tone: 'warning' as const };
    const label = modalState.itemType === 'subscription' ? 'Plan' : 'Bundle';
    const title = modalState.item.title;

    switch (modalState.action) {
      case 'pause':
        return {
          heading: `Pause ${label}`,
          message: `Are you sure you want to pause "${title}"? It will no longer be available to customers.`,
          actionLabel: `Pause ${label}`,
          tone: 'warning' as const,
        };
      case 'resume':
        return {
          heading: `${modalState.itemType === 'bundle' ? 'Activate' : 'Resume'} ${label}`,
          message: `Are you sure you want to ${modalState.itemType === 'bundle' ? 'activate' : 'resume'} "${title}"? It will become available to customers again.`,
          actionLabel: `${modalState.itemType === 'bundle' ? 'Activate' : 'Resume'} ${label}`,
          tone: 'success' as const,
        };
      case 'delete':
        return {
          heading: `Delete ${label}`,
          message: `Are you sure you want to permanently delete "${title}"? This action cannot be undone.`,
          actionLabel: `Delete ${label}`,
          tone: 'critical' as const,
        };
      default:
        return { heading: '', message: '', actionLabel: '', tone: 'warning' as const };
    }
  };

  // ===== SUBSCRIPTION FILTERING =====
  const subFilterTabs = [
    { id: "all", content: "All", panelID: "sub-all" },
    { id: "active", content: "Active", panelID: "sub-active" },
    { id: "inactive", content: "Inactive", panelID: "sub-inactive" },
    { id: "deleted", content: "Deleted", panelID: "sub-deleted" },
  ];

  // All tab excludes soft-deleted rows; deleted rows live only in the Deleted tab.
  let filteredPlans = plans.filter(p => !p.deletedAt);
  if (subFilterTab === 1) filteredPlans = plans.filter(p => p.active && !p.deletedAt);
  if (subFilterTab === 2) filteredPlans = plans.filter(p => !p.active && !p.deletedAt);
  if (subFilterTab === 3) filteredPlans = plans.filter(p => p.deletedAt);
  if (subQuery) {
    filteredPlans = filteredPlans.filter(plan =>
      (plan.title || "").toLowerCase().includes(subQuery.toLowerCase())
    );
  }
  if (subSort === "date desc") filteredPlans.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  else if (subSort === "date asc") filteredPlans.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  else if (subSort === "title asc") filteredPlans.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  else if (subSort === "title desc") filteredPlans.sort((a, b) => (b.title || "").localeCompare(a.title || ""));

  const subRows = filteredPlans.map(plan => [
    <Link to={`/app/subscribe/${plan.id}`} key={plan.id}>
      {truncate(plan.title)}
    </Link>,
    plan.deletedAt
      ? <Badge tone="critical">Deleted</Badge>
      : (plan.active ? <Badge tone="success">Active</Badge> : <Badge tone="critical">Inactive</Badge>),
    plan.metaobjectSynced ? <Badge tone="info">Synced</Badge> : <Badge tone="warning">Not synced</Badge>,
    `${plan.products?.length || 0} products`,
    `${plan.options?.length || 0} options`,
    formatDateWords(plan.createdAt),
    plan.deletedAt ? null : (
      <ButtonGroup variant="segmented" key={`sub-actions-${plan.id}`}>
        <Button size="slim" icon={EditIcon} onClick={() => navigate(`/app/subscribe/${plan.id}`)}>Edit</Button>
        <Button size="slim" tone={plan.active ? "warning" : "success"} onClick={() => openModal(plan.active ? 'pause' : 'resume', plan, 'subscription')}>
          {plan.active ? "Pause" : "Resume"}
        </Button>
        <Button size="slim" icon={DeleteIcon} tone="critical" onClick={() => openModal('delete', plan, 'subscription')}>Delete</Button>
      </ButtonGroup>
    ),
  ]);

  // ===== BUNDLE FILTERING =====
  const bundleFilterTabs = [
    { id: "all", content: "All", panelID: "bundle-all" },
    { id: "active", content: "Active", panelID: "bundle-active" },
    { id: "inactive", content: "Inactive", panelID: "bundle-inactive" },
    { id: "deleted", content: "Deleted", panelID: "bundle-deleted" },
  ];

  // All tab excludes soft-deleted rows; deleted rows live only in the Deleted tab.
  let filteredBundles = bundles.filter(b => !b.deletedAt);
  if (bundleFilterTab === 1) filteredBundles = bundles.filter(b => b.active && !b.deletedAt);
  if (bundleFilterTab === 2) filteredBundles = bundles.filter(b => !b.active && !b.deletedAt);
  if (bundleFilterTab === 3) filteredBundles = bundles.filter(b => b.deletedAt);
  if (bundleQuery) {
    filteredBundles = filteredBundles.filter(bundle =>
      (bundle.title || "").toLowerCase().includes(bundleQuery.toLowerCase())
    );
  }
  if (bundleSort === "date desc") filteredBundles.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  else if (bundleSort === "date asc") filteredBundles.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  else if (bundleSort === "title asc") filteredBundles.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  else if (bundleSort === "title desc") filteredBundles.sort((a, b) => (b.title || "").localeCompare(a.title || ""));

  const bundleRows = filteredBundles.map(bundle => [
    <Link to={`/app/bundle/${bundle.id}`} key={bundle.id}>
      {truncate(bundle.title)}
    </Link>,
    bundle.deletedAt
      ? <Badge tone="critical">Deleted</Badge>
      : (bundle.active ? <Badge tone="success">Active</Badge> : <Badge tone="critical">Inactive</Badge>),
    bundle.metaobjectSynced ? <Badge tone="info">Synced</Badge> : <Badge tone="warning">Not synced</Badge>,
    <Badge>{getBundleTypeLabel(bundle.bundle_type)}</Badge>,
    `${bundle.productsCount || 0} products`,
    formatDateWords(bundle.createdAt),
    bundle.deletedAt ? null : (
      <ButtonGroup variant="segmented" key={`bundle-actions-${bundle.id}`}>
        <Button size="slim" icon={EditIcon} onClick={() => navigate(`/app/bundle/${bundle.id}`)}>Edit</Button>
        <Button size="slim" tone={bundle.active ? "warning" : "success"} onClick={() => openModal(bundle.active ? 'pause' : 'resume', bundle, 'bundle')}>
          {bundle.active ? "Pause" : "Activate"}
        </Button>
        <Button size="slim" icon={DeleteIcon} tone="critical" onClick={() => openModal('delete', bundle, 'bundle')}>Delete</Button>
      </ButtonGroup>
    ),
  ]);

  // ===== MAIN TABS =====
  const mainTabs = [
    { id: "subscriptions", content: `Product Subscriptions (${plans.length})`, panelID: "subscriptions-panel" },
    { id: "bundles", content: `Bundle Subscriptions (${bundles.length})`, panelID: "bundles-panel" },
  ];

  const sortOptions = [
    { label: "Date Created (Newest)", value: "date desc" },
    { label: "Date Created (Oldest)", value: "date asc" },
    { label: "Title (A-Z)", value: "title asc" },
    { label: "Title (Z-A)", value: "title desc" },
  ];

  return (
    <Page
      title="Manage Purchase Options"
      backAction={{ content: "Dashboard", url: "/app" }}
      primaryAction={{
        content: selectedMainTab === 0 ? "Create Plan" : "Create Bundle",
        icon: PlusIcon,
        onAction: () => navigate(selectedMainTab === 0 ? "/app/subscribe/new" : "/app/bundle/new"),
      }}
    >
      <BlockStack gap="400">
        {/* Success/Error Banner */}
        {banner && (
          <Banner tone={banner.tone} onDismiss={() => setBanner(null)}>
            {banner.message}
          </Banner>
        )}

        {/* Dev tools — visible only on stage/dev deployments */}
        {appEnv !== "production" && (
          <Card>
            <BlockStack gap="200">
              <InlineStack gap="200" blockAlign="center">
                <Text as="span" variant="headingSm">Dev tools</Text>
                <Badge tone="warning">{appEnv}</Badge>
              </InlineStack>
              <Text as="p" variant="bodySm" tone="subdued">
                Quickly populate this store with test plans/bundles, or resync all metaobjects.
              </Text>
              <InlineStack gap="200">
                <Button
                  loading={seedFetcher.state !== "idle"}
                  disabled={seedFetcher.state !== "idle"}
                  onClick={handleSeedTestPlans}
                >
                  Seed test plans
                </Button>
                <Button
                  loading={clearFetcher.state !== "idle"}
                  disabled={clearFetcher.state !== "idle"}
                  tone="critical"
                  onClick={handleClearTestPlans}
                >
                  Clear test plans
                </Button>
                <Button
                  loading={resyncFetcher.state !== "idle"}
                  disabled={resyncFetcher.state !== "idle"}
                  onClick={handleResyncMetaobjects}
                >
                  Resync metaobjects
                </Button>
              </InlineStack>
            </BlockStack>
          </Card>
        )}

        {/* Main Tabs */}
        <Card>
          <Tabs tabs={mainTabs} selected={selectedMainTab} onSelect={handleMainTabChange} />
        </Card>

        {/* ===== SUBSCRIPTION PLANS TAB ===== */}
        {selectedMainTab === 0 && (
          <>
            {/* Stats */}
            <div style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: "16px",
            }}>
              <Card>
                <div style={{ textAlign: "center", padding: "8px 0" }}>
                  <Text variant="bodyLg" fontWeight="semibold" tone="success">{plans.filter(p => p.active).length}</Text>
                  <Text variant="bodySm" tone="subdued">Active</Text>
                </div>
              </Card>
              <Card>
                <div style={{ textAlign: "center", padding: "8px 0" }}>
                  <Text variant="bodyLg" fontWeight="semibold">{plans.length}</Text>
                  <Text variant="bodySm" tone="subdued">Total Plans</Text>
                </div>
              </Card>
              <Card>
                <div style={{ textAlign: "center", padding: "8px 0" }}>
                  <Text variant="bodyLg" fontWeight="semibold" tone="info">
                    {plans.reduce((sum, p) => sum + (p.products?.length || 0), 0)}
                  </Text>
                  <Text variant="bodySm" tone="subdued">Products</Text>
                </div>
              </Card>
              <Card>
                <div style={{ textAlign: "center", padding: "8px 0" }}>
                  <Text variant="bodyLg" fontWeight="semibold" tone="warning">
                    {plans.reduce((sum, p) => sum + (p.options?.length || 0), 0)}
                  </Text>
                  <Text variant="bodySm" tone="subdued">Options</Text>
                </div>
              </Card>
            </div>

            {/* Search + Sort */}
            <Card>
              <InlineStack gap="400" align="space-between" blockAlign="center">
                <div style={{ flexGrow: 1, maxWidth: "400px" }}>
                  <TextField
                    label=""
                    value={subQuery}
                    onChange={setSubQuery}
                    placeholder="Search plans"
                    clearButton
                    onClearButtonClick={() => setSubQuery("")}
                    autoComplete="off"
                  />
                </div>
                <Select label="" options={sortOptions} value={subSort} onChange={setSubSort} />
              </InlineStack>
            </Card>

            {/* Filter Tabs */}
            <Card>
              <Tabs tabs={subFilterTabs} selected={subFilterTab} onSelect={setSubFilterTab} />
            </Card>

            {/* Table or Empty State */}
            {plans.length === 0 ? (
              <Card>
                <div style={{ padding: "60px 20px", textAlign: "center", maxWidth: "400px", margin: "0 auto" }}>
                  <Text variant="headingLg" fontWeight="semibold">No subscription plans yet</Text>
                  <div style={{ marginTop: "12px", marginBottom: "24px" }}>
                    <Text variant="bodyLg" tone="subdued">
                      Create your first subscription plan to start offering recurring products to customers.
                    </Text>
                  </div>
                  <Button variant="primary" size="large" icon={PlusIcon} onClick={() => navigate("/app/subscribe/new")}>
                    Create Your First Plan
                  </Button>
                </div>
              </Card>
            ) : (
              <Card padding="0">
                <DataTable
                  columnContentTypes={["text", "text", "text", "text", "text", "text", "text"]}
                  headings={["Plan Name", "Status", "Theme Sync", "Products", "Options", "Date Created", "Actions"]}
                  rows={subRows}
                  footerContent={filteredPlans.length > 0
                    ? `Showing ${filteredPlans.length} of ${plans.length} plans`
                    : undefined
                  }
                />
              </Card>
            )}
          </>
        )}

        {/* ===== BUNDLES TAB ===== */}
        {selectedMainTab === 1 && (
          <>
            {/* Stats */}
            <div style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: "16px",
            }}>
              <Card>
                <div style={{ textAlign: "center", padding: "8px 0" }}>
                  <Text variant="bodyLg" fontWeight="semibold" tone="success">{bundles.filter(b => b.active).length}</Text>
                  <Text variant="bodySm" tone="subdued">Active</Text>
                </div>
              </Card>
              <Card>
                <div style={{ textAlign: "center", padding: "8px 0" }}>
                  <Text variant="bodyLg" fontWeight="semibold">{bundles.length}</Text>
                  <Text variant="bodySm" tone="subdued">Total Bundles</Text>
                </div>
              </Card>
              <Card>
                <div style={{ textAlign: "center", padding: "8px 0" }}>
                  <Text variant="bodyLg" fontWeight="semibold" tone="info">
                    {bundles.reduce((sum, b) => sum + (b.productsCount || 0), 0)}
                  </Text>
                  <Text variant="bodySm" tone="subdued">Total Products</Text>
                </div>
              </Card>
            </div>

            {/* Search + Sort */}
            <Card>
              <InlineStack gap="400" align="space-between" blockAlign="center">
                <div style={{ flexGrow: 1, maxWidth: "400px" }}>
                  <TextField
                    label=""
                    value={bundleQuery}
                    onChange={setBundleQuery}
                    placeholder="Search bundles"
                    clearButton
                    onClearButtonClick={() => setBundleQuery("")}
                    autoComplete="off"
                  />
                </div>
                <Select label="" options={sortOptions} value={bundleSort} onChange={setBundleSort} />
              </InlineStack>
            </Card>

            {/* Filter Tabs */}
            <Card>
              <Tabs tabs={bundleFilterTabs} selected={bundleFilterTab} onSelect={setBundleFilterTab} />
            </Card>

            {/* Table or Empty State */}
            {bundles.length === 0 ? (
              <Card>
                <div style={{ padding: "60px 20px", textAlign: "center", maxWidth: "400px", margin: "0 auto" }}>
                  <Text variant="headingLg" as="h2" fontWeight="semibold">No bundles yet</Text>
                  <div style={{ marginTop: "12px", marginBottom: "24px" }}>
                    <Text variant="bodyLg" as="p" tone="subdued">
                      Create your first bundle to offer product packages to customers at special prices.
                    </Text>
                  </div>
                  <Button variant="primary" size="large" icon={PlusIcon} onClick={() => navigate("/app/bundle/new")}>
                    Create Your First Bundle
                  </Button>
                </div>
              </Card>
            ) : (
              <Card padding="0">
                <DataTable
                  columnContentTypes={["text", "text", "text", "text", "text", "text", "text"]}
                  headings={["Bundle Name", "Status", "Theme Sync", "Type", "Products", "Date Created", "Actions"]}
                  rows={bundleRows}
                  footerContent={filteredBundles.length > 0
                    ? `Showing ${filteredBundles.length} of ${bundles.length} bundles`
                    : undefined
                  }
                />
              </Card>
            )}
          </>
        )}
      </BlockStack>

      {/* Confirmation Modal */}
      <Modal
        open={modalState.isOpen}
        onClose={closeModal}
        title={getModalContent().heading}
        primaryAction={{
          content: getModalContent().actionLabel,
          onAction: handleConfirmAction,
          tone: getModalContent().tone,
        }}
        secondaryActions={[{ content: 'Cancel', onAction: closeModal }]}
      >
        <Modal.Section>
          <Text as="p">{getModalContent().message}</Text>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
