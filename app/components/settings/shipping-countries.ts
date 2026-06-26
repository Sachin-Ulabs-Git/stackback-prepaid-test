import type { CountryWithProvinces } from "./shipping-types";

// Derive a deduped country list (with provinces) from the cached shipping_sync blob.
// Countries come from zones under any profile; dedupe by code, prefer the entry with
// the most provinces so we don't lose state data across differently-scoped zones.
// Scoped to the shop's active markets (shipping_sync.activeCountryCodes) so a broad
// "Rest of World" zone doesn't surface countries the shop doesn't sell to. Falls back
// to all zone countries when markets haven't been synced yet (empty activeCountryCodes).
//
// Pure function — used both in the Settings route (static-rate country picker) and in
// the subscribe/bundle editor loaders (plan-level condition-override picker).
export function deriveCountriesFromShippingSync(sync: any): CountryWithProvinces[] {
  const byCode = new Map<string, CountryWithProvinces>();
  const profiles = sync?.profiles ?? [];
  const activeCodes = Array.isArray(sync?.activeCountryCodes) ? sync.activeCountryCodes : [];
  const activeSet = new Set<string>(activeCodes);
  for (const profile of profiles) {
    for (const zone of profile.zones ?? []) {
      for (const country of zone.countries ?? []) {
        if (!country?.code) continue;
        if (activeSet.size > 0 && !activeSet.has(country.code)) continue;
        const existing = byCode.get(country.code);
        const provinces = country.provinces ?? [];
        if (!existing || provinces.length > existing.provinces.length) {
          byCode.set(country.code, {
            code: country.code,
            name: country.name ?? country.code,
            provinces,
          });
        }
      }
    }
  }
  return Array.from(byCode.values()).sort((a, b) => a.name.localeCompare(b.name));
}
