// Pure shipping-rate matcher for Static mode on the customer-facing widget.
//
// Takes the shop's static rate library (with plan-level price overrides
// already applied upstream), the customer's chosen address, and the current
// per-delivery subscription value. Returns either the first matching rate
// or a classified no-match reason so the widget can surface the right
// message. No UI, no fetches, no React — safe to unit-test in isolation.
//
// Called only from the Static branch of ShippingEstimator. Sync mode uses
// the server `/shipping-rates` endpoint; Free mode auto-resolves to $0.
//
// Example:
//   matchStaticRate(rates, { country: "US", province: "CA", postalCode: "90001" }, 25)
//   → { rate: {...} }  // when a rate's conditions cover CA + this ZIP + value in range
//   → { reason: "location" }  // when no rate's conditions cover CA/90001
//   → { reason: "min", threshold: 50 }  // when rates cover location but per-delivery < 50
//   → { reason: "max", threshold: 200 } // when rates cover location but per-delivery > 200

import type { StaticRate } from "~/components/settings/shipping-types";

export interface MatcherAddress {
  country: string;     // ISO alpha-2, e.g. "US"
  province: string;    // ISO province code, e.g. "CA". "" for countries with no provinces.
  postalCode: string;  // Raw as typed by the customer.
}

export type MatchResult =
  | { rate: StaticRate }
  | { reason: "location" }
  | { reason: "min"; threshold: number }
  | { reason: "max"; threshold: number };

// Which address fields the customer actually has to provide, derived from what
// the active rate library keys on. Mirrors exactly how `matchStaticRate`
// consults each dimension: an absent condition is "matches anything", so the
// matching customer-facing input is pointless and should not be required.
export interface AddressRequirements {
  needsCountry: boolean; // some rate scopes by states (country is read only via the states map)
  needsState: boolean;   // some rate's states entry has a non-empty province array
  needsZip: boolean;     // some rate has zip_patterns with entries
}

// Compute the minimum set of address inputs the customer must fill for the given
// static rate library. When all three are false the rate is flat or value-only,
// so no address is needed and the widget can auto-resolve.
export function deriveAddressRequirements(rates: StaticRate[]): AddressRequirements {
  let needsCountry = false;
  let needsState = false;
  let needsZip = false;

  for (const rate of rates) {
    const conditions = rate.conditions ?? {};

    const zip = conditions.zip_patterns;
    if (zip && Array.isArray(zip.entries) && zip.entries.length > 0) {
      needsZip = true;
    }

    const states = conditions.states;
    if (states && Object.keys(states).length > 0) {
      // The matcher only ever reads `country` through the states map, so any
      // non-empty states map means the country choice is significant.
      needsCountry = true;
      // An empty province array means "all states of that country" (matcher
      // line 47), so the customer needs no state choice for that entry.
      if (Object.values(states).some((provinces) => Array.isArray(provinces) && provinces.length > 0)) {
        needsState = true;
      }
    }
  }

  return { needsCountry, needsState, needsZip };
}

// --- Private helpers ---

function normalizeZip(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, "");
}

function matchesStates(
  stateMap: Record<string, string[]> | undefined,
  country: string,
  province: string,
): boolean {
  if (!stateMap || Object.keys(stateMap).length === 0) return true; // no filter
  const countryProvinces = stateMap[country];
  if (!countryProvinces) return false; // rate scoped to other countries
  if (countryProvinces.length === 0) return true; // empty array = all states of that country
  return countryProvinces.includes(province);
}

function matchesExact(entries: string[], customerZip: string): boolean {
  const normalized = normalizeZip(customerZip);
  return entries.some((e) => normalizeZip(e) === normalized);
}

function matchesPattern(entries: string[], customerZip: string): boolean {
  const normalized = normalizeZip(customerZip);
  return entries.some((e) => {
    const n = normalizeZip(e);
    // Safety: if merchant skipped the "*", treat as exact.
    const prefix = n.endsWith("*") ? n.slice(0, -1) : n;
    return normalized.startsWith(prefix);
  });
}

function matchesRange(entries: string[], customerZip: string): boolean {
  const zipTrimmed = customerZip.trim();
  if (!/^\d+$/.test(zipTrimmed)) return false; // non-numeric customer ZIP can't match any range
  const customerNum = parseInt(zipTrimmed, 10);
  if (!Number.isFinite(customerNum)) return false;
  return entries.some((e) => {
    const m = e.match(/^\s*(\d+)\s*-\s*(\d+)\s*$/);
    if (!m) return false;
    const lo = parseInt(m[1], 10);
    const hi = parseInt(m[2], 10);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return false;
    return customerNum >= lo && customerNum <= hi;
  });
}

function matchesZip(
  zipPatterns: StaticRate["conditions"]["zip_patterns"],
  customerZip: string,
): boolean {
  if (!zipPatterns || zipPatterns.entries.length === 0) return true; // no filter
  switch (zipPatterns.mode) {
    case "exact":
      return matchesExact(zipPatterns.entries, customerZip);
    case "pattern":
      return matchesPattern(zipPatterns.entries, customerZip);
    case "range":
      return matchesRange(zipPatterns.entries, customerZip);
    default:
      return false;
  }
}

// --- Public API ---

export function matchStaticRate(
  rates: StaticRate[],
  address: MatcherAddress,
  perDeliveryValue: number,
): MatchResult {
  // 1. Filter by location (states AND zip both must pass per rate).
  const locationRates = rates.filter(
    (r) =>
      matchesStates(r.conditions.states, address.country, address.province) &&
      matchesZip(r.conditions.zip_patterns, address.postalCode),
  );

  if (locationRates.length === 0) {
    return { reason: "location" };
  }

  // 2. First location-matching rate whose value bounds are satisfied wins.
  for (const rate of locationRates) {
    const minOk = rate.conditions.min_value === undefined || perDeliveryValue >= rate.conditions.min_value;
    const maxOk = rate.conditions.max_value === undefined || perDeliveryValue <= rate.conditions.max_value;
    if (minOk && maxOk) return { rate };
  }

  // 3. No rate passed value check — classify the reason.
  const minsAbove = locationRates
    .map((r) => r.conditions.min_value)
    .filter((v): v is number => v !== undefined && v > perDeliveryValue);
  const maxsBelow = locationRates
    .map((r) => r.conditions.max_value)
    .filter((v): v is number => v !== undefined && v < perDeliveryValue);

  if (minsAbove.length > 0) {
    return { reason: "min", threshold: Math.min(...minsAbove) };
  }
  if (maxsBelow.length > 0) {
    return { reason: "max", threshold: Math.max(...maxsBelow) };
  }

  // Fallback — shouldn't be reachable if step 2 is correct, but keeps the
  // return type total.
  return { reason: "location" };
}
