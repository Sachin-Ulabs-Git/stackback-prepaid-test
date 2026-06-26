/**
 * Adapter resolver. Each shop sends from its OWN WABA — credentials are
 * decrypted per-shop. Cloud API is the only provider implemented in v1; the
 * BSP cases are intentional stubs (interface exists, not wired).
 */

import { CloudApiAdapter } from "./adapters/cloud-api";
import { decryptCredentials } from "./crypto";
import { getShopConfig } from "./config.server";
import type { WhatsAppAdapter } from "./types";

export async function getAdapter(shop: string): Promise<WhatsAppAdapter> {
  const cfg = await getShopConfig(shop);
  if (!cfg) throw new Error(`No WhatsApp config for ${shop}`);

  const creds = decryptCredentials<{ accessToken: string }>(cfg.credentials);

  switch (cfg.provider) {
    case "cloud_api":
      return new CloudApiAdapter({
        accessToken: creds.accessToken,
        phoneNumberId: cfg.phone_number_id!,
        wabaId: cfg.waba_id!,
        appSecret: process.env.META_APP_SECRET,
      });
    case "wati":
    case "interakt":
    case "gupshup":
      throw new Error(`WhatsApp provider '${cfg.provider}' not implemented yet`);
    default:
      throw new Error(`Unsupported WhatsApp provider: ${cfg.provider}`);
  }
}
