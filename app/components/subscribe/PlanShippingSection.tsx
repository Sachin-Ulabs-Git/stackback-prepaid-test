// Plan-level shipping section for subscribe + bundle plan editors.
//
// Combines the mode selector (Inherit / Static / Free) with the mode-specific body.
// For Static mode it lists the shop's static rates; per rate the plan can override the
// per-delivery price AND the availability conditions (regions / ZIP / value) via the
// shared RateConditionsEditor. For Free mode it just shows a banner.

import { useMemo, useState } from "react";
import {
  Badge,
  BlockStack,
  Box,
  Button,
  Card,
  ChoiceList,
  InlineStack,
  Tag,
  Text,
  TextField,
} from "@shopify/polaris";

import type { ShippingMode, StaticRate, CountryWithProvinces } from "../settings/shipping-types";
import { RateConditionsEditor, summariseConditions } from "../settings/RateConditionsEditor";

// Mode-selector value. null in the DB (inherit) maps to "inherit" in the UI.
export type PlanShippingChoice = "inherit" | ShippingMode;

// Per-plan override of a shop static rate. Price and/or conditions; either may be
// absent (then that dimension falls back to the shop rate). Conditions, when present,
// fully replace the rate's shop conditions for this plan (region/zip/value gating).
export type PlanStaticOverrides = Record<
  string,
  { price?: number; conditions?: StaticRate["conditions"] }
>;

interface PlanShippingSectionProps {
  // Shop-level defaults (source of truth when plan inherits).
  shopDefaultMode: ShippingMode;
  shopStaticRates: StaticRate[];
  shopCurrency: string;
  // Countries (with provinces) for the condition-override picker — market-filtered,
  // same list the settings static-rate editor uses.
  countries: CountryWithProvinces[];

  // Plan-level override state. null = inherit shop default.
  planShippingType: ShippingMode | null;
  onShippingTypeChange: (next: ShippingMode | null) => void;

  // Plan-level static-rate price + condition overrides.
  planStaticOverrides: PlanStaticOverrides;
  onOverridesChange: (next: PlanStaticOverrides) => void;
}

export function PlanShippingSection({
  shopDefaultMode,
  shopStaticRates,
  shopCurrency,
  countries,
  planShippingType,
  onShippingTypeChange,
  planStaticOverrides,
  onOverridesChange,
}: PlanShippingSectionProps) {
  // Which rate rows have their condition-override editor expanded, and a per-rate nonce
  // used to force the (seed-once) editor to reseed after "Reset to shop conditions".
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [editorNonce, setEditorNonce] = useState<Record<string, number>>({});

  // Treat a plan that's explicitly set to the shop default as "inherit" in the
  // UI — avoids redundant selection. The underlying stored value normalises on
  // next save (handleChoiceChange coerces matching-mode picks to null).
  const uiChoice: PlanShippingChoice =
    planShippingType === null || planShippingType === shopDefaultMode
      ? "inherit"
      : planShippingType;
  const effectiveMode: ShippingMode =
    planShippingType === null ? shopDefaultMode : planShippingType;

  // Only show explicit-mode options that differ from the shop default —
  // "Inherit" already covers the default, so Static/Free for that mode
  // would be duplicate UI.
  const choices = useMemo(() => {
    const all: Array<{ label: string; value: PlanShippingChoice; helpText: string }> = [
      {
        label: `Inherit shop default (${shopDefaultMode})`,
        value: "inherit",
        helpText: "Uses the shop-wide shipping mode from Settings → Shipping Zones.",
      },
      {
        label: "Static",
        value: "static",
        helpText: "Force Static — use the shop's static rate library (with optional plan-level overrides below).",
      },
      {
        label: "Free",
        value: "free",
        helpText: "Force Free — no shipping charge for this plan.",
      },
    ];
    return all.filter((c) => c.value === "inherit" || c.value !== shopDefaultMode);
  }, [shopDefaultMode]);

  const handleChoiceChange = (vals: string[]) => {
    const next = vals[0] as PlanShippingChoice;
    // Defensive: if a picked mode matches shop default, collapse to inherit.
    if (next === "inherit" || next === shopDefaultMode) {
      onShippingTypeChange(null);
    } else {
      onShippingTypeChange(next);
    }
  };

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  const bumpNonce = (id: string) =>
    setEditorNonce((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));

  // Update a rate's PRICE override without clobbering a conditions override. Clearing
  // (empty or back to shop price) drops the price but keeps conditions; drops the whole
  // entry only when nothing is overridden.
  const setRatePrice = (rate: StaticRate, val: string) => {
    const parsed = Number(val);
    const next = { ...planStaticOverrides };
    const cur = next[rate.id] ?? {};
    if (val.trim() === "" || !Number.isFinite(parsed) || parsed === rate.price) {
      const { price, ...rest } = cur;
      if (rest.conditions !== undefined) next[rate.id] = rest;
      else delete next[rate.id];
    } else {
      next[rate.id] = { ...cur, price: parsed };
    }
    onOverridesChange(next);
  };

  const setRateConditions = (rate: StaticRate, conditions: StaticRate["conditions"]) => {
    const next = { ...planStaticOverrides };
    next[rate.id] = { ...(next[rate.id] ?? {}), conditions };
    onOverridesChange(next);
  };

  // Drop the conditions override (revert to shop conditions); keep a price override if
  // present, else drop the entry. Bump the nonce so the editor reseeds from shop.
  const resetRateConditions = (rate: StaticRate) => {
    const next = { ...planStaticOverrides };
    const cur = next[rate.id];
    if (cur) {
      const { conditions, ...rest } = cur;
      if (rest.price !== undefined) next[rate.id] = rest;
      else delete next[rate.id];
    }
    onOverridesChange(next);
    bumpNonce(rate.id);
  };

  return (
    <BlockStack gap="400">
      <Card roundedAbove="sm">
        <BlockStack gap="300">
          <BlockStack gap="100">
            <Text as="h3" variant="headingSm" fontWeight="semibold">
              Shipping mode
            </Text>
            <Text as="p" variant="bodySm" tone="subdued">
              Effective mode for this plan: <Text as="span" fontWeight="semibold">{effectiveMode}</Text>
            </Text>
          </BlockStack>
          <ChoiceList
            title="Plan shipping mode"
            titleHidden
            choices={choices}
            selected={[uiChoice]}
            onChange={handleChoiceChange}
          />
        </BlockStack>
      </Card>

      {effectiveMode === "static" && (
        <Card roundedAbove="sm">
          <BlockStack gap="300">
            <BlockStack gap="100">
              <Text as="h3" variant="headingSm" fontWeight="semibold">Static rates</Text>
              <Text as="p" variant="bodySm" tone="subdued">
                Override the per-delivery price and/or where each rate is available (regions, ZIP, value) for this plan only.
              </Text>
            </BlockStack>

            {shopStaticRates.length === 0 ? (
              <Box padding="400" background="bg-surface-secondary" borderRadius="300">
                <Text as="p" variant="bodySm" tone="subdued">
                  No static rates defined yet at shop level. Add rates in Settings → Shipping Zones.
                </Text>
              </Box>
            ) : (
              <BlockStack gap="200">
                {shopStaticRates.map((rate, idx) => {
                  const override = planStaticOverrides[rate.id];
                  const effectivePrice = override?.price ?? rate.price;
                  const isPriceOverridden = override?.price != null && override.price !== rate.price;
                  const hasCondOverride = override?.conditions != null;
                  const isOpen = !!expanded[rate.id];
                  const effectiveConditions = override?.conditions ?? rate.conditions;
                  return (
                    <Box
                      key={rate.id}
                      padding="300"
                      background="bg-surface-secondary"
                      borderRadius="200"
                      borderColor="border"
                      borderWidth="025"
                    >
                      <BlockStack gap="300">
                        <InlineStack align="space-between" blockAlign="center" gap="300" wrap={false}>
                          <BlockStack gap="100">
                            <InlineStack gap="200" blockAlign="center">
                              <Tag>{idx + 1}</Tag>
                              <Text as="p" variant="bodyMd" fontWeight="semibold">
                                {rate.name || "Untitled rate"}
                              </Text>
                              {isPriceOverridden && <Badge tone="info">Price overridden</Badge>}
                              {hasCondOverride && <Badge tone="attention">Availability overridden</Badge>}
                            </InlineStack>
                            <Text as="p" variant="bodySm" tone="subdued">
                              {summariseConditions(effectiveConditions)}
                            </Text>
                            <Text as="p" variant="bodySm" tone="subdued">
                              Shop price: {rate.price} {shopCurrency}
                            </Text>
                          </BlockStack>
                          <Box minWidth="180px">
                            <TextField
                              label={`Plan price (${shopCurrency})`}
                              labelHidden
                              value={effectivePrice === undefined || effectivePrice === null ? "" : String(effectivePrice)}
                              onChange={(val) => setRatePrice(rate, val)}
                              type="number"
                              autoComplete="off"
                              prefix={shopCurrency}
                            />
                          </Box>
                        </InlineStack>

                        <InlineStack align="start">
                          <Button
                            variant="plain"
                            disclosure={isOpen ? "up" : "down"}
                            onClick={() => toggleExpanded(rate.id)}
                          >
                            {hasCondOverride ? "Edit plan availability" : "Override availability for this plan"}
                          </Button>
                        </InlineStack>

                        {isOpen && (
                          <Box
                            padding="300"
                            background="bg-surface"
                            borderRadius="200"
                            borderColor="border"
                            borderWidth="025"
                          >
                            <BlockStack gap="300">
                              <Text as="p" variant="bodySm" tone="subdued">
                                Restrict where this rate applies for this plan only. Replaces the shop conditions above.
                              </Text>
                              <RateConditionsEditor
                                key={`${rate.id}-${editorNonce[rate.id] ?? 0}`}
                                value={effectiveConditions}
                                onChange={(c) => setRateConditions(rate, c)}
                                countries={countries}
                              />
                              {hasCondOverride && (
                                <InlineStack align="start">
                                  <Button variant="plain" tone="critical" onClick={() => resetRateConditions(rate)}>
                                    Reset to shop conditions
                                  </Button>
                                </InlineStack>
                              )}
                            </BlockStack>
                          </Box>
                        )}
                      </BlockStack>
                    </Box>
                  );
                })}
              </BlockStack>
            )}
          </BlockStack>
        </Card>
      )}

      {effectiveMode === "free" && (
        <Card roundedAbove="sm">
          <BlockStack gap="100">
            <Text as="h3" variant="headingSm" fontWeight="semibold">Free shipping</Text>
            <Text as="p" variant="bodySm" tone="subdued">
              This plan charges no shipping. Customers see "Free shipping" on the storefront widget.
            </Text>
          </BlockStack>
        </Card>
      )}
    </BlockStack>
  );
}
