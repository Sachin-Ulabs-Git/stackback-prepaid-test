/**
 * Canonical customer contact (email + phone).
 *
 * Source of truth = the `customers` table. resolveCustomerContact reads it, falls
 * back to the values the caller passed, then to the Shopify customer record
 * (authoritative backfill), and writes back anything recovered so the table
 * self-heals. Used by the notification dispatcher for BOTH email and WhatsApp.
 *
 * Write-back is a direct upsert (not createOrUpdateCustomer) so it doesn't touch
 * number_of_subscriptions — this only patches contact fields.
 */

import { db } from "../db.server";
import { customerTable, subscriptionDetailsTable, bundleDetailsTable } from "../../drizzle/schema";
import { and, eq } from "drizzle-orm";
import { unauthenticated } from "../shopify.server";

export interface CustomerContact {
  email: string | null;
  phone: string | null;
}

export interface ResolveContactCtx {
  subscriptionId?: number | string | null;
  subscriptionType?: string | null; // 'subscription' | 'bundle'
  shopifyCustomerId?: string | null;
  fallbackEmail?: string | null;
  fallbackPhone?: string | null;
}

const valid = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

// Email must look real — a non-empty sentinel like "Unknown" is NOT a usable email,
// so it counts as MISSING (triggers the Shopify backfill and gets overwritten on write-back).
const isEmail = (v: unknown): v is string =>
  typeof v === "string" && /\S+@\S+\.\S+/.test(v.trim());

/** sub/bundle row → shopify_customer_id (so contact can be read from the customer). */
async function lookupShopifyCustomerId(
  shop: string,
  subscriptionId: unknown,
  subscriptionType: unknown,
): Promise<string | null> {
  const id = Number(subscriptionId);
  if (!id || Number.isNaN(id)) return null;
  const table = subscriptionType === "bundle" ? bundleDetailsTable : subscriptionDetailsTable;
  const rows = await db
    .select({ scid: table.shopify_customer_id })
    .from(table)
    .where(and(eq(table.id, id), eq(table.shop, shop)))
    .limit(1);
  return rows[0]?.scid ?? null;
}

/** Authoritative backfill: fetch email+phone from the Shopify customer record. Nulls on error. */
export async function fetchShopifyCustomerContact(
  shop: string,
  shopifyCustomerId: string,
): Promise<CustomerContact> {
  try {
    const gid = shopifyCustomerId.startsWith("gid://")
      ? shopifyCustomerId
      : `gid://shopify/Customer/${shopifyCustomerId}`;
    const { admin } = await unauthenticated.admin(shop);
    const res = await admin.graphql(
      `#graphql
      query GetCustomerContact($id: ID!) {
        customer(id: $id) { email phone }
      }`,
      { variables: { id: gid } },
    );
    const body: any = await res.json();
    const c = body?.data?.customer;
    return {
      email: valid(c?.email) ? c.email : null,
      phone: valid(c?.phone) ? c.phone : null,
    };
  } catch (e) {
    console.error(`[contact] Shopify customer fetch failed for ${shop}/${shopifyCustomerId}:`, e);
    return { email: null, phone: null };
  }
}

/**
 * Resolve a customer's best email + phone, with write-back.
 * Order: customers table → caller fallback → Shopify customer record → cache it.
 */
export async function resolveCustomerContact(shop: string, ctx: ResolveContactCtx): Promise<CustomerContact> {
  try {
    const scid = valid(ctx.shopifyCustomerId)
      ? ctx.shopifyCustomerId
      : await lookupShopifyCustomerId(shop, ctx.subscriptionId, ctx.subscriptionType);

    let cachedEmail: string | null = null;
    let cachedPhone: string | null = null;
    if (scid) {
      const rows = await db
        .select({ email: customerTable.email, phone: customerTable.phone })
        .from(customerTable)
        .where(eq(customerTable.shopify_customer_id, scid))
        .limit(1);
      cachedEmail = isEmail(rows[0]?.email) ? rows[0]!.email.trim() : null;
      cachedPhone = valid(rows[0]?.phone) ? rows[0]!.phone : null;
    }

    let email = cachedEmail;
    let phone = cachedPhone;

    // Local fallback — what the caller passed (e.g. sub.customerEmail).
    if (!email && isEmail(ctx.fallbackEmail)) email = ctx.fallbackEmail.trim();
    if (!phone && valid(ctx.fallbackPhone)) phone = ctx.fallbackPhone.trim();

    // Authoritative backfill when still missing.
    if ((!email || !phone) && scid) {
      const remote = await fetchShopifyCustomerContact(shop, scid);
      if (!email && remote.email) email = remote.email;
      if (!phone && remote.phone) phone = remote.phone;
    }

    // Write-back recovered values to the customers table (contact-only upsert).
    if (scid) {
      const patch: { email?: string; phone?: string } = {};
      if (email && !cachedEmail) patch.email = email;
      if (phone && !cachedPhone) patch.phone = phone;
      if (Object.keys(patch).length) {
        try {
          await db
            .insert(customerTable)
            .values({ shopify_customer_id: scid, shop, ...patch })
            .onConflictDoUpdate({
              target: customerTable.shopify_customer_id,
              set: { ...patch, updated_at: new Date() },
            });
        } catch (e) {
          console.error(`[contact] write-back failed for ${shop}/${scid}:`, e);
        }
      }
    }

    return { email: email ?? null, phone: phone ?? null };
  } catch (e) {
    console.error(`[contact] resolveCustomerContact failed for ${shop}:`, e);
    return {
      email: valid(ctx.fallbackEmail) ? ctx.fallbackEmail.trim() : null,
      phone: valid(ctx.fallbackPhone) ? ctx.fallbackPhone.trim() : null,
    };
  }
}
