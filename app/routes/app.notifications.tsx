import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate, useSearchParams, useFetcher } from "@remix-run/react";
import {
  Page,
  Tabs,
  Card,
  Text,
  Badge,
  Button,
  EmptyState,
  BlockStack,
  InlineStack,
  Box,
  Divider,
} from "@shopify/polaris";
import { useCallback, useState } from "react";

import { authenticate } from "../shopify.server";
import {
  getAdminNotifications,
  getUnreadCountsByCategory,
  markAsRead,
  markAllAsRead,
} from "../services/admin-notifications.server";

// ==================== LOADER ====================

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  const category = url.searchParams.get("category") || "all";

  const [notifications, unreadCounts] = await Promise.all([
    getAdminNotifications(shop, {
      category: category === "all" ? undefined : category,
      limit: 50,
    }),
    getUnreadCountsByCategory(shop),
  ]);

  return json({ notifications, unreadCounts, selectedCategory: category });
};

// ==================== ACTION ====================

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = formData.get("intent");

  if (intent === "mark_read") {
    const id = Number(formData.get("id"));
    if (id) await markAsRead(shop, id);
  } else if (intent === "mark_all_read") {
    const category = formData.get("category") as string;
    await markAllAsRead(shop, category || undefined);
  }

  return json({ success: true });
};

// ==================== TABS ====================

const TAB_CONFIG = [
  { id: "all", content: "All" },
  { id: "action_required", content: "Action Required" },
  { id: "purchases", content: "Purchases" },
  { id: "payments", content: "Payments" },
  { id: "schedule", content: "Schedule" },
  { id: "customer_requests", content: "Customer Requests" },
  { id: "system", content: "System" },
];

// ==================== HELPERS ====================

const SEVERITY_TONE: Record<string, "critical" | "warning" | "info"> = {
  critical: "critical",
  warning: "warning",
  info: "info",
};

const CATEGORY_LABELS: Record<string, string> = {
  purchases: "Purchases",
  payments: "Payments",
  schedule: "Schedule",
  customer_requests: "Customer",
  system: "System",
};

const ACCENT_COLORS: Record<string, string> = {
  critical: "#e51c00",
  warning: "#b98900",
  info: "#999",
};

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function groupByDay(notifications: any[]): { label: string; items: any[] }[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 86400000);

  const groups: Record<string, any[]> = { Today: [], Yesterday: [], Earlier: [] };

  for (const n of notifications) {
    const d = new Date(n.created_at);
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    if (day.getTime() >= today.getTime()) {
      groups.Today.push(n);
    } else if (day.getTime() >= yesterday.getTime()) {
      groups.Yesterday.push(n);
    } else {
      groups.Earlier.push(n);
    }
  }

  return Object.entries(groups)
    .filter(([_, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }));
}

// ==================== COMPONENT ====================

export default function NotificationsPage() {
  const { notifications, unreadCounts, selectedCategory } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fetcher = useFetcher();

  const selectedTabIndex = TAB_CONFIG.findIndex((t) => t.id === selectedCategory);

  const handleTabChange = useCallback(
    (index: number) => {
      const tab = TAB_CONFIG[index];
      navigate(`/app/notifications?category=${tab.id}`);
    },
    [navigate],
  );

  const handleMarkRead = useCallback(
    (id: number) => {
      fetcher.submit({ intent: "mark_read", id: String(id) }, { method: "post" });
    },
    [fetcher],
  );

  const handleMarkAllRead = useCallback(() => {
    fetcher.submit(
      { intent: "mark_all_read", category: selectedCategory },
      { method: "post" },
    );
  }, [fetcher, selectedCategory]);

  const handleViewNotification = useCallback(
    (notification: any) => {
      if (!notification.is_read) {
        handleMarkRead(notification.id);
      }
      if (notification.redirect_url) {
        navigate(notification.redirect_url);
      }
    },
    [handleMarkRead, navigate],
  );

  const tabs = TAB_CONFIG.map((tab) => {
    const count = unreadCounts[tab.id] || 0;
    return {
      id: tab.id,
      content: count > 0 ? `${tab.content} (${count})` : tab.content,
    };
  });

  const grouped = groupByDay(notifications);
  const hasUnread = (unreadCounts[selectedCategory] || 0) > 0;

  return (
    <Page title="Notifications">
      <BlockStack gap="400">
        <Tabs tabs={tabs} selected={selectedTabIndex >= 0 ? selectedTabIndex : 0} onSelect={handleTabChange}>
          {hasUnread && (
            <Box paddingBlockStart="300" paddingBlockEnd="200" paddingInlineEnd="400">
              <InlineStack align="end">
                <Button variant="plain" onClick={handleMarkAllRead}>
                  Mark all as read
                </Button>
              </InlineStack>
            </Box>
          )}

          {notifications.length === 0 ? (
            <Box padding="800">
              <EmptyState
                heading="Nothing to show here yet"
                image=""
              >
                <p>We'll notify you when there's activity.</p>
              </EmptyState>
            </Box>
          ) : (
            <BlockStack gap="400">
              {grouped.map((group) => (
                <Box key={group.label} paddingBlockStart="300">
                  <Box paddingInlineStart="400" paddingBlockEnd="200">
                    <Text variant="headingSm" as="h3">
                      {group.label}
                    </Text>
                  </Box>
                  <Card padding="0">
                    <BlockStack>
                      {group.items.map((n: any, idx: number) => (
                        <div key={n.id}>
                          {idx > 0 && <Divider />}
                          <div
                            style={{
                              display: "flex",
                              cursor: "pointer",
                              padding: "12px 16px",
                              background: n.is_read ? "transparent" : "#f6f6f7",
                              borderLeft: `4px solid ${ACCENT_COLORS[n.severity] || ACCENT_COLORS.info}`,
                            }}
                            onClick={() => handleViewNotification(n)}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <InlineStack gap="200" align="start" blockAlign="center">
                                <Text variant="bodyMd" as="span" fontWeight={n.is_read ? "regular" : "bold"}>
                                  {n.title}
                                </Text>
                              </InlineStack>
                              {n.subline && (
                                <Box paddingBlockStart="100">
                                  <Text variant="bodySm" as="p" tone="subdued">
                                    {n.subline}
                                  </Text>
                                </Box>
                              )}
                              <Box paddingBlockStart="100">
                                <InlineStack gap="200">
                                  <Badge tone={SEVERITY_TONE[n.severity]}>{n.severity}</Badge>
                                  <Badge>{CATEGORY_LABELS[n.category] || n.category}</Badge>
                                  <Text variant="bodySm" as="span" tone="subdued">
                                    {formatRelativeTime(n.created_at)}
                                  </Text>
                                </InlineStack>
                              </Box>
                            </div>
                            {n.redirect_url && (
                              <div style={{ display: "flex", alignItems: "center", paddingLeft: "12px" }}>
                                <Button variant="plain" size="slim">
                                  View
                                </Button>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </BlockStack>
                  </Card>
                </Box>
              ))}
            </BlockStack>
          )}
        </Tabs>
      </BlockStack>
    </Page>
  );
}
