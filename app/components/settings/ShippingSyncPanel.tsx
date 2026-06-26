import { useMemo, useState } from "react";
import {
  BlockStack,
  Box,
  Button,
  InlineStack,
  Modal,
  Tabs,
  Tag,
  Text,
} from "@shopify/polaris";

// Shape of a single rate, as normalised by getShippingRatesWithZonesForProfile
// in app/models/Subscribe.server.ts.
interface ShippingRate {
  id: string;
  name: string;
  description?: string | null;
  price: string; // pre-formatted, e.g. "5.00 USD" or "Carrier Calculated" or "N/A"
  priceAmount: string | null;
  priceCurrency: string | null;
  priceType: string;
  isCarrierCalculated: boolean;
  rawPrice: { amount: string; currencyCode: string } | null;
}

interface ShippingZone {
  zoneId: string;
  zoneName: string;
  countries: { code: string; name: string; provinces: { code: string; name: string }[] }[];
  countryCodes: string[];
  rates: ShippingRate[];
}

interface ShippingProfile {
  profileId: string;
  profileName: string;
  zones: ShippingZone[];
}

interface Market {
  id: string;
  name: string;
  status: string;
  type: string;
  primary: boolean;
  currency: string;
  regions: { id: string; name: string; code: string }[];
}

export interface ShippingSyncBlob {
  markets: Market[];
  activeCountryCodes: string[];
  totalRegions: number;
  profiles: ShippingProfile[];
}

interface ShippingSyncPanelProps {
  shippingSync: ShippingSyncBlob | null | undefined;
  fetchedAt: string | Date | null | undefined;
  onRefresh: () => void;
  isRefreshing: boolean;
}

export function ShippingSyncPanel({
  shippingSync,
  fetchedAt,
  onRefresh,
  isRefreshing,
}: ShippingSyncPanelProps) {
  const markets = shippingSync?.markets ?? [];
  const profiles = shippingSync?.profiles ?? [];
  const countryCount = shippingSync?.activeCountryCodes?.length ?? 0;

  const lastRefreshedLabel = fetchedAt ? new Date(fetchedAt).toLocaleString() : null;

  const [selectedMarketIdx, setSelectedMarketIdx] = useState(0);

  // Read-only states modal. `openCountry` is the country whose provinces modal is
  // open (null = modal closed).
  const [openCountry, setOpenCountry] = useState<
    { code: string; name: string; provinces: { code: string; name: string }[] } | null
  >(null);

  const marketTabs = useMemo(
    () =>
      markets.map((market, idx) => ({
        id: `market-${market.id}`,
        content: market.primary ? `${market.name} (Primary)` : market.name,
        panelID: `market-panel-${idx}`,
      })),
    [markets],
  );

  const header = (
    <InlineStack align="space-between" blockAlign="center">
      <BlockStack gap="100">
        <Text as="h2" variant="headingMd">Active Markets</Text>
        <Text as="p" variant="bodySm" tone="subdued">
          {lastRefreshedLabel
            ? `Last refreshed: ${lastRefreshedLabel}`
            : "Never refreshed — click Refresh to fetch from Shopify."}
        </Text>
      </BlockStack>
      <Button onClick={onRefresh} loading={isRefreshing}>Refresh</Button>
    </InlineStack>
  );

  if (markets.length === 0) {
    return (
      <BlockStack gap="400">
        {header}
        <Box padding="400" background="bg-surface-secondary" borderRadius="300">
          <Text as="p" variant="bodySm" tone="subdued">
            No shipping data yet. Click Refresh.
          </Text>
        </Box>
      </BlockStack>
    );
  }

  const selectedMarket = markets[Math.min(selectedMarketIdx, markets.length - 1)];
  const marketCountrySet = new Set(selectedMarket.regions.map((r) => r.code));

  // For the selected market, find profiles that have at least one zone covering any
  // country in the market. Within each profile, only keep matching zones.
  const profilesForMarket = profiles
    .map((profile) => {
      const matchingZones = profile.zones.filter((zone) =>
        zone.countryCodes.some((code) => marketCountrySet.has(code)),
      );
      return matchingZones.length > 0 ? { ...profile, zones: matchingZones } : null;
    })
    .filter((p): p is ShippingProfile => p !== null);

  return (
    <BlockStack gap="400">
      {header}
      <Text as="p" variant="bodySm" tone="subdued">
        {markets.length} active market{markets.length === 1 ? "" : "s"} · {countryCount} countr{countryCount === 1 ? "y" : "ies"} · {profiles.length} profile{profiles.length === 1 ? "" : "s"}
      </Text>

      <Tabs tabs={marketTabs} selected={selectedMarketIdx} onSelect={setSelectedMarketIdx}>
        <Box paddingBlockStart="300">
          <BlockStack gap="300">
            {profilesForMarket.length === 0 ? (
              <Box padding="400" background="bg-surface-secondary" borderRadius="300">
                <Text as="p" variant="bodySm" tone="subdued">
                  No delivery profiles cover this market.
                </Text>
              </Box>
            ) : (
              profilesForMarket.map((profile) => (
                <Box
                  key={profile.profileId}
                  padding="400"
                  background="bg-surface-secondary"
                  borderRadius="300"
                  borderColor="border"
                  borderWidth="025"
                >
                  <BlockStack gap="300">
                    <Text as="h3" variant="headingSm" fontWeight="semibold">
                      {profile.profileName}
                    </Text>

                    {profile.zones.map((zone) => {
                      const countriesInMarket = zone.countries.filter((c) =>
                        marketCountrySet.has(c.code),
                      );
                      return (
                        <Box
                          key={zone.zoneId}
                          padding="300"
                          background="bg-surface"
                          borderRadius="200"
                          borderColor="border"
                          borderWidth="025"
                        >
                          <BlockStack gap="200">
                            <Text as="p" variant="bodyMd" fontWeight="semibold">
                              {zone.zoneName}
                            </Text>

                            {countriesInMarket.length > 0 && (
                              <BlockStack gap="150">
                                {countriesInMarket.map((country) => (
                                  <InlineStack key={country.code} gap="200" blockAlign="center">
                                    <Tag>{country.name || country.code}</Tag>
                                    {country.provinces?.length > 0 && (
                                      <Button
                                        variant="plain"
                                        onClick={() => setOpenCountry(country)}
                                      >
                                        {`${country.provinces.length} state${country.provinces.length === 1 ? "" : "s"}`}
                                      </Button>
                                    )}
                                  </InlineStack>
                                ))}
                              </BlockStack>
                            )}
                          </BlockStack>
                        </Box>
                      );
                    })}
                  </BlockStack>
                </Box>
              ))
            )}
          </BlockStack>
        </Box>
      </Tabs>

      <Modal
        open={openCountry !== null}
        onClose={() => setOpenCountry(null)}
        title={openCountry ? `${openCountry.name} — States` : ""}
        secondaryActions={[{ content: "Close", onAction: () => setOpenCountry(null) }]}
      >
        <Modal.Section>
          {openCountry && (
            <BlockStack gap="100">
              {openCountry.provinces.map((p) => (
                <Text key={p.code} as="p" variant="bodySm">{p.name}</Text>
              ))}
            </BlockStack>
          )}
        </Modal.Section>
      </Modal>
    </BlockStack>
  );
}
