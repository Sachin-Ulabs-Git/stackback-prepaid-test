import { redirect } from "@remix-run/node";
import { and, eq } from "drizzle-orm";
import { db } from "../db.server";
import { adminUsersTable } from "../../drizzle/schema";
import { getSession } from "../admin-session";

/**
 * Look up an email in the admin allowlist. Returns the row only when the
 * email exists AND is active. Email is matched lowercased.
 */
export async function getActiveAdmin(email: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;

  const [row] = await db
    .select()
    .from(adminUsersTable)
    .where(
      and(eq(adminUsersTable.email, normalized), eq(adminUsersTable.is_active, true)),
    )
    .limit(1);

  return row || null;
}

/**
 * Guard for /admin/* loaders/actions. Throws a redirect to /admin/login when
 * there is no valid admin session (no cookie, unknown email, or deactivated).
 * Returns the authenticated team email on success.
 */
export async function requireAdmin(request: Request): Promise<{ email: string }> {
  const session = await getSession(request.headers.get("Cookie"));
  const email = session.get("email") as string | undefined;

  if (!email) {
    throw redirect("/admin/login");
  }

  const admin = await getActiveAdmin(email);
  if (!admin) {
    throw redirect("/admin/login");
  }

  return { email: admin.email };
}
