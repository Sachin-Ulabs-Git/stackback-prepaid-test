/**
 * Canonical human-readable plan/bundle name for notifications.
 *
 * The details rows carry NO plan name — only foreign keys:
 *   subscriptionDetailsTable.planId  → subscribeTable.title
 *   bundleDetailsTable.bundleId      → bundleTable.title
 * (the setup-confirmation path resolves the same titles via fetchSubscriptionData).
 *
 * PAYG dispatch sites historically fell back to the timeline entry's first product
 * title (or a bare code), which renders the wrong {{plan_name}}. This resolver fetches
 * the real title with the same join, then degrades to product title → code → generic.
 *
 * ALWAYS returns a non-empty string — Meta rejects empty WhatsApp text params (131008).
 */

import { db } from "../../db.server";
import {
  subscribeTable,
  bundleTable,
  subscriptionDetailsTable,
  bundleDetailsTable,
} from "../../../drizzle/schema";
import { and, eq } from "drizzle-orm";

export interface ResolvePlanNameOpts {
  /** The details-row primary key (subscription_details.id or bundle_details.id). */
  subscriptionId: number | string;
  isBundle: boolean;
  /** Timeline entry, for the product-title fallback. */
  deliveryData?: any;
  /** subscriptionCode / bundleCode, for the final fallback. */
  code?: string | null;
}

export async function resolvePlanName(shop: string, opts: ResolvePlanNameOpts): Promise<string> {
  try {
    const id = Number(opts.subscriptionId);
    if (id && !Number.isNaN(id)) {
      const rows = opts.isBundle
        ? await db
            .select({ title: bundleTable.title })
            .from(bundleDetailsTable)
            .innerJoin(bundleTable, eq(bundleDetailsTable.bundleId, bundleTable.id))
            .where(and(eq(bundleDetailsTable.id, id), eq(bundleDetailsTable.shop, shop)))
            .limit(1)
        : await db
            .select({ title: subscribeTable.title })
            .from(subscriptionDetailsTable)
            .innerJoin(subscribeTable, eq(subscriptionDetailsTable.planId, subscribeTable.id))
            .where(and(eq(subscriptionDetailsTable.id, id), eq(subscriptionDetailsTable.shop, shop)))
            .limit(1);
      if (rows[0]?.title?.trim()) return rows[0].title.trim();
    }
  } catch (e) {
    console.error(`[plan-name] resolve failed for ${shop}/${opts.subscriptionId}:`, e);
  }

  // Fallbacks (also never empty)
  const pt = opts.deliveryData?.products?.[0]?.productTitle;
  if (typeof pt === "string" && pt.trim()) return pt.trim();
  if (opts.code && String(opts.code).trim()) return String(opts.code).trim();
  return opts.isBundle ? "Your bundle" : "Your subscription";
}
