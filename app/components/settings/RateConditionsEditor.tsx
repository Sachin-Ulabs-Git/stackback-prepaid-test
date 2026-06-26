import { useCallback, useState } from "react";
import {
  BlockStack,
  Box,
  Checkbox,
  Collapsible,
  FormLayout,
  Icon,
  InlineStack,
  RadioButton,
  Text,
  TextField,
} from "@shopify/polaris";
import { ChevronDownIcon, ChevronRightIcon } from "@shopify/polaris-icons";

import type { StaticRate, CountryWithProvinces, ZipMode } from "./shipping-types";

type Conditions = StaticRate["conditions"];

// ===== Shared helpers (single source for both the settings modal and plan overrides) =====

export function summariseConditions(conditions: Conditions): string {
  const parts: string[] = [];

  const stateEntries = Object.entries(conditions.states ?? {});
  if (stateEntries.length > 0) {
    const desc = stateEntries
      .map(([country, codes]) => (codes.length > 0 ? `${country}: ${codes.length}` : country))
      .join(", ");
    parts.push(`States: ${desc}`);
  }

  const zip = conditions.zip_patterns;
  if (zip && zip.entries.length > 0) {
    parts.push(`ZIPs: ${zip.entries.length} (${zip.mode})`);
  }

  if (conditions.min_value != null || conditions.max_value != null) {
    const min = conditions.min_value != null ? conditions.min_value : "";
    const max = conditions.max_value != null ? conditions.max_value : "";
    parts.push(`Value: ${min}–${max}`);
  }

  return parts.length > 0 ? parts.join(" · ") : "Applies to any order";
}

function parseZipEntries(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function formatZipEntries(entries: string[]): string {
  return entries.join(", ");
}

interface RateConditionsEditorProps {
  value: Conditions;
  onChange: (next: Conditions) => void;
  countries: CountryWithProvinces[];
}

// Conditions editor shared by the shop static-rate modal (StaticRatesSection) and the
// plan-level override UI (PlanShippingSection): min/max value + ZIP patterns +
// states/provinces. Seed-once / emit-on-change — it owns the messy province-checkbox and
// free-typed zip draft state (seeded from `value` on mount) and emits a rebuilt conditions
// object on every edit. Callers force a reseed by changing the React `key`.
export function RateConditionsEditor({ value, onChange, countries }: RateConditionsEditorProps) {
  const countriesWithProvinces = countries.filter((c) => c.provinces.length > 0);

  // Seed province selection from value.states: countries not listed default to
  // all-selected (= "no filter for that country"); listed ones reflect the stored subset.
  const seedStateCodes = (): Record<string, Record<string, boolean>> => {
    const seed: Record<string, Record<string, boolean>> = {};
    for (const country of countriesWithProvinces) {
      const stored = value.states?.[country.code];
      seed[country.code] = {};
      for (const p of country.provinces) {
        seed[country.code][p.code] = stored ? stored.includes(p.code) : true;
      }
    }
    return seed;
  };

  const [minValueText, setMinValueText] = useState(value.min_value != null ? String(value.min_value) : "");
  const [maxValueText, setMaxValueText] = useState(value.max_value != null ? String(value.max_value) : "");
  const [zipText, setZipText] = useState(value.zip_patterns ? formatZipEntries(value.zip_patterns.entries) : "");
  const [zipMode, setZipMode] = useState<ZipMode>(value.zip_patterns?.mode ?? "exact");
  const [stateCodes, setStateCodes] = useState<Record<string, Record<string, boolean>>>(seedStateCodes);
  const [expandedCountries, setExpandedCountries] = useState<Record<string, boolean>>({});

  // Rebuild the conditions object from the current draft (with the just-changed field
  // overridden) and emit. Mirrors the old StaticRatesSection.commit conditions logic.
  const emit = useCallback(
    (over: {
      stateCodes?: Record<string, Record<string, boolean>>;
      zipText?: string;
      zipMode?: ZipMode;
      minValueText?: string;
      maxValueText?: string;
    }) => {
      const sc = over.stateCodes ?? stateCodes;
      const zt = over.zipText ?? zipText;
      const zm = over.zipMode ?? zipMode;
      const mn = over.minValueText ?? minValueText;
      const mx = over.maxValueText ?? maxValueText;

      const conditions: Conditions = {};

      const statesEntries: Record<string, string[]> = {};
      for (const country of countriesWithProvinces) {
        const map = sc[country.code] ?? {};
        const selected = country.provinces.filter((p) => map[p.code]).map((p) => p.code);
        // All or none selected = "no filter for that country".
        if (selected.length === country.provinces.length || selected.length === 0) continue;
        statesEntries[country.code] = selected;
      }
      if (Object.keys(statesEntries).length > 0) conditions.states = statesEntries;

      const zipEntries = parseZipEntries(zt);
      if (zipEntries.length > 0) conditions.zip_patterns = { mode: zm, entries: zipEntries };

      const minValue = mn.trim() === "" ? null : Number(mn);
      if (minValue != null && !Number.isNaN(minValue)) conditions.min_value = minValue;
      const maxValue = mx.trim() === "" ? null : Number(mx);
      if (maxValue != null && !Number.isNaN(maxValue)) conditions.max_value = maxValue;

      onChange(conditions);
    },
    [stateCodes, zipText, zipMode, minValueText, maxValueText, countriesWithProvinces, onChange],
  );

  const toggleCountryExpanded = (code: string) =>
    setExpandedCountries((prev) => ({ ...prev, [code]: !prev[code] }));

  const toggleProvince = (countryCode: string, provinceCode: string) => {
    const next = {
      ...stateCodes,
      [countryCode]: {
        ...(stateCodes[countryCode] ?? {}),
        [provinceCode]: !stateCodes[countryCode]?.[provinceCode],
      },
    };
    setStateCodes(next);
    emit({ stateCodes: next });
  };

  const setAllForCountry = (country: CountryWithProvinces, checked: boolean) => {
    const next = {
      ...stateCodes,
      [country.code]: country.provinces.reduce<Record<string, boolean>>((acc, p) => {
        acc[p.code] = checked;
        return acc;
      }, {}),
    };
    setStateCodes(next);
    emit({ stateCodes: next });
  };

  return (
    <BlockStack gap="300">
      <FormLayout>
        <FormLayout.Group>
          <TextField
            label="Minimum subscription value"
            value={minValueText}
            onChange={(v) => {
              setMinValueText(v);
              emit({ minValueText: v });
            }}
            type="number"
            autoComplete="off"
            helpText="Optional"
          />
          <TextField
            label="Maximum subscription value"
            value={maxValueText}
            onChange={(v) => {
              setMaxValueText(v);
              emit({ maxValueText: v });
            }}
            type="number"
            autoComplete="off"
            helpText="Optional"
          />
        </FormLayout.Group>
        <BlockStack gap="200">
          <BlockStack gap="050">
            <Text as="p" variant="bodyMd" fontWeight="semibold">ZIP patterns</Text>
            <Text as="p" variant="bodySm" tone="subdued">
              Pattern mode only accepts a trailing wildcard (e.g. 9000*). Range mode only accepts numeric codes (e.g. 10001-10099).
            </Text>
          </BlockStack>
          <InlineStack gap="400" blockAlign="center">
            {(["exact", "pattern", "range"] as ZipMode[]).map((m) => (
              <RadioButton
                key={m}
                label={m.charAt(0).toUpperCase() + m.slice(1)}
                checked={zipMode === m}
                onChange={() => {
                  setZipMode(m);
                  setZipText("");
                  emit({ zipMode: m, zipText: "" });
                }}
              />
            ))}
          </InlineStack>
          <TextField
            label="ZIP patterns"
            labelHidden
            value={zipText}
            onChange={(v) => {
              setZipText(v);
              emit({ zipText: v });
            }}
            multiline={4}
            autoComplete="off"
            placeholder={
              zipMode === "exact"
                ? "90001, 90210, SW1A 1AA"
                : zipMode === "pattern"
                  ? "9000*, K1A*"
                  : "10001-10099, 90000-90999"
            }
            helpText="Comma- or newline-separated. Leave empty to not filter."
          />
        </BlockStack>
      </FormLayout>

      <BlockStack gap="300">
        <Text as="h3" variant="headingSm">States / provinces</Text>
        <Text as="p" variant="bodySm" tone="subdued">
          Expand a country to narrow to specific states. Leave "Select all" checked to apply to every state in that country.
        </Text>
        {countriesWithProvinces.length === 0 ? (
          <Box padding="300" background="bg-surface-secondary" borderRadius="200">
            <Text as="p" variant="bodySm" tone="subdued">
              No countries with provinces in the cached shipping data.
            </Text>
          </Box>
        ) : (
          <BlockStack gap="200">
            {countriesWithProvinces.map((country) => {
              const map = stateCodes[country.code] ?? {};
              const selectedCount = country.provinces.filter((p) => map[p.code]).length;
              const total = country.provinces.length;
              const allChecked = selectedCount === total;
              const someChecked = selectedCount > 0 && selectedCount < total;
              const expanded = !!expandedCountries[country.code];
              const summary = allChecked
                ? "All states"
                : selectedCount === 0
                  ? "No states"
                  : `${selectedCount} of ${total} states`;

              return (
                <Box
                  key={country.code}
                  padding="200"
                  background="bg-surface-secondary"
                  borderRadius="200"
                  borderColor="border"
                  borderWidth="025"
                >
                  <BlockStack gap="200">
                    <div onClick={() => toggleCountryExpanded(country.code)} style={{ cursor: "pointer" }}>
                      <InlineStack align="space-between" blockAlign="center">
                        <InlineStack gap="200" blockAlign="center">
                          <Icon source={expanded ? ChevronDownIcon : ChevronRightIcon} tone="subdued" />
                          <Text as="p" variant="bodyMd" fontWeight="semibold">{country.name}</Text>
                        </InlineStack>
                        <Text as="p" variant="bodySm" tone="subdued">{summary}</Text>
                      </InlineStack>
                    </div>

                    <Collapsible
                      id={`states-${country.code}`}
                      open={expanded}
                      transition={{ duration: "150ms", timingFunction: "ease-in-out" }}
                    >
                      <Box paddingInlineStart="600" paddingBlockStart="100">
                        <BlockStack gap="100">
                          <Checkbox
                            label="Select all"
                            checked={allChecked ? true : someChecked ? "indeterminate" : false}
                            onChange={(v) => setAllForCountry(country, !!v)}
                          />
                          <Box paddingInlineStart="400">
                            <BlockStack gap="100">
                              {country.provinces.map((p) => (
                                <Checkbox
                                  key={p.code}
                                  label={p.name}
                                  checked={!!map[p.code]}
                                  onChange={() => toggleProvince(country.code, p.code)}
                                />
                              ))}
                            </BlockStack>
                          </Box>
                        </BlockStack>
                      </Box>
                    </Collapsible>
                  </BlockStack>
                </Box>
              );
            })}
          </BlockStack>
        )}
      </BlockStack>
    </BlockStack>
  );
}
