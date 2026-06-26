// Shared types for settings-page shipping configuration.
//
// Persisted as a single jsonb blob on settingsTable.shipping_rules (the
// column name predates the broader scope — the blob also carries mode +
// static rate library now).

export type ShippingMode = "sync" | "static" | "free";

// ZIP matching mode. Merchant picks one per rate on the admin side — no
// mixed-format guessing at widget time.
//   - exact   : case-insensitive + whitespace-stripped equality
//   - pattern : prefix match; entries end with "*" (e.g. "9000*")
//   - range   : numeric inclusive range (e.g. "10001-10099")
export type ZipMode = "exact" | "pattern" | "range";

export interface ZipPatterns {
  mode: ZipMode;
  entries: string[];
}

// A single merchant-defined rate used when default_mode === "static".
// Rate is matched against {country, state, zip, subscription_value} from the
// widget; the static_rates array is evaluated top-to-bottom and the first
// match wins. `price` is per delivery, in shop currency.
export interface StaticRate {
  id: string;
  name: string;
  price: number; // per delivery, shop currency
  conditions: {
    states?: Record<string, string[]>; // { [countryCode]: provinceCode[] }
    zip_patterns?: ZipPatterns;        // mode + entries
    min_value?: number;                // subscription value threshold, inclusive
    max_value?: number;                // subscription value threshold, inclusive
  };
}

// Full shipping-config blob persisted under settings.shipping_rules.
export interface ShippingConfigBlob {
  default_mode: ShippingMode;
  static_rates: StaticRate[];
}

// A country surfaced from the cached shipping_sync blob for the settings UI.
// Provinces are the ones the shop actually has configured in Shopify.
export interface CountryWithProvinces {
  code: string;
  name: string;
  provinces: { code: string; name: string }[];
}
