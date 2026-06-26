import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { Page, BlockStack } from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import {
  getShopConfig,
  upsertWhatsappConfig,
  enableWhatsappChannel,
  setWhatsappChannelEnabled,
} from "../services/whatsapp/config.server";
import { getNotificationChannels } from "../services/notification-dispatcher.server";
import { CloudApiAdapter } from "../services/whatsapp/adapters/cloud-api";
import { CloudApiConnection } from "../components/integrations/CloudApiConnection";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const [config, channels] = await Promise.all([getShopConfig(shop), getNotificationChannels(shop)]);

  return json({
    connected: !!config,
    config: config
      ? {
          provider: config.provider,
          phone_number_id: config.phone_number_id,
          waba_id: config.waba_id,
          default_language: config.default_language,
          default_country_code: config.default_country_code,
        }
      : null,
    whatsappEnabled: channels.whatsapp?.enabled ?? false,
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const fd = await request.formData();
  const actionType = String(fd.get("actionType") ?? "");

  try {
    if (actionType === "verifyAndConnect") {
      const accessToken = String(fd.get("accessToken") ?? "").trim();
      const phoneNumberId = String(fd.get("phoneNumberId") ?? "").trim();
      const wabaId = String(fd.get("wabaId") ?? "").trim();
      const defaultLanguage = String(fd.get("defaultLanguage") ?? "en").trim() || "en";
      const defaultCountryCode = String(fd.get("defaultCountryCode") ?? "IN").trim() || "IN";
      if (!accessToken || !phoneNumberId || !wabaId) {
        return json(
          { success: false, kind: "connect", error: "Access token, Phone Number ID and WABA ID are required." },
          { status: 400 },
        );
      }
      // Verify with the ENTERED creds before saving anything.
      const adapter = new CloudApiAdapter({ accessToken, phoneNumberId, wabaId });
      const info = await adapter.verifyConnection(); // throws on bad creds
      await upsertWhatsappConfig(shop, {
        provider: "cloud_api",
        accessToken,
        phoneNumberId,
        wabaId,
        defaultLanguage,
        defaultCountryCode,
      });
      await enableWhatsappChannel(shop, "cloud_api");
      return json({ success: true, kind: "connect", displayName: info.displayName, phoneNumber: info.phoneNumber });
    }

    if (actionType === "toggleChannel") {
      const enabled = String(fd.get("enabled") ?? "") === "true";
      await setWhatsappChannelEnabled(shop, enabled, "cloud_api");
      return json({ success: true, kind: "toggle", enabled });
    }

    return json({ success: false, error: `Unknown action: ${actionType}` }, { status: 400 });
  } catch (e: any) {
    return json({ success: false, kind: actionType, error: e?.message ?? "Something went wrong" }, { status: 500 });
  }
}

export default function WhatsAppCloudApiPage() {
  const data = useLoaderData<typeof loader>();

  return (
    <Page title="WhatsApp · Cloud API" backAction={{ content: "Integrations", url: "/app/integrations" }}>
      <BlockStack gap="400">
        <CloudApiConnection connected={data.connected} config={data.config} whatsappEnabled={data.whatsappEnabled} />
      </BlockStack>
    </Page>
  );
}
