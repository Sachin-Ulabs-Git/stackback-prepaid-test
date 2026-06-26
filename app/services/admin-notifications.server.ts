import { db } from "../db.server";
import { adminNotificationsTable } from "../../drizzle/schema";
import { eq, and, desc, sql, isNull } from "drizzle-orm";

// ==================== TEMPLATE DEFINITIONS ====================

interface NotificationTemplate {
  category: string;
  severity: "info" | "warning" | "critical";
  action_required: boolean;
  title: (d: any) => string;
  subline: (d: any) => string;
  redirect: (d: any) => string | null;
  entity_type: string;
}

const NOTIFICATION_TEMPLATES: Record<string, NotificationTemplate> = {
  // ---- Purchases ----
  purchase_new_prepaid: {
    category: "purchases",
    severity: "info",
    action_required: false,
    title: (d) => `New prepaid subscription — ${d.plan_name} · ${d.customer_name} · ${d.amount} ${d.currency}`,
    subline: (d) => `${d.delivery_count} deliveries · Starts ${d.first_delivery_date}`,
    redirect: (d) => `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },
  purchase_new_payg: {
    category: "purchases",
    severity: "info",
    action_required: false,
    title: (d) => `New PAYG subscription — ${d.plan_name} · ${d.customer_name}`,
    subline: (d) => `Next delivery ${d.next_delivery_date} · ${d.amount} ${d.currency}`,
    redirect: (d) => `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },
  purchase_new_bundle: {
    category: "purchases",
    severity: "info",
    action_required: false,
    title: (d) => `Bundle purchased — ${d.bundle_name} · ${d.customer_name}`,
    subline: (d) => `${d.amount} ${d.currency}`,
    redirect: (d) => d.subscription_id ? `/app/bundle-order/${d.subscription_id}` : null,
    entity_type: "bundle",
  },

  // ---- Payments ----
  payg_invoice_created: {
    category: "payments",
    severity: "info",
    action_required: false,
    title: (d) => `Invoice created — Delivery #${d.delivery_number}`,
    subline: (d) => `${d.amount} ${d.currency} · ${d.customer_name}`,
    redirect: (d) => `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },
  payg_payment_received: {
    category: "payments",
    severity: "info",
    action_required: false,
    title: (d) => `Payment received — Delivery #${d.delivery_number}`,
    subline: (d) => `${d.amount} ${d.currency} · ${d.customer_name}`,
    redirect: (d) => `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },
  payg_payment_overdue: {
    category: "payments",
    severity: "critical",
    action_required: true,
    title: (d) => `Payment overdue — Delivery #${d.delivery_number} blocked`,
    subline: (d) => `${d.customer_name} · ${d.amount} ${d.currency}`,
    redirect: (d) => `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },

  // ---- Schedule ----
  push_to_shopify_success: {
    category: "schedule",
    severity: "info",
    action_required: false,
    title: (d) => `Delivery #${d.delivery_number} pushed to Shopify`,
    subline: (d) => `${d.customer_name} · Order ${d.order_name || "pending"}`,
    redirect: (d) => d.is_bundle ? `/app/bundle-order/${d.subscription_id}` : `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },
  push_to_shopify_failed: {
    category: "schedule",
    severity: "critical",
    action_required: true,
    title: (d) => `Push failed — Delivery #${d.delivery_number}`,
    subline: (d) => `${d.reason || "Unknown error"} · ${d.customer_name || ""}`,
    redirect: (d) => d.is_bundle ? `/app/bundle-order/${d.subscription_id}` : `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },

  // ---- Customer Requests ----
  cancel_request_received: {
    category: "customer_requests",
    severity: "warning",
    action_required: true,
    title: (d) => `Cancellation requested — ${d.subscription_code}`,
    subline: (d) => `${d.customer_name} · ${d.plan_name || ""}`,
    redirect: (d) => d.is_bundle ? `/app/bundle-order/${d.subscription_id}` : `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },
  pause_activated: {
    category: "customer_requests",
    severity: "info",
    action_required: false,
    title: (d) => `Subscription paused — ${d.subscription_code}`,
    subline: (d) => `${d.customer_name}`,
    redirect: (d) => d.is_bundle ? `/app/bundle-order/${d.subscription_id}` : `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },
  reschedule_requested: {
    category: "customer_requests",
    severity: "info",
    action_required: false,
    title: (d) => `Reschedule requested — Delivery #${d.delivery_number}`,
    subline: (d) => `${d.old_date || ""} → ${d.new_date || ""} · ${d.customer_name}`,
    redirect: (d) => d.is_bundle ? `/app/bundle-order/${d.subscription_id}` : `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },
  edit_applied: {
    category: "customer_requests",
    severity: "info",
    action_required: false,
    title: (d) => `Delivery #${d.delivery_number} updated · ${d.customer_name}`,
    subline: (d) => d.summary || "Edit applied",
    redirect: (d) => d.is_bundle ? `/app/bundle-order/${d.subscription_id}` : `/app/subscribe-order/${d.subscription_id}`,
    entity_type: "subscription",
  },

  // ---- System ----
  plan_limit_reached: {
    category: "system",
    severity: "warning",
    action_required: true,
    title: (d) => `Limit reached — ${d.limit_name || "Subscription limit"}`,
    subline: (d) => "Upgrade plan now",
    redirect: () => "/app/billing",
    entity_type: "system",
  },
};

// ==================== CREATE ====================

export async function createAdminNotification(
  shop: string,
  templateKey: string,
  data: Record<string, any>,
): Promise<void> {
  try {
    const template = NOTIFICATION_TEMPLATES[templateKey];
    if (!template) {
      console.warn(`[admin-notifications] Unknown template: ${templateKey}`);
      return;
    }

    await db.insert(adminNotificationsTable).values({
      shop,
      template_key: templateKey,
      category: template.category,
      severity: template.severity,
      title: template.title(data),
      subline: template.subline(data),
      redirect_url: template.redirect(data),
      entity_type: template.entity_type,
      entity_id: data.subscription_id?.toString() || data.entity_id?.toString() || null,
      metadata: data,
      action_required: template.action_required,
    });
  } catch (error) {
    console.error(`[admin-notifications] Failed to create notification (${templateKey}):`, error);
  }
}

// ==================== READ ====================

export async function getAdminNotifications(
  shop: string,
  options: { category?: string; limit?: number; offset?: number } = {},
): Promise<any[]> {
  const { category, limit = 50, offset = 0 } = options;

  const conditions = [eq(adminNotificationsTable.shop, shop)];

  if (category === "action_required") {
    conditions.push(eq(adminNotificationsTable.action_required, true));
  } else if (category && category !== "all") {
    conditions.push(eq(adminNotificationsTable.category, category));
  }

  return db
    .select()
    .from(adminNotificationsTable)
    .where(and(...conditions))
    .orderBy(desc(adminNotificationsTable.created_at))
    .limit(limit)
    .offset(offset);
}

export async function getUnreadCountsByCategory(
  shop: string,
): Promise<Record<string, number>> {
  const rows = await db
    .select({
      category: adminNotificationsTable.category,
      action_required: adminNotificationsTable.action_required,
      count: sql<number>`count(*)::int`,
    })
    .from(adminNotificationsTable)
    .where(
      and(
        eq(adminNotificationsTable.shop, shop),
        eq(adminNotificationsTable.is_read, false),
      ),
    )
    .groupBy(adminNotificationsTable.category, adminNotificationsTable.action_required);

  const counts: Record<string, number> = { all: 0, action_required: 0 };
  for (const row of rows) {
    counts[row.category] = (counts[row.category] || 0) + row.count;
    counts.all += row.count;
    if (row.action_required) {
      counts.action_required += row.count;
    }
  }
  return counts;
}

// ==================== UPDATE ====================

export async function markAsRead(shop: string, id: number): Promise<void> {
  await db
    .update(adminNotificationsTable)
    .set({ is_read: true, read_at: new Date() })
    .where(
      and(
        eq(adminNotificationsTable.id, id),
        eq(adminNotificationsTable.shop, shop),
      ),
    );
}

export async function markAllAsRead(
  shop: string,
  category?: string,
): Promise<void> {
  const conditions = [
    eq(adminNotificationsTable.shop, shop),
    eq(adminNotificationsTable.is_read, false),
  ];

  if (category === "action_required") {
    conditions.push(eq(adminNotificationsTable.action_required, true));
  } else if (category && category !== "all") {
    conditions.push(eq(adminNotificationsTable.category, category));
  }

  await db
    .update(adminNotificationsTable)
    .set({ is_read: true, read_at: new Date() })
    .where(and(...conditions));
}
