// setup-health-heal.server.ts — the WRITE half of setup health: persistence + on-demand healing.
//
// Detection (read-only) lives in setup-health.server.ts. This module maps each *healable*
// problem to the existing repair primitive, re-checks afterwards, and persists the truth.
// Triggered explicitly from the admin (per-shop Heal) or the background sweep — never on
// the merchant dashboard load.

import {
  activateCartTransform,
  getCartTransformFunction,
  createFutureDeliveriesProductWithMetafield,
  syncDummyProductIdsToSettings,
  getDummyProductId,
  getDummyVariantId,
  createOrUpdateShopSettings,
} from "../../models/Subscribe.server";
import { checkShopSetupHealth, type SetupHealth } from "./setup-health.server";

type AdminApiContext = Parameters<typeof getCartTransformFunction>[0];

export interface HealResult {
  before: SetupHealth;
  after: SetupHealth;
  actions: string[]; // human-readable list of heals performed
  errors: string[]; // heals that were attempted but failed
}

/**
 * Persist a health result to settings (setup_health blob + checked-at timestamp).
 * Used by both the admin re-check (detect + persist) and the background sweep.
 */
export async function persistSetupHealth(shop: string, health: SetupHealth): Promise<void> {
  await createOrUpdateShopSettings(shop, {
    setup_health: health as any,
    setup_health_checked_at: new Date(health.checkedAt),
  });
}

/**
 * Heal one shop: detect, repair every healable problem with its existing primitive,
 * re-detect, persist the post-heal truth, and report what was done.
 * `cart_transform_not_deployed` is skipped (needs a code deploy, not admin-healable).
 */
export async function healShopSetup(admin: AdminApiContext, shop: string): Promise<HealResult> {
  const before = await checkShopSetupHealth(admin, shop);
  const actions: string[] = [];
  const errors: string[] = [];

  for (const problem of before.problems) {
    if (!problem.healable) continue;
    try {
      switch (problem.code) {
        case "cart_transform_inactive": {
          const fn =
            (before.cartTransform.functionId
              ? { id: before.cartTransform.functionId }
              : await getCartTransformFunction(admin)) as { id: string } | undefined;
          if (fn?.id) {
            const result = await activateCartTransform(admin, fn.id);
            if (result?.success) actions.push("Activated cart transform");
            else errors.push(`cart_transform_inactive: ${result?.error || "activation failed"}`);
          } else {
            errors.push("cart_transform_inactive: function not found");
          }
          break;
        }

        case "dummy_product_missing_id":
        case "dummy_product_deleted": {
          // Upserts the Payment For product by handle and (re)writes the shop metafields.
          await createFutureDeliveriesProductWithMetafield(admin, shop);
          actions.push("Recreated Payment For product");
          break;
        }

        case "metafields_out_of_sync": {
          const [pid, vid] = await Promise.all([getDummyProductId(admin), getDummyVariantId(admin)]);
          if (pid && vid) {
            await syncDummyProductIdsToSettings(shop, pid, vid);
            actions.push("Synced metafield IDs to DB");
          } else {
            errors.push("metafields_out_of_sync: no metafield IDs available to sync");
          }
          break;
        }

        default:
          break;
      }
    } catch (error: any) {
      errors.push(`${problem.code}: ${error?.message ?? String(error)}`);
    }
  }

  const after = await checkShopSetupHealth(admin, shop);
  await persistSetupHealth(shop, after);

  return { before, after, actions, errors };
}
