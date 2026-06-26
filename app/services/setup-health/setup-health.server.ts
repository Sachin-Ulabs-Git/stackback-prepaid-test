// setup-health.server.ts — read-only "truth" checks for a shop's subscription setup.
//
// Detects, with ZERO side effects, the granular health of the three install artifacts:
//   1. Cart transform  — deployed? active?
//   2. Payment For dummy product — id on record? still exists in Shopify?
//   3. Metafield ↔ DB sync — do the shop metafield IDs match settings?
//
// This is the detection half only. Healing lives in setup-health-heal (Phase 2); the
// background sweep + persistence live in setup-health-loop (Phase 3). Nothing here writes.

import {
  getCartTransformFunction,
  checkCartTransformStatus,
  verifyDummyProductExists,
  getDummyProductId,
  getDummyVariantId,
  getShopSettings,
} from "../../models/Subscribe.server";

// Admin client type, derived from an existing consumer so it always matches what these
// functions accept (AdminApiContext is generic and awkward to spell directly).
type AdminApiContext = Parameters<typeof getCartTransformFunction>[0];

export type SetupHealthStatus = "ok" | "degraded" | "broken";

export type SetupHealthProblemCode =
  | "cart_transform_not_deployed" // function not deployed — needs `shopify app deploy` (NOT admin-healable)
  | "cart_transform_inactive" // deployed but not active — healable via activateCartTransform
  | "dummy_product_missing_id" // no Payment For product id on record — healable via recreate
  | "dummy_product_deleted" // id on record but product/variant gone from Shopify — healable via recreate
  | "metafields_out_of_sync"; // shop metafield IDs ≠ settings DB IDs — healable via syncDummyProductIdsToSettings

export interface SetupHealthProblem {
  code: SetupHealthProblemCode;
  severity: "broken" | "degraded";
  message: string;
  healable: boolean;
}

export interface SetupHealth {
  status: SetupHealthStatus;
  cartTransform: { deployed: boolean; active: boolean; functionId: string | null };
  dummyProduct: {
    idOnRecord: boolean;
    exists: boolean;
    productId: string | null;
    variantId: string | null;
  };
  metafieldSync: {
    inSync: boolean;
    metafieldProductId: string | null;
    metafieldVariantId: string | null;
    dbProductId: string | null;
    dbVariantId: string | null;
  };
  problems: SetupHealthProblem[];
  checkedAt: string; // ISO timestamp
  error?: string;
}

/**
 * Pure comparison of shop-metafield IDs vs settings-DB IDs. No I/O.
 * "In sync" means: there is nothing on the Shopify side to drift from, OR both IDs match.
 * (A missing metafield id is reported separately as dummy_product_missing_id, not as drift.)
 */
export function computeMetafieldSync(
  metafieldProductId: string | null,
  metafieldVariantId: string | null,
  dbProductId: string | null,
  dbVariantId: string | null,
): boolean {
  if (!metafieldProductId && !metafieldVariantId) return true;
  return !!(
    metafieldProductId &&
    metafieldVariantId &&
    dbProductId === metafieldProductId &&
    dbVariantId === metafieldVariantId
  );
}

/**
 * Read-only drift detector — the detection-only counterpart of ensureMetafieldDatabaseSync
 * (which also WRITES). Fetches both sides and compares; never calls syncDummyProductIdsToSettings.
 */
export async function detectMetafieldDrift(admin: AdminApiContext, shop: string) {
  const [metafieldProductId, metafieldVariantId, settings] = await Promise.all([
    getDummyProductId(admin),
    getDummyVariantId(admin),
    getShopSettings(shop),
  ]);
  const dbProductId = settings?.dummy_product_id ?? null;
  const dbVariantId = settings?.dummy_variant_id ?? null;
  return {
    inSync: computeMetafieldSync(metafieldProductId, metafieldVariantId, dbProductId, dbVariantId),
    metafieldProductId,
    metafieldVariantId,
    dbProductId,
    dbVariantId,
  };
}

function rollup(problems: SetupHealthProblem[]): SetupHealthStatus {
  if (problems.some((p) => p.severity === "broken")) return "broken";
  if (problems.some((p) => p.severity === "degraded")) return "degraded";
  return "ok";
}

/**
 * Run the full read-only setup health check for one shop. PURE READ — no writes, no healing.
 * Caller (admin re-check / background sweep) is responsible for persisting the result.
 */
export async function checkShopSetupHealth(
  admin: AdminApiContext,
  shop: string,
): Promise<SetupHealth> {
  const checkedAt = new Date().toISOString();

  try {
    const [cartTransformFunction, cartTransformStatus, metafieldProductId, metafieldVariantId, settings] =
      await Promise.all([
        getCartTransformFunction(admin),
        checkCartTransformStatus(admin),
        getDummyProductId(admin),
        getDummyVariantId(admin),
        getShopSettings(shop),
      ]);

    const dbProductId = settings?.dummy_product_id ?? null;
    const dbVariantId = settings?.dummy_variant_id ?? null;

    // Prefer Shopify metafield IDs (source of truth), fall back to DB.
    const productId = metafieldProductId ?? dbProductId;
    const variantId = metafieldVariantId ?? dbVariantId;
    const idOnRecord = !!(productId && variantId);

    const exists = idOnRecord
      ? await verifyDummyProductExists(admin, productId as string, variantId as string)
      : false;

    const deployed = !!cartTransformFunction;
    const active = !!cartTransformStatus?.isActive;
    const functionId = cartTransformFunction?.id ?? null;

    const inSync = computeMetafieldSync(metafieldProductId, metafieldVariantId, dbProductId, dbVariantId);

    const problems: SetupHealthProblem[] = [];

    // Cart transform
    if (!deployed) {
      problems.push({
        code: "cart_transform_not_deployed",
        severity: "broken",
        message: "Cart transform function is not deployed — run `shopify app deploy`.",
        healable: false,
      });
    } else if (!active) {
      problems.push({
        code: "cart_transform_inactive",
        severity: "broken",
        message: "Cart transform is deployed but not active.",
        healable: true,
      });
    }

    // Payment For product
    if (!idOnRecord) {
      problems.push({
        code: "dummy_product_missing_id",
        severity: "broken",
        message: "No Payment For product id on record for this shop.",
        healable: true,
      });
    } else if (!exists) {
      problems.push({
        code: "dummy_product_deleted",
        severity: "broken",
        message: "The Payment For product/variant no longer exists in Shopify.",
        healable: true,
      });
    }

    // Metafield ↔ DB sync (only meaningful when an id is on record)
    if (idOnRecord && !inSync) {
      problems.push({
        code: "metafields_out_of_sync",
        severity: "degraded",
        message: "Shop metafield IDs do not match the settings DB.",
        healable: true,
      });
    }

    return {
      status: rollup(problems),
      cartTransform: { deployed, active, functionId },
      dummyProduct: { idOnRecord, exists, productId: productId ?? null, variantId: variantId ?? null },
      metafieldSync: { inSync, metafieldProductId, metafieldVariantId, dbProductId, dbVariantId },
      problems,
      checkedAt,
    };
  } catch (error: any) {
    // A check that itself errors is "broken" with an explicit error — never silently "ok".
    return {
      status: "broken",
      cartTransform: { deployed: false, active: false, functionId: null },
      dummyProduct: { idOnRecord: false, exists: false, productId: null, variantId: null },
      metafieldSync: {
        inSync: false,
        metafieldProductId: null,
        metafieldVariantId: null,
        dbProductId: null,
        dbVariantId: null,
      },
      problems: [],
      checkedAt,
      error: error?.message ?? String(error),
    };
  }
}
