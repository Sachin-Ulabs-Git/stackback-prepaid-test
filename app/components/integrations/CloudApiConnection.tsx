import { useState, useCallback } from "react";
import { useFetcher } from "@remix-run/react";
import { Card, BlockStack, InlineStack, Text, TextField, Button, Banner, Badge } from "@shopify/polaris";

interface ConfigShape {
  provider: string;
  phone_number_id: string | null;
  waba_id: string | null;
  default_language: string;
  default_country_code: string;
}

export function CloudApiConnection({
  connected,
  config,
  whatsappEnabled,
}: {
  connected: boolean;
  config: ConfigShape | null;
  whatsappEnabled: boolean;
}) {
  const fetcher = useFetcher<any>();
  const [accessToken, setAccessToken] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState(config?.phone_number_id ?? "");
  const [wabaId, setWabaId] = useState(config?.waba_id ?? "");
  const [defaultLanguage, setDefaultLanguage] = useState(config?.default_language ?? "en");
  const [defaultCountryCode, setDefaultCountryCode] = useState(config?.default_country_code ?? "IN");

  const busy = fetcher.state !== "idle";

  const verify = useCallback(() => {
    const f = new FormData();
    f.append("actionType", "verifyAndConnect");
    f.append("accessToken", accessToken);
    f.append("phoneNumberId", phoneNumberId);
    f.append("wabaId", wabaId);
    f.append("defaultLanguage", defaultLanguage);
    f.append("defaultCountryCode", defaultCountryCode);
    fetcher.submit(f, { method: "post" });
  }, [accessToken, phoneNumberId, wabaId, defaultLanguage, defaultCountryCode, fetcher]);

  const toggle = useCallback(
    (next: boolean) => {
      const f = new FormData();
      f.append("actionType", "toggleChannel");
      f.append("enabled", String(next));
      fetcher.submit(f, { method: "post" });
    },
    [fetcher],
  );

  const data = fetcher.data as any;
  const banner = data
    ? data.success
      ? data.kind === "connect"
        ? { tone: "success" as const, msg: `Connected as ${data.displayName} (${data.phoneNumber}).` }
        : data.kind === "toggle"
          ? { tone: "success" as const, msg: `WhatsApp ${data.enabled ? "enabled" : "disabled"}.` }
          : { tone: "success" as const, msg: "Saved." }
      : { tone: "critical" as const, msg: data.error ?? "Something went wrong." }
    : null;

  return (
    <Card>
      <BlockStack gap="400">
        <InlineStack align="space-between" blockAlign="center">
          <Text as="h2" variant="headingMd">
            Connection
          </Text>
          {connected ? (
            <Badge tone={whatsappEnabled ? "success" : "attention"}>
              {whatsappEnabled ? "Connected · On" : "Connected · Off"}
            </Badge>
          ) : (
            <Badge>Not connected</Badge>
          )}
        </InlineStack>

        {banner && (
          <Banner tone={banner.tone}>
            <Text as="p">{banner.msg}</Text>
          </Banner>
        )}

        <TextField
          label="Access token"
          type="password"
          autoComplete="off"
          value={accessToken}
          onChange={setAccessToken}
          helpText="System-user token from the merchant's Meta Business Manager. Stored encrypted; never shown again."
        />
        <TextField label="Phone Number ID" autoComplete="off" value={phoneNumberId} onChange={setPhoneNumberId} />
        <TextField label="WABA ID" autoComplete="off" value={wabaId} onChange={setWabaId} />
        <InlineStack gap="400">
          <div style={{ minWidth: 160 }}>
            <TextField
              label="Default language"
              autoComplete="off"
              value={defaultLanguage}
              onChange={setDefaultLanguage}
              helpText="e.g. en_US"
            />
          </div>
          <div style={{ minWidth: 160 }}>
            <TextField
              label="Default country code"
              autoComplete="off"
              value={defaultCountryCode}
              onChange={setDefaultCountryCode}
              helpText="ISO, e.g. IN"
            />
          </div>
        </InlineStack>

        <InlineStack gap="300">
          <Button variant="primary" loading={busy} onClick={verify}>
            Verify &amp; connect
          </Button>
          {connected && (
            <Button loading={busy} onClick={() => toggle(!whatsappEnabled)}>
              {whatsappEnabled ? "Disable channel" : "Enable channel"}
            </Button>
          )}
        </InlineStack>
      </BlockStack>
    </Card>
  );
}
